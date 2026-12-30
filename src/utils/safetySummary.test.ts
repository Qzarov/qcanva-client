// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import type { DriveDevice, DriveSafety } from '../api/drive';
import { useI18n } from '../composables/useI18n';
import { buildSafetyNotices, etaMs, stalledSince, type SafetyContext, keptOnYandex } from './safetySummary';

const { t, setLocale } = useI18n();

const NOW = Date.parse('2026-10-20T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MIN = 60_000;
const HOUR = 3600_000;

function safety(patch: Partial<DriveSafety> = {}): DriveSafety {
  return {
    files: 120,
    bytes: 3 * 1024 ** 3,
    onHub: { files: 120, bytes: 3 * 1024 ** 3 },
    notOnHub: { files: 0, bytes: 0, devices: [], nowhere: { files: 0, bytes: 0 } },
    uploading: { files: 0, bytes: 0 },
    ...patch,
  };
}

function device(patch: Partial<DriveDevice> & { id: string; name: string }): DriveDevice {
  return {
    kind: 'pc',
    folderId: null,
    endpointId: null,
    relayUrl: null,
    keeper: false,
    lastSeenAt: ago(5_000),
    createdAt: ago(86400_000),
    ...patch,
  };
}

function ctx(devices: DriveDevice[], locale = 'en', extra: Partial<SafetyContext> = {}): SafetyContext {
  setLocale(locale as 'en' | 'ru');
  return { t, locale, now: NOW, devices, ...extra };
}

const MB = 1024 ** 2;

/** An online PC with files still to send. */
const uploader = (extra: Partial<NonNullable<DriveDevice['syncStatus']>> = {}, patch: Partial<DriveDevice> = {}) =>
  device({
    id: 'd1',
    name: 'Work PC',
    syncStatus: { state: 'syncing', pendingFiles: 3, pendingBytes: 300 * MB, ...extra },
    syncStatusAt: ago(5_000),
    ...patch,
  });

afterEach(() => setLocale('en'));

describe('buildSafetyNotices: everything is safe', () => {
  it('says all files are safe, with the size, in ru plurals', () => {
    const forms = [1, 2, 5, 21].map((n) => {
      const [n0] = buildSafetyNotices(safety({ files: n, bytes: 2048 }), ctx([], 'ru'));
      return n0!.lines[0];
    });
    expect(forms).toEqual([
      '1 файл (2 KB) — копия хранится на сервере Q Space.',
      '2 файла (2 KB) — копия каждого хранится на сервере Q Space.',
      '5 файлов (2 KB) — копия каждого хранится на сервере Q Space.',
      '21 файл (2 KB) — копия хранится на сервере Q Space.',
    ]);
    const [n] = buildSafetyNotices(safety(), ctx([], 'ru'));
    expect(n).toMatchObject({ id: 'ok', level: 'ok', title: 'Все файлы в сохранности', hint: null });
  });

  it('says it in English and handles an empty drive', () => {
    const [n] = buildSafetyNotices(safety(), ctx([]));
    expect(n!.title).toBe('All your files are safe');
    expect(n!.lines).toEqual(['120 files (3 GB) — every one has a copy on the Q Space server.']);
    const [empty] = buildSafetyNotices(safety({ files: 0, bytes: 0, onHub: { files: 0, bytes: 0 } }), ctx([]));
    expect(empty!.lines).toEqual(['There are no files on the drive yet.']);
  });
});

describe('buildSafetyNotices: uploading', () => {
  const uploading = safety({ uploading: { files: 3, bytes: 300 * MB } });

  it('says the files are uploading, without an ETA when no speed is known', () => {
    const [n] = buildSafetyNotices(uploading, ctx([uploader()], 'ru'));
    expect(n).toMatchObject({ id: 'uploading', level: 'ok', title: 'Файлы загружаются на сервер' });
    expect(n!.lines).toEqual([
      'Осталось 3 файла (300 MB). Когда загрузка закончится, у каждого файла будет копия на сервере.',
    ]);
  });

  it('says "Остался" for one file', () => {
    const [n] = buildSafetyNotices(safety({ uploading: { files: 1, bytes: MB } }), ctx([uploader()], 'ru'));
    expect(n!.lines[0]).toMatch(/^Остался 1 файл \(1 MB\)\./);
  });

  it('adds "about N minutes" from the reported speed', () => {
    // 300 MB at 1 MB/s = 300 s = 5 minutes.
    const [n] = buildSafetyNotices(uploading, ctx([uploader({ speedBps: MB, lastProgressAt: ago(5_000) })], 'ru'));
    expect(n!.lines[0]).toBe(
      'Осталось 3 файла (300 MB). Когда загрузка закончится, у каждого файла будет копия на сервере. Примерно 5 минут.',
    );
    const [en] = buildSafetyNotices(uploading, ctx([uploader({ speedBps: MB, lastProgressAt: ago(5_000) })]));
    expect(en!.lines[0]).toMatch(/About 5 minutes\.$/);
  });

  it('says "less than a minute" and counts hours', () => {
    const fast = safety({ uploading: { files: 1, bytes: 10 * MB } });
    const [a] = buildSafetyNotices(fast, ctx([uploader({ speedBps: MB, lastProgressAt: ago(1000) })], 'ru'));
    expect(a!.lines[0]).toMatch(/Меньше минуты\.$/);
    const slow = safety({ uploading: { files: 9, bytes: 7200 * MB } });
    const [b] = buildSafetyNotices(slow, ctx([uploader({ speedBps: MB, lastProgressAt: ago(1000) })], 'ru'));
    expect(b!.lines[0]).toMatch(/Примерно 2 часа\.$/);
  });

  it('adds the speeds of all devices', () => {
    const devs = [
      uploader({ speedBps: MB, lastProgressAt: ago(1000) }),
      uploader({ speedBps: MB, lastProgressAt: ago(1000) }, { id: 'd2', name: 'Laptop' }),
    ];
    expect(etaMs(uploading, devs)).toBe(150_000);
  });
});

describe('buildSafetyNotices: the upload is stuck', () => {
  const stuck = safety({ uploading: { files: 3, bytes: 300 * MB } });

  it('is amber and takes priority over "uploading"; terminal hint for an online device without an error', () => {
    const d = uploader({ lastProgressAt: ago(25 * MIN), speedBps: 0 });
    const notices = buildSafetyNotices(stuck, ctx([d], 'ru'));
    expect(notices.map((n) => n.id)).toEqual(['stalled']);
    expect(notices[0]).toMatchObject({ level: 'attention', title: 'Загрузка не продвигается' });
    expect(notices[0]!.lines).toEqual(['Work PC: 3 файла (300 MB) ждут уже 25 минут. Похоже, что-то мешает.']);
    expect(notices[0]!.hint).toBe('Откройте терминал на Work PC и выполните qspace-agent status — там будет причина.');
  });

  it('hint 1: the device is offline', () => {
    const d = uploader({ lastProgressAt: ago(3 * HOUR) }, { lastSeenAt: ago(3 * HOUR), syncStatusAt: ago(3 * HOUR) });
    const [n] = buildSafetyNotices(stuck, ctx([d], 'ru'));
    expect(n!.lines[0]).toBe('Work PC: 3 файла (300 MB) ждут уже 3 часа. Похоже, что-то мешает.');
    expect(n!.hint).toBe('Work PC не на связи — включите его.');
  });

  it('hint 2: the agent reports an error (plain words when obvious, else its text)', () => {
    const base = { lastProgressAt: ago(20 * MIN), state: 'error' };
    const plain = uploader({ ...base, lastError: 'No space left on device' });
    expect(buildSafetyNotices(stuck, ctx([plain]))[0]!.hint).toBe('Work PC reports an error: The disk is full.');
    const raw = uploader({ ...base, lastError: 'weird failure 42' });
    expect(buildSafetyNotices(stuck, ctx([raw], 'ru'))[0]!.hint).toBe('На Work PC ошибка: weird failure 42.');
  });

  it('hint 3: otherwise ask to run qspace-agent status', () => {
    const d = uploader({ lastProgressAt: ago(20 * MIN), state: 'error', lastError: null });
    expect(buildSafetyNotices(stuck, ctx([d]))[0]!.hint).toBe(
      'Open a terminal on Work PC and run qspace-agent status — it shows the reason.',
    );
  });

  it('uses the singular for one file', () => {
    const d = uploader({ pendingFiles: 1, lastProgressAt: ago(15 * MIN) });
    const [n] = buildSafetyNotices(safety({ uploading: { files: 1, bytes: 300 * MB } }), ctx([d], 'ru'));
    expect(n!.lines[0]).toBe('Work PC: 1 файл (300 MB) ждёт уже 15 минут. Похоже, что-то мешает.');
  });

  it('is not stuck when the last progress is recent', () => {
    const d = uploader({ lastProgressAt: ago(5 * MIN), speedBps: 100_000 });
    expect(buildSafetyNotices(stuck, ctx([d]))[0]!.id).toBe('uploading');
  });

  it('without lastProgressAt: an offline device is stuck since its last report', () => {
    const d = uploader({}, { lastSeenAt: ago(2 * HOUR), syncStatusAt: ago(2 * HOUR) });
    expect(stalledSince(d, { now: NOW })).toBe(NOW - 2 * HOUR);
  });

  it('without lastProgressAt: an online device is stuck when the pending count did not change for 10+ minutes and the speed is 0', () => {
    const d = uploader({ speedBps: 0 });
    const since = (ms: number) => ({ now: NOW, pendingSince: () => NOW - ms });
    expect(stalledSince(d, since(11 * MIN))).toBe(NOW - 11 * MIN);
    expect(stalledSince(d, since(5 * MIN))).toBeNull();
    // Moving at some speed: never stuck, whatever the tracker says.
    expect(stalledSince(uploader({ speedBps: 500 }), since(60 * MIN))).toBeNull();
    // Nothing pending: nothing to be stuck.
    expect(stalledSince(uploader({ pendingFiles: 0, pendingBytes: 0 }), since(60 * MIN))).toBeNull();
  });

  it('is stuck when the estimate is over 24 hours', () => {
    // 300 MB at 3 KB/s is more than a day.
    const d = uploader({ speedBps: 3 * 1024, lastProgressAt: ago(MIN) });
    const [n] = buildSafetyNotices(stuck, ctx([d]));
    expect(n).toMatchObject({ id: 'stalled', level: 'attention', title: 'The upload is not moving' });
    expect(n!.lines[0]).toBe(
      '3 files (300 MB) left. At this speed the upload would take more than a day. Something seems to be in the way.',
    );
    expect(n!.hint).toBe('Open a terminal on Work PC and run qspace-agent status — it shows the reason.');
  });
});

describe('buildSafetyNotices: waiting for offline devices is not a stall', () => {
  const waiting = safety({ uploading: { files: 3, bytes: 300 * MB } });

  it('ignores a waiting device however long it has not moved', () => {
    const d = uploader(
      { state: 'waiting', blockedFiles: 3, blockedBytes: 300 * MB, lastProgressAt: ago(5 * HOUR), speedBps: 0 },
      { lastSeenAt: ago(5_000) },
    );
    expect(stalledSince(d, { now: NOW })).toBeNull();
    const notices = buildSafetyNotices(waiting, ctx([d]));
    expect(notices.map((n) => n.id)).not.toContain('stalled');
    expect(notices[0]!.title).not.toContain('not moving');
  });

  it('ignores a syncing device whose pending files are all blocked, even when it is offline', () => {
    const d = uploader({ blockedFiles: 3, blockedBytes: 300 * MB }, { lastSeenAt: ago(3 * HOUR), syncStatusAt: ago(3 * HOUR) });
    expect(stalledSince(d, { now: NOW })).toBeNull();
    expect(buildSafetyNotices(waiting, ctx([d])).map((n) => n.id)).not.toContain('stalled');
  });

  it('still reports a stall when the files that could move do not move', () => {
    const d = uploader({ blockedFiles: 1, blockedBytes: 100 * MB, lastProgressAt: ago(25 * MIN), speedBps: 0 });
    expect(stalledSince(d, { now: NOW })).toBe(NOW - 25 * MIN);
    const [n] = buildSafetyNotices(waiting, ctx([d]));
    expect(n!.id).toBe('stalled');
    // Only the 2 files (200 MB) that could move are called stuck.
    expect(n!.lines[0]).toContain('2 files (200 MB)');
  });

  it('does not count blocked files in the upload estimate', () => {
    const d = uploader({ state: 'waiting', blockedFiles: 3, blockedBytes: 300 * MB, speedBps: 1024 });
    expect(etaMs(waiting, [d])).toBeNull();
  });
});

describe('buildSafetyNotices: files only on devices', () => {
  const holders = (devices: DriveSafety['notOnHub']['devices']) =>
    safety({
      notOnHub: {
        files: devices.reduce((a, d) => a + d.files, 0),
        bytes: devices.reduce((a, d) => a + d.bytes, 0),
        devices,
        nowhere: { files: 0, bytes: 0 },
      },
    });
  const offlinePc = { nodeId: 'd1', name: 'Work PC', kind: 'pc', lastSeenAt: ago(2 * HOUR), files: 5, bytes: 5 * MB };
  const onlineLaptop = { nodeId: 'd2', name: 'Laptop', kind: 'pc', lastSeenAt: ago(5_000), files: 1, bytes: 2 * MB };

  it('is amber; one line per device; asks to turn on an offline device', () => {
    const [n] = buildSafetyNotices(holders([offlinePc]), ctx([], 'ru'));
    expect(n).toMatchObject({
      id: 'notOnHub',
      level: 'attention',
      title: '5 файлов (5 MB) пока хранятся только на ваших устройствах',
    });
    expect(n!.lines).toEqual(['Work PC: 5 файлов (5 MB) — не на связи, был в сети 2 часа назад']);
    expect(n!.hint).toBe('Включите Work PC и запустите Q Space — файлы загрузятся на сервер сами.');
  });

  it('says an online device is uploading, singular for one file', () => {
    const [n] = buildSafetyNotices(holders([onlineLaptop]), ctx([], 'ru'));
    expect(n!.title).toBe('1 файл (2 MB) пока хранится только на ваших устройствах');
    expect(n!.lines).toEqual(['Laptop: 1 файл (2 MB) — на связи, загружает']);
    expect(n!.hint).toBe('Laptop загружает их сейчас.');
  });

  it('prefers the offline instruction when one device is online and one is not; adds an ETA when uploading', () => {
    const [n] = buildSafetyNotices(holders([offlinePc, onlineLaptop]), ctx([]));
    expect(n!.title).toBe('6 files (7 MB) are so far kept only on your devices');
    expect(n!.lines).toHaveLength(2);
    expect(n!.hint).toBe('Turn on Work PC and start Q Space — the files will upload to the server by themselves.');

    const d = uploader({ speedBps: MB, lastProgressAt: ago(1000), pendingBytes: 120 * MB });
    const [m] = buildSafetyNotices(
      { ...holders([onlineLaptop]), uploading: { files: 1, bytes: 120 * MB } },
      ctx([d]),
    );
    expect(m!.hint).toBe('Laptop is uploading them now. About 2 minutes.');
  });

  it('treats a logged-out device as offline even if lastSeenAt is fresh', () => {
    const loggedOutDev = device({
      id: 'd-lo',
      name: 'LoggedOutPC',
      lastSeenAt: ago(5_000),
      syncStatus: { state: 'logged_out', loggedOutAt: ago(5_000), pendingFiles: 2, pendingBytes: 2 * MB },
    });
    const holder = { nodeId: 'd-lo', name: 'LoggedOutPC', kind: 'pc', lastSeenAt: ago(5_000), files: 2, bytes: 2 * MB };
    const [n] = buildSafetyNotices(holders([holder]), ctx([loggedOutDev], 'ru'));
    expect(n!.lines[0]).toContain('не на связи');
    expect(n!.hint).toBe('Включите LoggedOutPC и запустите Q Space — файлы загрузятся на сервер сами.');
  });
});

describe('buildSafetyNotices: files found nowhere', () => {
  it('is red and comes first, with the explanation and what to do', () => {
    const s = safety({
      notOnHub: {
        files: 7,
        bytes: 7 * MB,
        devices: [{ nodeId: 'd1', name: 'Work PC', kind: 'pc', lastSeenAt: ago(HOUR), files: 5, bytes: 5 * MB }],
        nowhere: { files: 2, bytes: 2 * MB },
      },
    });
    const notices = buildSafetyNotices(s, ctx([], 'ru'));
    expect(notices.map((n) => [n.id, n.level])).toEqual([
      ['nowhere', 'loss'],
      ['notOnHub', 'attention'],
    ]);
    expect(notices[0]!.title).toBe('2 файла (2 MB) не найдены ни на одном устройстве');
    expect(notices[0]!.lines).toEqual([
      'Их нет на сервере, а устройства, где они были, удалены из Q Space.',
    ]);
    expect(notices[0]!.hint).toBe('Если у вас есть эти файлы, положите их снова в папку Q Space.');
    // Only the files that devices still hold are in the amber statement.
    expect(notices[1]!.title).toBe('5 файлов (5 MB) пока хранятся только на ваших устройствах');
  });

  it('uses the singular form', () => {
    const s = safety({
      notOnHub: {
        files: 1,
        bytes: MB,
        devices: [{ nodeId: 'd1', name: 'Work PC', kind: 'pc', lastSeenAt: ago(HOUR), files: 0, bytes: 0 }],
        nowhere: { files: 1, bytes: MB },
      },
    });
    expect(buildSafetyNotices(s, ctx([], 'ru'))[0]!.title).toBe('1 файл (1 MB) не найден ни на одном устройстве');
    expect(buildSafetyNotices(s, ctx([]))[0]!.title).toBe('1 file (1 MB) is not found on any device');
  });

  it('uses the lost files sentence when nowhere > 0 and no offline holders remain', () => {
    const s = safety({
      notOnHub: { files: 1, bytes: MB, devices: [], nowhere: { files: 1, bytes: MB } },
    });
    expect(buildSafetyNotices(s, ctx([], 'ru'))[0]!.title).toBe('1 файл (1 MB) потерян');
    expect(buildSafetyNotices(s, ctx([]))[0]!.title).toBe('1 file (1 MB) is lost');
    expect(buildSafetyNotices(s, ctx([]))[0]!.isLost).toBe(true);

    const sMany = safety({
      notOnHub: { files: 5, bytes: 5 * MB, devices: [], nowhere: { files: 5, bytes: 5 * MB } },
    });
    expect(buildSafetyNotices(sMany, ctx([], 'ru'))[0]!.title).toBe('5 файлов (5 MB) потеряны');
    expect(buildSafetyNotices(sMany, ctx([]))[0]!.title).toBe('5 files (5 MB) are lost');
  });

  it('treats a logged-out holder as an offline holder so nowhere files are not marked lost', () => {
    const loggedOutDev = device({
      id: 'd-lo',
      name: 'LoggedOutPC',
      lastSeenAt: ago(5_000),
      syncStatus: { state: 'logged_out', loggedOutAt: ago(5_000), pendingFiles: 0, pendingBytes: 0 },
    });
    const s = safety({
      notOnHub: {
        files: 1,
        bytes: MB,
        devices: [{ nodeId: 'd-lo', name: 'LoggedOutPC', kind: 'pc', lastSeenAt: ago(5_000), files: 0, bytes: 0 }],
        nowhere: { files: 1, bytes: MB },
      },
    });
    const [n] = buildSafetyNotices(s, ctx([loggedOutDev]));
    expect(n!.isLost).toBe(false);
    expect(n!.title).toBe('1 file (1 MB) is not found on any device');
  });
});

describe('buildSafetyNotices: rejected uploads', () => {
  it('does not call refused files "uploading" in the only-on-devices notice', () => {
    const d = uploader({
      state: 'syncing',
      pendingFiles: 3,
      pendingBytes: 90 * MB,
      rejectedFiles: 1,
      rejectedBytes: 80 * MB,
      rejected: [{ name: 'big80.bin', path: 'big80.bin', sizeBytes: 80 * MB, reason: 'too_large', limitBytes: 50 * MB }],
    });
    const s = safety({
      notOnHub: { files: 3, bytes: 90 * MB, devices: [{ nodeId: 'd1', name: 'Work PC', kind: 'pc', lastSeenAt: ago(5_000), files: 3, bytes: 90 * MB }], nowhere: { files: 0, bytes: 0 } },
      uploading: { files: 3, bytes: 90 * MB },
    });
    const notices = buildSafetyNotices(s, ctx([d], 'en'));
    const held = notices.find((n) => n.id === 'notOnHub');
    expect(held).toBeDefined();
    expect(held!.title).toContain('2 files (10 MB)');
    expect(held!.lines.join(' ')).toContain('Work PC: 2 files (10 MB)');
  });

  it('drops a device from the only-on-devices notice when all its files are refused', () => {
    const d = uploader({ state: 'error', pendingFiles: 1, pendingBytes: 80 * MB, rejectedFiles: 1, rejectedBytes: 80 * MB,
      rejected: [{ name: 'big80.bin', path: 'big80.bin', sizeBytes: 80 * MB, reason: 'too_large', limitBytes: 50 * MB }] });
    const s = safety({
      notOnHub: { files: 1, bytes: 80 * MB, devices: [{ nodeId: 'd1', name: 'Work PC', kind: 'pc', lastSeenAt: ago(5_000), files: 1, bytes: 80 * MB }], nowhere: { files: 0, bytes: 0 } },
    });
    const notices = buildSafetyNotices(s, ctx([d], 'en'));
    expect(notices.some((n) => n.id === 'notOnHub')).toBe(false);
    expect(notices.some((n) => n.id === 'rejected')).toBe(true);
  });

  it('shows amber rejected notice with item reasons and admin link', () => {
    const d = uploader({
      state: 'syncing',
      pendingFiles: 2,
      pendingBytes: 30 * MB,
      rejectedFiles: 2,
      rejectedBytes: 30 * MB,
      rejected: [
        { name: 'big.iso', path: 'big.iso', sizeBytes: 20 * MB, reason: 'too_large', limitBytes: 10 * MB },
        { name: 'full.zip', path: 'full.zip', sizeBytes: 10 * MB, reason: 'quota', limitBytes: null },
      ],
    });
    const s = safety({ uploading: { files: 2, bytes: 30 * MB } });
    const notices = buildSafetyNotices(s, { ...ctx([d], 'ru'), isAdmin: true });

    const rejected = notices.find((n) => n.id === 'rejected');
    expect(rejected).toBeDefined();
    expect(rejected!.level).toBe('attention');
    expect(rejected!.title).toBe('2 файла (30 MB) не загружаются на сервер');
    expect(rejected!.lines).toEqual([
      'big.iso (20 MB) — больше лимита сервера 10 MB',
      'full.zip (10 MB) — нет места в вашем хранилище',
    ]);
    expect(rejected!.hint).toBe('Поднимите лимит в админке');
    expect(rejected!.hintLink).toEqual({ to: '/admin#storage', text: 'Поднимите лимит в админке' });

    // Must NOT produce "загружает их сейчас"
    expect(notices.some((n) => n.id === 'uploading')).toBe(false);
  });

  it('shows non-admin hint when user is not admin and handles refused reason', () => {
    const d = uploader({
      state: 'syncing',
      pendingFiles: 1,
      pendingBytes: 5 * MB,
      rejectedFiles: 1,
      rejectedBytes: 5 * MB,
      rejected: [
        { name: 'secret.dat', path: 'secret.dat', sizeBytes: 5 * MB, reason: 'refused', limitBytes: null },
      ],
    });
    const s = safety({ uploading: { files: 1, bytes: 5 * MB } });
    const notices = buildSafetyNotices(s, { ...ctx([d], 'ru'), isAdmin: false });

    const rejected = notices.find((n) => n.id === 'rejected');
    expect(rejected).toBeDefined();
    expect(rejected!.hint).toBe('Попросите администратора поднять лимит');
    expect(rejected!.hintLink).toBeNull();
    expect(rejected!.lines[0]).toBe('secret.dat (5 MB) — сервер отказал');
  });
});

describe('files the person chose not to keep on Q Hub', () => {
  const offHub = { deviceOnlyFiles: 2, deviceOnlyBytes: 2 * MB };
  const all = (n: ReturnType<typeof buildSafetyNotices>) => n.flatMap((x) => [x.title, ...x.lines, x.hint ?? '']).join(' | ');

  it('are not promised an upload, and are said separately', () => {
    const n = buildSafetyNotices(safety(offHub), ctx([], 'ru'));
    expect(n).toHaveLength(1);
    expect(n[0]!.lines).toEqual([
      expect.stringContaining('118'),
      expect.stringMatching(/^Не загружаются на сервер по выбору «не на Q Hub»: 2 файла \(2.* MB\)$/),
    ]);
  });

  it('«everything will have a copy» is not said about them', () => {
    const n = buildSafetyNotices(safety({ ...offHub, uploading: { files: 1, bytes: MB } }), ctx([], 'ru'));
    expect(all(n)).toContain('Не загружаются на сервер по выбору «не на Q Hub»: 2 файла');
    expect(all(n)).not.toContain('у каждого файла будет копия на сервере.');
  });

  it('without the number nothing changes', () => {
    expect(all(buildSafetyNotices(safety(), ctx([], 'ru')))).not.toContain('не на Q Hub');
  });
});

describe('buildSafetyNotices: a device listed only for files under «не на Q Hub»', () => {
  const offOnly = { nodeId: 'd2', name: 'Offline laptop', kind: 'pc', lastSeenAt: ago(3 * HOUR), files: 0, bytes: 0, offHubOnlyHereFiles: 4, offHubOnlyHereBytes: 4 * MB };
  const holder = { nodeId: 'd1', name: 'Work PC', kind: 'pc', lastSeenAt: ago(5_000), files: 2, bytes: 2 * MB, offHubOnlyHereFiles: 7, offHubOnlyHereBytes: 7 * MB };

  it('is not named in the lines or the hint, and their files are not promised an upload', () => {
    const s = safety({ notOnHub: { files: 2, bytes: 2 * MB, devices: [offOnly, holder], nowhere: { files: 0, bytes: 0 } } });
    const [n] = buildSafetyNotices(s, ctx([device({ id: 'd1', name: 'Work PC' })], 'ru'));
    expect(n!.lines).toHaveLength(1);
    expect(n!.lines[0]).toContain('Work PC: 2 файла (2 MB)');
    expect(JSON.stringify(n)).not.toContain('Offline laptop');
  });

  it('does not make lost files look recoverable by being offline', () => {
    const s = safety({ notOnHub: { files: 1, bytes: MB, devices: [offOnly], nowhere: { files: 1, bytes: MB } } });
    expect(buildSafetyNotices(s, ctx([], 'ru'))[0]).toMatchObject({ id: 'nowhere', isLost: true });
  });
});

describe('buildSafetyNotices: refused because the folder is held', () => {
  const refused = (...reasons: string[]) => device({
    id: 'd1', name: 'Work PC',
    syncStatus: {
      rejectedFiles: reasons.length, rejectedBytes: reasons.length * MB,
      rejected: reasons.map((reason, i) => ({ name: `f${i}`, path: `f${i}`, sizeBytes: MB, reason })),
    } as never,
  });
  const notice = (d: DriveDevice) => buildSafetyNotices(safety(), ctx([d], 'ru', { isAdmin: true }))[0]!;

  it.each(['rule_foreign_folder', 'hub_rule_active', 'folder_shared', 'hub_rule_device_only'])('names the reason (%s), with no advice to raise a limit', (code) => {
    const n = notice(refused(code));
    const foreign = code === 'rule_foreign_folder';
    expect(n.lines[0]).toContain(foreign ? '— под «не на Q Hub», перенесено в общую папку' : '— перенос не принят: «не на Q Hub» и общий доступ несовместимы');
    expect(n.hint).toBe(foreign ? 'Верните папку на прежнее место или снимите «не на Q Hub».' : 'Верните на прежнее место или снимите «не на Q Hub».');
    expect(n.hintLink ?? null).toBeNull();
  });

  it('keeps the limit advice when another file needs it', () => {
    expect(notice(refused('folder_shared', 'quota')).hint).toBe('Поднимите лимит в админке');
  });
});

describe('buildSafetyNotices: a held folder on this computer', () => {
  const held = [{ name: 'Счета', path: 'a/Счета', owner: 'own' as const }, { name: 'Фото', path: 'Фото', owner: 'other' as const }];

  it('never says all files are safe', () => {
    const [n, ...rest] = buildSafetyNotices(safety(), ctx([], 'ru', { held }));
    expect(rest).toEqual([]);
    expect(n).toMatchObject({ id: 'held', level: 'attention', title: 'Часть файлов может быть только на этом компьютере' });
    expect(n!.lines).toEqual(['Не отправляются на сервер: «Счета», «Фото».']);
  });

  it('keeps the upload in progress, without promising a copy of every file', () => {
    const notices = buildSafetyNotices(safety({ uploading: { files: 1, bytes: MB } }), ctx([], 'ru', { held }));
    expect(notices.map((n) => n.id)).toEqual(['held', 'uploading']);
    expect(notices[1]!.lines[0]).toContain('на сервере будут копии остальных файлов');
  });

  it('is word for word as before without held folders', () => {
    expect(buildSafetyNotices(safety(), ctx([], 'ru', { held: [] }))[0]!.title).toBe('Все файлы в сохранности');
  });
});

describe('buildSafetyNotices: one copy of files under «не на Q Hub»', () => {
  const laptop = { nodeId: 'd1', name: 'Laptop', kind: 'pc', lastSeenAt: ago(HOUR), files: 0, bytes: 0, offHubOnlyHereFiles: 3, offHubOnlyHereBytes: 3 * MB };
  const kept = safety({ files: 120, deviceOnlyFiles: 3, deviceOnlyBytes: 3 * MB, notOnHub: { files: 0, bytes: 0, devices: [laptop], nowhere: { files: 0, bytes: 0 } } });

  it('is attention, with the device named, when the rule requires more', () => {
    const notices = buildSafetyNotices(kept, ctx([], 'ru', { belowRequired: 3 }));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ id: 'below', level: 'attention', title: '3 файла под «не на Q Hub» хранятся в меньшем числе копий, чем требует правило' });
    expect(notices[0]!.lines[0]).toBe('Только на «Laptop»: 3 файла (3 MB)');
    expect(buildSafetyNotices(kept, ctx([], 'ru', { belowRequired: 1 }))[0]!.title).toBe('1 файл под «не на Q Hub» хранится в меньшем числе копий, чем требует правило');
    expect(buildSafetyNotices(kept, ctx([], 'en', { belowRequired: 3 }))[0]!.title).toBe('Under “not on Q Hub”, with fewer copies than the rule requires: 3 files');
  });

  it('is attention without a device when none is known', () => {
    const [n] = buildSafetyNotices(safety(), ctx([], 'ru', { belowRequired: 2 }));
    expect(n).toMatchObject({ id: 'below', level: 'attention' });
    expect(n!.lines).toEqual([]);
  });

  it('is calm, not «all safe», when one copy is the person’s choice', () => {
    const [n] = buildSafetyNotices(kept, ctx([], 'ru', { belowRequired: 0 }));
    expect(n).toMatchObject({ id: 'choice', level: 'ok', title: '3 файла (3 MB) есть только на одном устройстве — так вы выбрали' });
    expect(n!.lines[0]).toBe('Только на «Laptop»: 3 файла (3 MB)');
    expect(JSON.stringify(n)).not.toContain('Все файлы в сохранности');
    expect(buildSafetyNotices(kept, ctx([], 'en', { belowRequired: 0 }))[0]!.title).toBe('On one device only, by your choice: 3 files (3 MB)');
  });

  it('does not claim a choice while the rules’ counts are not known', () => {
    const [n] = buildSafetyNotices(kept, ctx([], 'ru', { belowRequired: null }));
    expect(n).toMatchObject({ level: 'attention', title: '3 файла (3 MB) есть только на одном устройстве' });
  });

  it('stays «all safe» when every kept-off file has its copies', () => {
    const fine = safety({ deviceOnlyFiles: 3, deviceOnlyBytes: 3 * MB });
    expect(buildSafetyNotices(fine, ctx([], 'ru', { belowRequired: 0 }))[0]!.title).toBe('Все файлы в сохранности');
  });
});

describe('files of Yandex Disk folders', () => {
  const nums = (yandexConfirmedFiles: number, yandexUnconfirmedFiles: number) => ({
    yandexConfirmedFiles, yandexConfirmedBytes: yandexConfirmedFiles * MB,
    yandexUnconfirmedFiles, yandexUnconfirmedBytes: yandexUnconfirmedFiles * MB,
  });

  it('are not said to have a copy on the server when they are kept on Yandex only', () => {
    const list = buildSafetyNotices(safety({ files: 10, bytes: 10 * MB, onHub: { files: 7, bytes: 7 * MB }, ...nums(3, 0), yandexOffHubFiles: 3, yandexOffHubBytes: 3 * MB, yandexDevices: [] }), ctx([], 'ru'));
    expect(list).toHaveLength(1);
    expect(list[0]!.lines).toEqual([
      '7 файлов (7 MB) — копия каждого хранится на сервере Q Space.',
      'На Яндекс Диске, без копии на Q Hub: 3 файла (3 MB)',
    ]);
  });

  it('are counted as kept on Yandex only by the hub\'s own number, and never more than the totals leave', () => {
    const base = { files: 10, bytes: 10 * MB, onHub: { files: 7, bytes: 7 * MB }, ...nums(3, 0) };
    expect(keptOnYandex(safety(base))).toEqual({ files: 0, bytes: 0 });
    // Without a rule the same files are «not on the server» already.
    const unruled = { ...base, notOnHub: { files: 3, bytes: 3 * MB, devices: [], nowhere: { files: 0, bytes: 0 } }, yandexOffHubFiles: 3, yandexOffHubBytes: 3 * MB };
    expect(keptOnYandex(safety(unruled))).toEqual({ files: 0, bytes: 0 });
  });

  it('that have not reached it under the rule are said so, per device, and never «all safe»', () => {
    const list = buildSafetyNotices(safety(), ctx([device({ id: 'd1', name: 'Work PC' })], 'ru', {
      ruledYandex: { files: 2, bytes: 2 * MB, devices: [{ nodeId: 'd1', files: 2, bytes: 2 * MB }] },
    }));
    expect(list.map((n) => n.id)).toEqual(['yandex']);
    expect(list[0]).toMatchObject({ level: 'attention', title: 'Ещё не дошли до Яндекс Диска: 2 файла (2 MB)' });
    expect(list[0]!.lines).toEqual(['Work PC: 2 файла (2 MB)', 'Копии на Q Hub у этих файлов нет.']);
  });

  it('are never «all safe» under a rule while the map has not said how many are under it', () => {
    const open = safety({ deviceOnlyFiles: 2, deviceOnlyBytes: 2 * MB, ...nums(0, 2), yandexDevices: [] });
    for (const ruledYandex of [undefined, null]) {
      const list = buildSafetyNotices(open, ctx([], 'ru', { ruledYandex }));
      expect(list.map((n) => n.id)).toEqual(['yandex']);
      expect(list[0]).toMatchObject({ level: 'attention', title: 'Пока не известно, все ли файлы из папок Яндекс Диска дошли до него' });
      expect(list[0]!.lines.join(' ')).toContain('не на Q Hub');
    }
    const none = { files: 0, bytes: 0, devices: [] };
    expect(buildSafetyNotices(open, ctx([], 'ru', { ruledYandex: none })).map((n) => n.id)).toEqual(['ok']);
  });

  it('add nothing without the rule, whatever the summary counts', () => {
    expect(buildSafetyNotices(safety({ ...nums(0, 2), yandexDevices: [] }), ctx([], 'ru')).map((n) => n.id)).toEqual(['ok']);
  });

  it('change nothing for a hub without the numbers', () => {
    expect(buildSafetyNotices(safety(), ctx([])).map((n) => n.id)).toEqual(['ok']);
  });
});
