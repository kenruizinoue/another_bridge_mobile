import { readFileSync } from 'fs';

// Without scripts/patch_voice_library.js, loading a Neural voice turns the
// mic off while Ken talks (1.28.2).
it('loading a Neural voice opens no audio player', () => {
  const swift = readFileSync(
    'node_modules/react-native-sherpa-onnx-offline-tts/ios/SherpaOnnxOfflineTts.swift',
    'utf8',
  );
  const start = swift.indexOf('func initializeTTS');
  const load = swift.slice(start, swift.indexOf('@objc', start));
  expect(load).toContain('createOfflineTts');
  expect(load).not.toContain('AudioPlayer(');
});
