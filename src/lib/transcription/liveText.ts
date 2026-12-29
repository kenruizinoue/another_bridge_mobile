// Joins what Apple's recognizer sends while Ken talks into one text. Since
// iOS 18 it starts over after a pause: the part so far arrives as final and
// the next words come alone, so parts are kept and put together. Pure.

const words = (t: string) => t.split(/\s+/).filter(Boolean);

export function createLiveText() {
  let parts: string[] = [];
  let current = '';

  const text = () => [...parts, current].filter(Boolean).join(' ');

  return {
    text,
    push(raw: string, isFinal: boolean): string {
      const next = raw.trim();
      if (!next) return text();
      const kept = parts.join(' ');
      if (kept && next.startsWith(kept)) {
        parts = []; // this one repeats everything from the start
        current = next;
      } else if (!current && next === parts[parts.length - 1]) {
        return text(); // the closing result says the last part again
      } else {
        // A restart without a final: far shorter, and another beginning.
        const before = words(current);
        const now = words(next);
        if (before.length >= 3 && now.length * 2 < before.length && now[0].toLowerCase() !== before[0].toLowerCase()) {
          parts.push(current);
        }
        current = next;
      }
      if (isFinal) {
        parts.push(current);
        current = '';
      }
      return text();
    },
  };
}
