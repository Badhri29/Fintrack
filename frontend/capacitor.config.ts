import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.fintrack.personalfinance',
  appName: 'FinTrack',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: ['networth.duckdns.org']
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false
  }
};

export default config;
