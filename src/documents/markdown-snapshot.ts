const MAX_FRONTMATTER_BYTES = 64 * 1024;

// REST exports carry this YAML comment independently of the optional block
// footer. Rendering it as Markdown would turn it into a heading and flatten
// the document's metadata into its text. Let the hub parse the original YAML.
export function snapshotRevisionLine(markdown: string): string | null {
  const header = /^\uFEFF?---[ \t]*\r?\n(# qspace_meta_revision: \d{1,16}\r?\n)/.exec(markdown);
  if (!header) return null;
  // Match the hub's bounded frontmatter scan. Numeric keys can precede qspace_id.
  const start = header[0].length;
  const window = markdown.slice(start, start + MAX_FRONTMATTER_BYTES + 64);
  const close = /(?:^|\r?\n)---[ \t]*(?:\r?\n|$)/.exec(window);
  if (!close) return null;
  if (close.index + close[0].length === window.length &&
      start + window.length < markdown.length && !close[0].endsWith('\n')) return null;
  // The delimiter's preceding newline is not part of the YAML byte budget.
  const yaml = window.slice(0, close.index);
  if (yaml.includes('\0') || new TextEncoder().encode(yaml).length > MAX_FRONTMATTER_BYTES) return null;
  const id = /^qspace_id: [0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\r?$/im;
  return id.test(yaml) ? header[1]! : null;
}
