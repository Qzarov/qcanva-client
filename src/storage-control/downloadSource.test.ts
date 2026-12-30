// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../composables/useI18n';
import { downloadLine } from './downloadSource';
import type { StoragePlace } from './useStorageControl';

const NOW = Date.parse('2026-12-23T12:00:00Z');
type Dl = { activeFiles: number; fromHub: number; fromPeers: number; sourceNodeId?: string | null };
function device(download?: Dl, over: Partial<StoragePlace> = {}, ageMs = 10_000): StoragePlace {
  return {
    id: 'n1', kind: 'pc', name: 'Ноут', online: true, isThisDevice: false, policyKnown: true, supportsSubscriptions: true,
    materializedBytes: null, progress: null,
    device: { id: 'n1', name: 'Ноут', syncStatusAt: new Date(NOW - ageMs).toISOString(), syncStatus: { state: 'syncing', download } } as never,
    ...over,
  };
}
const others = [{ id: 'd2', name: 'Телефон' }] as StoragePlace[];

describe('downloadLine', () => {
  const i18n = useI18n();
  const line = (p: StoragePlace) => downloadLine(p, [p, ...others], i18n.t, i18n.locale.value, NOW);
  beforeEach(() => i18n.setLocale('ru'));

  it('is nothing without the field, with no active files, offline, or for the hub', () => {
    expect(line(device())).toBeNull();
    expect(line(device({ activeFiles: 0, fromHub: 0, fromPeers: 0 }))).toBeNull();
    expect(line(device({ activeFiles: 1, fromHub: 1, fromPeers: 0 }, { online: false }))).toBeNull();
    expect(line({ ...device(), id: 'hub', kind: 'hub', device: null })).toBeNull();
  });

  it('is nothing once the report is older than 3 minutes or has no time', () => {
    const d = { activeFiles: 1, fromHub: 1, fromPeers: 0 };
    expect(line(device(d, {}, 180_000))).not.toBeNull();
    expect(line(device(d, {}, 181_000))).toBeNull();
    const noTime = device(d);
    noTime.device!.syncStatusAt = null;
    expect(line(noTime)).toBeNull();
  });

  it('from Q Hub', () => {
    expect(line(device({ activeFiles: 3, fromHub: 2, fromPeers: 0 }))).toBe('Скачивается · 3 файла · с Q Hub');
  });

  it('from a known device by name, from an unknown one as another device', () => {
    expect(line(device({ activeFiles: 1, fromHub: 0, fromPeers: 1, sourceNodeId: 'd2' }))).toBe('Скачивается · 1 файл · с устройства Телефон');
    expect(line(device({ activeFiles: 5, fromHub: 0, fromPeers: 5, sourceNodeId: 'gone' }))).toBe('Скачивается · 5 файлов · с другого устройства');
    expect(line(device({ activeFiles: 2, fromHub: 0, fromPeers: 2, sourceNodeId: null }))).toBe('Скачивается · 2 файла · с другого устройства');
  });

  it('names no source when there is none or it is mixed', () => {
    expect(line(device({ activeFiles: 2, fromHub: 0, fromPeers: 0 }))).toBe('Скачивается · 2 файла');
    expect(line(device({ activeFiles: 2, fromHub: 1, fromPeers: 1 }))).toBe('Скачивается · 2 файла');
  });

  it('in English', () => {
    i18n.setLocale('en');
    expect(line(device({ activeFiles: 1, fromHub: 1, fromPeers: 0 }))).toBe('Downloading · 1 file · from Q Hub');
  });
});
