import { chromium, expect, test } from '@playwright/test'

test('downloaded media, interrupted timers, audio and personal records survive a disconnected browser restart', async ({ baseURL, viewport }, info) => {
  test.setTimeout(70000)
  const profile = info.outputPath('browser-profile')
  const launch = options => chromium.launchPersistentContext(profile, {
    ...(process.env.WRKT_BROWSER_CHANNEL ? { channel: process.env.WRKT_BROWSER_CHANNEL } : {}),
    viewport, ...options,
  })
  let context = await launch({})
  try {
    await context.addInitScript(() => {
      const original = AudioContext.prototype.createOscillator
      window.testTones = 0
      AudioContext.prototype.createOscillator = function (...args) {
        window.testTones++
        return original.apply(this, args)
      }
    })
    let page = context.pages()[0]
    await page.goto(`${baseURL}/exercises`)
    await page.getByRole('button', { name: 'New exercise' }).click()
    await page.getByLabel('Exercise name').fill('Offline movement')
    await page.locator('input[type=file]').setInputFiles('public/media/squat-start.png')
    await expect(page.getByRole('button', { name: 'Remove image 1' })).toBeVisible()
    await page.getByRole('button', { name: 'Save exercise' }).click()
    await page.goto(`${baseURL}/routines/new`)
    await page.getByLabel('Routine name').fill('Offline routine')
    await page.getByRole('button', { name: 'Add section' }).click()
    const add = name => page.getByRole('button', { name: name, exact: false }).last().click()
    await add('Add exercise')
    await page.getByRole('dialog').getByRole('button', { name: /Offline movement/ }).click()
    await page.getByRole('dialog', { name: 'Configure Offline movement' }).getByRole('button', { name: 'Add exercise', exact: true }).click()
    await add('Add exercise')
    await page.getByRole('dialog').getByRole('button', { name: /Forearm plank/ }).click()
    const plank = page.getByRole('dialog', { name: 'Configure Forearm plank' })
    await expect(plank.getByLabel('Activity type')).toHaveValue('duration')
    await plank.getByLabel('Duration (seconds)', { exact: true }).fill('3')
    await plank.getByRole('button', { name: 'Add exercise', exact: true }).click()
    await page.getByRole('button', { name: 'Save routine' }).click()
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await page.getByRole('button', { name: 'Download for offline use', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Downloaded for offline use' })).toBeVisible()
    const routineURL = page.url()

    await context.setOffline(true)
    await page.reload()
    await expect(page.getByText('Offline', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => fetch('/network-probe?offline=1').then(() => true, () => false))).toBe(false)
    await expect(page.getByRole('img', { name: 'Offline movement, position 1', exact: true })).toHaveAttribute('src', /^blob:/)
    await expect(page.getByRole('img', { name: 'Forearm plank, position 1', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.getByLabel('Routine name').fill('Offline routine updated')
    await page.getByRole('button', { name: 'Save routine' }).click()
    await page.getByRole('button', { name: 'Start workout', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Start workout', exact: true }).click()
    await page.getByRole('button', { name: 'Complete set', exact: true }).click()
    await expect.poll(() => page.evaluate(() => window.testTones)).toBeGreaterThan(0)
    await page.getByRole('button', { name: 'Skip rest' }).click()
    await page.getByRole('button', { name: 'Start timer' }).click()
    await expect(page.getByRole('timer')).toBeVisible()
    await context.close()
    context = await launch({ offline: true })
    page = context.pages()[0]
    await page.goto(`${baseURL}/workout`)
    expect(await page.evaluate(() => fetch('/network-probe?offline=2').then(() => true, () => false))).toBe(false)
    await expect(page.getByRole('heading', { name: 'Save your workout' })).toBeVisible({ timeout: 12000 })
    await page.getByRole('button', { name: 'Complete and save' }).click()
    await expect(page.getByRole('dialog', { name: 'Offline routine updated' })).toContainText('100% complete')
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await page.goto(`${baseURL}/progress/measurements`)
    await page.getByRole('button', { name: 'Add measurement' }).click()
    await page.getByLabel('Measurement value').fill('73')
    await page.getByRole('button', { name: 'Save measurement' }).click()
    await page.reload()
    await expect(page.getByRole('strong').filter({ hasText: /^73 kg$/ })).toBeVisible()
    await page.goto(`${baseURL}/progress/history`)
    await expect(page.getByRole('button', { name: /Offline routine updated/ })).toBeVisible()
    await page.goto(routineURL)
    await expect(page.getByRole('img', { name: 'Offline movement, position 1', exact: true })).toHaveAttribute('src', /^blob:/)
  } finally {
    await context.close()
  }
})
