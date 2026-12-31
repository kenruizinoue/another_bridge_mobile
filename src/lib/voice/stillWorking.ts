// What the phone says by itself when Claude works and says nothing (1.36.0).
// Claude is asked for spoken updates, but it can forget one, and then Ken
// heard nothing for 48 seconds. Pure.

/** Nothing heard this long after his message. */
export const FIRST_WORD_MS = 9000;
/** Nothing heard this long since the last words. */
export const NEXT_WORD_MS = 45_000;

/** `times`: how often it was said in this wait. `waitedMs`: since his message. */
export function stillWorkingLine(times: number, waitedMs: number, language: string): string {
  const minutes = Math.round(waitedMs / 60_000);
  if (language.startsWith('es')) {
    if (!times && waitedMs < NEXT_WORD_MS) return 'Ya estoy en eso.';
    if (minutes < 1) return 'Sigo trabajando en eso.';
    return `Sigo en eso, llevo ${minutes === 1 ? 'un minuto' : `${minutes} minutos`}.`;
  }
  if (!times && waitedMs < NEXT_WORD_MS) return "I'm on it.";
  if (minutes < 1) return 'Still working on it.';
  return `Still on it, ${minutes === 1 ? 'one minute' : `${minutes} minutes`} so far.`;
}
