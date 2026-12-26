const SESSION_KEY = 'tonks:priestess:portrait-shown'
const CHANCE = .12
// Survive pet switches and remounts even if the browser blocks storage.
let attemptedThisPage = false

function shownInTab() {
  try { return sessionStorage.getItem(SESSION_KEY) === '1' } catch { return false }
}

export function createCameoClock(onStart: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let retry = false
  let pending = false
  let disposed = false

  function cancel() {
    clearTimeout(timer)
    timer = undefined
  }

  function update(eligible: boolean) {
    if (!eligible) return cancel()
    if (disposed || timer !== undefined || attemptedThisPage || shownInTab()) return
    const min = retry ? 120_000 : 45_000
    timer = setTimeout(() => {
      timer = undefined
      if (attemptedThisPage || shownInTab()) return
      if (Math.random() >= CHANCE) {
        retry = true
        update(true)
        return
      }
      attemptedThisPage = pending = true
      onStart()
    }, min * (1 + Math.random()))
  }

  // Commit only once the portrait is visible. Failed loads can retry after refresh.
  function shown() {
    if (disposed || !pending) return
    pending = false
    try { sessionStorage.setItem(SESSION_KEY, '1') } catch { /* Page guard still applies. */ }
  }

  function dispose() {
    disposed = true
    cancel()
  }

  return { update, shown, dispose }
}
