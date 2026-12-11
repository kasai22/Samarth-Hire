// Renders the real route tree (src/app) against the in-memory API and checks the three app states
// of the profile-completion gate (D-65), the sign-in screens, onboarding resume and the full
// onboarding journey (brief §3), and the marketplace shell once complete.
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Linking, Share } from 'react-native';

import { redirectSystemPath } from '@/app/+native-intent';
import { clearPendingJob, pendingJob } from '@/lib/pending-job';
import { PLAY_STORE_URL } from '@/lib/store-link';

import * as fake from './fake-api';
import { __resetPush, pushState } from './fake-push';

// Whole-app renders (route tree, fonts, providers) take a few seconds under the parallel
// `pnpm check` run; 5 s timed out intermittently on cold starts.
jest.setTimeout(30_000);

jest.mock('@/lib/api', () => jest.requireActual('./fake-api'));
jest.mock('@/lib/push', () => jest.requireActual('./fake-push'));
jest.mock('expo-sqlite/kv-store', () => {
  const map = new Map<string, string>();
  const store = {
    getItemSync: (k: string) => map.get(k) ?? null,
    setItemSync: (k: string, v: string) => void map.set(k, v),
    getItemAsync: async (k: string) => map.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => void map.set(k, v),
    removeItemAsync: async (k: string) => map.delete(k),
  };
  return { Storage: store, __esModule: true, default: store };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: null })),
}));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => true),
  hide: jest.fn(),
}));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('react-native-svg', () => ({ SvgXml: () => null }));
jest.mock('@/lib/env', () => ({
  publicConfig: {
    configured: true,
    supabaseUrl: 'http://localhost:54321',
    supabaseKey: 'sb_publishable_test',
    appEnv: 'development',
  },
}));

const APP_DIR = './src/app';
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
const continueStep = () => fireEvent.press(screen.getByTestId('continue'));

beforeEach(() => {
  fake.__reset();
  __resetPush();
});

describe('signed out', () => {
  it('opens on Welcome, and a deep link into the marketplace is redirected there', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/jobs' });
    expect(await screen.findByText('Find work. Build your future.')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Find Jobs' })).toBeNull();
  });

  it('Get Started → language → mobile → OTP signs in and starts onboarding', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    await press('Get Started');
    expect(await screen.findByText('Choose your language')).toBeTruthy();
    await press('Continue');

    expect(await screen.findByText('Enter your mobile number')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('phone-input'), '12345');
    await press('Send OTP');
    expect(await screen.findByText('Enter a 10-digit mobile number.')).toBeTruthy();
    expect(fake.db.calls.filter((c) => c.startsWith('sendOtp'))).toEqual([]);

    await fireEvent.changeText(screen.getByTestId('phone-input'), '99999 00001');
    await press('Send OTP');
    expect(await screen.findByText('We sent a 6-digit code to +91 99999 00001.')).toBeTruthy();
    expect(fake.db.calls).toContain('sendOtp:+919999900001');

    await fireEvent.changeText(screen.getByTestId('otp-input'), '000000');
    expect(await screen.findByText(/That code is wrong or has expired/)).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('otp-input'), fake.TEST_OTP);
    expect(await screen.findByText('About you')).toBeTruthy();
    expect(screen.getByText(/Step 1 of 8/)).toBeTruthy();
  });

  it('switching language on the language screen re-renders in Telugu', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/language' });
    await fireEvent.press(await screen.findByRole('radio', { name: 'తెలుగు' }));
    expect(await screen.findByText('మీ భాషను ఎంచుకోండి')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'English' }));
    expect(await screen.findByText('Choose your language')).toBeTruthy();
  });
});

describe('signed in, profile incomplete', () => {
  it('resumes at the saved step and cannot open the marketplace by URL', async () => {
    fake.__reset({
      signedIn: true,
      profile: { full_name: 'Ravi', age_confirmed: true, onboarding_step: 'education' },
    });
    await renderRouter(APP_DIR, { initialUrl: '/applications' });
    expect(await screen.findByText('Your education')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'My Applications' })).toBeNull();
  });

  it('a required field must be filled before continuing', async () => {
    fake.__reset({ signedIn: true });
    await renderRouter(APP_DIR, { initialUrl: '/' });
    expect(await screen.findByText('About you')).toBeTruthy();
    await continueStep();
    expect(await screen.findByText('This field is required.')).toBeTruthy();
    expect(screen.getByText('You must be 18 or older to use Samarth.')).toBeTruthy();
    expect(fake.db.calls.some((c) => c.startsWith('updateProfile'))).toBe(false);
  });

  it('completes the whole onboarding as a fresher without a CV and enters the marketplace', async () => {
    fake.__reset({ signedIn: true });
    await renderRouter(APP_DIR, { initialUrl: '/' });

    // Personal
    await fireEvent.changeText(await screen.findByTestId('full-name'), '  Asha   Kumari ');
    await fireEvent.press(screen.getByTestId('adult'));
    await continueStep();

    // Location: state/district/city are fixed; pick a locality, PIN fills in
    expect(await screen.findByText('Where do you live?')).toBeTruthy();
    expect(screen.getByLabelText('State: Andhra Pradesh')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('locality'));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Gajuwaka, 530026' }));
    expect(screen.getByDisplayValue('530026')).toBeTruthy();
    await continueStep();

    // Education
    expect(await screen.findByText('Your education')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'class 10' }));
    await continueStep();

    // Preferences: at least one category
    expect(await screen.findByText('What work do you want?')).toBeTruthy();
    await continueStep();
    expect(await screen.findByText('Choose at least one.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('categories'));
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Store helper, Retail' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await continueStep();

    // Experience: fresher hides previous-job fields
    expect(await screen.findByText('Work experience')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: /^Fresher/ }));
    expect(screen.queryByText('Last job title')).toBeNull();
    await continueStep();

    // Salary and availability
    expect(await screen.findByText('Pay and availability')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'immediately' }));
    await continueStep();

    // CV: skip
    expect(await screen.findByText('Add your CV')).toBeTruthy();
    await press('Skip for now');

    // Referral: wrong code, then a valid one
    expect(await screen.findByText('Did a friend invite you?')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('referral-code'), 'zzzzzzz');
    await fireEvent.press(screen.getByTestId('apply-referral'));
    expect(
      await screen.findByText("This code doesn't exist. Check it with your friend."),
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('referral-code'), fake.VALID_REFERRAL);
    await fireEvent.press(screen.getByTestId('apply-referral'));
    expect(await screen.findByText('Referred by Lakshmi')).toBeTruthy();
    await continueStep();

    // Review shows what was entered, then Finish
    expect(await screen.findByText('Check your profile')).toBeTruthy();
    expect(await screen.findByText('Asha Kumari')).toBeTruthy();
    expect(screen.getByText('Gajuwaka')).toBeTruthy();
    expect(screen.getByText('Store helper')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('finish'));
    expect(await screen.findByText("You're all set!")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('start-browsing'));
    expect(await screen.findByRole('tab', { name: 'Find Jobs' })).toBeTruthy();

    expect(fake.db.profile).toMatchObject({
      full_name: 'Asha Kumari',
      pincode: '530026',
      experience_code: 'fresher',
      cv: null,
      onboarding_step: 'done',
    });
    expect(fake.db.calls).toContain('track:onboarding_completed');
  });

  it('editing a section from Review returns to Review', async () => {
    fake.__reset({
      signedIn: true,
      profile: { ...fake.COMPLETE, completed_at: null, onboarding_step: 'review' },
    });
    await renderRouter(APP_DIR, { initialUrl: '/' });
    expect(await screen.findByText('Check your profile')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Edit: About you' }));
    const name = await screen.findByTestId('full-name');
    await fireEvent.changeText(name, 'Asha K');
    await continueStep();
    // Review stays mounted under the editor, so wait for the saved value and the editor to close.
    expect(await screen.findByText('Asha K')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('full-name')).toBeNull());
    expect(fake.db.profile.onboarding_step).toBe('review');
  });
});

describe('signed in, profile complete', () => {
  beforeEach(() => fake.__reset({ signedIn: true, profile: fake.COMPLETE }));

  it('opens on Home with the four bottom-nav tabs', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    expect(await screen.findByText(/^Good (morning|afternoon|evening), Asha$/)).toBeTruthy();
    for (const label of ['Home', 'Find Jobs', 'My Applications', 'My Profile']) {
      expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    }
  });

  it('navigates between tabs', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    await fireEvent.press(await screen.findByRole('tab', { name: 'My Applications' }));
    expect(await screen.findByText('No applications yet')).toBeTruthy();
    expect(screen).toHavePathname('/applications');
  });

  it('onboarding screens are closed once complete', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/onboarding/personal' });
    expect(await screen.findByRole('tab', { name: 'Home' })).toBeTruthy();
    expect(screen.queryByText('About you')).toBeNull();
  });

  it('My Profile shows the account and signing out returns to Welcome', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/profile' });
    expect(await screen.findByRole('header', { name: 'Asha Kumari' })).toBeTruthy();
    expect(screen.getAllByText('+91 99999 00001').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByTestId('sign-out'));
    await waitFor(() => expect(screen.getByText('Find work. Build your future.')).toBeTruthy());
  });
});

describe('My Profile (S2)', () => {
  beforeEach(() => fake.__reset({ signedIn: true, profile: fake.COMPLETE }));

  it('shows profile strength with one next step, and the sections', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/profile' });
    expect(await screen.findByLabelText('Profile strength')).toBeTruthy();
    expect(screen.getByText('60%')).toBeTruthy();
    expect(screen.getByTestId('strength-next')).toHaveTextContent('Add your CV');
    for (const s of ['About you', 'Location', 'Education']) {
      expect(screen.getByRole('button', { name: `Edit: ${s}` })).toBeTruthy();
    }
    expect(screen.getByLabelText('Locality: Gajuwaka')).toBeTruthy();
  });

  it('edits a section and returns to My Profile without reopening onboarding', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/profile' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit: About you' }));
    const name = await screen.findByTestId('full-name');
    expect(screen.queryByText(/Step \d of 8/)).toBeNull();
    await fireEvent.changeText(name, 'Asha Rani');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('header', { name: 'Asha Rani' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('full-name')).toBeNull());
    expect(screen).toHavePathname('/profile');
    expect(fake.db.profile).toMatchObject({ full_name: 'Asha Rani', onboarding_step: 'done' });
    expect(fake.db.calls).toContain('track:profile_updated');
    expect(fake.db.calls).not.toContain('track:onboarding_step_completed');
  });

  it('opens the CV manager from the strength tip and closes back to the profile', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/profile' });
    await fireEvent.press(await screen.findByTestId('strength-next'));
    expect(await screen.findByText('Your CV is private')).toBeTruthy();
    expect(screen).toHavePathname('/cv');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByTestId('strength-next')).toBeTruthy();
  });

  it('asks for confirmation, then files a deletion request', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/profile' });
    await fireEvent.press(await screen.findByTestId('open-delete-account'));
    await fireEvent.press(await screen.findByTestId('request-deletion'));
    expect(await screen.findByText('Tick the box to confirm.')).toBeTruthy();
    expect(fake.db.calls.some((c) => c.startsWith('requestAccountDeletion'))).toBe(false);

    await fireEvent.changeText(screen.getByTestId('deletion-reason'), 'Found a job');
    await fireEvent.press(screen.getByTestId('confirm-deletion'));
    await fireEvent.press(screen.getByTestId('request-deletion'));
    expect(await screen.findByText('Deletion requested')).toBeTruthy();
    expect(fake.db.calls).toContain('requestAccountDeletion:Found a job');
    expect(screen.queryByTestId('request-deletion')).toBeNull();
  });

  it('Help shows the support contact and common questions; Privacy explains who sees what', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/help' });
    expect(await screen.findByLabelText('Email, help@example.test')).toBeTruthy();
    expect(screen.getByText('Do I have to pay to use Samarth?')).toBeTruthy();
    await renderRouter(APP_DIR, { initialUrl: '/privacy' });
    expect(await screen.findByText('Who sees your profile')).toBeTruthy();
    expect(
      screen.getByText('The full privacy policy will be published here before launch.'),
    ).toBeTruthy();
  });
});

describe('Find Jobs and job details (S4/S5)', () => {
  beforeEach(() => fake.__reset({ signedIn: true, profile: fake.COMPLETE }));
  const { HELPER, CASHIER, CLOSED } = fake.JOB_IDS;

  it('lists live jobs (featured first) and searches by text', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/jobs' });
    expect(await screen.findByTestId(`job-${HELPER}`)).toBeTruthy();
    expect(screen.getByTestId(`job-${CASHIER}`)).toBeTruthy();
    expect(screen.queryByTestId(`job-${CLOSED}`)).toBeNull();
    expect(screen.getByText('2 jobs · Most relevant')).toBeTruthy();
    expect(screen.getByText('₹12,000 – ₹14,000 / month')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('job-search'), 'cash');
    await waitFor(() => expect(screen.queryByTestId(`job-${HELPER}`)).toBeNull());
    expect(screen.getByTestId(`job-${CASHIER}`)).toBeTruthy();
    expect(fake.db.calls).toContain('track:job_search_performed');
  });

  it('filters by area through the sheet, showing the match count before applying', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/jobs' });
    await fireEvent.press(await screen.findByTestId('open-filters'));
    expect(await screen.findByRole('button', { name: 'Show 2 jobs' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('filter-area'));
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'MVP Colony, 530017' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Show 1 job' }));
    await waitFor(() => expect(screen.queryByTestId(`job-${HELPER}`)).toBeNull());
    expect(screen.getByTestId(`job-${CASHIER}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filters · 1' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Filters · 1' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Reset' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Show 2 jobs' }));
    expect(await screen.findByTestId(`job-${HELPER}`)).toBeTruthy();
  });

  it('opens a job, saves it, and finds it under Saved', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/jobs' });
    await fireEvent.press(await screen.findByTestId(`job-${CASHIER}`));
    expect(await screen.findByText('About the job')).toBeTruthy();
    expect(screen.getByText('Bright Retail')).toBeTruthy();
    expect(screen.getByText(/never asks job seekers for money/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('toggle-save'));
    expect(await screen.findByRole('button', { name: 'Remove from saved' })).toBeTruthy();
    expect(fake.db.saved).toEqual([CASHIER]);
    expect(fake.db.calls).toContain('track:job_viewed');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    await fireEvent.press(await screen.findByTestId('segment-saved'));
    expect(await screen.findByTestId(`job-${CASHIER}`)).toBeTruthy();
    expect(screen.queryByTestId(`job-${HELPER}`)).toBeNull();
    await fireEvent.press(screen.getByTestId(`save-${CASHIER}`));
    expect(await screen.findByText('No saved jobs yet')).toBeTruthy();
    expect(fake.db.saved).toEqual([]);
  });

  it('a saved job that closed shows as no longer available, with Remove', async () => {
    fake.db.saved = [CLOSED];
    await renderRouter(APP_DIR, { initialUrl: '/jobs' });
    await fireEvent.press(await screen.findByTestId('segment-saved'));
    expect(await screen.findByText('No longer available')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Remove: Old packer job' }));
    expect(await screen.findByText('No saved jobs yet')).toBeTruthy();
  });

  it('a closed job link shows the unavailable state, not the old details', async () => {
    await renderRouter(APP_DIR, { initialUrl: `/job/${CLOSED}` });
    expect(await screen.findByText('This job is no longer available')).toBeTruthy();
    expect(screen.queryByText('Old packer job')).toBeNull();
  });

  it('reports a job with a reason', async () => {
    await renderRouter(APP_DIR, { initialUrl: `/job/${HELPER}` });
    await fireEvent.press(await screen.findByTestId('report-job'));
    await fireEvent.press(await screen.findByTestId('send-report'));
    expect(await screen.findByText('This field is required.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'asks for money' }));
    await fireEvent.changeText(screen.getByTestId('report-details'), 'Asked for a fee');
    await fireEvent.press(screen.getByTestId('send-report'));
    expect(await screen.findByText("Thanks. We'll review this job.")).toBeTruthy();
    expect(fake.db.reports).toEqual([`${HELPER}:asks_for_money:Asked for a fee`]);
  });
});

describe('Apply and My Applications (S6)', () => {
  beforeEach(() => fake.__reset({ signedIn: true, profile: fake.COMPLETE }));
  const { HELPER, CASHIER, CLOSED } = fake.JOB_IDS;

  it('every card leads with Apply Now, then View job details, with Save as the bookmark', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/jobs' });
    for (const id of [HELPER, CASHIER]) {
      expect(await screen.findByTestId(`apply-${id}`)).toBeTruthy();
      expect(screen.getByTestId(`view-${id}`)).toBeTruthy();
      expect(screen.getByTestId(`save-${id}`)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Apply for Cashier' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`view-${CASHIER}`));
    expect(await screen.findByText('About the job')).toBeTruthy();
    expect(fake.db.calls.filter((c) => c.startsWith('applyToJob'))).toEqual([]);
  });

  it('applies from a card after showing what the employer will see; the card then shows Applied', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/jobs' });
    await fireEvent.press(await screen.findByTestId(`apply-${HELPER}`));
    expect(
      await screen.findByText('Sample Mart will see these details from your profile:'),
    ).toBeTruthy();
    expect(await screen.findByText('Asha Kumari')).toBeTruthy();
    expect(screen.getByText('+91 99999 00001')).toBeTruthy();
    expect(screen.getByText('No CV attached')).toBeTruthy();
    expect(fake.db.calls).toContain('track:application_started');

    await fireEvent.press(screen.getByTestId('send-application'));
    expect(await screen.findByText('Application sent')).toBeTruthy();
    expect(fake.db.calls.filter((c) => c.startsWith('applyToJob'))).toEqual([
      `applyToJob:${HELPER}`,
    ]);
    await fireEvent.press(screen.getByTestId('apply-done'));

    expect(await screen.findByTestId(`applied-${HELPER}`)).toBeTruthy();
    expect(screen.queryByTestId(`apply-${HELPER}`)).toBeNull();
    expect(screen.getByTestId(`apply-${CASHIER}`)).toBeTruthy();
  });

  it('applies from the job detail and follows it in My Applications', async () => {
    await renderRouter(APP_DIR, { initialUrl: `/job/${CASHIER}` });
    await fireEvent.press(await screen.findByTestId(`apply-${CASHIER}`));
    await screen.findByText('Asha Kumari');
    await fireEvent.press(screen.getByTestId('send-application'));
    await fireEvent.press(await screen.findByTestId('view-applications'));

    expect(await screen.findByTestId(`application-${CASHIER}`)).toBeTruthy();
    expect(screen.getByText('Applied')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Active (1)' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`application-${CASHIER}`));
    expect(await screen.findByText('Progress')).toBeTruthy();
    expect(screen.getByText('What you sent')).toBeTruthy();
    expect(
      screen.getByText('Only the employer can update this status. New updates appear here.'),
    ).toBeTruthy();
  });

  it('a second attempt on the same job returns the existing application, never a duplicate', async () => {
    await fake.applyToJob(HELPER, 'earlier-key');
    await renderRouter(APP_DIR, { initialUrl: `/job/${HELPER}` });
    expect(await screen.findByTestId(`applied-${HELPER}`)).toBeTruthy();
    expect(screen.queryByTestId(`apply-${HELPER}`)).toBeNull();
    const again = await fake.applyToJob(HELPER, 'another-key');
    expect(again.existing).toBe(true);
    expect(fake.db.applications).toHaveLength(1);
  });

  it('a job that closes before sending shows Job closed and is not applied to', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/jobs' });
    await fireEvent.press(await screen.findByTestId(`apply-${HELPER}`));
    await screen.findByText('Asha Kumari');
    fake.db.jobs.find((j) => j.id === HELPER)!.live = false;
    await fireEvent.press(screen.getByTestId('send-application'));
    expect(await screen.findByText('This job is no longer accepting applications.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('apply-close'));
    expect(await screen.findByTestId(`closed-${HELPER}`)).toBeTruthy();
    expect(screen.queryByTestId(`apply-${HELPER}`)).toBeNull();
    expect(fake.db.applications).toEqual([]);
  });

  it('closed jobs offer a disabled Job closed instead of Apply', async () => {
    fake.db.saved = [CLOSED];
    await renderRouter(APP_DIR, { initialUrl: '/jobs' });
    await fireEvent.press(await screen.findByTestId('segment-saved'));
    const closed = await screen.findByTestId(`closed-${CLOSED}`);
    expect(closed.props.accessibilityState).toMatchObject({ disabled: true });

    await renderRouter(APP_DIR, { initialUrl: `/job/${CLOSED}` });
    expect(await screen.findByTestId('job-closed')).toBeTruthy();
  });

  it('a job past its last date to apply shows Job closed on the card', async () => {
    fake.db.jobs.find((j) => j.id === CASHIER)!.application_deadline = '2020-01-01';
    await renderRouter(APP_DIR, { initialUrl: '/jobs' });
    expect(await screen.findByTestId(`closed-${CASHIER}`)).toBeTruthy();
    expect(screen.getByTestId(`apply-${HELPER}`)).toBeTruthy();
  });

  it('My Applications: empty state, then Active and Closed with read-only statuses', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/applications' });
    expect(await screen.findByText('No applications yet')).toBeTruthy();

    await fake.applyToJob(HELPER, 'k1');
    await fake.applyToJob(CASHIER, 'k2');
    fake.db.applications.find((a) => a.job_id === CASHIER)!.status = 'rejected';
    await renderRouter(APP_DIR, { initialUrl: '/applications' });
    expect(await screen.findByTestId(`application-${HELPER}`)).toBeTruthy();
    expect(screen.queryByTestId(`application-${CASHIER}`)).toBeNull();
    await fireEvent.press(screen.getByTestId('segment-closed'));
    expect(await screen.findByTestId(`application-${CASHIER}`)).toBeTruthy();
    expect(screen.getByText('Not selected')).toBeTruthy();
  });
});

describe('Home dashboard (S3)', () => {
  beforeEach(() => fake.__reset({ signedIn: true, profile: fake.COMPLETE }));
  const { HELPER, CASHIER } = fake.JOB_IDS;

  it('greets by name and area, and shows every section from the feed', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    expect(await screen.findByText(/^Good (morning|afternoon|evening), Asha$/)).toBeTruthy();
    expect(screen.getByTestId('home-location')).toBeTruthy();
    expect(screen.getByTestId('home-strength')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Jobs open now: 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Saved jobs: 0' })).toBeTruthy();

    // Recommended explains itself; the cashier job matches neither category nor area.
    expect(screen.getByText('Matches your job category · your area', { exact: true })).toBeTruthy();
    const recommended = screen.getByTestId('home-recommended');
    expect(recommended).toBeTruthy();
    for (const section of ['home-featured', 'home-near', 'home-categories', 'home-recent']) {
      expect(screen.getByTestId(section)).toBeTruthy();
    }
    expect(screen.getByTestId(`category-${fake.IDS.CAT_A}`)).toBeTruthy();
    expect(screen.getByText('REFER 5 FRIENDS. EARN ₹100.')).toBeTruthy();
    expect(screen.getByText(`Your code: ${fake.REFERRAL_CODE}`)).toBeTruthy();
    expect(screen.getAllByTestId(`apply-${CASHIER}`).length).toBeGreaterThan(0);
  });

  it('applies straight from a recommended card, Apply-first like everywhere else', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    await fireEvent.press((await screen.findAllByTestId(`apply-${HELPER}`))[0]!);
    await screen.findByText('Asha Kumari');
    await fireEvent.press(screen.getByTestId('send-application'));
    expect(await screen.findByText('Application sent')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('apply-done'));
    await waitFor(() => expect(screen.queryAllByTestId(`apply-${HELPER}`)).toHaveLength(0));
    expect(screen.getAllByTestId(`applied-${HELPER}`).length).toBeGreaterThan(0);
  });

  it('hands a search over to Find Jobs', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    const search = await screen.findByTestId('home-search');
    await fireEvent.changeText(search, 'cash');
    await fireEvent(search, 'submitEditing');
    await waitFor(() => expect(screen).toHavePathname('/jobs'));
    await waitFor(() => expect(screen.queryByTestId(`job-${HELPER}`)).toBeNull());
    expect(await screen.findByTestId(`job-${CASHIER}`)).toBeTruthy();
    expect(screen.getByTestId('job-search').props.value).toBe('cash');
  });

  it('a popular category opens Find Jobs filtered to it', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    await fireEvent.press(await screen.findByTestId(`category-${fake.IDS.CAT_B}`));
    expect(await screen.findByRole('button', { name: 'Filters · 1' })).toBeTruthy();
    expect(await screen.findByTestId(`job-${CASHIER}`)).toBeTruthy();
    expect(screen.queryByTestId(`job-${HELPER}`)).toBeNull();
  });

  it('the Saved jobs shortcut opens the Saved list', async () => {
    fake.db.saved = [CASHIER];
    await renderRouter(APP_DIR, { initialUrl: '/' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Saved jobs: 1' }));
    await waitFor(() => expect(screen).toHavePathname('/jobs'));
    expect(await screen.findByTestId(`job-${CASHIER}`)).toBeTruthy();
    expect(screen.queryByTestId(`job-${HELPER}`)).toBeNull();
  });

  it('shows an error with retry, then the sections once the feed loads', async () => {
    fake.db.homeError = true;
    await renderRouter(APP_DIR, { initialUrl: '/' });
    const retries = await screen.findAllByRole('button', { name: 'Try again' });
    expect(retries.length).toBeGreaterThan(0);
    fake.db.homeError = false;
    await fireEvent.press(retries[0]!);
    expect(await screen.findByText('Matches your job category · your area')).toBeTruthy();
  });

  it('every section has an empty state when no jobs are open', async () => {
    fake.db.jobs.forEach((j) => (j.live = false));
    await renderRouter(APP_DIR, { initialUrl: '/' });
    expect(await screen.findByText(/No matches yet/)).toBeTruthy();
    expect(screen.getByText('No featured jobs right now.')).toBeTruthy();
    expect(screen.getByText(/No jobs in your areas right now/)).toBeTruthy();
    expect(screen.getByText(/No open jobs right now/)).toBeTruthy();
    expect(screen.getByText('No new jobs this week.')).toBeTruthy();
  });
});

describe('Samarth Rewards (S7)', () => {
  beforeEach(() => fake.__reset({ signedIn: true, profile: fake.COMPLETE }));

  it('opens from My Profile and shows the code, progress, balances and history', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/profile' });
    await fireEvent.press(await screen.findByTestId('open-rewards'));
    expect(await screen.findByText('REFER 5 FRIENDS. EARN ₹100.')).toBeTruthy();
    expect(screen.getByTestId('referral-code-value').props.children).toBe(fake.REFERRAL_CODE);
    expect(screen.getByText('4 / 5 eligible referrals')).toBeTruthy();
    expect(screen.getByText('Refer 1 more friend to unlock ₹100.')).toBeTruthy();
    expect(screen.getByLabelText('Pending: ₹80')).toBeTruthy();
    expect(screen.getByLabelText('Unlocked: ₹100')).toBeTruthy();
    expect(screen.getByLabelText('Paid: ₹0')).toBeTruthy();
    expect(screen.getByLabelText('Eligible referrals: 4')).toBeTruthy();
    expect(screen.getByText('Reward unlocked (block 1)')).toBeTruthy();
  });

  it('shares the code on WhatsApp with the Play Store link and counts the share', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderRouter(APP_DIR, { initialUrl: '/rewards' });
    await fireEvent.press(await screen.findByTestId('share-whatsapp'));
    await waitFor(() => expect(fake.db.calls).toContain('recordReferralShare'));
    const url = open.mock.calls[0]![0] as string;
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    const text = decodeURIComponent(url.split('text=')[1]!);
    expect(text).toContain(fake.REFERRAL_CODE);
    expect(text).toContain(`code ${fake.REFERRAL_CODE}. Get the app: ${PLAY_STORE_URL}`);
    expect(text).not.toContain('samarth://');
    expect(fake.db.calls).toContain('track:referral_link_shared');
    expect(await screen.findByLabelText('Times shared: 4')).toBeTruthy();
    open.mockRestore();
  });

  it('a dismissed native share is not counted', async () => {
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });
    await renderRouter(APP_DIR, { initialUrl: '/rewards' });
    await fireEvent.press(await screen.findByTestId('share-native'));
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(fake.db.calls).not.toContain('recordReferralShare');
    share.mockRestore();
  });

  it('requests a payout to a UPI ID; it shows in review, never as paid', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/rewards' });
    await fireEvent.press(await screen.findByTestId('request-payout'));
    expect(await screen.findByTestId('upi-id')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('upi-id'), 'asha');
    await fireEvent.press(screen.getByTestId('submit-payout'));
    expect(await screen.findAllByText('Enter a valid UPI ID, like name@okaxis.')).toBeTruthy();
    expect(screen.getByText('Please confirm the UPI ID is yours.')).toBeTruthy();
    expect(fake.db.calls.some((c) => c.startsWith('requestPayout'))).toBe(false);

    await fireEvent.changeText(screen.getByTestId('upi-id'), 'asha@okaxis');
    await fireEvent.press(screen.getByTestId('confirm-upi'));
    await fireEvent.press(screen.getByTestId('submit-payout'));
    expect(await screen.findByText('Your payout request of ₹100 has been sent.')).toBeTruthy();
    expect(fake.db.calls).toContain('requestPayout:asha@okaxis');
    await fireEvent.press(screen.getByTestId('payout-done'));

    expect(await screen.findByText('Your payout request of ₹100 is being reviewed.')).toBeTruthy();
    expect(screen.queryByTestId('request-payout')).toBeNull();
    expect(screen.getByLabelText('Payout in review: ₹100')).toBeTruthy();
    expect(screen.getByLabelText('Paid: ₹0')).toBeTruthy();
    expect(screen.getByTestId('payout-requested')).toBeTruthy();
  });

  it('payout is unavailable below the minimum unlocked amount', async () => {
    fake.db.rewards = fake.sampleRewards({
      balances: { earned: 60, pending: 60, available: 0, in_review: 0, paid: 0 },
      progress: { in_block: 3, remaining: 2, next_unlock_at: null },
    });
    await renderRouter(APP_DIR, { initialUrl: '/rewards' });
    const button = await screen.findByTestId('request-payout');
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(
      screen.getByText('You can request a payout once you have at least ₹100 unlocked.'),
    ).toBeTruthy();
    expect(screen.getByText('Refer 2 more friends to unlock ₹100.')).toBeTruthy();
  });

  it("Home's banner opens the rewards dashboard", async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    await fireEvent.press(await screen.findByTestId('open-rewards'));
    expect(await screen.findByText('Your referral code')).toBeTruthy();
  });

  it('a referral link keeps the code for the onboarding referral step', async () => {
    fake.__reset({
      signedIn: true,
      profile: { ...fake.COMPLETE, completed_at: null, onboarding_step: 'referral' },
    });
    await renderRouter(APP_DIR, { initialUrl: `/r/${fake.VALID_REFERRAL}` });
    const field = await screen.findByTestId('referral-code');
    expect(field.props.value).toBe(fake.VALID_REFERRAL);
  });
});

describe('Notifications (S8)', () => {
  beforeEach(() => {
    fake.__reset({ signedIn: true, profile: fake.COMPLETE });
    fake.db.notifications = fake.sampleNotifications();
  });

  it('the bell shows the unread count and opens the list grouped Today / Earlier', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    expect(await screen.findByTestId('unread-badge')).toBeTruthy();
    expect(screen.getByLabelText('Notifications, 2 unread notifications')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('open-notifications'));
    expect(await screen.findByText("You're shortlisted!")).toBeTruthy();
    expect(screen.getByText('The employer shortlisted you for Warehouse helper.')).toBeTruthy();
    expect(screen.getByText('₹100 is unlocked. You can now request a payout.')).toBeTruthy();
    expect(screen.getByText('3 new jobs match the work you want. Apply early!')).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Earlier')).toBeTruthy();
    expect(screen.getByText('2 unread notifications')).toBeTruthy();
  });

  it('tapping a notification marks it read and opens what it is about', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/notifications' });
    await fireEvent.press(await screen.findByTestId('notification-n-reward'));
    expect(await screen.findByText('Your referral code')).toBeTruthy();
    expect(fake.db.calls).toContain('markNotificationsRead:n-reward');
    expect(fake.db.notifications.find((n) => n.id === 'n-reward')!.read_at).not.toBeNull();
  });

  it('mark all as read clears the unread state', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/notifications' });
    await fireEvent.press(await screen.findByTestId('mark-all-read'));
    expect(await screen.findByText('No unread notifications')).toBeTruthy();
    expect(fake.db.calls).toContain('markNotificationsRead:all');
    expect(screen.queryByTestId('mark-all-read')).toBeNull();
  });

  it('shows an empty state when there is nothing yet', async () => {
    fake.db.notifications = [];
    await renderRouter(APP_DIR, { initialUrl: '/notifications' });
    expect(await screen.findByText('No notifications yet')).toBeTruthy();
  });

  it('asks for permission in context and registers the phone', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/notifications' });
    await fireEvent.press(await screen.findByTestId('push-allow'));
    await waitFor(() => expect(screen.queryByTestId('push-prompt')).toBeNull());
    expect(fake.db.calls).toContain('enablePush');
  });

  it('points to phone settings once notifications are blocked', async () => {
    pushState.permission = 'denied';
    await renderRouter(APP_DIR, { initialUrl: '/notifications' });
    await fireEvent.press(await screen.findByTestId('push-open-settings'));
    expect(fake.db.calls).toContain('openPushSettings');
  });

  it('a tapped push opens the application it is about and marks it read', async () => {
    pushState.permission = 'granted';
    await fake.applyToJob(fake.JOB_IDS.HELPER, 'key-1');
    fake.db.applications[0]!.id = fake.APP_UUID;
    await renderRouter(APP_DIR, { initialUrl: '/' });
    await waitFor(() => expect(pushState.handlers).not.toBeNull());
    expect(fake.db.calls).toContain('syncPushToken');
    pushState.handlers!.onOpen({
      notification_id: 'n-shortlisted',
      link: `/application/${fake.APP_UUID}`,
    });
    expect(await screen.findByText('What you sent')).toBeTruthy();
    expect(fake.db.calls).toContain('markNotificationsRead:n-shortlisted');
  });

  it('an unexpected link in a push opens the notification list instead', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    await waitFor(() => expect(pushState.handlers).not.toBeNull());
    pushState.handlers!.onOpen({ link: 'https://example.com/phish' });
    expect(await screen.findByText('Notifications', { exact: true })).toBeTruthy();
    expect(await screen.findByTestId('notification-n-jobs')).toBeTruthy();
  });

  it('settings: switches save each kind of push', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/profile' });
    await fireEvent.press(await screen.findByTestId('open-notification-settings'));
    const jobAlerts = await screen.findByTestId('pref-push_job_alerts');
    expect(jobAlerts.props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(jobAlerts);
    await waitFor(() =>
      expect(fake.db.calls).toContain('updateNotificationPrefs:{"push_job_alerts":false}'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('pref-push_job_alerts').props.accessibilityState).toMatchObject({
        checked: false,
      }),
    );
  });

  it('signing out stops pushes to this phone first', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/profile' });
    await fireEvent.press(await screen.findByTestId('sign-out'));
    await waitFor(() => expect(fake.db.calls).toContain('disablePushOnThisDevice'));
  });
});

describe('Shared job links', () => {
  const { HELPER } = fake.JOB_IDS;
  beforeEach(() => clearPendingJob());

  it('sharing a job sends the Play Store link, not an app-only link', async () => {
    fake.__reset({ signedIn: true, profile: fake.COMPLETE });
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await renderRouter(APP_DIR, { initialUrl: `/job/${HELPER}` });
    await press('Share');
    const message = (share.mock.calls[0]![0] as { message: string }).message;
    expect(message.startsWith('Store helper at ')).toBe(true);
    expect(message.endsWith(`See it in the Samarth app: ${PLAY_STORE_URL}`)).toBe(true);
    expect(message).not.toContain('samarth://');
    share.mockRestore();
  });

  it('a job link opened while signed out opens that job after signing in', async () => {
    fake.__reset({ profile: fake.COMPLETE });
    redirectSystemPath({ path: `samarth://job/${HELPER}`, initial: true });
    await renderRouter(APP_DIR, { initialUrl: `/job/${HELPER}` });
    expect(await screen.findByText('Find work. Build your future.')).toBeTruthy();

    await press('Get Started');
    await press('Continue');
    await fireEvent.changeText(await screen.findByTestId('phone-input'), '99999 00001');
    await press('Send OTP');
    await fireEvent.changeText(await screen.findByTestId('otp-input'), fake.TEST_OTP);

    expect(await screen.findByText('About the job')).toBeTruthy();
    expect(screen.getAllByText('Store helper').length).toBeGreaterThan(0);
    expect(pendingJob()).toBeNull();
  });

  it('waits until onboarding-complete is dismissed, then opens the job once', async () => {
    fake.__reset({ signedIn: true, profile: fake.COMPLETE });
    redirectSystemPath({ path: `samarth://job/${HELPER}`, initial: false });
    await renderRouter(APP_DIR, { initialUrl: '/onboarding-complete' });
    await fireEvent.press(await screen.findByTestId('start-browsing'));
    expect(await screen.findByText('About the job')).toBeTruthy();
    expect(pendingJob()).toBeNull();
  });

  it('a job link opened while signed in shows the job and is not opened again later', async () => {
    fake.__reset({ signedIn: true, profile: fake.COMPLETE });
    redirectSystemPath({ path: `samarth://job/${HELPER}`, initial: true });
    await renderRouter(APP_DIR, { initialUrl: `/job/${HELPER}` });
    expect(await screen.findByText('About the job')).toBeTruthy();
    expect(pendingJob()).toBeNull();
  });

  it('ignores links that are not job links', () => {
    redirectSystemPath({ path: 'samarth://r/K7M2Q9P', initial: true });
    redirectSystemPath({ path: 'samarth://job/../../etc', initial: true });
    expect(pendingJob()).toBeNull();
  });
});
