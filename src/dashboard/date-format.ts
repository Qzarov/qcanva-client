const formatters = new Map<string, Intl.DateTimeFormat>();

/** One formatter per locale and shape: making one costs far more than using it, and a wall of tiles asks thousands of times. */
export function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) formatters.set(key, (formatter = new Intl.DateTimeFormat(locale, options)));
  return formatter;
}
