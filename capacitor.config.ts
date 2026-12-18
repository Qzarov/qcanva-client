import type { CapacitorConfig } from '@capacitor/cli';

const standBuild = process.env.VITE_ALLOW_HUB_OVERRIDE === '1';

const config: CapacitorConfig = {
  appId: 'pro.qzarov.qcanva',
  appName: 'QCanva',
  webDir: 'dist',
  server: {
    // Stand builds (VITE_ALLOW_HUB_OVERRIDE=1 at `cap sync`) may point the app
    // at an http hub in the local network. From an https page Chromium blocks
    // http images and websockets to private addresses (10.x, 192.168.x) even
    // with mixed content allowed, so stand builds serve the app from
    // http://localhost (still a secure context). Release keeps https.
    androidScheme: standBuild ? 'http' : 'https',
  },
  // Capacitor's verbose plugin logger dumps full call payloads (including
  // QSpaceAgent.register's userToken and NativeUpload Authorization headers)
  // into logcat in debug builds. Keep Capacitor's own bridge logger silent;
  // native services log sanitized diagnostics directly via android.util.Log.
  loggingBehavior: 'none',
  plugins: {
    // Use Android's HTTP stack for the existing fetch-based API client. This
    // avoids WebView network/CORS failures while keeping browser behavior unchanged.
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
