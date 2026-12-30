const SESSION_KEY = 'tonks:priestess:portrait-shown'
const CHANCE = .12
// Survive pet switches and remounts even if the browser blocks storage.
let attemptedThisPage = false
let awaitingFrame = false
let rolledEntrance = false
const ENTRY_KEY = 'tonks:priestess:portrait-entry'

function winsEntrance() {
  if (rolledEntrance) return false
  rolledEntrance = true
  try {
    if (sessionStorage.getItem(ENTRY_KEY)) return false
    sessionStorage.setItem(ENTRY_KEY, '1')
  } catch { /* The page guard also covers blocked storage. */ }
  return Math.random() < .10
}

export function createVisitDuration() {
  let remaining = 120 + Math.floor(Math.random() * 181)
  let elapsed = 0
  return {
    get elapsed() { return elapsed },
    get remaining() { return remaining },
    tick(paused = false) {
      elapsed++
      if (!paused) remaining = Math.max(0, remaining - 1)
    },
    extend(seconds = 60) { remaining = Math.max(remaining, seconds) },
  }
}

function shownInTab() {
  try { return sessionStorage.getItem(SESSION_KEY) === '1' } catch { return false }
}

export function createCameoClock(onStart: () => void, entrance = false) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let retry = false
  let early: boolean | undefined
  let pending = false
  let disposed = false

  function cancel() {
    clearTimeout(timer)
    timer = undefined
  }

  function update(eligible: boolean) {
    if (!eligible) return cancel()
    if (disposed || timer !== undefined || pending || attemptedThisPage || shownInTab()) return
    if (awaitingFrame) {
      pending = true
      onStart()
      return
    }
    early ??= entrance && winsEntrance()
    const min = retry ? 120_000 : 45_000
    timer = setTimeout(() => {
      timer = undefined
      if (attemptedThisPage || shownInTab()) return
      if (!early && Math.random() >= CHANCE) {
        retry = true
        update(true)
        return
      }
      awaitingFrame = pending = true
      onStart()
    }, early ? 3000 + Math.random() * 5000 : min * (1 + Math.random()))
  }

  // Commit only once the portrait is visible. Failed loads can retry after refresh.
  function shown(manual = false) {
    if (disposed || (!pending && !manual)) return
    cancel()
    awaitingFrame = pending = false
    attemptedThisPage = true
    try { sessionStorage.setItem(SESSION_KEY, '1') } catch { /* Page guard still applies. */ }
  }

  function dispose() {
    disposed = true
    cancel()
  }

  // A failed asset should not cause an endless load loop on this page.
  function failed() {
    if (!pending) return
    awaitingFrame = pending = false
    attemptedThisPage = true
  }
  return { update, shown, failed, dispose }
}
