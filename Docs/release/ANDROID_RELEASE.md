# Android release preparation (candidate app)

Written for: the engineer preparing the Play Store release, and the owner who holds the Google
Play developer account.

**State on 2026-12-06:**
- No production build has been made.
- No signing credentials have been created.
- Nothing has been uploaded to Google Play.

Each of those needs the owner's approval. This document prepares everything up to that point.

## 1. Identity and versioning

| Item | Value | Where | State |
|---|---|---|---|
| Application ID | `samarth.hire.app` | `app.json` `android.package` | Confirmed 2026-12-11 (D-62). **Permanent once uploaded.** |
| Internal builds | `…employee.dev`, `…employee.preview` | `app.config.ts` | Installable side by side with production |
| App name | "Samarth" (production), "Samarth (Dev)", "Samarth (Preview)" | `app.config.ts` | Done |
| Version name | `1.0.0` | `app.json` `version` | Set for the release candidate in Phase 7 |
| Version code | Managed by EAS (`appVersionSource: remote`, `autoIncrement` on production) | `eas.json` | Done; never set by hand |
| Deep-link scheme | `samarth` (production), `samarth-preview`, `samarth-dev` | `app.config.ts` | Done |
| EAS project | `@samarthapp/employee`, id `e6224dbf-…` | `app.json` `extra.eas` | Exists |

The version shown in the app (Profile) and sent with analytics and push registration now comes
from `app.json`. Analytics previously sent a fixed `0.1.0`; that was fixed in Phase 7.

## 2. Icon and splash (brand assets, unchanged)

- Launcher icon: `assets/images/icon.png`. Adaptive icon: foreground, background and monochrome
  layers (Android 13 themed icons).
- Splash: Samarth mark on cream (`#fcf7ef`), dark variant on `#0f1914` (`expo-splash-screen`).
- Notification icon: white silhouette, tinted `#013a22`.
- **Before upload:** check the adaptive icon in the Play Console preview (circle, squircle and
  rounded square masks) and on a device with themed icons on.

## 3. Permissions (checked against the generated manifest in Phase 7)

| Permission | Why | Runtime prompt |
|---|---|---|
| `INTERNET`, `ACCESS_NETWORK_STATE` | Everything the app does | No |
| `POST_NOTIFICATIONS` | Job alerts and application updates (Android 13+) | Yes: only after the person taps "turn on notifications" |
| `RECEIVE_BOOT_COMPLETED`, `VIBRATE` | Notification delivery (expo-notifications) | No |
| FCM permissions added at build time (`com.google.android.c2dm.permission.RECEIVE`, `WAKE_LOCK`) | Push delivery | No |

**Blocked** (removed from the merged manifest): `RECORD_AUDIO`, `SYSTEM_ALERT_WINDOW`,
`READ_EXTERNAL_STORAGE` and `WRITE_EXTERNAL_STORAGE`. The storage permissions came from the Expo
template and two libraries. The CV is chosen with the system document picker and copied into the
app's cache, which needs no permission. **Confirm a CV upload on a real device in the preview
build** (Android 10 and Android 14).

After the first production build, list the final permissions from the build (EAS build page, or
`aapt dump permissions` on the AAB's base APK) and check them against this table.

## 4. Firebase (push)

1. The owner creates the Firebase project (Google account owned by Samarth, not a personal one).
2. Add the Android app `samarth.hire.app`. Add the `.preview` package too, to test push on
   preview builds.
3. Download `google-services.json`. Store it as the EAS **file** environment variable
   `GOOGLE_SERVICES_JSON` for `preview` and `production`. Do not commit it.
4. Create an FCM v1 service-account key and upload it with `eas credentials` → Android → Push
   notifications. **Never** put this key in the app, the portal or the repository.
5. Set `PUSH_PROVIDER=expo` on the portal and switch the scheduler on (`INTEGRATIONS.md` §3, §6).

## 5. Build profiles (`eas.json`)

| Profile | Output | Distribution | Environment |
|---|---|---|---|
| `development` | APK with dev client | Internal (EAS link) | `development` |
| `preview` | APK | Internal (EAS link), for testers | `preview` |
| `production` | AAB, version code auto-incremented | Google Play | `production` |

**Build image:** every profile builds on `ubuntu-26.04-jdk-17-ndk-r27b-sdk-58`, the EAS image made
for Expo SDK 58 (`build.base.android.image`). It is pinned by its full name because the `latest`
and `sdk-XX` aliases move: on 2026-12-11 `latest` still pointed at the SDK 57 image. Change it
together with each Expo SDK upgrade, using the image list at
https://docs.expo.dev/build-reference/infrastructure/.

`submit.production` is pinned to the **internal testing track as a draft**. A mistaken
`eas submit` therefore cannot publish to the public; promoting a release is always a deliberate
step in the Play Console.

**Signing (needs owner approval, not done):**
- On the first `eas build --profile production`, EAS offers to generate an upload keystore and
  stores it in Expo's credential service.
- Enrol in **Play App Signing** when creating the app in the Play Console. Google then holds the
  app-signing key, and a lost upload key can be reset.
- Keep two people with access to the Expo account and the Play Console.

## 6. Play Console setup (owner)

| Item | Source |
|---|---|
| Developer account (organisation) | Owner. The organisation name shown as developer is a D-62 decision. |
| Store listing text | `android/STORE_LISTING.md` (draft) |
| Screenshots | §7 |
| Data safety form | `android/DATA_SAFETY.md` (draft for Legal) |
| Privacy policy URL | Required. The approved privacy notice published at a stable https URL (D-44). |
| Account deletion URL | **Required by Google Play** for apps with accounts: a web page explaining how to delete the account and data without the app (for example the support email with the steps). The in-app "Delete account" flow also exists. |
| Content rating questionnaire | Owner. A job app with user-generated job posts, no violence or gambling. |
| Target audience | 18+ (the app requires an "I am 18 or older" confirmation, D-68) |
| Ads | None |
| App access | Reviewers need a way to sign in: give Google a test number with a fixed OTP **in a review-only project**, or a reviewer account. Never a real person's number. |
| Government ID / financial features declarations | Not applicable (no loans or payments by candidates; rewards are paid manually by UPI) |

## 7. Screenshots (to capture from the preview build)

Phone screenshots, 1080×1920 or larger, both languages, using synthetic data only. No real
people's names, numbers or CVs.
1. Welcome or language choice (Telugu and English side by side).
2. Job search with filters.
3. Job details with the Apply button.
4. Apply sheet showing what is shared with the employer.
5. My Applications with statuses.
6. Rewards (only if the programme launches with the app, D-67).
7. Profile.

A 1024×500 feature graphic in brand colours, made from the existing brand assets.

## 8. Internal testing release checklist

- [ ] Preview build installed on at least three phones: low-end (2–3 GB RAM, Android 10–11), mid
      range (Android 13–14), and one with Telugu as the system language
- [ ] Sign-in with a test number; onboarding completed; job search, save, apply, track
- [ ] CV upload and replacement (after the storage permission change)
- [ ] Notifications: prompt appears only after tapping; a test push arrives and opens the right screen
- [ ] Referral and job shares (WhatsApp and the share sheet) carry the Play Store link and the
      referral code; the link opens the Play listing
- [ ] A `samarth://job/<id>` link opened while signed out opens that job after sign-in, and a
      `samarth://r/<code>` link pre-fills the referral step
- [ ] TalkBack pass and largest font size (`EMPLOYEE_APP_QUALITY.md` §2)
- [ ] Offline and poor network: clear messages, no crash
- [ ] Account deletion request from the app reaches the Admin queue
- [ ] Production build made (`eas build --profile production`) after signing approval
- [ ] Uploaded to the **internal testing** track only; testers added by email list
- [ ] Pre-launch report in the Play Console reviewed (crashes, accessibility, security warnings)
- [ ] Target API level meets Google Play's current requirement (shown in the Play Console on upload)
