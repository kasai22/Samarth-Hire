# Samarth Hire employee app (Android)

Expo SDK 58 · Expo Router · React Native 0.88. Android only (PRD §3.2); no Android Studio needed.
EAS project: **@samarthapp/employee** (`e6224dbf-6a11-4961-975b-da6e9b4dfa33`, stored in
`app.json → extra.eas.projectId`).

## Layout

| Path                           | What                                                                                               |
| ------------------------------ | -------------------------------------------------------------------------------------------------- |
| `src/app/`                     | Routes only (every file is a screen). `(tabs)/` = Home · Find Jobs · My Applications · My Profile. |
| `src/ui/`                      | Design-system components for Android (`primitives.tsx`, `chrome.tsx`: AppBar, BottomNav).          |
| `src/theme/`                   | `@samarth/design-tokens` → React Native (colours light/dark, type styles, embedded Noto fonts).    |
| `src/providers/`               | Theme + language (English/Telugu via `use-intl` and `@samarth/i18n`).                              |
| `src/lib/supabase.ts`          | The only Supabase client: publishable key, session encrypted at rest.                              |
| `src/lib/encrypted-storage.ts` | AES-256-GCM per item; key in SecureStore (Android Keystore), ciphertext in expo-sqlite.            |

## Configuration

`EXPO_PUBLIC_*` values are compiled into the APK, so only public values belong there. A
secret/service-role key is refused at runtime (`src/lib/env.ts`) and by lint.

- **Local:** `.env.local` (copy `.env.example`): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`
  (the `sb_publishable_…` key), `EXPO_PUBLIC_APP_ENV`.
- **EAS cloud builds:** `.env.local` is not uploaded. The same names are set as EAS environment variables
  for the `development` and `preview` environments (`npx eas-cli@latest env:list development`).
  `production` is intentionally empty until a production Supabase project exists.

## Build variants (`eas.json` + `app.config.ts`)

| Profile       | Output           | App name          | Android package                   | Use                                      |
| ------------- | ---------------- | ----------------- | --------------------------------- | ---------------------------------------- |
| `development` | APK, internal    | Samarth (Dev)     | `samarth.hire.app.dev`            | Dev client: loads JS from your computer. |
| `preview`     | APK, internal    | Samarth (Preview) | `samarth.hire.app.preview`        | Testers; standalone.                     |
| `production`  | AAB (Play Store) | Samarth           | `samarth.hire.app`                | Release; version code auto-increments.   |

All three install side by side.

## Commands (from `apps/employee`)

```sh
pnpm build:dev        # EAS cloud development build (APK). Install it on the phone once.
pnpm start            # Metro for the dev client; scan the QR code with the installed dev build
pnpm typecheck && pnpm lint && pnpm test
pnpm doctor           # expo-doctor
```

Expo Go cannot run this app (it uses native modules: SecureStore, SQLite, crypto, embedded fonts).

Phone sign-in on the development Supabase project uses the test numbers in
`supabase/README.md` (`+91 99999 00001`, OTP `123456`); no SMS is ever sent.
