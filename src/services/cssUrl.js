// newline, carriage return and form feed all end a CSS string: hex-escape them
const CSS_STRING_ESCAPES = { "\n": "\\a ", "\r": "\\d ", "\f": "\\c " };

/* Quoted, escaped CSS url() so image URLs with spaces, quotes or parentheses
   can't break out of the background-image declaration. */
export const cssUrl = (url) =>
  `url("${String(url).replace(/["\\\n\r\f]/g, (ch) => CSS_STRING_ESCAPES[ch] ?? `\\${ch}`)}")`;
