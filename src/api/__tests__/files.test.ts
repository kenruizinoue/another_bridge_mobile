// Bridge ticket 36: thumbnails and versioned image URLs. The key stays in
// headers, never in a URL.
import { fileSource, fileUrl, imageSource, thumbSource, thumbUrl } from '../files';

jest.mock('../client', () => ({
  BRIDGE_URL: 'https://mac.example',
  apiGet: jest.fn(),
  bridgeHeaders: () => ({ 'X-Coder-Key': 'k' }),
}));

it('builds thumb and raw URLs with the version when it is known', () => {
  expect(thumbUrl('outputs', 'reel/a b.png', 1764500000.5)).toBe(
    'https://mac.example/files/thumb?root=outputs&path=reel%2Fa%20b.png&v=1764500000.5',
  );
  expect(fileUrl('outputs', 'reel/a.png', 7)).toBe('https://mac.example/files/raw?root=outputs&path=reel%2Fa.png&v=7');
});

it('leaves the version out when it is unknown', () => {
  expect(thumbUrl('outputs', 'a.png')).toBe('https://mac.example/files/thumb?root=outputs&path=a.png');
  expect(fileUrl('outputs', 'a.png', 0)).toBe('https://mac.example/files/raw?root=outputs&path=a.png');
  expect(thumbUrl('outputs', 'a.png', null)).toBe('https://mac.example/files/thumb?root=outputs&path=a.png');
});

it('a versioned image is kept on the phone, an unversioned one is not', () => {
  expect(thumbSource('outputs', 'a.png', 5)).toEqual({
    uri: 'https://mac.example/files/thumb?root=outputs&path=a.png&v=5',
    headers: { 'X-Coder-Key': 'k' },
    cache: 'force-cache',
  });
  expect(imageSource('outputs', 'a.png', 0)).toEqual({
    uri: 'https://mac.example/files/raw?root=outputs&path=a.png',
    headers: { 'X-Coder-Key': 'k' },
  });
});

it('the video source stays plain', () => {
  expect(fileSource('outputs', 'clip.mp4')).toEqual({
    uri: 'https://mac.example/files/raw?root=outputs&path=clip.mp4',
    headers: { 'X-Coder-Key': 'k' },
  });
});
