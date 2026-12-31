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
    page.on('requestfailed', (r) => {
      if (r.url().startsWith('http://localhost:5176')) errors.push(r.url())
    })
    page.on('response', (r) => {
      if (r.url().startsWith('http://localhost:5176') && r.status() >= 400) errors.push(r.url())
    })

    await page.goto('http://localhost:5176/')
    await page.waitForSelector('article')
    await page.waitForLoadState('networkidle')
    const ready = await page.evaluate(async () => {
      await document.fonts.ready
      return Math.round(performance.now())
    })
    console.log(width, height, 'ms to stories and fonts', ready)

    assert.equal(await page.title(), 'Avis')
    assert.equal((await page.locator('h1').textContent())?.trim(), 'Avis')
    assert.equal(await page.locator('#settings, #open, input[type="checkbox"]').count(), 0)
    assert.equal(await page.locator('article.lead-story').count(), 1)
    assert.ok((await page.locator('#sec-trondheim article').count()) >= 3)
    assert.ok((await page.locator('#sec-norge article').count()) >= 3)
    assert.ok((await page.locator('#sec-verden article').count()) >= 3)

    await page.screenshot({ path: `.cache/qa/${width}-forsiden.png`, fullPage: false })

    // Test «Les hele artikkelen» utvidelse
    const expandBtn = page.locator('button.expand').first()
    if (await expandBtn.count()) {
      await expandBtn.scrollIntoViewIfNeeded()
      await expandBtn.click()
      assert.equal(await expandBtn.getAttribute('aria-expanded'), 'true')
    }

    // Skjermbilde av Trondheim-seksjonen
    await page.locator('#sec-trondheim').scrollIntoViewIfNeeded()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await page.screenshot({ path: `.cache/qa/${width}-trondheim.png`, fullPage: false })

    // Skjermbilde av Argumenter i saken
    const argBox = page.locator('aside.arguments').first()
    if (await argBox.count()) {
      await argBox.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `.cache/qa/${width}-arguments.png`, fullPage: false })
    }

    // Test alle skriftstørrelser (normal -> A+ maks)
    for (const plus of [0, 1, 2]) {
      for (let i = 0; i < plus; i++) await page.locator('#larger').click()
      const report = await page.evaluate(() => {
        const all = (selector) => [...document.querySelectorAll(selector)]
        return {
          articles: all('article').length,
          images: all('article figure img').length,
          expands: all('button.expand').length,
          withArgs: all('aside.arguments').length,
          size: getComputedStyle(document.querySelector('article h3')).fontSize,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          clipped: all('h1,h2,h3')
            .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
            .map((e) => e.textContent),
          small: all('a,button').filter(
            (e) => e.getClientRects().length && (e.offsetHeight < 48 || e.offsetWidth < 48),
          ).length,
          roligMentions: (document.body.innerText.match(/rolig avis/gi) ?? []).length,
        }
      })
      console.log(JSON.stringify(report))
      assert.deepEqual([report.overflow, report.clipped.length, report.small, report.roligMentions], [0, 0, 0, 0])
      assert.ok(report.articles >= 25)
      assert.ok(report.images >= 5)
    }

    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `.cache/qa/${width}-forsiden-large.png`, fullPage: false })

    await page.reload()
    await page.waitForSelector('article')
    assert.equal(await page.evaluate(() => localStorage.getItem('rolig-size')), '3')
    assert.deepEqual(errors, [])
    console.log('No console or network errors online')
    await context.close()
  }
} finally {
  await browser.close()
}
