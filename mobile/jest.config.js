module.exports = {
  preset: '@react-native/jest-preset',
  testTimeout: 15000,
  // Several native libraries ship untranspiled ESM; let Babel transform them so
  // the App render smoke test can load the full screen tree.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@inoxialabs|@dawidzawada|@sfourdrinier|react-native-.*)/)',
  ],
};
