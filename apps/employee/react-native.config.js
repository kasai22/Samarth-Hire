// Native autolinking overrides (read by Expo autolinking during prebuild / EAS Build).
module.exports = {
  dependencies: {
    // MSG91 OTP widget SDK (D-119): only its JavaScript OTPWidget API is used, which calls MSG91 over
    // HTTPS and falls back to fetch when the native module is absent. Its Android/iOS code (biometric
    // prompts and a raw-socket HTTP client that bypasses cleartext rules) is not compiled in.
    '@msg91comm/sendotp-react-native': { platforms: { android: null, ios: null } },
  },
};
