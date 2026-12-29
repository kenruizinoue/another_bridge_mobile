// Manual mock, auto-applied by Jest for node modules.
module.exports = {
  AVAudioSessionCategory: { playAndRecord: 'playAndRecord' },
  AVAudioSessionCategoryOptions: { defaultToSpeaker: 'defaultToSpeaker', allowBluetooth: 'allowBluetooth' },
  AVAudioSessionMode: { default: 'default' },
  ExpoSpeechRecognitionModule: {
    getPermissionsAsync: jest.fn(async () => ({ granted: true })),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    start: jest.fn(),
    abort: jest.fn(),
    stop: jest.fn(),
    supportsOnDeviceRecognition: jest.fn(() => false),
  },
};
