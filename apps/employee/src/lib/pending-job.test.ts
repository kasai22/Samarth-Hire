import appJson from '../../app.json';
import { jobIdFromLink } from './pending-job';
import { PLAY_STORE_URL, PRODUCTION_APPLICATION_ID } from './store-link';

describe('shared links', () => {
  it('the Play Store link points at the production application ID in app.json', () => {
    expect(PRODUCTION_APPLICATION_ID).toBe(appJson.expo.android.package);
    expect(PLAY_STORE_URL).toBe('https://play.google.com/store/apps/details?id=samarth.hire.app');
  });

  it('reads the job id from job links in every variant', () => {
    const id = '7d4f9c1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f';
    for (const link of [
      `samarth://job/${id}`,
      `samarth-preview://job/${id}`,
      `samarth-dev://job/${id}/`,
      `/job/${id}`,
      `job/${id}?utm_source=whatsapp`,
    ]) {
      expect(jobIdFromLink(link)).toBe(id);
    }
  });

  it('ignores anything that is not exactly a job link', () => {
    for (const link of [
      'samarth://r/K7M2Q9P',
      'samarth://jobs',
      'samarth://job/',
      'samarth://job/a/b',
      'samarth://job/..%2F..',
      'samarth://application/abc',
      `samarth://job/${'x'.repeat(65)}`,
    ]) {
      expect(jobIdFromLink(link)).toBeNull();
    }
  });
});
