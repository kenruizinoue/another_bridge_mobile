// The Neural voice library opens its own audio player as soon as a voice
// loads, and that player switches the iPhone to playback only: the mic goes
// silent while Ken talks (1.28.2). The app plays the files itself, so the
// player is made only if someone asks the library to play. Runs after every
// npm install; safe to run twice.
const fs = require('fs');
const path = require('path');

const FILE = path.join(
  __dirname,
  '../node_modules/react-native-sherpa-onnx-offline-tts/ios/SherpaOnnxOfflineTts.swift',
);
const MARK = '// another_bridge: no player until it is asked to play';
const MAKE = `        self.realTimeAudioPlayer = AudioPlayer(sampleRate: sampleRate, channels: AVAudioChannelCount(channels))
        self.realTimeAudioPlayer?.delegate = self // Set delegate to receive volume updates
`;
const GUARD = '        guard tts != nil, let player = realTimeAudioPlayer else {';
const LAZY = `        if tts != nil && realTimeAudioPlayer == nil {
            realTimeAudioPlayer = AudioPlayer(sampleRate: currentSampleRate, channels: AVAudioChannelCount(currentChannels))
            realTimeAudioPlayer?.delegate = self
        }
`;

const source = fs.readFileSync(FILE, 'utf8');
if (!source.includes(MARK)) {
  for (const part of [MAKE, GUARD]) {
    if (source.split(part).length !== 2) {
      console.error('patch_voice_library: the library changed, look at its AudioPlayer again');
      process.exit(1);
    }
  }
  fs.writeFileSync(FILE, source.replace(MAKE, `        ${MARK}\n`).replace(GUARD, LAZY + GUARD));
  console.log('patch_voice_library: done');
}
