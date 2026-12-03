// Renders the real route tree (src/app) against the in-memory API and checks the three app states
// of the profile-completion gate (D-65), the sign-in screens, onboarding resume and the full
// onboarding journey (brief §3), and the marketplace shell once complete.
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import * as fake from './fake-api';

jest.mock('@/lib/api', () => jest.requireActual('./fake-api'));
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
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: null })) }));
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(async () => true), hide: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('react-native-svg', () => ({ SvgXml: () => null }));
jest.mock('@/lib/env', () => ({
  publicConfig: { configured: true, supabaseUrl: 'http://localhost:54321', supabaseKey: 'sb_publishable_test', appEnv: 'development' },
}));

const APP_DIR = './src/app';
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
const continueStep = () => fireEvent.press(screen.getByTestId('continue'));

beforeEach(() => fake.__reset());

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
    fake.__reset({ signedIn: true, profile: { full_name: 'Ravi', age_confirmed: true, onboarding_step: 'education' } });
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
    expect(await screen.findByText("This code doesn't exist. Check it with your friend.")).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('referral-code'), fake.VALID_REFERRAL);
    await fireEvent.press(screen.getByTestId('apply-referral'));
    expect(await screen.findByText('Referred by Lakshmi')).toBeTruthy();
    await continueStep();

    // Review shows what was entered, then Finish
    expect(await screen.findByText('Check your profile')).toBeTruthy();
    expect(screen.getByText('Asha Kumari')).toBeTruthy();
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
    fake.__reset({ signedIn: true, profile: { ...fake.COMPLETE, completed_at: null, onboarding_step: 'review' } });
    await renderRouter(APP_DIR, { initialUrl: '/' });
    expect(await screen.findByText('Check your profile')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Edit' })[0]!);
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
    expect(await screen.findByText('Find work near you')).toBeTruthy();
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
    expect(await screen.findByText('Asha Kumari')).toBeTruthy();
    expect(screen.getByText('+91 99999 00001')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sign-out'));
    await waitFor(() => expect(screen.getByText('Find work. Build your future.')).toBeTruthy());
  });
});
