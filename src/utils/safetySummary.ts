import { isDeviceOnline, type DriveDevice, type DriveRejectedItem, type DriveSafety } from '../api/drive';
import {
  filesPluralKey,
  formatBytes,
  formatDuration,
  formatFiles,
  formatFilesAndSize,
  formatRelativeTime,
  pendingSplit,
  plainError,
  syncStateKey,
  type Translate,
} from './deviceStatus';
import { heldNames, isForeignHeld, isHeldCode, type HeldFolder } from '../desktop/heldFolders';

/** Pending files that have not moved for this long count as stuck. */
export const STALL_AFTER_MS = 10 * 60 * 1000;
/** An upload that would take longer than this is reported as stuck, too. */
export const SLOW_AFTER_MS = 24 * 3600 * 1000;

export type SafetyLevel = 'ok' | 'attention' | 'loss';

/** One statement of the "Are my files safe?" block. */
export interface SafetyNotice {
  id: 'yandex' | 'nowhere' | 'lost' | 'rejected' | 'stalled' | 'notOnHub' | 'uploading' | 'ok' | 'held' | 'below' | 'choice';
  level: SafetyLevel;
  title: string;
  /** Muted lines under the title, one sentence or one device per line. */
  lines: string[];
  /** One plain instruction, or null. */
  hint: string | null;
  /** Link for the hint (e.g. admin link). */
  hintLink?: { text: string; to: string } | null;
  /** True when nowhere files are permanently lost (no registered offline holders). */
  isLost?: boolean;
}

export interface SafetyContext {
  /** Folders held back on this computer: the hub cannot know what was added to them. */
  held?: readonly HeldFolder[];
  /** Files under «не на Q Hub» with fewer copies than their rule requires; null while not known. */
  belowRequired?: number | null;
  /** What has not reached Yandex under «не на Q Hub»; null or unset: nothing to say. */
  ruledYandex?: { files: number; bytes: number; devices: readonly { nodeId: string; files: number; bytes: number }[] } | null;
  t: Translate;
  locale: string;
  now: number;
  devices: DriveDevice[];
  isAdmin?: boolean;
  /**
   * When the pending count of an online device was first seen unchanged (ms), for agents that do
   * not report `lastProgressAt`. Undefined: not tracked.
   */
  pendingSince?: (deviceId: string) => number | undefined;
}

/**
 * Pending files that can move now. A `waiting` device (everything pending sits on offline
 * devices) has none: that is an explained wait, not a stall. A `logged_out` device cannot move anything.
 */
function pendingOf(device: DriveDevice): { files: number; bytes: number } {
  if (syncStateKey(device) === 'waiting' || syncStateKey(device) === 'logged_out') return { files: 0, bytes: 0 };
  const split = pendingSplit(device);
  return { files: split.movingFiles, bytes: split.movingBytes };
}

function hasPending(device: DriveDevice): boolean {
  const p = pendingOf(device);
  return p.files > 0 || p.bytes > 0;
}

/** Check if a device or holder is online: logged-out devices always count as offline. */
function isHolderOnline(d: { nodeId?: string; lastSeenAt?: string | null }, ctx: SafetyContext): boolean {
  if (d.nodeId) {
    const dev = ctx.devices.find((x) => x.id === d.nodeId);
    if (dev && syncStateKey(dev) === 'logged_out') return false;
  }
  return isDeviceOnline(d.lastSeenAt, ctx.now);
}

/** Moment since which the pending files of a device have not moved (ms), or null when it is moving or unknown. */
export function stalledSince(device: DriveDevice, ctx: Pick<SafetyContext, 'now' | 'pendingSince'>): number | null {
  if (!hasPending(device)) return null;
  const progress = Date.parse(device.syncStatus?.lastProgressAt ?? '');
  let since: number | undefined;
  if (Number.isFinite(progress)) {
    since = progress;
  } else if (!isDeviceOnline(device.lastSeenAt, ctx.now) || syncStateKey(device) === 'logged_out') {
    // Offline or logged out: nothing has changed since its last report.
    const reported = Date.parse(device.syncStatusAt ?? device.lastSeenAt ?? '');
    since = Number.isFinite(reported) ? reported : undefined;
  } else if (!(device.syncStatus?.speedBps && device.syncStatus.speedBps > 0)) {
    since = ctx.pendingSince?.(device.id);
  }
  if (since === undefined || ctx.now - since <= STALL_AFTER_MS) return null;
  return since;
}

/** Remaining time of the upload in ms from the reported speeds, or null without a speed. */
export function etaMs(safety: DriveSafety, devices: DriveDevice[]): number | null {
  let speed = 0;
  let pendingBytes = 0;
  for (const d of devices) {
    if (!hasPending(d)) continue;
    pendingBytes += pendingOf(d).bytes;
    const s = d.syncStatus?.speedBps;
    if (typeof s === 'number' && s > 0) speed += s;
  }
  if (speed <= 0) return null;
  const remaining = safety.uploading.bytes > 0 ? safety.uploading.bytes : pendingBytes;
  return (remaining / speed) * 1000;
}

function etaText(ms: number, ctx: SafetyContext): string {
  if (ms < 60_000) return ctx.t('cupSafetyAboutLess');
  return ctx.t('cupSafetyAbout').replace('{eta}', formatDuration(ms, ctx.locale, ctx.t));
}

function isOne(n: number, locale: string): boolean {
  return filesPluralKey(n, locale) === 'one';
}

function pick(n: number, ctx: SafetyContext, many: Parameters<Translate>[0], one: Parameters<Translate>[0]): string {
  return ctx.t(isOne(n, ctx.locale) ? one : many);
}

function sizeOf(files: number, bytes: number, ctx: SafetyContext): string {
  return formatFilesAndSize(files, bytes, ctx.locale, ctx.t);
}

interface Stall {
  device: DriveDevice;
  /** ms since the files stopped moving; null when it is only the 24 h estimate. */
  waitedMs: number | null;
}

function findStall(safety: DriveSafety, ctx: SafetyContext): Stall | null {
  let worst: { device: DriveDevice; since: number } | null = null;
  for (const d of ctx.devices) {
    const since = stalledSince(d, ctx);
    if (since !== null && (!worst || since < worst.since)) worst = { device: d, since };
  }
  if (worst) return { device: worst.device, waitedMs: ctx.now - worst.since };
  const eta = etaMs(safety, ctx.devices);
  if (eta !== null && eta > SLOW_AFTER_MS) {
    const biggest = ctx.devices
      .filter(hasPending)
      .sort((a, b) => pendingOf(b).bytes - pendingOf(a).bytes)[0];
    if (biggest) return { device: biggest, waitedMs: null };
  }
  return null;
}

function stallHint(device: DriveDevice, ctx: SafetyContext): string {
  const { t } = ctx;
  if (!isHolderOnline({ nodeId: device.id, lastSeenAt: device.lastSeenAt }, ctx)) return t('cupSafetyHintOffline').replace('{device}', device.name);
  if (device.syncStatus?.state === 'error' && device.syncStatus.lastError) {
    return t('cupSafetyHintError')
      .replace('{device}', device.name)
      .replace('{error}', plainError(device.syncStatus.lastError, t).replace(/[.\s]+$/, ''));
  }
  return t('cupSafetyHintTerminal').replace('{device}', device.name);
}

/**
 * Files Yandex holds that Q Hub deliberately does not, which «not on the server» and the kept-off total leave
 * out. The hub's number also counts such files under no rule, and those are in «not on the server» already,
 * so it is capped by what the other totals leave. Without the number nothing is said.
 */
export function keptOnYandex(safety: DriveSafety): { files: number; bytes: number } {
  const part = (all: number, onHub: number, missing: number, off: number, offHubYandex: number | undefined) =>
    Math.min(offHubYandex ?? 0, Math.max(0, all - onHub - missing - off));
  return {
    files: part(safety.files, safety.onHub.files, safety.notOnHub.files, safety.deviceOnlyFiles ?? 0, safety.yandexOffHubFiles),
    bytes: part(safety.bytes, safety.onHub.bytes, safety.notOnHub.bytes, safety.deviceOnlyBytes ?? 0, safety.yandexOffHubBytes),
  };
}

/**
 * The statements of the safety block, most serious first (never empty):
 * files found nowhere, a stuck upload, files only on devices, an upload in progress, all safe.
 */
export function buildSafetyNotices(safety: DriveSafety, ctx: SafetyContext): SafetyNotice[] {
  const { t } = ctx;
  const notices: SafetyNotice[] = [];

  const nowhere = safety.notOnHub.nowhere;
  if (nowhere.files > 0) {
    const hasOfflineHolders = safety.notOnHub.devices.some(
      // An entry listed only for files under «не на Q Hub» holds none of the missing ones.
      (d) => (d.files > 0 || !d.offHubOnlyHereFiles) && !isHolderOnline(d, ctx),
    );
    if (!hasOfflineHolders) {
      notices.push({
        id: 'nowhere',
        level: 'loss',
        title: pick(nowhere.files, ctx, 'cupSafetyLost', 'cupSafetyLostOne').replace(
          '{files}',
          sizeOf(nowhere.files, nowhere.bytes, ctx),
        ),
        lines: [t('cupSafetyLostWhy')],
        hint: null,
        isLost: true,
      });
    } else {
      notices.push({
        id: 'nowhere',
        level: 'loss',
        title: pick(nowhere.files, ctx, 'cupSafetyNowhere', 'cupSafetyNowhereOne').replace(
          '{files}',
          sizeOf(nowhere.files, nowhere.bytes, ctx),
        ),
        lines: [t('cupSafetyNowhereWhy')],
        hint: t('cupSafetyNowhereHint'),
        isLost: false,
      });
    }
  }

  const rejectedDevices = ctx.devices.filter(
    (d) => (d.syncStatus?.rejectedFiles ?? 0) > 0,
  );
  let totalRejectedFiles = 0;
  let totalRejectedBytes = 0;
  if (rejectedDevices.length > 0) {
    const allRejected: DriveRejectedItem[] = [];
    for (const d of rejectedDevices) {
      totalRejectedFiles += d.syncStatus?.rejectedFiles ?? 0;
      totalRejectedBytes += d.syncStatus?.rejectedBytes ?? 0;
      if (Array.isArray(d.syncStatus?.rejected)) {
        allRejected.push(...d.syncStatus.rejected);
      }
    }
    const itemLines = allRejected.slice(0, 3).map((item) => {
      let reason = '';
      if (item.reason === 'too_large') {
        const limit = item.limitBytes ? formatBytes(item.limitBytes) : '';
        reason = limit ? t('cupRejectedTooLarge').replace('{limit}', limit) : t('cupRejectedTooLargeNoLimit');
      } else if (item.reason === 'quota') {
        reason = t('cupRejectedQuota');
      } else if (isHeldCode(item.reason)) {
        reason = t(isForeignHeld(item.reason) ? 'cupRejectedHeld' : 'cupRejectedHeldAny');
      } else {
        reason = t('cupRejectedRefused');
      }
      return `${item.name} (${formatBytes(item.sizeBytes)}) — ${reason}`;
    });
    // Raising a limit helps none of the files of a held folder.
    const allHeld = allRejected.length > 0 && allRejected.every((i) => isHeldCode(i.reason));
    const heldHint = allRejected.every((i) => isForeignHeld(i.reason)) ? 'qcHeldAction' : 'qcHeldActionAny';
    const hintText = allHeld ? t(heldHint) : ctx.isAdmin ? t('cupSafetyAdminHint') : t('cupSafetyNonAdminHint');
    notices.push({
      id: 'rejected',
      level: 'attention',
      title: pick(totalRejectedFiles, ctx, 'cupSafetyRejected', 'cupSafetyRejectedOne').replace(
        '{files}',
        sizeOf(totalRejectedFiles, totalRejectedBytes, ctx),
      ),
      lines: itemLines,
      hint: hintText,
      hintLink: ctx.isAdmin && !allHeld ? { text: hintText, to: '/admin#storage' } : null,
    });
  }

  const stall = findStall(safety, ctx);
  if (stall) {
    const p = pendingOf(stall.device);
    const files = p.files || safety.uploading.files;
    const left = sizeOf(files, p.bytes || safety.uploading.bytes, ctx);
    const line =
      stall.waitedMs !== null
        ? pick(files, ctx, 'cupSafetyStalledLine', 'cupSafetyStalledLineOne')
            .replace('{device}', stall.device.name)
            .replace('{files}', left)
            .replace('{duration}', formatDuration(stall.waitedMs, ctx.locale, t))
        : `${pick(files, ctx, 'cupSafetyLeft', 'cupSafetyLeftOne').replace('{files}', left)} ${t('cupSafetySlow')}`;
    notices.push({
      id: 'stalled',
      level: 'attention',
      title: t('cupSafetyStalled'),
      lines: [line],
      hint: stallHint(stall.device, ctx),
    });
  }

  // Files under «не на Q Hub» will never be uploaded: no sentence may promise it.
  const off = safety.deviceOnlyFiles ? { files: safety.deviceOnlyFiles, bytes: safety.deviceOnlyBytes ?? 0 } : null;
  const offLine = off ? t('cupSafetyOffHub').replace('{files}', sizeOf(off.files, off.bytes, ctx)) : null;

  const held = {
    files: safety.notOnHub.files - nowhere.files,
    bytes: safety.notOnHub.bytes - nowhere.bytes,
  };
  // If all held files are already accounted for by rejected notices, don't show a redundant notOnHub block
  const heldNonRejectedFiles = totalRejectedFiles > 0 ? Math.max(0, held.files - totalRejectedFiles) : held.files;
  if (held.files > 0 && (totalRejectedFiles === 0 || heldNonRejectedFiles > 0)) {
    // Files the hub refused are reported in the "not uploading" notice above;
    // here they must not read as "uploading".
    const rejectedOf = (nodeId: string) => {
      const st = ctx.devices.find((x) => x.id === nodeId)?.syncStatus;
      return { files: st?.rejectedFiles ?? 0, bytes: st?.rejectedBytes ?? 0 };
    };
    const holders = safety.notOnHub.devices
      .map((d) => {
        const r = rejectedOf(d.nodeId);
        return { ...d, files: Math.max(0, d.files - r.files), bytes: Math.max(0, d.bytes - r.bytes) };
      })
      .filter((d) => d.files > 0);
    const lines = holders.map((d) => {
      const online = isHolderOnline(d, ctx);
      const when = formatRelativeTime(d.lastSeenAt, ctx.locale, ctx.now);
      const state = online
        ? t('cupSafetyHolderOnline')
        : when
          ? t('cupSafetyHolderOffline').replace('{when}', when)
          : t('cupSafetyHolderOfflineNever');
      return t('cupSafetyHolderLine')
        .replace('{name}', d.name)
        .replace('{files}', sizeOf(d.files, d.bytes, ctx))
        .replace('{state}', state);
    });
    let hint: string | null = null;
    if (!stall) {
      const offline = holders.filter((d) => !isHolderOnline(d, ctx));
      if (offline.length) {
        hint = t('cupSafetyHintTurnOn').replace('{name}', offline.map((d) => d.name).join(', '));
      } else if (holders.length) {
        // A device with rejectedFiles > 0 must NOT produce «загружает их сейчас»
        const uploadingHolders = holders.filter((h) => {
          const dev = ctx.devices.find((d) => d.id === h.nodeId);
          if (dev && syncStateKey(dev) === 'logged_out') return false;
          return !(dev?.syncStatus?.rejectedFiles && dev.syncStatus.rejectedFiles > 0);
        });
        if (uploadingHolders.length) {
          hint = t('cupSafetyHintUploading').replace('{name}', uploadingHolders.map((d) => d.name).join(', '));
          const eta = etaMs(safety, ctx.devices);
          if (eta !== null) hint += ` ${etaText(eta, ctx)}`;
        }
      }
    }
    notices.push({
      id: 'notOnHub',
      level: 'attention',
      title: pick(heldNonRejectedFiles, ctx, 'cupSafetyNotOnHub', 'cupSafetyNotOnHubOne').replace(
        '{files}',
        sizeOf(heldNonRejectedFiles, Math.max(0, held.bytes - totalRejectedBytes), ctx),
      ),
      lines: offLine ? [...lines, offLine] : lines,
      hint,
    });
  }

  // Under «не на Q Hub», files that have not reached Yandex: Q Hub has no copy, so never «all safe». Without the
  // rule they are in «not on the server» already, and nothing is added.
  const unsent = ctx.ruledYandex;
  // Something is kept off Q Hub (so a rule exists) and something has not reached Yandex: until the map says
  // how much of it is under the rule, never «all safe».
  const notKnown = !unsent && !!safety.deviceOnlyFiles && (safety.yandexUnconfirmedFiles ?? 0) > 0;
  if (notKnown) {
    const off = sizeOf(safety.deviceOnlyFiles!, safety.deviceOnlyBytes ?? 0, ctx);
    notices.push({
      id: 'yandex',
      level: 'attention',
      title: t('cupSafetyYandexUnknown'),
      lines: [t('cupSafetyOffHub').replace('{files}', off)],
      hint: null,
    });
  } else if (unsent && unsent.files > 0) {
    notices.push({
      id: 'yandex',
      level: 'attention',
      title: t('cupSafetyYandex').replace('{files}', sizeOf(unsent.files, unsent.bytes, ctx)),
      lines: [
        ...unsent.devices.flatMap((d) => {
          const name = ctx.devices.find((x) => x.id === d.nodeId)?.name;
          return name ? [`${name}: ${sizeOf(d.files, d.bytes, ctx)}`] : [];
        }),
        t('cupSafetyYandexNoCopy'),
      ],
      hint: null,
    });
  }

  // Folders held back and copies short of a rule: neither leaves room for «all files are safe».
  const heldNow = ctx.held ?? [];
  const oneDevice = safety.notOnHub.devices.filter((d) => (d.offHubOnlyHereFiles ?? 0) > 0);
  const oneDeviceFiles = oneDevice.reduce((n, d) => n + d.offHubOnlyHereFiles!, 0);
  const oneDeviceBytes = oneDevice.reduce((n, d) => n + (d.offHubOnlyHereBytes ?? 0), 0);
  const deviceLines = oneDevice.map((d) => t('cupSafetyOnlyOn')
    .replace('{name}', () => d.name)
    .replace('{files}', sizeOf(d.offHubOnlyHereFiles!, d.offHubOnlyHereBytes ?? 0, ctx)));
  const quiet = notices.length === 0;
  const warnings = notices.length;
  if (heldNow.length) {
    const names = heldNames(heldNow, t, 'nom');
    notices.push({
      id: 'held',
      level: 'attention',
      title: t('cupSafetyHeld'),
      lines: [t('cupSafetyHeldLine').replace('{names}', () => names)],
      hint: null,
    });
  }
  const below = ctx.belowRequired ?? 0;
  if (below > 0) {
    notices.push({
      id: 'below',
      level: 'attention',
      title: pick(below, ctx, 'cupSafetyBelow', 'cupSafetyBelowOne').replace('{files}', formatFiles(below, ctx.locale, t)),
      lines: deviceLines,
      hint: null,
    });
  } else if (ctx.belowRequired === null && oneDeviceFiles > 0) {
    // Whether it is by the person's choice is not known yet: no claim either way.
    notices.push({
      id: 'below',
      level: 'attention',
      title: t('cupSafetyOneDevice').replace('{files}', sizeOf(oneDeviceFiles, oneDeviceBytes, ctx)),
      lines: deviceLines,
      hint: null,
    });
  }
  const onYandex = keptOnYandex(safety);
  const promisesLess = off || onYandex.files > 0 || notices.length > warnings;

  if (quiet && safety.uploading.files > 0) {
    const left = pick(safety.uploading.files, ctx, 'cupSafetyLeft', 'cupSafetyLeftOne').replace(
      '{files}',
      sizeOf(safety.uploading.files, safety.uploading.bytes, ctx),
    );
    const eta = etaMs(safety, ctx.devices);
    const parts = [left, t(promisesLess ? 'cupSafetyUploadingDoneRest' : 'cupSafetyUploadingDone')];
    if (eta !== null) parts.push(etaText(eta, ctx));
    notices.push({
      id: 'uploading',
      level: 'ok',
      title: t('cupSafetyUploading'),
      lines: offLine ? [parts.join(' '), offLine] : [parts.join(' ')],
      hint: null,
    });
  }

  if (notices.length === 0) {
    // «A copy of each is on the server» is said of the others only.
    const files = safety.files - (off?.files ?? 0) - onYandex.files;
    const bytes = safety.bytes - (off?.bytes ?? 0) - onYandex.bytes;
    const all = files > 0
      ? pick(files, ctx, 'cupSafetyOkLine', 'cupSafetyOkLineOne').replace('{files}', sizeOf(files, Math.max(0, bytes), ctx))
      : offLine || onYandex.files ? null : t('cupSafetyOkEmpty');
    const yandexLine = onYandex.files > 0
      ? t('cupSafetyYandexKept').replace('{files}', sizeOf(onYandex.files, onYandex.bytes, ctx))
      : null;
    const lines = [all, offLine, yandexLine].filter((line): line is string => line !== null);
    notices.push(oneDeviceFiles > 0
      // One copy is enough by the person's choice: no alarm, and not «all safe» for these.
      ? {
        id: 'choice',
        level: 'ok',
        title: t('cupSafetyChoice').replace('{files}', sizeOf(oneDeviceFiles, oneDeviceBytes, ctx)),
        lines: [...deviceLines, ...lines],
        hint: null,
      }
      : { id: 'ok', level: 'ok', title: t('cupSafetyOk'), lines, hint: null });
  }

  return notices;
}
