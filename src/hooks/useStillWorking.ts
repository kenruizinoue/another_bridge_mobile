import { useEffect, useRef } from 'react';
import { getVoiceLanguage } from '../lib/transcription/preference';
import { FIRST_WORD_MS, NEXT_WORD_MS, stillWorkingLine } from '../lib/voice/stillWorking';

/** Talk mode: when Claude works and nothing was heard for a while, say so.
 *  `quiet`: another line already told him why it waits. */
export default function useStillWorking({
  waiting,
  caption,
  quiet,
  announce,
}: {
  waiting: boolean;
  caption: string | null; // what is being said now
  quiet: boolean;
  announce: (text: string) => void;
}): void {
  const wait = useRef({ since: 0, times: 0, heard: false });
  const say = useRef(announce);
  say.current = announce;
  useEffect(() => {
    if (waiting) wait.current = { since: Date.now(), times: 0, heard: false };
  }, [waiting]);
  useEffect(() => {
    if (!waiting || quiet) return;
    if (caption) {
      wait.current.heard = true;
      return;
    }
    let alive = true;
    const timer = setTimeout(async () => {
      const language = (await getVoiceLanguage()) ?? 'en';
      if (!alive) return;
      const now = wait.current;
      say.current(stillWorkingLine(now.times, Date.now() - now.since, language));
      now.times += 1;
    }, wait.current.heard ? NEXT_WORD_MS : FIRST_WORD_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [waiting, caption, quiet]);
}
