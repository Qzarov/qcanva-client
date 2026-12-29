export const jsonLimit = 10 * 1024 ** 2;
export type Fields = Record<string, unknown>;

export function record(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Некорректная структура файла QCanvas.');
}

// Compare decimal significands and exponents, allowing differences in notation
// (1.0 vs 1, 1e-6 vs 0.000001) but never a rounded value or signed zero.
function decimal(source: string) {
  const [mantissa, exp] = source.toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa!.split('.');
  const digits = (whole!.replace('-', '') + fraction).replace(/^0+/, '');
  if (!digits) return source.startsWith('-') ? '-0' : '0';
  const base = digits.replace(/0+$/, '');
  return base + 'e' + (Number(exp ?? 0) - fraction.length + digits.length - base.length);
}

function exact(source: string) {
  const n = Number(source);
  if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n))) return false;
  return source === String(n) || (source.length <= 128 && decimal(source) === decimal(String(n)));
}

/**
 * JSON.parse alone silently chooses the last duplicate property and rounds
 * numbers. Inspect keys and numeric literals before handing syntax to JSON.parse.
 */
export function readObject(bytes: Uint8Array) {
  check(!bytes.includes(0));
  const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const stack: (Set<string> | null)[] = [];
  let lossless = true;
  let hasNestedId = false;
  let count = 0;
  const number = /[-+0-9.eE]+/y;
  for (let i = 0; i < source.length;) {
    const ch = source[i++]!;
    if (ch === '{' || ch === '[') {
      check(stack.length < 64);
      stack.push(ch === '{' ? new Set() : null);
    } else if (ch === '}' || ch === ']') {
      stack.pop();
    } else if (ch === '"') {
      const start = i - 1;
      while (i < source.length && source[i] !== '"') {
        i += source[i] === '\\' ? 2 : 1;
      }
      const end = ++i;
      while (i < source.length && /\s/.test(source[i]!)) i++;
      if (source[i] !== ':') continue;
      const keys = stack.at(-1);
      const key: string = JSON.parse(source.slice(start, end));
      check(keys && !keys.has(key));
      keys.add(key);
      if (stack.length > 1 && key.toLowerCase() === 'qspace_id') hasNestedId = true;
    } else if (ch === '-' || (ch >= '0' && ch <= '9')) {
      number.lastIndex = i - 1;
      const literal = number.exec(source)![0];
      i = number.lastIndex;
      if (!exact(literal)) lossless = false;
    } else if (ch !== ',') {
      continue;
    }
    check(++count <= 2_000_000);
  }
  const root: unknown = JSON.parse(source.charCodeAt(0) === 0xfeff ? source.slice(1) : source);
  check(record(root));
  return { root, lossless, hasNestedId, source };
}
