// A screen that throws while rendering must show "Something went wrong" with Try again, never close
// the app: every route group and the root layout export an ErrorBoundary. Renders the real route
// tree (src/app) with one real screen per group made to throw, against the in-memory API.
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import { reportRenderError } from '@/lib/crash-reporting';

import * as fake from './fake-api';
import { __resetPush } from './fake-push';

jest.setTimeout(30_000);

jest.mock('@/lib/api', () => jest.requireActual('./fake-api'));
jest.mock('@/lib/crash-reporting', () => ({
  initCrashReporting: jest.fn(),
  reportRenderError: jest.fn(),
}));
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

// Screens listed in `broken` throw instead of rendering; removing one lets Try again recover.
const broken = new Set<string>();
const throwing = (name: string) => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: function Throwing() {
      if (broken.has(name)) throw new Error(`${name} failed to render`);
      return <Text>{`${name} recovered`}</Text>;
    },
  };
};
// Variables used inside jest.mock factories must start with "mock" (babel-jest hoisting rule).
const mockThrowing = throwing;
jest.mock('../app/(auth)/welcome', () => mockThrowing('welcome'));
jest.mock('../app/onboarding/personal', () => mockThrowing('personal'));
jest.mock('../app/(manage)/help', () => mockThrowing('help'));
jest.mock('../app/r/[code]', () => mockThrowing('referral'));

const APP_DIR = './src/app';
let quiet: jest.SpyInstance[] = [];

beforeEach(() => {
  jest.mocked(reportRenderError).mockClear();
  broken.clear();
  fake.__reset();
  __resetPush();
  // React logs every caught render error. Only these spies are restored afterwards:
  // jest.restoreAllMocks() would also strip the module mocks' implementations.
  quiet = [
    jest.spyOn(console, 'error').mockImplementation(() => undefined),
    jest.spyOn(console, 'warn').mockImplementation(() => undefined),
  ];
});
afterEach(() => quiet.forEach((spy) => spy.mockRestore()));

async function expectErrorScreen() {
  expect(await screen.findByText('Something went wrong')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  // Caught errors never reach the global crash handler, so the boundary reports them.
  expect(reportRenderError).toHaveBeenCalledWith(expect.any(Error));
}

it('a signed-out screen that throws shows the error screen with Try again', async () => {
  broken.add('welcome');
  await renderRouter(APP_DIR, { initialUrl: '/welcome' });
  await expectErrorScreen();
});

it('an onboarding screen that throws shows the error screen with Try again', async () => {
  fake.__reset({ signedIn: true });
  broken.add('personal');
  await renderRouter(APP_DIR, { initialUrl: '/' });
  await expectErrorScreen();
});

it('a route outside the groups that throws is caught by the root boundary', async () => {
  broken.add('referral');
  await renderRouter(APP_DIR, { initialUrl: '/r/K7M2Q9P' });
  await expectErrorScreen();
});

// Keep this test last. After a retry, the next whole-app render in the same file stays on the
// splash screen (state left behind in the test environment; every test passes on its own).
it('a screen opened from My Profile that throws shows Try again, which re-renders it', async () => {
  fake.__reset({ signedIn: true, profile: fake.COMPLETE });
  broken.add('help');
  await renderRouter(APP_DIR, { initialUrl: '/help' });
  await expectErrorScreen();
  broken.delete('help');
  fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('help recovered')).toBeTruthy();
});
