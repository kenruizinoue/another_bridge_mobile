import { AppState } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useAudioRecorder } from 'expo-audio';
import type { LiveHandlers, StartLive } from '../../lib/transcription/liveCapture';
import type { Speaker } from '../../lib/speech/types';
import useVoiceConversation from '../useVoiceConversation';

jest.useFakeTimers();

// A detector we script from the outside: each push() returns the next
// queued event (or null), so tests decide when speech starts and ends.
function scriptedDetector() {
  const queue: (
    | 'speech-started'
    | 'end-of-speech'
    | 'no-speech-timeout'
    | null
  )[] = [];
  return {
    queue,
    detector: {
      push: jest.fn(() => queue.shift() ?? null),
      reset: jest.fn(),
      threshold: jest.fn(() => -35),
    },
  };
}

function fakeRecorder() {
  return {
    prepareToRecordAsync: jest.fn(async () => {}),
    record: jest.fn(),
    stop: jest.fn(async () => {}),
    getStatus: jest.fn(() => ({ isRecording: true, durationMillis: 0, metering: -20 })),
    uri: 'file://clip.wav',
  };
}

function fakeSpeaker(): Speaker & { resolveSpeak: (r: 'done' | 'stopped' | 'error') => void } {
  let resolver: ((r: 'done' | 'stopped' | 'error') => void) | null = null;
  return {
    speak: jest.fn(
      () =>
        new Promise<'done' | 'stopped' | 'error'>((resolve) => {
          resolver = resolve;
        }),
    ),
    stop: jest.fn(),
    resolveSpeak: (r) => resolver?.(r),
  };
}

async function flush() {
  // Drain pending microtasks queued by the async capture routines.
  await act(async () => {});
}

async function setup({
  transcribeText = 'hello there',
  bargeIn = false,
  live,
}: {
  transcribeText?: string | null;
  bargeIn?: boolean;
  live?: { available: () => Promise<boolean>; start: StartLive; isFinal?: () => Promise<boolean> };
} = {}) {
  const recorder = fakeRecorder();
  (useAudioRecorder as jest.Mock).mockReturnValue(recorder);
  const { queue, detector } = scriptedDetector();
  const speaker = fakeSpeaker();
  const onSend = jest.fn();
  const onStopWork = jest.fn();
  const onError = jest.fn();
  const transcribe = jest.fn(async () => ({ text: transcribeText }));
  const cue = jest.fn(async () => {});
  const keepAwake = { on: jest.fn(async () => {}), off: jest.fn() };
  const hold = jest.fn(async () => {});
  const hook = await renderHook(() =>
    useVoiceConversation(
      { onSend, onStopWork, onError },
      {
        transcribe,
        speaker,
        createDetector: () => detector,
        meterIntervalMs: 100,
        confirmWindowMs: 2000,
        getBargeIn: async () => bargeIn,
        cue,
        keepAwake,
        hold,
        live: live ?? { available: async () => false, start: jest.fn() },
      },
    ),
  );
  return { hook, recorder, queue, detector, speaker, onSend, onStopWork, onError, transcribe, cue, keepAwake, hold };
}

afterEach(() => {
  jest.clearAllTimers();
});

it('toggle starts listening and polls the meter into the detector', async () => {
  const { hook, recorder, detector } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  expect(hook.result.current.state).toBe('listening');
  expect(recorder.record).toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
  expect(detector.push).toHaveBeenCalled();
});

it('a mic that is busy for a moment is tried again', async () => {
  const { hook, recorder, onError } = await setup();
  recorder.prepareToRecordAsync.mockRejectedValueOnce(new Error('busy')).mockRejectedValueOnce(new Error('busy'));
  await act(async () => hook.result.current.toggle());
  for (let i = 0; i < 4; i += 1) await act(async () => jest.advanceTimersByTimeAsync(400));
  expect(recorder.prepareToRecordAsync).toHaveBeenCalledTimes(3);
  expect(recorder.record).toHaveBeenCalledTimes(1);
  expect(onError).not.toHaveBeenCalled();
  expect(hook.result.current.state).toBe('listening');
});

it('a mic that never opens says why and ends talk mode', async () => {
  const { hook, recorder, onError } = await setup();
  recorder.prepareToRecordAsync.mockRejectedValue(
    new Error("Calling the 'prepareToRecordAsync' function has failed\n→ Caused by: Session activation failed"),
  );
  await act(async () => hook.result.current.toggle());
  for (let i = 0; i < 4; i += 1) await act(async () => jest.advanceTimersByTimeAsync(400));
  expect(onError).toHaveBeenCalledWith('Could not open the microphone. iPhone says: Session activation failed');
  expect(hook.result.current.state).toBe('idle');
});

it('leaving while the mic is retried does not open it', async () => {
  const { hook, recorder, onError } = await setup();
  recorder.prepareToRecordAsync.mockRejectedValueOnce(new Error('busy'));
  await act(async () => hook.result.current.toggle());
  await act(async () => hook.result.current.toggle());
  await act(async () => jest.advanceTimersByTimeAsync(2000));
  expect(recorder.record).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});

it('the phone audio stays on for the whole of talk mode', async () => {
  const { hook, hold } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  expect(hold.mock.calls).toEqual([[true]]);
  await act(async () => hook.result.current.toggle());
  expect(hold.mock.calls).toEqual([[true], [false]]);
});

it('end of speech transcribes, confirms, then auto-sends after the window', async () => {
  const { hook, queue, onSend, transcribe } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  expect(transcribe).toHaveBeenCalledWith('file://clip.wav', { language: 'en-US' });
  expect(hook.result.current.state).toBe('confirming');
  expect(hook.result.current.transcript).toBe('hello there');
  expect(onSend).not.toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  expect(onSend).toHaveBeenCalledWith('hello there', 'new');
  expect(hook.result.current.state).toBe('waitingReply');
});

it('cancel during the window retakes the turn without sending', async () => {
  const { hook, queue, onSend, recorder } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  await act(async () => hook.result.current.cancel());
  await flush();
  expect(onSend).not.toHaveBeenCalled();
  expect(hook.result.current.state).toBe('listening');
  expect(recorder.record).toHaveBeenCalledTimes(2);
});

it('a blank transcript re-listens instead of sending', async () => {
  const { hook, queue, onSend } = await setup({ transcribeText: null });
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  expect(onSend).not.toHaveBeenCalled();
  expect(hook.result.current.state).toBe('listening');
});

it('notifyReply speaks and reopens the mic when playback finishes', async () => {
  const { hook, queue, speaker, recorder } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  await act(async () => hook.result.current.notifyReply('all done, on screen'));
  await flush();
  expect(speaker.speak).toHaveBeenCalledWith('all done, on screen', expect.objectContaining({ language: 'en-US' }));
  expect(hook.result.current.state).toBe('speaking');
  await act(async () => {
    speaker.resolveSpeak('done');
  });
  expect(hook.result.current.state).toBe('listening');
  expect(recorder.record).toHaveBeenCalledTimes(2);
});

it('interrupt during speech stops the voice and listens again', async () => {
  const { hook, queue, speaker } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  await act(async () => hook.result.current.notifyReply('a long reply'));
  await flush();
  await act(async () => hook.result.current.interrupt());
  await flush();
  expect(speaker.stop).toHaveBeenCalled();
  expect(hook.result.current.state).toBe('listening');
  await act(async () => {
    speaker.resolveSpeak('stopped');
  });
  // The stopped playback must not bounce the state.
  expect(hook.result.current.state).toBe('listening');
});

it('toggle off mid-listen aborts the capture without transcribing', async () => {
  const { hook, recorder, transcribe } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  await act(async () => hook.result.current.toggle());
  await flush();
  expect(hook.result.current.state).toBe('idle');
  expect(recorder.stop).toHaveBeenCalled();
  expect(transcribe).not.toHaveBeenCalled();
});

it('no-speech timeout restarts the capture and stays hands-free', async () => {
  const { hook, queue, recorder } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('no-speech-timeout');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  expect(hook.result.current.state).toBe('listening');
  expect(recorder.record).toHaveBeenCalledTimes(2);
});

it('without barge-in the mic stays closed while speaking', async () => {
  const { hook, queue, recorder, speaker } = await setup({ bargeIn: false });
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  await act(async () => hook.result.current.notifyReply('a reply'));
  await flush();
  expect(hook.result.current.state).toBe('speaking');
  // Only the initial listening capture — no monitor while speaking.
  expect(recorder.record).toHaveBeenCalledTimes(1);
  await act(async () => {
    speaker.resolveSpeak('done');
  });
});

it('the streamed spoken part is read aloud and the end summary is skipped', async () => {
  const { hook, queue, speaker, onSend } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  expect(onSend).toHaveBeenCalled(); // now in waitingReply

  // The reply streams in; only the SPEECH paragraph is spoken, as soon
  // as each of its sentences completes. Screen text before it is not.
  await act(async () => {
    hook.result.current.readStream('Checking now.\n\nSPEECH: First sentence done.\n\nDetails for the screen');
  });
  await act(async () => {
    speaker.resolveSpeak('done');
  });
  await flush();
  expect(speaker.speak).toHaveBeenCalledWith('First sentence done.', expect.objectContaining({ language: 'en-US' }));

  // Turn settles: the summary must NOT be spoken again; loop reopens mic.
  await act(async () => {
    hook.result.current.notifyReply('A summary that would repeat things.');
  });
  await flush();
  expect(speaker.speak).toHaveBeenCalledTimes(1);
  expect(hook.result.current.state).toBe('listening');
});

it('without the live mic nothing listens while Claude works, so noise never cancels the reply (ticket 38)', async () => {
  const { hook, queue, speaker, recorder, onSend, cue } = await setup({ bargeIn: true });
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  await flush();
  expect(onSend).toHaveBeenCalled();
  expect(cue).toHaveBeenCalledWith('sent');
  expect(hook.result.current.state).toBe('waitingReply');
  expect(recorder.record).toHaveBeenCalledTimes(1); // no monitor while thinking

  // The reply still gets spoken when it lands.
  await act(async () => {
    hook.result.current.notifyReply('All done.');
  });
  await flush();
  expect(speaker.speak).toHaveBeenCalledWith('All done.', expect.objectContaining({ language: 'en-US' }));
  expect(hook.result.current.caption).toBe('All done.');
});

it('the subtitle position follows the voice and starts over', async () => {
  const { hook, queue, speaker } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => jest.advanceTimersByTime(100));
  await flush();
  await act(async () => jest.advanceTimersByTime(2000));
  await act(async () => hook.result.current.notifyReply('All done.'));
  await flush();
  const { onWord } = (speaker.speak as jest.Mock).mock.lastCall[1];
  await act(async () => onWord(4));
  expect(hook.result.current.captionAt).toBe(4);
  await act(async () => speaker.resolveSpeak('done'));
  await flush();
  expect(hook.result.current.captionAt).toBeNull();
});

it('a chime marks your turn, but a silent retry stays quiet', async () => {
  const { hook, queue, cue } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  expect(cue).toHaveBeenCalledWith('listen');
  cue.mockClear();
  queue.push('no-speech-timeout');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  expect(cue).not.toHaveBeenCalled();
  expect(hook.result.current.state).toBe('listening');
});

it('the screen stays awake only while talk mode is on', async () => {
  const { hook, keepAwake } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  expect(keepAwake.on).toHaveBeenCalled();
  await act(async () => hook.result.current.toggle());
  expect(keepAwake.off).toHaveBeenCalled();
  expect(hook.result.current.state).toBe('idle');
});

it('a failed send plays the error cue, says why, then listens again', async () => {
  const { hook, queue, speaker, cue } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  await act(async () => hook.result.current.fail("I can't reach the Mac."));
  await flush();
  expect(cue).toHaveBeenCalledWith('error');
  expect(speaker.speak).toHaveBeenCalledWith("I can't reach the Mac.", expect.objectContaining({ language: 'en-US' }));
  await act(async () => {
    speaker.resolveSpeak('done');
  });
  await flush();
  expect(hook.result.current.state).toBe('listening');
});

it('leaving talk mode mid-reply does not mute the next reply', async () => {
  const { hook, queue, speaker } = await setup();
  const sendOnce = async () => {
    queue.push('end-of-speech');
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    await flush();
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    await flush();
  };
  await act(async () => hook.result.current.toggle());
  await flush();
  await sendOnce();
  await act(async () => hook.result.current.toggle()); // leave while thinking
  await act(async () => hook.result.current.toggle()); // come back
  await flush();
  await sendOnce();
  await act(async () => {
    hook.result.current.notifyReply('Here is the answer.');
  });
  await flush();
  expect(speaker.speak).toHaveBeenCalledWith('Here is the answer.', expect.objectContaining({ language: 'en-US' }));
});

it('the mic level shows while listening', async () => {
  const { hook } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  expect(hook.result.current.level).toBeGreaterThan(0.8); // fake meter reads -20 dB
});

describe('words written while Ken talks', () => {
  function fakeLive(result: { text: string; uri: string | null } = { text: 'hello live', uri: 'file://live.wav' }) {
    const on: { now?: LiveHandlers } = {};
    const capture = {
      level: jest.fn(() => -10),
      stop: jest.fn(async () => result),
      abort: jest.fn(async () => {}),
    };
    const start = jest.fn(async (_lang: string, handlers: LiveHandlers) => {
      on.now = handlers;
      return capture;
    });
    return { on, capture, start, live: { available: async () => true, start: start as StartLive } };
  }
  const tick = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));

  it('shows them, and sends at the end with no countdown', async () => {
    const f = fakeLive();
    const { hook, queue, recorder, onSend, transcribe } = await setup({ live: f.live });
    await act(async () => hook.result.current.toggle());
    await tick(0);
    expect(recorder.record).not.toHaveBeenCalled();
    await act(async () => f.on.now?.onText('hello'));
    expect(hook.result.current.heard).toBe('hello');
    await tick(2700);
    expect(onSend).toHaveBeenCalledWith('hello live', 'new');
    expect(transcribe).not.toHaveBeenCalled();
    expect(hook.result.current.state).toBe('waitingReply');
  });

  it('a turn it could not write down uses its recording, with the countdown', async () => {
    const f = fakeLive({ text: '', uri: 'file://live.wav' });
    const { hook, queue, onSend, transcribe } = await setup({ live: f.live });
    await act(async () => hook.result.current.toggle());
    await tick(0);
    queue.push('end-of-speech');
    await tick(100);
    expect(transcribe).toHaveBeenCalledWith('file://live.wav', { language: 'en-US' });
    expect(hook.result.current.state).toBe('confirming');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('with Whisper chosen the live words are a preview, and Whisper writes the final text', async () => {
    const f = fakeLive({ text: 'hello life', uri: 'file://live.wav' });
    const { hook, queue, onSend, transcribe } = await setup({ live: { ...f.live, isFinal: async () => false } });
    await act(async () => hook.result.current.toggle());
    await tick(0);
    await act(async () => f.on.now?.onText('hello life'));
    expect(hook.result.current.heard).toBe('hello life');
    await tick(2700);
    expect(transcribe).toHaveBeenCalledWith('file://live.wav', { language: 'en-US' });
    expect(hook.result.current.transcript).toBe('hello there');
    await tick(2000);
    expect(onSend).toHaveBeenCalledWith('hello there', 'new');
  });

  it('noise never keeps his turn open: it ends when no new words come', async () => {
    const f = fakeLive();
    const { hook, onSend } = await setup({ live: f.live }); // the detector never says he is done
    await act(async () => hook.result.current.toggle());
    await tick(0);
    await act(async () => f.on.now?.onText('hello'));
    await tick(2000);
    await act(async () => f.on.now?.onText('hello live'));
    await tick(2000);
    await act(async () => f.on.now?.onText('Hello, live.')); // only punctuation
    expect(onSend).not.toHaveBeenCalled();
    await tick(700);
    expect(onSend).toHaveBeenCalledWith('hello live', 'new');
  });

  it('a Whisper that takes too long does not hold the message', async () => {
    const f = fakeLive({ text: 'hello live', uri: 'file://live.wav' });
    const { hook, queue, onSend, transcribe } = await setup({ live: { ...f.live, isFinal: async () => false } });
    transcribe.mockReturnValueOnce(new Promise(() => {}));
    await act(async () => hook.result.current.toggle());
    await tick(0);
    queue.push('end-of-speech');
    await tick(100);
    expect(hook.result.current.state).toBe('transcribing');
    await tick(8000);
    await tick(2000);
    expect(onSend).toHaveBeenCalledWith('hello live', 'new');
  });

  it('when Whisper fails, the live words are sent', async () => {
    const f = fakeLive({ text: 'hello live', uri: 'file://live.wav' });
    const { hook, queue, onSend, transcribe } = await setup({ live: { ...f.live, isFinal: async () => false } });
    transcribe.mockRejectedValueOnce(new Error('no model'));
    await act(async () => hook.result.current.toggle());
    await tick(0);
    queue.push('end-of-speech');
    await tick(100);
    await tick(2000);
    expect(onSend).toHaveBeenCalledWith('hello live', 'new');
  });

  it('when it does not start twice in a row, the recorder does the rest of the talk', async () => {
    const f = fakeLive();
    f.start.mockRejectedValue(new Error('no'));
    const { hook, recorder, onError, queue } = await setup({ live: f.live });
    await act(async () => hook.result.current.toggle());
    await tick(0);
    expect(recorder.record).toHaveBeenCalledTimes(1);
    queue.push('no-speech-timeout');
    await tick(100);
    expect(recorder.record).toHaveBeenCalledTimes(2);
    expect(f.start).toHaveBeenCalledTimes(2); // one bad start is not the end of it
    queue.push('no-speech-timeout');
    await tick(100);
    expect(recorder.record).toHaveBeenCalledTimes(3);
    expect(f.start).toHaveBeenCalledTimes(2);
    expect(onError).not.toHaveBeenCalled();
  });

  it('when it dies right away twice, the recorder takes over', async () => {
    const f = fakeLive();
    const { hook, recorder } = await setup({ live: f.live });
    await act(async () => hook.result.current.toggle());
    await tick(200);
    await act(async () => f.on.now?.onEnded('service-not-allowed'));
    await tick(200);
    expect(f.start).toHaveBeenCalledTimes(2); // it gets one more try
    expect(recorder.record).not.toHaveBeenCalled();
    await act(async () => f.on.now?.onEnded('service-not-allowed'));
    await tick(0);
    expect(recorder.record).toHaveBeenCalledTimes(1);
    expect(hook.result.current.state).toBe('listening');
  });

  it('leaving talk mode drops it and sends nothing', async () => {
    const f = fakeLive();
    const { hook, onSend } = await setup({ live: f.live });
    await act(async () => hook.result.current.toggle());
    await tick(0);
    await act(async () => hook.result.current.toggle());
    await tick(100);
    expect(f.capture.abort).toHaveBeenCalledTimes(1);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('Send now does not wait for the silence, and only counts once', async () => {
    const f = fakeLive();
    const { hook, onSend } = await setup({ live: f.live });
    await act(async () => hook.result.current.toggle());
    await tick(0);
    await act(async () => hook.result.current.sendNow());
    await act(async () => hook.result.current.sendNow());
    await tick(0);
    expect(f.capture.stop).toHaveBeenCalledTimes(1);
    expect(onSend.mock.calls).toEqual([['hello live', 'new']]);
  });
});

it('Send now skips the countdown', async () => {
  const { hook, queue, onSend } = await setup();
  await act(async () => hook.result.current.toggle());
  await flush();
  queue.push('end-of-speech');
  await act(async () => jest.advanceTimersByTime(100));
  await flush();
  expect(hook.result.current.state).toBe('confirming');
  await act(async () => hook.result.current.sendNow());
  await act(async () => jest.advanceTimersByTime(3000));
  expect(onSend.mock.calls).toEqual([['hello there', 'new']]);
});

describe('adding a message while Claude works', () => {
  async function waiting() {
    const s = await setup();
    await act(async () => s.hook.result.current.toggle());
    await flush();
    s.queue.push('end-of-speech');
    await act(async () => jest.advanceTimersByTime(100));
    await flush();
    await act(async () => s.hook.result.current.sendNow());
    expect(s.hook.result.current.state).toBe('waitingReply');
    return s;
  }

  it('sends it as an extra one and goes on waiting', async () => {
    const { hook, queue, onSend } = await waiting();
    await act(async () => hook.result.current.addMore());
    await flush();
    expect(hook.result.current.state).toBe('listening');
    expect(hook.result.current.adding).toBe('extra');
    queue.push('end-of-speech');
    await act(async () => jest.advanceTimersByTime(100));
    await flush();
    await act(async () => hook.result.current.sendNow());
    expect(onSend.mock.calls).toEqual([['hello there', 'new'], ['hello there', 'extra']]);
    expect(hook.result.current.state).toBe('waitingReply');
    expect(hook.result.current.adding).toBe(false);
  });

  it('with nothing said, or never mind, it goes back to waiting', async () => {
    const { hook, queue, onSend } = await waiting();
    await act(async () => hook.result.current.addMore());
    await flush();
    queue.push('no-speech-timeout');
    await act(async () => jest.advanceTimersByTime(100));
    expect(hook.result.current.state).toBe('waitingReply');
    await act(async () => hook.result.current.addMore());
    await flush();
    await act(async () => hook.result.current.dropAdding());
    expect(hook.result.current.state).toBe('waitingReply');
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});

describe('interrupting by voice (1.24.0)', () => {
  const tick = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));

  function mics() {
    const all: { on: LiveHandlers; over: boolean; text: string; abort: jest.Mock }[] = [];
    const start = jest.fn(async (_l: string, on: LiveHandlers, o?: { overVoice?: boolean }) => {
      const mic = { on, over: !!o?.overVoice, text: 'hello live', abort: jest.fn(async () => {}) };
      all.push(mic);
      return { level: () => -20, stop: async () => ({ text: mic.text, uri: null }), abort: mic.abort };
    });
    return { all, live: { available: async () => true, start: start as StartLive } };
  }
  async function working(bargeIn = true) {
    const m = mics();
    const s = await setup({ live: m.live, bargeIn });
    await act(async () => s.hook.result.current.toggle());
    await tick(0);
    s.queue.push('end-of-speech');
    await tick(100);
    expect(s.hook.result.current.state).toBe('waitingReply');
    return { ...s, mics: m.all };
  }
  const say = async (mic: { on: LiveHandlers; text: string }, text: string) => {
    mic.text = text;
    await act(async () => mic.on.onText(text));
  };

  it('while Claude works: his words cut in and go out instead', async () => {
    const { hook, mics, onSend } = await working();
    expect(mics.map((m) => m.over)).toEqual([false, true]);
    expect(hook.result.current.watching).toBe(true);
    await say(mics[1], 'hm');
    expect(hook.result.current.state).toBe('waitingReply');
    await say(mics[1], 'no use blue');
    expect(hook.result.current.state).toBe('listening');
    expect(hook.result.current.heard).toBe('no use blue');
    await tick(2000);
    await say(mics[1], 'no use blue instead');
    await tick(2000);
    expect(onSend).toHaveBeenCalledTimes(1); // still inside his pause
    await tick(700);
    expect(onSend).toHaveBeenLastCalledWith('no use blue instead', 'instead');
    expect(mics[1].abort).not.toHaveBeenCalled();
    expect(mics).toHaveLength(3); // waiting for the next one
  });

  it('over the voice: only his words count, and only they are sent', async () => {
    const { hook, mics, speaker, onSend } = await working();
    await act(async () => hook.result.current.notifyReply('A car engine burns fuel in cylinders.'));
    await tick(0);
    expect(hook.result.current.state).toBe('speaking');
    await say(mics[1], 'a car engine burns');
    expect(hook.result.current.state).toBe('speaking');
    await say(mics[1], 'a car engine burns tell me about bridges');
    expect(speaker.stop).toHaveBeenCalled();
    expect(hook.result.current.heard).toBe('tell me about bridges');
    await tick(2700);
    expect(onSend).toHaveBeenLastCalledWith('tell me about bridges', 'new');
    await act(async () => speaker.resolveSpeak('stopped'));
  });

  it('just stop, by voice or button, stops Claude and opens a fresh mic', async () => {
    const { hook, mics, onSend, onStopWork } = await working();
    await say(mics[1], 'Stop');
    await tick(2700);
    expect(onStopWork).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(hook.result.current.state).toBe('listening');
    expect(mics[2].over).toBe(false);
  });

  it('the Stop button closes the waiting mic first', async () => {
    const { hook, mics, onStopWork } = await working();
    await act(async () => hook.result.current.stopWork());
    await tick(0);
    expect(onStopWork).toHaveBeenCalledTimes(1);
    expect(mics[1].abort).toHaveBeenCalled();
    expect(mics.map((m) => m.over)).toEqual([false, true, false]);
  });

  it('a waiting mic that keeps ending is left alone after three times', async () => {
    const { hook, mics } = await working();
    for (let i = 0; i < 3; i += 1) {
      await act(async () => mics[mics.length - 1].on.onEnded('audio-capture'));
      await tick(1000);
    }
    expect(mics).toHaveLength(4);
    expect(hook.result.current.watching).toBe(false);
    expect(hook.result.current.state).toBe('waitingReply');
  });

  it('switched off, nothing listens', async () => {
    const { hook, mics } = await working(false);
    expect(mics).toHaveLength(1);
    expect(hook.result.current.watching).toBe(false);
  });
});

describe('leaving the app and coming back (1.27.1)', () => {
  const tick = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));
  let go: (next: string) => Promise<void>;
  let spy: jest.SpyInstance;
  beforeEach(() => {
    const all: ((s: string) => void)[] = [];
    spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, f: (s: string) => void) => {
      all.push(f);
      return { remove: () => all.splice(all.indexOf(f), 1) };
    }) as never);
    go = async (next) => {
      await act(async () => [...all].forEach((f) => f(next)));
      await tick(0);
    };
  });
  afterEach(() => spy.mockRestore());

  function mics(refuse = false) {
    const all: { on: LiveHandlers; over: boolean; abort: jest.Mock }[] = [];
    const start = jest.fn(async (_l: string, on: LiveHandlers, o?: { overVoice?: boolean }) => {
      if (refuse) throw new Error('no');
      const mic = { on, over: !!o?.overVoice, abort: jest.fn(async () => {}) };
      all.push(mic);
      return { level: () => -20, stop: async () => ({ text: 'hello live', uri: null }), abort: mic.abort };
    });
    return { all, start, live: { available: async () => true, start: start as StartLive } };
  }
  async function listening() {
    const m = mics();
    const s = await setup({ live: m.live, bargeIn: true });
    await act(async () => s.hook.result.current.toggle());
    await tick(0);
    return { ...s, m };
  }

  it('his turn waits: the mic closes, and opens again with the chime', async () => {
    const { hook, m, cue, queue, onError } = await listening();
    await go('background');
    expect(m.all[0].abort).toHaveBeenCalled();
    queue.push('no-speech-timeout');
    await tick(30_000);
    expect(m.all).toHaveLength(1);
    cue.mockClear();
    await go('active');
    expect(m.all).toHaveLength(2);
    expect(cue).toHaveBeenCalledWith('listen');
    expect(hook.result.current.state).toBe('listening');
    expect(onError).not.toHaveBeenCalled();
  });

  it('a notification or the Control Center changes nothing', async () => {
    const { m } = await listening();
    await go('inactive');
    await go('active');
    expect(m.all).toHaveLength(1);
    expect(m.all[0].abort).not.toHaveBeenCalled();
  });

  it('what he had said goes out', async () => {
    const { m, onSend } = await listening();
    await act(async () => m.all[0].on.onText('hello live'));
    await go('background');
    expect(onSend).toHaveBeenCalledWith('hello live', 'new');
  });

  it('while away the reply is read, nothing listens, and his turn waits for him', async () => {
    const { hook, m, speaker, onError } = await listening();
    await act(async () => m.all[0].on.onText('hello live'));
    await tick(2700);
    expect(m.all.map((x) => x.over)).toEqual([false, true]);
    await go('background');
    expect(m.all[1].abort).toHaveBeenCalled();
    await act(async () => hook.result.current.notifyReply('All done.'));
    await tick(0);
    expect(speaker.speak).toHaveBeenCalled();
    await act(async () => speaker.resolveSpeak('done'));
    await tick(0);
    expect(hook.result.current.state).toBe('listening');
    expect(m.all).toHaveLength(2);
    await go('active');
    expect(m.all.map((x) => x.over)).toEqual([false, true, false]);
    expect(onError).not.toHaveBeenCalled();
  });

  it('leaving while the mic is opening does not end talk mode', async () => {
    const s = await setup({ live: { available: async () => false, start: jest.fn() } });
    s.recorder.prepareToRecordAsync.mockRejectedValue(new Error('not allowed'));
    await act(async () => s.hook.result.current.toggle());
    await tick(0);
    await go('background');
    await tick(3000);
    expect(s.onError).not.toHaveBeenCalled();
    s.recorder.prepareToRecordAsync.mockResolvedValue(undefined);
    await go('active');
    expect(s.hook.result.current.state).toBe('listening');
    expect(s.recorder.record).toHaveBeenCalledTimes(1);
  });

  it('out of talk mode, coming back opens nothing', async () => {
    const { hook, m } = await listening();
    await act(async () => hook.result.current.toggle());
    await go('background');
    await go('active');
    expect(m.all).toHaveLength(1);
  });
});
