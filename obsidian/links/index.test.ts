import { describe, expect, it } from 'vitest';
import { createVaultDrop, findVaultLinks, parseVaultLink, resolveVaultLink } from './index';

const source = 'Local/Boards/Board.qcanvas';
const files = (...paths: string[]) => paths.map(path => ({ path }));

describe('Vault links in canvas text', () => {
  it('keeps spelling, separates the alias and passes the heading with its #', () => {
    expect(parseVaultLink('[[Заметка#Раздел|Подпись]]')).toEqual({
      raw: '[[Заметка#Раздел|Подпись]]', syntax: 'wiki', embed: false, label: 'Подпись',
      href: 'Заметка#Раздел', target: 'Заметка', subpath: '#Раздел',
    });
  });

  it('extracts only links, in order, including image embeds and escaped Markdown paths', () => {
    const links = findVaultLinks('До ![[img.png]] → [читать](../Запись%201.md#Мой%20раздел) ![снимок](<фото (2).png>)');
    expect(links).toMatchObject([
      { syntax: 'wiki', embed: true, target: 'img.png', label: 'img.png' },
      { syntax: 'markdown', embed: false, label: 'читать', href: '../Запись%201.md#Мой%20раздел',
        target: '../Запись 1.md', subpath: '#Мой раздел' },
      { syntax: 'markdown', embed: true, label: 'снимок', target: 'фото (2).png' },
    ]);
    expect(findVaultLinks('текст, [[не закрыто и ![фото](без конца')).toEqual([]);
  });

  it('does not forward an external, unsafe or malformed href to the renderer', () => {
    expect(findVaultLinks('[веб](https://example.org/x) [[file:///etc/passwd]] [[ok]]')).toMatchObject([{ target: 'ok' }]);
    expect(parseVaultLink('[[|подпись]]')).toBeNull();
    expect(parseVaultLink('[[note')).toBeNull();
  });
});

describe('Vault paths', () => {
  it('finds a unique short wikilink and preserves the block subpath', () => {
    expect(resolveVaultLink('[[Идея#^block|читать]]', source, files('Notes/Идея.md'))).toEqual({
      status: 'resolved', path: 'Notes/Идея.md', subpath: '#^block',
    });
    expect(resolveVaultLink('![[Карта.qcanvas]]', 'Local/Note.md', files('Local/Карта.qcanvas')))
      .toMatchObject({ status: 'resolved', path: 'Local/Карта.qcanvas' });
  });

  it('reports duplicates even when one is next to the board, never matches a suffix of a qualified path', () => {
    const vault = files('Local/Boards/Plan.md', 'Other/Plan.md', 'Other/sub/Plan.md');
    expect(resolveVaultLink('[[Plan]]', source, vault)).toEqual({
      status: 'ambiguous', candidates: ['Local/Boards/Plan.md', 'Other/Plan.md', 'Other/sub/Plan.md'],
    });
    expect(resolveVaultLink('[[sub/Plan]]', source, vault)).toEqual({ status: 'missing', candidates: [] });
    expect(resolveVaultLink('[[Other/Plan]]', source, vault)).toMatchObject({ status: 'resolved', path: 'Other/Plan.md' });
  });

  it('resolves plain image src and Markdown only against the containing file', () => {
    const vault = files('Other/img.png', 'Local/attachments/фото 1.jpg', 'Local/Notes/Plan.md');
    expect(resolveVaultLink('img.png', source, vault)).toEqual({ status: 'missing', candidates: [] });
    expect(resolveVaultLink('../attachments/фото 1.jpg', source, vault))
      .toMatchObject({ status: 'resolved', path: 'Local/attachments/фото 1.jpg' });
    expect(resolveVaultLink('[План](../Notes/Plan.md#Подробно)', source, vault))
      .toEqual({ status: 'resolved', path: 'Local/Notes/Plan.md', subpath: '#Подробно' });
    expect(resolveVaultLink('![alt](attachments/фото%201.jpg)', 'Local/Note.md', vault))
      .toMatchObject({ status: 'resolved', path: 'Local/attachments/фото 1.jpg' });
  });

  it.each([
    'https://example.org/x.png', '//example.org/x.png', '/etc/x.png', 'file:///x.png', 'C:/foo.png',
    'C:\\x.png', '\\\\host\\x.png', 'data:image/png,x', '[x](javascript:alert(1))', 'obsidian://open',
    '../../../secret.md', '../.obsidian/x.md', '.trash/img.png', 'trash/.git/config.md', '~/.private.md',
    '%2fetc/x.png', '%2e%2e/x.png', '%252e%252e/x.png', 'a%5cb.png', 'a%00b.png', 'a%ZZb.png',
    'image.svg', 'image.html', 'image.png?token=value', 'api/canvas/files/images/img.png',
  ])('blocks %s', (href) => {
    expect(resolveVaultLink(href, source, files('Local/Boards/' + href))).toEqual({ status: 'blocked', candidates: [] });
  });

  it('blocks a sync boundary in both directions including temporary exits and hidden candidates', () => {
    const vault = files('Local/Plan.md', 'qspace/Plan.md', 'qspace/img.png', '.obsidian/img.png');
    expect(resolveVaultLink('[[qspace/Plan]]', source, vault).status).toBe('blocked');
    expect(resolveVaultLink('../Local/Plan.md', 'qspace/B.qcanvas', vault).status).toBe('blocked');
    expect(resolveVaultLink('../qspace/img.png', 'qspace/B.qcanvas', vault).status).toBe('blocked');
    expect(resolveVaultLink('![[img.png]]', source, vault)).toEqual({ status: 'blocked', candidates: [] });
    expect(resolveVaultLink('[[Plan]]', source, vault)).toEqual({ status: 'blocked', candidates: [] });
    expect(resolveVaultLink('![[img.png]]', 'qspace/B.qcanvas', vault))
      .toMatchObject({ status: 'resolved', path: 'qspace/img.png' });
  });

  it('fails closed for a moved copy even if the new path has an exact namesake', () => {
    const vault = files('Local/Boards/attachments/a.jpg', 'Local/Plan.md');
    for (const raw of ['attachments/a.jpg', '[[Plan]]']) {
      expect(resolveVaultLink(raw, source, vault, { movedCopy: true })).toEqual({ status: 'blocked', candidates: [] });
    }
  });

  it('checks the actual source and supports a configured nested sync root', () => {
    const vault = files('Local/Boards/Plan.md');
    expect(resolveVaultLink('[[Plan]]', '../Board.qcanvas', vault).status).toBe('blocked');
    expect(resolveVaultLink('[[Plan]]', 'Local/Sync/Board.qcanvas', vault, { syncRoot: 'Local/Sync/' }).status)
      .toBe('blocked');
    expect(resolveVaultLink('[[Plan]]', 'qspace-old/Board.qcanvas', vault).status).toBe('resolved');
  });
});

describe('Items dropped from the vault', () => {
  it('creates an unambiguous wikilink and a portable relative raster src, both usable after reopening', () => {
    const note = 'Notes/План.md';
    const image = 'Local/attachments/фото 1.png';
    const vault = files(note, 'Other/План.md', image);
    const textDrop = createVaultDrop(source, note);
    const imageDrop = createVaultDrop(source, image);
    expect(textDrop?.type).toBe('text');
    expect(imageDrop).toEqual({ type: 'image', src: '../attachments/фото 1.png' });
    if (textDrop?.type !== 'text' || imageDrop?.type !== 'image') throw new Error('Drop was rejected');
    expect(textDrop.text).toMatch(/^\[\[.+\]\]$/);
    expect(resolveVaultLink(textDrop.text, source, vault)).toMatchObject({ status: 'resolved', path: note });
    expect(resolveVaultLink(imageDrop.src, source, vault)).toMatchObject({ status: 'resolved', path: image });
  });

  it('uses a relative link to an explicitly chosen local canvas', () => {
    const path = 'Local/Plan.qcanvas';
    const drop = createVaultDrop(source, path);
    if (drop?.type !== 'text') throw Error('Expected a vault link');
    expect(resolveVaultLink(drop.text, source, files(path))).toMatchObject({status:'resolved',path});
  });

  it.each(['.obsidian/a.png', 'qspace/a.png', 'Local/../x.md', 'malicious.svg', 'x.html', 'note|alias.md', 'a#b.md'])(
    'refuses unsafe or unsupported drop %s', path => expect(createVaultDrop(source, path)).toBeNull(),
  );
});

describe('No fallback to a misleading local file', () => {
  it.each([
    ['[[qspace/Plan]]', 'Local/Boards/qspace/Plan.md'],
    ['![[logo.svg]]', 'Local/Boards/logo.svg.md'],
    ['daaa2fbd-0818-48ab-acfa-8854ac285638', 'Local/Boards/daaa2fbd-0818-48ab-acfa-8854ac285638.md'],
    ['qspace./Plan.md', 'Local/Boards/qspace./Plan.md'],
  ])('does not substitute a local namesake for %s', (raw, name) => {
    expect(resolveVaultLink(raw, source, files(name))).toEqual({ status: 'blocked', candidates: [] });
  });

  it('protects qspace even if an additional managed folder is configured', () => {
    expect(createVaultDrop(source, 'QSPACE/Map.png', { syncRoot: 'Sync' })).toBeNull();
    expect(resolveVaultLink('[[Plan]]', source, files('qspace/Plan.md'), { syncRoot: 'Sync' }).status).toBe('blocked');
  });

  it('reports both the relative and vault-root spelling when both names exist', () => {
    expect(resolveVaultLink('[[Notes/A]]', source, files('Notes/A.md', 'Local/Boards/Notes/A.md')))
      .toEqual({ status: 'ambiguous', candidates: ['Notes/A.md', 'Local/Boards/Notes/A.md'] });
  });
});
