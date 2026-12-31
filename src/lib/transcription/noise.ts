// What engines write when nobody talked: "[typing sounds]", "(music)",
// "♪", or a hum. Pure.

/** The text without the sounds an engine describes, '' when that is all. */
export function withoutSounds(text: string): string {
  const left = text
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Real words may have brackets in them; then the text stays as it is.
  return /[\p{L}\p{N}]/u.test(left) ? text.trim() : '';
}

const HUMS = /^(?:u+h+|u+m+|h+m+|m+h+m*|m+|a+h+|o+h+|e+h+|e+r+m*|hu+h+|mm-?hmm?)$/;

/** Only a hum or a breath, not an answer. */
export function isHum(text: string): boolean {
  const words = text.toLowerCase().match(/[\p{L}\p{N}-]+/gu) ?? [];
  return words.every((w) => HUMS.test(w));
}
