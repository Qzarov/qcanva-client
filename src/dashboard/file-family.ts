/** The kind of a file by its extension and the colour of that kind: one for the small label and the page without a picture. */
const FAMILIES: Record<string, string> = {
  pdf: 'pdf',
  document: 'doc docx docm odt rtf pages md txt',
  sheet: 'xls xlsx xlsm xlsb ods csv tsv numbers',
  slides: 'ppt pptx pptm pps ppsx odp key',
  archive: 'zip rar 7z tar gz tgz tbz tbz2 txz bz2 xz zst',
  audio: 'mp3 wav flac ogg m4a aac opus oga',
  video: 'mp4 mov mkv webm avi m4v 3gp ogv mts wmv mpg mpeg',
  picture: 'jpg jpeg png webp gif heic heif avif tif tiff bmp svg psd ai raw dng cr2 cr3 nef arw',
  book: 'epub fb2 mobi djvu',
  code: 'js mjs cjs jsx ts tsx vue svelte py css scss html htm json jsonl xml yaml yml toml sql sh go java kt rs c h cpp cs swift php rb lua ipynb',
  font: 'ttf otf ttc woff woff2 eot',
  app: 'exe msi apk dmg deb rpm appimage iso',
};
const FAMILY_OF = new Map(Object.entries(FAMILIES).flatMap(([family, list]) => list.split(' ').map((ext) => [ext, family] as const)));

/** White reads on every one of them at 4.5:1 or more, in both themes. */
const TONES: Record<string, string> = {
  pdf: '#c5292a', document: '#2b63c6', sheet: '#17774d', slides: '#b94a17', archive: '#856009', audio: '#a22f80',
  video: '#6a48c0', picture: '#0c7184', book: '#7b4a2d', code: '#37506e', font: '#7d3fae', app: '#41505f', text: '#5a6675',
};

export const familyOfExtension = (extension: string): string => FAMILY_OF.get(extension.toLowerCase()) ?? 'text';
export const toneOfFamily = (family: string): string => TONES[family] ?? TONES.text!;
