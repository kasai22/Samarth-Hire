// The link shared messages carry: the Google Play listing of the production app (D-62).
// A samarth:// link is not tappable in WhatsApp and does nothing for someone without the app; the
// Play link works for everyone. Preview and development builds share it too, on purpose.

/** The production application ID (app.json android.package; a test keeps them equal). */
export const PRODUCTION_APPLICATION_ID = 'samarth.hire.app';

export const PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${PRODUCTION_APPLICATION_ID}`;
