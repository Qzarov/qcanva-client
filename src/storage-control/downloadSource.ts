import type { MessageKey } from '../composables/useI18n';
import { formatFiles } from '../utils/deviceStatus';
import type { StoragePlace } from './useStorageControl';

/**
 * The service sends `download` with its heartbeat (60 s); one that stops mid-download leaves the last block on
 * the hub. So it is believed only while the device is online and its report is at most this old.
 */
const FRESH_MS = 3 * 60_000;

type Translate = (key: MessageKey) => string;

/** «Скачивается · N файлов · с Q Hub / с устройства …», or null when this place is not downloading. */
export function downloadLine(
  place: StoragePlace,
  places: readonly StoragePlace[],
  t: Translate,
  locale: string,
  now: number = Date.now(),
  /** For a hexagon of the hive: an arrow for the word, a shorter name of the source device. */
  short = false,
): string | null {
  if (place.kind === 'hub' || !place.online) return null;
  const reportedAt = Date.parse(place.device?.syncStatusAt ?? '');
  // NaN (no time) fails the comparison too.
  if (!(now - reportedAt <= FRESH_MS)) return null;
  const d = place.device?.syncStatus?.download;
  if (!d || !(d.activeFiles > 0)) return null;

  let source: string | null = null;
  if (d.fromPeers > 0 && d.sourceNodeId) {
    const from = places.find((p) => p.id === d.sourceNodeId);
    source = from ? t(short ? 'qcDownloadFromDeviceShort' : 'qcDownloadFromDevice').replace('{name}', from.name) : t('qcDownloadFromOther');
  } else if (d.fromHub > 0 && !(d.fromPeers > 0)) {
    source = t('qcDownloadFromHub');
  } else if (d.fromPeers > 0 && !(d.fromHub > 0)) {
    source = t('qcDownloadFromOther');
  }
  // Both the hub and devices with no main one, or nothing chosen yet: no source is named.
  const rest = [formatFiles(d.activeFiles, locale, t), source].filter(Boolean).join(' · ');
  return short ? `↓ ${rest}` : `${t('qcDownloading')} · ${rest}`;
}

/** `downloadLine` of every place that has one, by place id. */
export function downloadLines(places: readonly StoragePlace[], t: Translate, locale: string, short = false): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of places) {
    const line = downloadLine(p, places, t, locale, Date.now(), short);
    if (line) out[p.id] = line;
  }
  return out;
}
