// Renders the real route tree (src/app) and checks navigation, chrome and language switching.
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';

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
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));
jest.mock('react-native-svg', () => ({ SvgXml: () => null }));

const APP_DIR = './src/app';

describe('employee app shell', () => {
  it('opens on Home with the brand app bar and the four DS bottom-nav tabs', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    expect(await screen.findByText('Find work near you')).toBeTruthy();
    for (const label of ['Home', 'Find Jobs', 'My Applications', 'My Profile']) {
      expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    }
    expect(screen.getByRole('tab', { name: 'Home' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('navigates between tabs from the bottom nav', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    await fireEvent.press(await screen.findByRole('tab', { name: 'My Applications' }));
    expect(await screen.findByText('No applications yet')).toBeTruthy();
    expect(screen).toHavePathname('/applications');

    await fireEvent.press(screen.getByRole('tab', { name: 'Find Jobs' }));
    expect(await screen.findByText('No jobs to show yet')).toBeTruthy();
    expect(screen).toHavePathname('/jobs');
  });

  it('Home "Find jobs" goes to the Find Jobs tab', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Find jobs' }));
    expect(screen).toHavePathname('/jobs');
  });

  it('My Profile switches the language and shows the missing-config notice', async () => {
    await renderRouter(APP_DIR, { initialUrl: '/profile' });
    expect(
      await screen.findByText('Sign-in is not configured in this environment yet.'),
    ).toBeTruthy();
    const telugu = screen.getByRole('radio', { name: 'తెలుగు' });
    expect(telugu.props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(telugu);
    expect(screen.getByRole('radio', { name: 'తెలుగు' }).props.accessibilityState).toMatchObject({
      checked: true,
    });
  });
});
