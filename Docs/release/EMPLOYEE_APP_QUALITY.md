# Employee Android app: accessibility, performance, Android quality and branding

Release Phase 3 audit of `apps/employee` (Expo SDK 58, React Native 0.88, Android only).
Date: 2026-12-06. Automated checks are in the repository; anything marked **manual** needs a
person with a phone and is listed in `HUMAN_ACTIONS_REQUIRED.md`.

## 1. Branding: no Expo defaults

| Item | Finding |
|---|---|
| App name | "Samarth" in production; "Samarth (Dev)" and "Samarth (Preview)" for internal builds (`app.config.ts`), so all three can be installed side by side. |
| Package ID | `samarth.hire.app` (`.dev` / `.preview` suffixes for internal builds). |
| Launcher icon | Samarth "S" mark on cream (`icon.png`); adaptive icon with foreground, background and **monochrome** layers (Android 13 themed icons). |
| Splash | Samarth mark on cream (light) and on dark green-black (dark), via `expo-splash-screen`. |
| Notification icon | White silhouette (`notification-icon.png`), tinted brand green `#013a22`. Android requires a single-colour icon here. |
| Fonts | Noto Sans and Noto Sans Telugu embedded at build time (no runtime download). |
| Template leftovers | None found: no template screens, components or images (searched for HelloWave, ParallaxScrollView, react-logo, "explore" and "Welcome to Expo"). |
| EAS slug | `employee` (internal; not shown to users). Changing it would unlink the EAS project, so it stays. |

## 2. Accessibility (WCAG 2.2 AA, Android TalkBack)

**Automated checks (in CI):**
- `src/theme/contrast.test.ts`: 22 text and UI colour pairs, in light and dark themes (44 checks).
  Text meets at least 4.5:1, and input borders and the focus ring at least 3:1. All pass.
- `packages/design-tokens` tests: candidate body text is at least 16px, the Telugu caption at
  least 13px, and Android sizing rules hold.
- Static audit of every `Pressable`, `TextInput`, `Switch` and `Image` (results below).

**Findings and fixes in this phase:**

| # | Finding | Fix |
|---|---|---|
| A1 | Sheet and picker backdrops (tap outside to close) had a label but no role, so TalkBack read them as plain text. | `accessibilityRole="button"` added (`ui/chrome.tsx`, `ui/forms.tsx`). |
| A2 | Option chips, the language switch and segmented tabs are 40dp tall, under the 48dp Android touch target. | `hitSlop` of 4dp above and below brings the touch area to 48dp without changing the design (`ui/forms.tsx`, `ui/primitives.tsx`). |

**Already in place (verified):**
- Every interactive element has a role, and a label where it has no visible text: buttons, radios, checkboxes, tabs, switch and search.
- 18 screen headings use `accessibilityRole="header"`.
- Errors and async results are announced through `accessibilityLiveRegion="polite"` (OTP, apply, payout, notifications, job search, form errors).
- Text scales with the system font size (no `allowFontScaling={false}` anywhere).
- The Telugu UI sets `accessibilityLanguage` so TalkBack switches voice.
- The OTP boxes are hidden from TalkBack in favour of the single labelled input.
- The logo image has a label.

**Manual checks before launch (need a device):**
1. TalkBack pass through sign-in, onboarding (15 steps), job search and apply, My Applications, Rewards and payout, and account deletion, in both English and Telugu.
2. System font size at the largest setting and display size at the largest: no clipped or overlapping text, especially in Telugu (taller line height).
3. Dark theme on a real AMOLED phone.
4. Keyboard and switch access on the onboarding forms.

## 3. Performance

| Area | State |
|---|---|
| Rendering | React Compiler enabled (`experiments.reactCompiler`), so components are memoised automatically. |
| Lists | Job search uses a virtualised `FlatList` with stable keys, paging (`onEndReached`) and pull to refresh. Home shows bounded sections. |
| Data | TanStack Query with a 30 s stale time, retry only on network errors, no retry on writes. Session state is cached. |
| JS engine | Hermes (SDK default). |
| Assets | Fonts embedded; one raster logo, through `expo-image`. |
| Startup | The splash stays up until the session state is known, so there is no flash of the wrong screen. Fonts are embedded, so there is no font loading wait. |

**Manual or to decide:**
- Measure cold start and job-list scrolling on a low-end Android phone (2–3 GB RAM, Android 10–11), which is typical for the target users. Record the results in the release checklist.
- **R8 code shrinking** (`expo-build-properties`: `enableMinifyInReleaseBuilds`, `enableShrinkResourcesInReleaseBuilds`) would reduce the app size. It is not enabled, because it can break native modules and can only be verified on a release build on a device. Try it on a preview build first.
- `@expo/ui`, `expo-symbols` and `expo-glass-effect` came from the template and are not imported by app code. They are optional peers of `expo-router`, so remove them only together with a preview-build check.

## 4. Android quality

| Item | State |
|---|---|
| Permissions | Final list, checked against the generated manifest and the native libraries' manifests (release Phase 7): `INTERNET`, `ACCESS_NETWORK_STATE`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED` and `POST_NOTIFICATIONS` (Android 13+, asked only when the person taps the in-app "turn on notifications" prompt), plus the push permissions Firebase Cloud Messaging adds at build time. **Correction:** the Expo template and `expo-file-system` / `expo-image` also requested `READ_EXTERNAL_STORAGE` and `WRITE_EXTERNAL_STORAGE`; they are now blocked, since the CV is picked through the system picker and copied into the app's cache, which needs no permission (confirm CV upload on a device). `RECORD_AUDIO` and `SYSTEM_ALERT_WINDOW` are blocked. No location, camera or contacts. |
| Backup | `allowBackup: false`, so session tokens in secure storage and the encrypted cache never go to cloud backup. |
| Secrets | Only public `EXPO_PUBLIC_*` values are in the bundle (`scripts/check-client-secrets.mjs` in CI). FCM uses `google-services.json` from an EAS file variable. No Firebase service-account key is in the app. |
| Back navigation | Predictive back is disabled until it has been tested with the onboarding flow. The system back button works on every screen (Expo Router stack). |
| Edge-to-edge | SDK default; safe-area insets are applied in the app bar, sheets and tab bar. |
| Dark theme | `userInterfaceStyle: automatic` with design-system dark tokens. |
| Deep links | Scheme `samarth` (production), used for notification links, referral codes (`samarth://r/<code>`) and jobs (`samarth://job/<id>`). Links are validated before navigating (`lib/notification-link.ts`, `lib/pending-job.ts`). A job link opened while signed out or onboarding is kept and opened once the marketplace is available. **Shared messages carry the Google Play link** (`lib/store-link.ts`), because WhatsApp does not make custom schemes tappable; verified https links (App Links) need the website domain and the Play signing certificate. |
| Builds | EAS profiles for development (dev client APK), preview (internal APK) and production (AAB with remote version code, auto-incremented). **No production build has been made, and no signing key created or uploaded** (needs approval; see HUMAN_ACTIONS). |
| Target SDK | The Expo SDK 58 default. Confirm in the first production build log that it meets Google Play's current target API requirement. |

## 5. Telugu

All Telugu text is machine-drafted and **not reviewed**. The review package for the native
reviewer is in `Docs/release/telugu-review/`. That package covers 490 candidate-app strings, 96
shared strings and 933 employer-portal strings.
