import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { File } from 'expo-file-system';
import FileViewer from '../FileViewer';
import type { FileEntry } from '../../api/files';

// One fake player whose events the tests send by hand.
const mockListeners: Record<string, Set<(payload: unknown) => void>> = {};
const mockPlayer = {
  playing: true,
  muted: false,
  currentTime: 0,
  duration: 100,
  play: jest.fn(),
  pause: jest.fn(),
  generateThumbnailsAsync: jest.fn(async () => [{ width: 160, height: 90 }]),
  addListener: (name: string, fn: (payload: unknown) => void) => {
    (mockListeners[name] ??= new Set()).add(fn);
    return { remove: () => mockListeners[name].delete(fn) };
  },
};
const send = (name: string, payload: unknown) =>
  act(async () => {
    [...(mockListeners[name] ?? [])].forEach((fn) => fn(payload));
  });
const layout = (width: number, height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });
const lay = (id: string, width: number, height: number) => fireEvent(screen.getByTestId(id), 'layout', layout(width, height));
const turn = () => StyleSheet.flatten(screen.getByTestId('media-frame').props.style).transform[0].rotate;

beforeEach(() => {
  Object.assign(mockPlayer, { playing: true, muted: false, currentTime: 0, duration: 100 });
});

jest.mock('expo-video', () => {
  const { View } = require('react-native');
  return {
    useVideoPlayer: jest.fn(() => mockPlayer),
    VideoView: (props: { testID?: string }) => <View testID={props.testID} />,
  };
});
jest.mock('../../lib/files/fileActions', () => ({
  saveToPhotos: jest.fn(),
  shareFile: jest.fn(),
  copyText: jest.fn(),
  downloadToCache: jest.fn(),
}));

const file = (name: string, kind: FileEntry['kind'], size = 100): FileEntry => ({
  name,
  path: `posts/${name}`,
  kind,
  size,
  modified: 1000,
});

const cached = (name: string) => ({ uri: `file:///cache/bridge_files/${name}` }) as unknown as File;

const fakeActions = () => ({
  saveToPhotos: jest.fn(async () => {}),
  shareFile: jest.fn(async () => {}),
  copyText: jest.fn(async () => {}),
  downloadToCache: jest.fn(async (_root: string, entry: FileEntry) => cached(entry.name)),
});

it('plays a video and saves it to Photos', async () => {
  const actions = fakeActions();
  await render(<FileViewer root="outputs" entry={file('gpt.mp4', 'video')} fileActions={actions} />);
  await lay('media-stage', 390, 600);
  expect(screen.getByTestId('file-video')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('file-save'));
  await waitFor(() => expect(screen.getByText('Saved to Photos.')).toBeOnTheScreen());
  expect(actions.saveToPhotos).toHaveBeenCalledWith('outputs', expect.objectContaining({ name: 'gpt.mp4' }));
});

it('shows a text file and copies it, with no Save button', async () => {
  const actions = fakeActions();
  const loadText = jest.fn(async () => 'The T in ChatGPT.');
  await render(<FileViewer root="outputs" entry={file('post.txt', 'text')} fileActions={actions} loadText={loadText} />);
  expect(await screen.findByText('The T in ChatGPT.')).toBeOnTheScreen();
  expect(screen.queryByTestId('file-save')).toBeNull();
  await fireEvent.press(screen.getByTestId('file-copy'));
  await waitFor(() => expect(actions.copyText).toHaveBeenCalledWith('The T in ChatGPT.'));
  expect(await screen.findByText('Copied.')).toBeOnTheScreen();
});

it('does not download a text file that is too big to preview', async () => {
  const loadText = jest.fn();
  await render(
    <FileViewer root="outputs" entry={file('big.log', 'text', 5 * 1024 * 1024)} fileActions={fakeActions()} loadText={loadText} />,
  );
  expect(screen.getByText(/too big to preview/)).toBeOnTheScreen();
  expect(loadText).not.toHaveBeenCalled();
});

it('shows a PDF in place from its downloaded copy', async () => {
  const actions = fakeActions();
  await render(<FileViewer root="outputs" entry={file('report.pdf', 'pdf')} fileActions={actions} />);
  const pdf = await screen.findByTestId('file-pdf');
  expect(pdf.props.source).toEqual({ uri: 'file:///cache/bridge_files/report.pdf' });
  expect(actions.downloadToCache).toHaveBeenCalledWith('outputs', expect.objectContaining({ name: 'report.pdf' }));
  expect(screen.queryByTestId('file-save')).toBeNull(); // a PDF isn't a photo
});

it('a PDF that fails to download says why and can retry', async () => {
  const actions = fakeActions();
  actions.downloadToCache.mockRejectedValueOnce(new Error('Bridge returned 404.'));
  await render(<FileViewer root="outputs" entry={file('report.pdf', 'pdf')} fileActions={actions} />);
  expect(await screen.findByText('Bridge returned 404.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('pdf-retry'));
  expect(await screen.findByTestId('file-pdf')).toBeOnTheScreen();
  expect(actions.downloadToCache).toHaveBeenCalledTimes(2);
});

it('a PDF the web view cannot show offers Retry', async () => {
  const actions = fakeActions();
  await render(<FileViewer root="outputs" entry={file('report.pdf', 'pdf')} fileActions={actions} />);
  const pdf = await screen.findByTestId('file-pdf');
  await waitFor(() => pdf.props.onError({ nativeEvent: { description: '' } }));
  expect(await screen.findByText('Couldn’t show this PDF. Use Share.')).toBeOnTheScreen();
  expect(screen.getByTestId('pdf-retry')).toBeOnTheScreen();
});

it('does not download a PDF that is too big to preview', async () => {
  const actions = fakeActions();
  await render(<FileViewer root="outputs" entry={file('huge.pdf', 'pdf', 200 * 1024 * 1024)} fileActions={actions} />);
  expect(screen.getByText(/too big to preview/)).toBeOnTheScreen();
  expect(actions.downloadToCache).not.toHaveBeenCalled();
});

it('shares a PDF and shows an error when sharing fails', async () => {
  const actions = fakeActions();
  actions.shareFile.mockRejectedValueOnce(new Error('Sharing is not available on this device.'));
  await render(<FileViewer root="outputs" entry={file('report.pdf', 'pdf')} fileActions={actions} />);
  await screen.findByTestId('file-pdf');
  await fireEvent.press(screen.getByTestId('file-share'));
  expect(await screen.findByText('Sharing is not available on this device.')).toBeOnTheScreen();
});

it('other files still offer Share only', async () => {
  await render(<FileViewer root="outputs" entry={file('data.zip', 'other')} fileActions={fakeActions()} />);
  expect(screen.getByText('data.zip')).toBeOnTheScreen();
  expect(screen.getByText(/Open it with Share/)).toBeOnTheScreen();
});

it('shows the small thumbnail at once, then the full image over it (bridge ticket 36)', async () => {
  await render(<FileViewer root="outputs" entry={file('cover.png', 'image')} fileActions={fakeActions()} />);
  await lay('media-stage', 390, 600);
  const thumb = screen.getByTestId('file-image-thumb');
  const full = screen.getByTestId('file-image');
  expect(thumb.props.source.uri).toContain('/files/thumb?root=outputs&path=posts%2Fcover.png&v=1000');
  expect(full.props.source.uri).toContain('/files/raw?root=outputs&path=posts%2Fcover.png&v=1000');
  expect(full.props.source.cache).toBe('force-cache');
  await fireEvent(full, 'load', { nativeEvent: { source: { width: 1600, height: 900 } } });
  expect(screen.queryByTestId('file-image-thumb')).toBeNull();
});

it('an image opened from a chat path, with no known version, is not kept', async () => {
  await render(<FileViewer root="outputs" entry={{ ...file('cover.png', 'image'), modified: 0 }} fileActions={fakeActions()} />);
  await lay('media-stage', 390, 600);
  const full = screen.getByTestId('file-image');
  expect(full.props.source.uri).not.toContain('v=');
  expect(full.props.source.cache).toBeUndefined();
});

describe('zoom, turn and full screen (ticket 40)', () => {
  const openVideo = async () => {
    await render(<FileViewer root="outputs" entry={file('clip.mp4', 'video')} fileActions={fakeActions()} />);
    await lay('media-stage', 390, 600);
  };
  const track = (width: number, height: number) => ({ availableVideoTracks: [{ size: { width, height } }], duration: 100 });

  it('an image pinch zooms, keeps its detail, and turns a quarter at a time', async () => {
    await render(<FileViewer root="outputs" entry={file('cover.png', 'image')} fileActions={fakeActions()} />);
    await lay('media-stage', 390, 600);
    expect(screen.getByTestId('media-zoom').props.maximumZoomScale).toBe(6);
    expect(StyleSheet.flatten(screen.getByTestId('file-image').props.style)).toMatchObject({ width: 1170, height: 1800 });
    expect(turn()).toBe('0deg');
    await fireEvent.press(screen.getByTestId('media-rotate'));
    expect(turn()).toBe('90deg');
    expect(StyleSheet.flatten(screen.getByTestId('media-frame').props.style)).toMatchObject({ width: 600, height: 390 });
  });

  it('a wide video opens full screen sideways, and closes back upright', async () => {
    await openVideo();
    await send('sourceLoad', track(1920, 1080));
    await fireEvent.press(screen.getByTestId('media-enter-full'));
    await lay('media-stage', 390, 844);
    expect(turn()).toBe('90deg');
    await fireEvent.press(screen.getByTestId('media-exit-full'));
    await lay('media-stage', 390, 600);
    expect(turn()).toBe('0deg');
  });

  it('an upright iPhone video, stored sideways, stays upright', async () => {
    mockPlayer.generateThumbnailsAsync.mockResolvedValueOnce([{ width: 90, height: 160 }]);
    await openVideo();
    await send('sourceLoad', track(1920, 1080));
    await fireEvent.press(screen.getByTestId('media-enter-full'));
    await lay('media-stage', 390, 844);
    expect(turn()).toBe('0deg');
  });

  it('plays, pauses, skips, drags and mutes', async () => {
    await openVideo();
    await fireEvent.press(screen.getByTestId('video-play'));
    expect(mockPlayer.pause).toHaveBeenCalled();
    await send('playingChange', { isPlaying: false });
    await fireEvent.press(screen.getByTestId('video-play'));
    expect(mockPlayer.play).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('video-forward'));
    expect(mockPlayer.currentTime).toBe(10);
    await lay('video-scrubber', 200, 36);
    await fireEvent(screen.getByTestId('video-scrubber'), 'responderGrant', { nativeEvent: { locationX: 20 } });
    await fireEvent(screen.getByTestId('video-scrubber'), 'responderRelease', { nativeEvent: { locationX: 100 } });
    expect(mockPlayer.currentTime).toBe(50);
    await send('timeUpdate', { currentTime: 75 });
    expect(screen.getByTestId('video-time')).toHaveTextContent('1:15');
    await fireEvent.press(screen.getByTestId('video-mute'));
    expect(mockPlayer.muted).toBe(true);
  });

  it('hides the buttons while a video plays, and a tap brings them back', async () => {
    jest.useFakeTimers();
    try {
      await openVideo();
      await act(async () => jest.advanceTimersByTime(2000));
      await fireEvent(screen.getByTestId('video-forward'), 'touchEnd'); // still in use
      await act(async () => jest.advanceTimersByTime(2000));
      expect(screen.getByTestId('media-rotate')).toBeOnTheScreen();
      await act(async () => jest.advanceTimersByTime(1100));
      expect(screen.queryByTestId('media-rotate')).toBeNull();
      await fireEvent.press(screen.getByTestId('media-tap'), { nativeEvent: { locationX: 5, locationY: 5 } });
      await act(async () => jest.advanceTimersByTime(300));
      expect(screen.getByTestId('media-rotate')).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  it('says so when a video cannot play', async () => {
    await openVideo();
    await send('statusChange', { status: 'error', error: { message: 'Cannot Decode' } });
    expect(screen.getByText('Cannot Decode')).toBeOnTheScreen();
  });
});
