import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.victorious416.vaultplay',
  appName: 'VaultPlay',
  webDir: 'dist',
  backgroundColor: '#120922',
  server: {
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#120922',
  },
  plugins: {
    SystemBars: {
      style: 'DARK',
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
    FirebaseAuthentication: {
      skipNativeAuth: true,
      providers: ['google.com'],
    },
  },
};

export default config;
