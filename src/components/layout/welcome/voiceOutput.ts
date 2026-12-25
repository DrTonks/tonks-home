// One short-lived output for the whole notice. Keep it independent of the
// music analyser: a line of speech must not start a pet singing.
export function createVoiceOutput(onStateChange: () => void, onBlocked: () => void) {
  let context: AudioContext | undefined
  let source: AudioBufferSourceNode | undefined
  let startAt = 0
  let disabled = false
  let warmed = false

  let resumeRequest = 0

  // First called from the speaker button, then on returning to an enabled notice.
  function warm() {
    if (disabled || document.hidden || typeof AudioContext === 'undefined') return
    try {
      if (!context) {
        context = new AudioContext({ latencyHint: 'interactive' })
        context.onstatechange = onStateChange
      }
      if (context.state !== 'running') {
        const request = ++resumeRequest
        void context.resume().catch(error => {
          if (request === resumeRequest && context?.state !== 'running' &&
              error?.name === 'NotAllowedError') onBlocked()
        })
      }
    } catch {
      disabled = true
    }
  }

  function stop() {
    if (!source) return
    ++resumeRequest
    source.onended = null
    source.stop()
    source.disconnect()
    source = undefined
  }

  function time() {
    if (!context || !source) return
    const rendered = context.getOutputTimestamp?.().contextTime
    const estimated = context.currentTime - (context.outputLatency || context.baseLatency || 0)
    return Math.max(0, (rendered || estimated) - startAt)
  }

  async function play(blob: Blob, signal: AbortSignal, ended: () => void) {
    const ctx = context
    if (!ctx || disabled) return false
    try {
      // Decode just the current line. Network prefetch keeps compressed bytes.
      const data = await ctx.decodeAudioData(await blob.arrayBuffer())
      if (signal.aborted) return false

      // A running context can still be waiting for its first device callback.
      // Wait for progress, bounded even on browsers without output timestamps.
      const initial = ctx.getOutputTimestamp?.().contextTime ?? 0
      const deadline = performance.now() + (warmed ? 0 : 450)
      while (!signal.aborted && !document.hidden && performance.now() < deadline) {
        if (ctx.state === 'running' &&
          (!ctx.getOutputTimestamp || (ctx.getOutputTimestamp().contextTime ?? 0) > initial)) break
        await new Promise(resolve => setTimeout(resolve, 24))
      }
      if (signal.aborted || ctx.state === 'closed') return false
      if (ctx.state !== 'running' && !document.hidden) return false
      const ready = warmed || (ctx.getOutputTimestamp?.().contextTime ?? 0) > initial
      const node = ctx.createBufferSource()
      node.buffer = data
      node.connect(ctx.destination)
      node.onended = () => {
        if (source !== node) return
        node.disconnect()
        source = undefined
        ended()
      }
      // The MP3 also has a real 350 ms silent lead-in. Never seek past it.
      const lead = warmed ? .05 : ready ? .12 : .2
      startAt = ctx.currentTime + lead
      node.start(startAt)
      warmed = !document.hidden
      source = node
      return true
    } catch {
      return false
    }
  }

  return {
    play, stop, time,
    running: () => !!source && context?.state === 'running',
    visibility(muted: boolean) {
      if (context?.state === 'closed') return
      if (document.hidden || muted) {
        ++resumeRequest
        warmed = false
        void context?.suspend().catch(() => {})
      } else warm()
    },
    dispose() {
      stop()
      ++resumeRequest
      disabled = true
      if (context) context.onstatechange = null
      void context?.close().catch(() => {})
      context = undefined
    },
  }
}
