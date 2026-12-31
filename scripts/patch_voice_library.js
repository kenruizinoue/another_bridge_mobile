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

// It also makes the voice on one core. The iPhone has two fast ones, and the
// first sound waits for the first piece (1.35.1).
const MODEL = path.join(path.dirname(FILE), 'ViewModel.swift');
const ONE_CORE = 'sherpaOnnxOfflineTtsModelConfig(vits: vitsConfig)';
const TWO_CORES = 'sherpaOnnxOfflineTtsModelConfig(vits: vitsConfig, numThreads: 2)';
const model = fs.readFileSync(MODEL, 'utf8');
if (!model.includes(TWO_CORES)) {
  if (model.split(ONE_CORE).length !== 2) {
    console.error('patch_voice_library: the library changed, look at its model config again');
    process.exit(1);
  }
  fs.writeFileSync(MODEL, model.replace(ONE_CORE, TWO_CORES));
  console.log('patch_voice_library: two cores');
}

// Apple's recognizer gave up when the sound moved (car Bluetooth) while the
// app was behind another one. Talk mode listens there now (1.39.0), so it
// tries the new route first, as it does in front.
const SPEECH = path.join(__dirname, '../node_modules/expo-speech-recognition/ios/ExpoSpeechRecognizer.swift');
const IN_FRONT = 'guard appState == .active else {';
const ANYWHERE = 'guard appState == .active || restartAudioEngineForRouteChange() else {';
const speech = fs.readFileSync(SPEECH, 'utf8');
if (!speech.includes(ANYWHERE)) {
  if (speech.split(IN_FRONT).length !== 2) {
    console.error('patch_voice_library: the speech library changed, look at its route change again');
    process.exit(1);
  }
  fs.writeFileSync(
    SPEECH,
    speech
      .replace(IN_FRONT, ANYWHERE)
      .replace('guard !restartAudioEngineForRouteChange() else {', 'guard appState == .active, !restartAudioEngineForRouteChange() else {'),
  );
  console.log('patch_voice_library: route changes behind other apps');
}
