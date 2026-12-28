/**
 * Capacitor configuration for Android (APK/AAB) and iOS (IPA) packaging.
 * Intentionally typed without importing `@capacitor/cli` until native Capacitor dependencies
 * are installed in a mobile build environment, keeping web TypeScript checks clean.
 */
const capacitorConfig = {
  appId: 'gh.salarypilot.app',
  appName: 'SalaryPilot Ghana',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'automatic',
    limitsNavigationsToAppBoundDomains: true,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#070D19',
      showSpinner: false,
    },
    CapacitorSQLite: {
      iosDatabaseLocation: 'Library/CapacitorDatabase',
      androidIsEncryption: true,
      iosIsEncryption: true,
    },
  },
} as const;

export default capacitorConfig;
