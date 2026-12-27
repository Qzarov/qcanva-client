/** Adding several things to a Space: what went in, what did not, and how to say it. */
import { hubRefusalMessage } from '../api/hub-errors';
import type { MessageKey } from './useI18n';

type Translate = (key: MessageKey) => string;

export interface SpaceAddStep {
  /** How many objects this call adds. */
  count: number;
  run: () => Promise<unknown>;
}

export interface SpaceAddResult {
  added: number;
  failed: number;
  /** The first folder-rule refusal, else the first failure. */
  error: unknown;
}

/** Runs every step: one refusal never stops the others. */
export async function addInSteps(steps: readonly SpaceAddStep[]): Promise<SpaceAddResult> {
  const result: SpaceAddResult = { added: 0, failed: 0, error: null };
  for (const step of steps) {
    try {
      await step.run();
      result.added += step.count;
    } catch (err) {
      result.failed += step.count;
      if (!result.error || (!hubRefusalMessage(result.error) && hubRefusalMessage(err))) result.error = err;
    }
  }
  return result;
}

/** A translated reason: never the hub's own English text. */
export function spaceAddReason(err: unknown, t: Translate): string {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  return hubRefusalMessage(err) ?? t(status === 403 || status === 404 ? 'spaceGoneOrNoAccess' : 'spaceActionFailed');
}

export function spaceAddPartialText(added: number, failed: number, reason: string, t: Translate): string {
  return t('spaceAddPartial').replace('{n}', String(added)).replace('{m}', String(failed)).replace('{reason}', reason);
}

export function spaceCreatedEmptyText(reason: string, t: Translate): string {
  return t('spaceCreatedEmpty').replace('{reason}', reason);
}

/** For «new Space, then add»: the sentence when a folder rule refused the add, else null. */
export function refusedNewSpaceText(err: unknown, t: Translate): string | null {
  const refusal = hubRefusalMessage(err);
  return refusal ? spaceCreatedEmptyText(refusal, t) : null;
}

export interface NewSpace {
  id: string;
  /** Something went in. */
  filled: () => void;
  /** Nothing went in: a refusal keeps the Space for the next submit of the same input. */
  failed: (err: unknown) => void;
}

/**
 * For a name input that stays open after a refusal: the next submit fills the Space just created
 * instead of making another empty one. One per component; `drop` when the input closes, so nothing
 * outlives the input (or the account).
 */
export function emptySpaceKeeper(create: (name: string) => Promise<{ id: string }>) {
  let kept: { name: string; id: string } | null = null;
  /** Grows with each closed input: an answer that comes after it keeps nothing. */
  let closed = 0;
  return {
    drop(): void {
      kept = null;
      closed += 1;
    },
    async open(name: string): Promise<NewSpace> {
      const input = closed;
      const id = kept?.name === name ? kept.id : (await create(name)).id;
      return {
        id,
        filled: () => { kept = null; },
        failed: (err) => {
          const status = (err as { status?: unknown } | null | undefined)?.status;
          if (input !== closed) return;
          if (hubRefusalMessage(err)) kept = { name, id };
          else if (status === 403 || status === 404) kept = null;
        },
      };
    },
  };
}
