// Every test starts with empty phone storage and no in-memory cache
// (1.13.0), so a chat or session list kept by one test never shows up in
// the next.
const storage = require('@react-native-async-storage/async-storage');
const { clearMemoryCache } = require('./src/lib/localCache');

beforeEach(async () => {
  await (storage.default ?? storage).clear();
  clearMemoryCache();
});
