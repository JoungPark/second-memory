import type { ExpoConfig, ConfigContext } from 'expo/config';
import { existsSync } from 'node:fs';

const googleIosUrlScheme = process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME;
const googleServicesPlist =
  process.env.GOOGLE_SERVICES_PLIST ??
  (existsSync('./GoogleService-Info.plist') ? './GoogleService-Info.plist' : undefined);
const googleServicesJson =
  process.env.GOOGLE_SERVICES_JSON ?? (existsSync('./google-services.json') ? './google-services.json' : undefined);

const googleSignInPlugin: [string, { iosUrlScheme: string }] | null = googleIosUrlScheme
  ? ['@react-native-google-signin/google-signin', { iosUrlScheme: googleIosUrlScheme }]
  : null;

const config = ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Second Memory',
  slug: 'second-memory',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  extra: {
    eas: {
      projectId: '7c947c69-771f-42b2-a29c-43fb1bd02aec',
    },
  },
  plugins: [
    'expo-dev-client',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        resizeMode: 'contain',
        backgroundColor: '#ffffff',
      },
    ],
    ...(googleSignInPlugin ? [googleSignInPlugin] : []),
  ],
  ios: {
    bundleIdentifier: 'com.secondmemory.mobile',
    ...(googleServicesPlist ? { googleServicesFile: googleServicesPlist } : {}),
    supportsTablet: true,
  },
  android: {
    package: 'com.secondmemory.mobile',
    ...(googleServicesJson ? { googleServicesFile: googleServicesJson } : {}),
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#ffffff',
    },
    predictiveBackGestureEnabled: false,
  },
  web: {
    favicon: './assets/favicon.png',
  },
});

export default config;
