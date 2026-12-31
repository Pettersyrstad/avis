import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'

mkdirSync('.cache/qa', { recursive: true })
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true })
try {
  for (const [width, height] of [
    [1280, 720],
    [390, 844],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      locale: 'nb-NO',
      hasTouch: width < 500,
      isMobile: width < 500,
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    page.on('requestfailed', (r) => errors.push(r.url()))
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url())
    })

    await page.goto('http://localhost:5176/')
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await page.waitForLoadState('networkidle')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('article')
    const ready = await page.evaluate(async () => {
      await document.fonts.ready
      return Math.round(performance.now())
    })
    console.log(width, height, 'ms to stories and fonts', ready)

    // Minimalistisk papiravis: ingen innstillingsdialog eller kildevelger.
    assert.equal(await page.locator('#settings, #open, input[type="checkbox"]').count(), 0)
    assert.equal(await page.locator('article').count(), 8)
    assert.equal(await page.locator('article.lead-story').count(), 1)

    await page.screenshot({ path: `.cache/qa/${width}-forsiden.png`, fullPage: false })
    const argBox = page.locator('aside.arguments').first()
    if (await argBox.count()) {
      await argBox.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `.cache/qa/${width}-arguments.png`, fullPage: false })
    }

    await page.locator('[data-view=local]').click()
    await page.waitForLoadState('networkidle')
    assert.ok((await page.locator('article').count()) > 0)
    console.log('Trondheim', await page.locator('article').count())
    await page.screenshot({ path: `.cache/qa/${width}-trondheim.png`, fullPage: false })

    await page.locator('[data-view=all]').click()
    await page.waitForLoadState('networkidle')
    for (let i = 0; i < 32 && (await page.locator('#more').isVisible()); i++)
      await page.locator('#more').click()
    assert.ok(await page.locator('#more').isHidden())

    for (const plus of [0, 1, 2]) {
      for (let i = 0; i < plus; i++) await page.locator('#larger').click()
      const report = await page.evaluate(() => {
        const all = (selector) => [...document.querySelectorAll(selector)]
        return {
          cards: all('article').length,
          size: getComputedStyle(document.querySelector('article h3')).fontSize,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          clipped: all('h1,h2,h3')
            .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
            .map((e) => e.textContent),
          invalid: all('article').filter(
            (e) =>
              !e.querySelector('p.lead') ||
              e.querySelectorAll('.body p').length < 1 ||
              e.querySelectorAll('li').length > 0 ||
              e.querySelectorAll('.arg-row').length > 2 ||
              !e.querySelector('a.original[target="_blank"]'),
          ).length,
          withArgs: all('aside.arguments').length,
          small: all('a,button,label').filter(
            (e) => e.getClientRects().length && (e.offsetHeight < 48 || e.offsetWidth < 48),
          ).length,
        }
      })
      console.log(JSON.stringify(report))
      assert.deepEqual([report.overflow, report.clipped.length, report.invalid, report.small], [0, 0, 0, 0])
    }

    await page.locator('[data-view=today]').click()
    await page.waitForLoadState('networkidle')
    await page.screenshot({ path: `.cache/qa/${width}-forsiden-large.png`, fullPage: false })

    await page.reload()
    await page.waitForSelector('article')
    assert.equal(await page.evaluate(() => localStorage.getItem('rolig-size')), '3')
    await page.waitForLoadState('networkidle')
    assert.deepEqual(errors, [])
    console.log('No console or network errors online')

    await context.setOffline(true)
    await page.reload()
    await page.waitForSelector('article', { timeout: 6000 })
    assert.match(await page.locator('#notice').innerText(), /Uten nett/)
    console.log('Offline version available')
    await context.close()
  }
} finally {
  await browser.close()
}
