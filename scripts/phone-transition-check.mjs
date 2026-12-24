import assert from 'node:assert/strict'

// Sample the desktop side of the transition before the phone takes the canvas.
export async function observeDeparture(page, selector) {
  await page.evaluate(selector => {
    const dock = document.querySelector(selector)
    window.departure = []
    function sample() {
      if (dock.classList.contains('phone-away')) {
        const alpha = Number(getComputedStyle(dock).opacity)
        window.departure.push([alpha, !window.portrait || dock.contains(window.portrait)])
        if (alpha === 0) return
      }
      requestAnimationFrame(sample)
    }
    sample()
  }, selector)
}

export async function checkDeparture(page) {
  await page.waitForFunction(() => window.departure.at(-1)?.[0] === 0, null, { timeout: 3000 })
  const frames = await page.evaluate(() => window.departure)
  assert.ok(frames.some(([alpha]) => alpha > 0 && alpha < 1), 'desktop pet vanished instantly')
  assert.ok(frames.every(([alpha, present], i) =>
    (alpha === 0 || present) && (!i || alpha <= frames[i - 1][0])), 'portrait moved before fade completed')
}
