import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'McCar Riviera',
  slug: 'mccarriviera-staff',
  scheme: 'mccarriviera',
  version: '0.1.0',
  platforms: ['web', 'ios'],
  userInterfaceStyle: 'dark',
  plugins: [['expo-router', { sitemap: false }], 'expo-font'],
  web: {
    bundler: 'metro',
    output: 'single',
    name: 'McCar Riviera',
    lang: 'fr',
  },
};
export default config;
