import { defineConfig } from '@playwright/test'

const emulator = process.env.WRKT_RUN_EMULATOR_BROWSER === '1'
const port = emulator ? 5174 : 4173
const browser = process.env.WRKT_BROWSER_CHANNEL
export default defineConfig({
  testDir: './tests',
  testMatch: emulator ? '**/account.spec.js' : ['**/browser.spec.js', '**/offline.spec.js'],
  fullyParallel: true,
  workers: 2,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    ...(browser ? { channel: browser } : {}),
    trace: 'retain-on-failure',
  },
  projects: emulator ? [{ name: 'Firebase emulator', use: { viewport: { width: 1440, height: 950 } } }] : [
    { name: 'Desktop', use: { viewport: { width: 1440, height: 990 } } },
    { name: 'Mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } },
  ],
  webServer: {
    command: emulator
      ? `npm run build -- --outDir dist-emulator && npm run preview -- --outDir dist-emulator --port ${port} --strictPort --bypass-lock`
      : `npm run preview -- --port ${port} --strictPort`,
    env: emulator ? { VITE_FIREBASE_EMULATORS: 'true' } : undefined,
    port,
    reuseExistingServer: true,
  },
})
