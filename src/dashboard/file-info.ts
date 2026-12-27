import { dateFormat } from './date-format';
import { formatFileSize, getFileExtension } from '../api/drive';
import type { FileInfo } from '../directives/fileInfo';
import { isMarkdownFile } from './thumb-kinds';

/**
 * What a file card tells on hover (v-file-info), the same for a QCanva
 * folder's file and a Yandex Disk file: the full name, size, type and dates.
 */

type T = (key: any) => string;

export const formatFileDateTime = (value: string | null | undefined, locale: string): string => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return dateFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
};

const typeLabel = (name: string, mime: string | null | undefined, t: T) => {
  if (isMarkdownFile({ name, mime })) return t('driveDocument');
  const ext = getFileExtension(name);
  return [ext === 'FILE' ? '' : ext, mime || ''].filter(Boolean).join(' · ');
};

export function fileInfo(
  file: { name: string; size: number | null | undefined; mime?: string | null; created?: string | null; modified?: string | null; taken?: string | null },
  t: T,
  locale: string,
): FileInfo {
  return {
    title: file.name,
    rows: [
      [t('fileInfoSize'), file.size === null || file.size === undefined ? '' : formatFileSize(file.size)],
      [t('fileInfoType'), typeLabel(file.name, file.mime, t)],
      [t('fileInfoTaken'), file.taken && file.taken !== file.modified ? formatFileDateTime(file.taken, locale) : ''],
      [t('fileInfoCreated'), file.created && file.created !== file.modified ? formatFileDateTime(file.created, locale) : ''],
      [t('fileInfoModified'), formatFileDateTime(file.modified, locale)],
    ],
  };
}

/** A file name split before its extension, for a line break there: `{ base: "Панорама", ext: ".png" }`. */
export function nameParts(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return { base: name, ext: '' };
  return { base: name.slice(0, dot), ext: name.slice(dot) };
}
