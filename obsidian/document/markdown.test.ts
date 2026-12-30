import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { defaultMarkdownParser } from '@tiptap/pm/markdown';
import { documentExtensions, openMarkdown } from './markdown';
import { markdownChange } from './change';

const schema = getSchema(documentExtensions());
const note = '## Маршрут\n\n- **День 1.** Едем на перевал.\n- **День 2.** Встречаемся утром.\n\n## Вещи\n\n- [x] Палатка\n- [ ] Фонарик';
describe('local Markdown projection', () => {
  it('keeps a leading thematic break distinct from YAML when reopened', () => {
    const model = openMarkdown('Текст', schema);
    const rule = schema.node('horizontalRule');
    const body = schema.node('doc', null, [rule, model.doc.firstChild!, rule]);
    const saved = model.print(body);
    expect(saved).toBe('***\n\nТекст\n\n---');
    const reopened = openMarkdown(saved, schema);
    expect(reopened.editable).toBe(true);
    expect(reopened.doc.eq(body)).toBe(true);
  });

  it('reopens strike formatting without changing the global CommonMark parser', () => {
    const model = openMarkdown('hi', schema);
    const marked = schema.node('doc', null, [
      schema.node('paragraph', null, [schema.text('hi', [schema.mark('strike')])]),
    ]);
    const text = model.print(marked);
    expect(text).toBe('~~hi~~');
    const restored = openMarkdown(text, schema);
    expect(restored.editable).toBe(true);
    expect(restored.doc.eq(marked)).toBe(true);
    expect(defaultMarkdownParser.parse(text).textContent).toBe(text);
  });

  it('preserves empty paragraphs and terminal hard breaks on reopen, even around other blocks', () => {
    const model = openMarkdown('A\n\nB\n', schema);
    const blank = schema.node('paragraph');
    const endBreak = schema.node('paragraph', null, [schema.text('B'), schema.node('hardBreak')]);
    const blankBreak = schema.node('paragraph', null, [schema.node('hardBreak')]);
    const doc = schema.node('doc', null, [blank, model.doc.firstChild!, blank, blank, endBreak, blankBreak, blank]);
    const text = model.print(doc);
    const restored = openMarkdown(text, schema);
    expect(restored.editable).toBe(true);
    expect(restored.doc.toJSON()).toEqual(doc.toJSON());
    expect(restored.print(restored.doc)).toBe(text);
  });

  it('does not reinterpret literal break syntax or accept HTML with attributes', () => {
    const literal = schema.node('doc', null, [
      schema.node('paragraph', null, [schema.text('A<br>')]),
      schema.node('paragraph', null, [schema.text('<br />')]),
    ]);
    const saved = openMarkdown('A', schema).print(literal);
    const restored = openMarkdown(saved, schema);
    expect(restored.editable).toBe(true);
    expect(restored.doc.eq(literal)).toBe(true);
    expect(openMarkdown('X<br class="other">', schema).editable).toBe(false);
    expect(openMarkdown('X<br /><b>Y</b>', schema).editable).toBe(false);
  });

  for (const body of [
    note, '# Поход\n\nИдём *пешком* на **Алтай**.\n', 'Привет, мир!', '', '[[Походы/Трек|план]]',
    '3. Первый\n4. Второй', 'Обычная [ссылка](https://example.org)', '> Можно взять ⛺',
    '```ts\nconst i = 1;\n```\n',
  ]) it('reopens an exact copy of ' + JSON.stringify(body).slice(0, 35), () => {
    const model = openMarkdown(body, schema);
    expect(model.editable).toBe(true);
    expect(model.print(model.doc)).toBe(body);
  });

  it('edits only the body and retains byte-exact YAML, BOM and trailing newlines', () => {
    const before = '\uFEFF---\ntitle: "Один"\ntags: [a, b]\n---\n\n';
    const model = openMarkdown(before + 'Старый текст\n\n', schema);
    expect(model.editable).toBe(true);
    expect(model.doc.textContent).toBe('Старый текст');
    expect(model.print(openMarkdown('Новый текст', schema).doc)).toBe(before + 'Новый текст\n\n');
  });

  it('starts new content after the closing YAML delimiter', () => {
    const header = '---\ntitle: Test\n---';
    const model = openMarkdown(header, schema);
    expect(model.print(openMarkdown('Test', schema).doc)).toBe(header + '\nTest');
  });

  it('maps real task list state and formatting', () => {
    const model = openMarkdown(note, schema);
    const list = model.doc.lastChild!;
    expect(list.type.name).toBe('taskList');
    expect(list.child(0).attrs.checked).toBe(true);
    expect(list.child(1).attrs.checked).toBe(false);
    expect(model.doc.child(1).firstChild!.firstChild!.firstChild!.marks[0].type.name).toBe('bold');
  });

  for (const input of [
    '---\nqspace_id: value\n---\n\nПлан', 'Текст\n\n<!--qspace-meta: {}-->',
    '---\ntitle: unfinished', '![x](https://example.org/x.png)', 'Текст  \nВторая строка',
    'Текст\nследующая строка', '##    С пробелами', 'Таблица\n\n| a | b |\n| - | - |',
    'a\r\nb', '* Под другим маркером', 'Сноска [^1]\n\n[^1]: Важно', '<img src="file:///tmp/example">',
  ]) it('declines lossy or bound writes for ' + input.slice(0, 35), () => {
    const model = openMarkdown(input, schema);
    expect(model.editable).toBe(false);
    expect(() => model.print(model.doc)).toThrow();
  });
});

describe('host changes use the current editor value as the base', () => {
  it('rejects stale, over-limit and failed post-edit messages', () => {
    expect(() => markdownChange('new', 'old', 'mixed')).toThrow();
    expect(() => markdownChange('', '', null)).toThrow();
    expect(() => markdownChange('', '', 'a'.repeat(1024 * 1024 + 1))).toThrow();
    expect(markdownChange('text', 'text', 'text')).toBeNull();
  });

  for (const [a, b] of [['Заголовок\n😀 конец', 'Заголовок\n😁 конец'], ['α', 'αβ'], ['αβ', 'β'], ['', 'note']]) {
    it('patches exactly ' + a, () => {
      const { from, to, text } = markdownChange(a, a, b)!;
      expect(a.slice(0, from) + text + a.slice(to)).toBe(b);
      expect(text).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
    });
  }
});
