// Manual mock, auto-applied by Jest for node modules.
module.exports = {
  AVAudioSessionCategory: { playAndRecord: 'playAndRecord' },
  AVAudioSessionCategoryOptions: {
    defaultToSpeaker: 'defaultToSpeaker',
    allowBluetooth: 'allowBluetooth',
    allowBluetoothA2DP: 'allowBluetoothA2DP',
    mixWithOthers: 'mixWithOthers',
    duckOthers: 'duckOthers',
  },
  AVAudioSessionMode: { default: 'default' },
  ExpoSpeechRecognitionModule: {
    getPermissionsAsync: jest.fn(async () => ({ granted: true })),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    start: jest.fn(),
    abort: jest.fn(),
    stop: jest.fn(),
    setCategoryIOS: jest.fn(),
    getAudioSessionCategoryAndOptionsIOS: jest.fn(() => ({ category: 'playback', categoryOptions: [], mode: 'default' })),
    supportsOnDeviceRecognition: jest.fn(() => false),
  },
};
