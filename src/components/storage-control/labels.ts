import type { MessageKey } from '../../composables/useI18n';
import type { DropVerdict } from '../../storage-control/dropRules';
import type { Place } from '../../storage-control/model';
import { formatBytes } from '../../utils/deviceStatus';

type Translate = (key: MessageKey) => string;

/** The one short word a cell shows. A place the screen cannot read says "Unknown", never a guess. */
export function placeStateLabel(place: Place | undefined, isHub: boolean, t: Translate): string {
  if (!place) return t('qcModeUnknown');
  if (isHub) {
    if (place.yandex === 'only') return t('qcModeYandex');
    if (place.yandex === 'mixed') return t('qcModeYandexMixed');
    if (place.state === 'stored') return t('qcModeStored');
    if (place.state === 'partial') return t('qcModePartial');
    return t('qcModeNo');
  }
  if (!place.known) return t('qcModeUnknown');
  switch (place.state) {
    case 'stored': return t('qcModeStored');
    case 'partial': return t('qcModePartial');
    case 'loading':
      return place.percent === null ? t('qcModeQueued') : t('qcModeLoading').replace('{n}', String(place.percent));
    case 'queued': return t('qcModeQueued');
    case 'on_demand': return t('qcModeOnDemand');
    case 'hidden': return t('qcModeHidden');
    default: return t('qcModeUnknown');
  }
}

/** The sentence for a drop a place does not take. `rowTitle` names the folder in the no-space case. */
export function dropRejectionText(
  verdict: Extract<DropVerdict, { ok: false }>,
  rowTitle: string,
  t: (key: MessageKey) => string,
): string {
  switch (verdict.why) {
    case 'read_only': return t('qcDropReadOnly');
    case 'not_own': return t('qcOptNotOwn');
    case 'policy_unknown': return t('qcDropPolicy');
    case 'no_albums': return t('qcDropNoAlbums');
    case 'already': return t('qcDropAlready');
    case 'no_space':
      return t('qcDropNoSpace')
        .replace('{row}', rowTitle)
        .replace('{need}', formatBytes(verdict.need ?? 0))
        .replace('{free}', formatBytes(verdict.free ?? 0));
  }
}
