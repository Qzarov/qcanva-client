import type { DriveStorageMode } from '../api/drive';
import type { MessageKey } from '../composables/useI18n';
import { HUB_PLACE_ID, canRelease, isCountingPlace, type StorageRow } from './model';
import { releaseDecision } from './releaseDecision';
import { StorageControlError, type UseStorageControlReturn } from './useStorageControl';

/**
 * The one path for changing a folder's mode on a place. Every screen that does it (the Q Control table and
 * hive, the folder menu of the desktop app, and later move and free up) asks here first and acts on the answer,
 * so the questions and refusals cannot drift apart between screens.
 */
export type ChangeResult =
  | {
      ok: true;
      /**
       * Takes the change back. A release asks like any other (`ask`), so the undo of an upgrade does not slip
       * past the question; once the person answered, pass `{confirmed:true}`.
       */
      undo?: (opts?: { confirmed: boolean }) => Promise<ChangeResult>;
    }
  | { ok: false; ask: 'warn' | 'unknown'; offline: string[] }
  | { ok: false; refuse: 'last_copy' | 'below_required' }
  | { ok: false; error: StorageControlError };

export type ChangeCheck =
  | { go: true }
  | { go: false; ask: 'warn' | 'unknown'; offline: string[] }
  | { go: false; refuse: 'last_copy' | 'below_required' };

const RANK: Record<DriveStorageMode, number> = { none: 0, on_demand: 1, full: 2 };

/**
 * Whether taking this place down would leave the folder with fewer device copies than its hub rule needs.
 * Best effort on the map's claims: the hub holding every file counts as one copy, so one device may go while
 * the hub still has its bytes. The hub's and the service's answers stay authoritative: unproven copies
 * (`provenAt`) are decided there, and the map has no such field. An unknown rule never refuses.
 */
function belowRequired(row: StorageRow, placeId: string): boolean {
  const rule = row.hubRule;
  // Files of a Yandex Disk folder are stored there: the rule asks for no device copies of them.
  if (!rule || rule.mode !== 'device_only' || (row.yandex === 'inside' && !row.yandexUnsent)) return false;
  const required = rule.requiredCopies ?? (rule.allowSingleCopy ? 1 : 2);
  const target = row.places[placeId];
  if (!target || !isCountingPlace(placeId, target)) return false;
  const hub = row.places[HUB_PLACE_ID];
  const hubHoldsAll = row.files > 0 && (hub?.haveFiles ?? 0) >= row.files;
  const needed = required - (hubHoldsAll ? 1 : 0);
  let others = 0;
  for (const [id, place] of Object.entries(row.places)) {
    if (id === placeId || id === HUB_PLACE_ID) continue;
    if (isCountingPlace(id, place) && (place.haveFiles ?? 0) >= row.files) others += 1;
  }
  return others < needed;
}

/** What to do before a change: go, ask, or refuse. Upgrades and no-ops always go. */
export function checkChange(row: StorageRow, placeId: string, mode: DriveStorageMode): ChangeCheck {
  const current = row.places[placeId]?.mode ?? 'none';
  if (RANK[mode] >= RANK[current]) return { go: true };
  const decision = releaseDecision(canRelease(row, placeId));
  if (!decision.go && 'refuse' in decision) return { go: false, refuse: 'last_copy' };
  if (belowRequired(row, placeId)) return { go: false, refuse: 'below_required' };
  if (decision.go) return { go: true };
  return { go: false, ask: decision.ask, offline: decision.offline };
}

function asResult(err: unknown): ChangeResult {
  if (err instanceof StorageControlError) {
    if (err.code === 'last_copy') return { ok: false, refuse: 'last_copy' };
    if (err.code === 'unknown_copies') return { ok: false, ask: 'unknown', offline: [] };
    return { ok: false, error: err };
  }
  throw err;
}

export async function changeMode(
  sc: { rows: { readonly value: readonly StorageRow[] }; setMode: UseStorageControlReturn['setMode'] },
  rowId: string,
  placeId: string,
  mode: DriveStorageMode,
  opts: { confirmed: boolean },
): Promise<ChangeResult> {
  const row = sc.rows.value.find((r) => r.id === rowId);
  if (!row) return { ok: false, error: new StorageControlError('unknown_target', 'Unknown storage row') };
  const prevMode: DriveStorageMode = row.places[placeId]?.mode ?? 'none';

  const check = checkChange(row, placeId, mode);
  if (!check.go) {
    if ('refuse' in check) return { ok: false, refuse: check.refuse };
    if (!opts.confirmed) return { ok: false, ask: check.ask, offline: check.offline };
  }
  // `warn` is asked here and sent plain. Any other answered question was `unknown` (ours, or the hook's
  // `unknown_copies` after our check said go) and carries the flag to the hook.
  const sendConfirmed = opts.confirmed && !(!check.go && check.ask === 'warn');

  try {
    const res = await sc.setMode(rowId, placeId, mode, sendConfirmed ? { confirmed: true } : undefined);
    const undo = async (u?: { confirmed: boolean }): Promise<ChangeResult> => {
      try {
        const fresh = sc.rows.value.find((r) => r.id === rowId);
        if (fresh) {
          const back = checkChange(fresh, placeId, prevMode);
          if (!back.go) {
            if ('refuse' in back) return { ok: false, refuse: back.refuse };
            if (!u?.confirmed) return { ok: false, ask: back.ask, offline: back.offline };
            if (back.ask === 'unknown') {
              await sc.setMode(rowId, placeId, prevMode, { confirmed: true });
              return { ok: true };
            }
          }
        }
        await res.undo();
        return { ok: true };
      } catch (err) {
        return asResult(err);
      }
    };
    return { ok: true, undo };
  } catch (err) {
    return asResult(err);
  }
}

/** The sentence for a refusal. */
export function refusalText(refuse: 'last_copy' | 'below_required', t: (key: MessageKey) => string, yandex = false): string {
  if (refuse === 'below_required') return t('qcErrBelowRequired');
  return t(yandex ? 'qcErrLastYandex' : 'qcErrLast');
}
