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
  live?: { available: () => Promise<boolean>; start: StartLive };
} = {}) {
  const recorder = fakeRecorder();
  (useAudioRecorder as jest.Mock).mockReturnValue(recorder);
  const { queue, detector } = scriptedDetector();
  const speaker = fakeSpeaker();
  const onSend = jest.fn();
  const onError = jest.fn();
  const transcribe = jest.fn(async () => ({ text: transcribeText }));
  const cue = jest.fn(async () => {});
  const keepAwake = { on: jest.fn(async () => {}), off: jest.fn() };
  const hold = jest.fn(async () => {});
  const hook = await renderHook(() =>
    useVoiceConversation(
      { onSend, onError },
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
  return { hook, recorder, queue, detector, speaker, onSend, onError, transcribe, cue, keepAwake, hold };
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
  expect(onSend).toHaveBeenCalledWith('hello there');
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
  expect(speaker.speak).toHaveBeenCalledWith('all done, on screen', { language: 'en-US' });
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

it('barge-in: talking over the reply cuts the voice and the capture becomes the turn', async () => {
  const { hook, queue, speaker, recorder, transcribe } = await setup({ bargeIn: true });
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
  // The monitor capture opened while speaking (second record call).
  expect(hook.result.current.state).toBe('speaking');
  expect(recorder.record).toHaveBeenCalledTimes(2);

  // The user talks over the reply...
  queue.push('speech-started');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  expect(speaker.stop).toHaveBeenCalled();
  expect(hook.result.current.state).toBe('listening');

  // ...and finishes the sentence: the same capture transcribes.
  queue.push('end-of-speech');
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await flush();
  expect(transcribe).toHaveBeenCalledTimes(2);
  await act(async () => {
    speaker.resolveSpeak('stopped');
  });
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
  expect(speaker.speak).toHaveBeenCalledWith('First sentence done.', { language: 'en-US' });

  // Turn settles: the summary must NOT be spoken again; loop reopens mic.
  await act(async () => {
    hook.result.current.notifyReply('A summary that would repeat things.');
  });
  await flush();
  expect(speaker.speak).toHaveBeenCalledTimes(1);
  expect(hook.result.current.state).toBe('listening');
});

it('while Claude thinks the mic stays closed, so noise never cancels the reply (ticket 38)', async () => {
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
  expect(speaker.speak).toHaveBeenCalledWith('All done.', { language: 'en-US' });
  expect(hook.result.current.caption).toBe('All done.');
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
  expect(speaker.speak).toHaveBeenCalledWith("I can't reach the Mac.", { language: 'en-US' });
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
  expect(speaker.speak).toHaveBeenCalledWith('Here is the answer.', { language: 'en-US' });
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
    queue.push('end-of-speech');
    await tick(100);
    expect(onSend).toHaveBeenCalledWith('hello live');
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

  it('when it does not start, the recorder does the whole talk', async () => {
    const f = fakeLive();
    f.start.mockRejectedValue(new Error('no'));
    const { hook, recorder, onError, queue } = await setup({ live: f.live });
    await act(async () => hook.result.current.toggle());
    await tick(0);
    expect(recorder.record).toHaveBeenCalledTimes(1);
    queue.push('no-speech-timeout');
    await tick(100);
    expect(recorder.record).toHaveBeenCalledTimes(2);
    expect(f.start).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('when it dies right away, the recorder takes over', async () => {
    const f = fakeLive();
    const { hook, recorder } = await setup({ live: f.live });
    await act(async () => hook.result.current.toggle());
    await tick(200);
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
    expect(onSend.mock.calls).toEqual([['hello live']]);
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
  expect(onSend.mock.calls).toEqual([['hello there']]);
});
