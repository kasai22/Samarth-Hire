// Expo's default Metro config, plus Sentry's debug IDs: each bundle and its source map carry the same
// id, so crash reports can be matched to the uploaded source map. Nothing is sent at build time
// unless the Sentry build plugin is configured (app.config.ts, sentryPlugin).
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
