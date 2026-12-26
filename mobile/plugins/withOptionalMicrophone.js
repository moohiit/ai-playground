// Expo config plugin: the microphone is optional hardware.
//
// expo-speech-recognition adds the RECORD_AUDIO permission for voice entry.
// With no <uses-feature> saying otherwise, Google Play reads that permission
// as "this app needs a microphone" and hides the app from devices that have
// none. Build 21 (1.18.0) listed android.hardware.microphone as a required
// feature and lost 8 device models that 1.17.0 supported (3 phones, 4
// tablets, 1 TV).
//
// Voice is only one way to fill the AI box, so the hardware is declared as
// not required. Devices without a microphone get the app again, and the
// Speak button there reports that voice typing could not start.
const { withAndroidManifest } = require("expo/config-plugins");

const FEATURE = "android.hardware.microphone";

module.exports = function withOptionalMicrophone(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const features = (manifest["uses-feature"] = manifest["uses-feature"] || []);
    const existing = features.find((f) => f.$ && f.$["android:name"] === FEATURE);
    if (existing) {
      existing.$["android:required"] = "false";
    } else {
      features.push({ $: { "android:name": FEATURE, "android:required": "false" } });
    }
    return cfg;
  });
};
