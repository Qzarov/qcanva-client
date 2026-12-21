import type { MessageKey } from '../../composables/useI18n';
import type { Place } from '../../storage-control/model';

type Translate = (key: MessageKey) => string;

/** The one short word a cell shows. A place the screen cannot read says "Unknown", never a guess. */
export function placeStateLabel(place: Place | undefined, isHub: boolean, t: Translate): string {
  if (!place) return t('qcModeUnknown');
  if (isHub) {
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
