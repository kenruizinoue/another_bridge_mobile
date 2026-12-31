// Whether what Ken said so far sounds finished (1.36.0). Parakeet writes a
// full stop after a whole thought and nothing after "even if the text box
// for", so it knows sooner than a fixed silence. Pure.

/** Fewer words say too little: "OK." is often how a longer one starts. */
const MIN_WORDS = 4;

export function soundsFinished(text: string | null): boolean {
  const t = text?.trim() ?? '';
  return /[^.…][.!?]["”']?$/.test(t) && t.split(/\s+/).length >= MIN_WORDS;
}
