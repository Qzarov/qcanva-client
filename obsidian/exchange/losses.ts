import { readObject, type Fields } from '../codec/json';
import { decode } from '../codec';
import { parseJsonCanvas } from '../../src/canvas/jsonCanvas';

// A projection can be lossless in the forward direction while discarding
// drawings, hidden rows or extension fields that only the destination has.
export function replacementLosses(before: Uint8Array, next: string, path: string): string[] {
  const q = /\.qcanvas$/i.test(path);
  if (q && !decode(before).editable) throw Error('Оригинал Q Space защищён от перезаписи.');
  const { root } = readObject(before);
  if (!q) parseJsonCanvas(root);
  const output = JSON.parse(next) as Fields;
  const rows = (data: Fields, key: string) => (data[key] ?? []) as Fields[];
  const warnings = new Set<string>();
  const warn = (what: string) => warnings.add('Только в резервной копии останутся ' + what + '.');
  if (rows(root, 'drawings').length) warn('рисунки от руки');
  if (Object.keys(root).some((k) => !['nodes', 'edges', 'drawings', 'format'].includes(k)))
    warn('метаданные и дополнительные настройки холста');
  for (const key of ['nodes', 'edges']) {
    const now = new Map(rows(output, key).map((row) => [row.id, row]));
    let missing = 0;
    for (const row of rows(root, key)) {
      const to = now.get(row.id);
      if (row.hidden) warn('скрытые элементы');
      if (!to) missing++;
      if (row.type === 'file' && (!to || to.file !== row.file || to.subpath !== row.subpath))
        warn('ссылки на заменённые файлы и разделы');
      if (row.background && row.background !== to?.background) warn('фоны групп');
      if (['document', 'canvas', 'template'].includes(String(row.type))) warn('встроенные объекты Q Space');
      if (
        Object.keys(row).some(
          (k) =>
            ![
              'id',
              'x',
              'y',
              'type',
              'width',
              'height',
              'text',
              'url',
              'file',
              'label',
              'fromNode',
              'toNode',
              'fromSide',
              'toSide',
              'toEnd',
              'fromEnd',
              'arrowType',
              'color',
              'zIndex',
            ].includes(k) && JSON.stringify(row[k]) !== JSON.stringify(to?.[k]),
        )
      )
        warn('дополнительные свойства элементов');
    }
    if (missing)
      warnings.add(
        'Из заменяемой версии будут удалены ' + (key === 'nodes' ? 'карточки' : 'связи') + ' · ' + missing,
      );
  }
  return [...warnings];
}
