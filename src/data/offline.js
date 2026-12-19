export async function ensureOfflineShell() {
  if (!import.meta.env.PROD || !navigator.serviceWorker || !window.caches) {
    throw new Error('Offline downloads require the production WRKT app in a browser that supports service workers.')
  }
  const worker = navigator.serviceWorker
  const registration = await worker.getRegistration() ?? await worker.register('/sw.js')
  if (!registration.active) {
    let timeout
    try {
      await Promise.race([
        worker.ready,
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('The offline app files are still downloading. Keep WRKT open online and try again.')), 20000)
        }),
      ])
    } finally {
      clearTimeout(timeout)
    }
  }
  if (!await caches.match('/index.html')) {
    throw new Error('The offline app files are unavailable. Reopen WRKT online and try again.')
  }
}
