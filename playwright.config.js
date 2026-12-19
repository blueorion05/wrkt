import { defineConfig } from '@playwright/test'

const emulator = process.env.WRKT_RUN_EMULATOR_BROWSER === '1'
const webkit = process.env.WRKT_BROWSER_ENGINE === 'webkit'
const port = emulator ? 5174 : webkit ? 4184 : 4183
const outDir = emulator ? 'dist-emulator' : webkit ? 'dist-webkit-test' : 'dist-guest-test'
const browser = process.env.WRKT_BROWSER_CHANNEL
export default defineConfig({
  testDir: './tests',
  testMatch: emulator ? '**/account.spec.js' : webkit ? ['**/responsive.spec.js', '**/routing.spec.js', '**/interaction.spec.js']
    : ['**/browser.spec.js', '**/offline.spec.js', '**/responsive.spec.js', '**/routing.spec.js', '**/interaction.spec.js'],
  fullyParallel: true,
  workers: 2,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    ...(webkit ? { browserName: 'webkit' } : browser ? { channel: browser } : {}),
    trace: 'retain-on-failure',
  },
  projects: emulator ? [{ name: 'Firebase emulator', use: { viewport: { width: 1440, height: 950 } } }] : [
    { name: 'Desktop', use: { viewport: { width: 1440, height: 990 } } },
    { name: 'Mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } },
  ],
  webServer: {
    command: `npm run build -- --outDir ${outDir} --bypass-lock && npm run preview -- --outDir ${outDir} --port ${port} --strictPort --bypass-lock`,
    env: {
      VITE_FIREBASE_EMULATORS: emulator ? 'true' : 'false',
      VITE_FIREBASE_API_KEY: '', VITE_FIREBASE_PROJECT_ID: '', VITE_FIREBASE_AUTH_DOMAIN: '', VITE_FIREBASE_APP_ID: '',
    },
    port,
    reuseExistingServer: false,
  },
})
