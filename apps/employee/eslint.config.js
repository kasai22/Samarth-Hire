// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  { ignores: ['dist/*', '.expo/*', 'android/*', 'ios/*'] },
  {
    // eslint-plugin-react cannot auto-detect the version under ESLint 10 (context.getFilename removed).
    settings: { react: { version: '19.3' } },
    rules: {
      // Secrets must never be bundled: only EXPO_PUBLIC_* may be read in app code.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "MemberExpression[object.object.name='process'][object.property.name='env'][property.name!=/^(EXPO_PUBLIC_|APP_VARIANT$|NODE_ENV$)/]",
          message: 'Only EXPO_PUBLIC_* variables may be read in the app bundle.',
        },
      ],
    },
  },
]);
