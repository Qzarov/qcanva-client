import { dateFormat } from './date-format';
import type { MessageKey } from '../composables/useI18n';

/** The one quiet line of a tile: facts in order of importance, empty ones left out. */
export const joinFacts = (...facts: Array<string | null | undefined | false>): string => facts.filter(Boolean).join(' · ');

/** A tile's date: day and month, the year only when it is not this one. The exact time is in the hover card. */
export function shortDate(value: string | null | undefined, locale: string, now = new Date()): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return dateFormat(locale === 'ru' ? 'ru' : 'en', { day: 'numeric', month: 'short', year }).format(date);
}

/** «3 объекта»: how much is inside a folder or a Space. */
export function objectsCount(count: number, t: (key: MessageKey) => string, locale: string): string {
  const form = new Intl.PluralRules(locale === 'ru' ? 'ru' : 'en').select(count);
  const key = form === 'one' ? 'tileObjectsOne' : form === 'few' ? 'tileObjectsFew' : 'tileObjectsMany';
  return t(key).replace('{n}', String(count));
}
