import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMusicStore } from '@/stores/music'
import { useAdminStore } from '@/stores/admin'
import type { WelcomeActor } from '../../welcome/actor'
import type { Occasion } from './occasions'
import { PhoneAudio } from './audio'
import { ListeningRhythm, reactionCooldown, reactions, sensePauses, type Reaction } from './callReactions'
import { GUEST_MESSAGE_LENGTH, guestTicket } from './guestChat'

// Only coarse, enumerated scene hints. Never serialize the notebook, location or track metadata.
export interface CameoScene {
  stage: number
  duration: number
  interaction: 'none' | 'head' | 'face' | 'badge' | 'case' | 'poke' | 'stay' | 'weather' | 'about'
  music: 'quiet' | 'singing' | 'listening'
  weather: number
}
export type Character = 'nichika' | 'priestess'
export type Mode = 'chat' | 'dial' | 'incoming'
export type Pose = Parameters<WelcomeActor['pose']>[0]
export const occasions: Record<Occasion, string> = {
  outgoing: '视频电话', signal: '未知信号', new_song: '曲库上新了', return: '好久不见',
  anniversary: '网站周年纪念', birthday: '生日快乐', spring: '新春来电',
  christmas: '圣诞来电', new_year: '新年第一通电话',
}

export type Phase = Mode | 'opening' | 'live' | 'ended'
type Line = { me: boolean; text: string }
export function usePhone(props: { character?: Character; mode: Mode; occasion: Occasion; actor?: WelcomeActor; cameo?: () => CameoScene },
                         exit: () => void, shown: () => void) {
  const music = useMusicStore()
  const admin = useAdminStore()
  const state = ref<Phase>(props.mode)
  const priestess = props.character === 'priestess'
  // A call can end before the handshake. Neither a ticket nor accepting a ring reveals the caller.
  const unknownSignal = ref(priestess && props.mode === 'incoming')
  const expression = ref<Pose>('wait')
  const textSpeech = ref(false)
  const ringing = computed(() => state.value === 'incoming')
  const chat = computed(() => props.mode === 'chat')
  // Keep the initial identity for the whole session. Changing it closes the dialog.
  const guest = props.mode === 'chat' && !admin.isLoggedIn
  const maxLength = guest ? GUEST_MESSAGE_LENGTH : 500
  const remaining = ref<number>()
  const dailyLimit = ref<number>()
  const notice = ref('')
  const elapsed = ref(0)
  const micOff = ref(false)
  const captions = ref(true)
  const live = ref('')
  const translated = ref('')
  const draft = ref('')
  const pending = ref(false)
  const transcript = ref<HTMLElement>()
  const messages = ref<Line[]>([])
  const ready = ref(false)
  const scene = ref(props.occasion)
  const preview = import.meta.env.DEV
  const time = ref(new Date())
  const pad = (n: number) => String(n).padStart(2, '0')
  const clock = computed(() => pad(time.value.getHours()) + ':' + pad(time.value.getMinutes()))
  const duration = computed(() => pad(Math.floor(elapsed.value / 60)) + ':' + pad(elapsed.value % 60))
  let speakEnd = 0
  let outputEnd = 0
  let silenceAware = false
  const manner = reactions[priestess ? 'priestess' : 'nichika']
  const rhythm = new ListeningRhythm()
  let reacting: Reaction | undefined
  let listening = false
  let turns = 0
  let interruptedAt = -Infinity
  let lastGreeting = -Infinity
  let lastPause = -Infinity
  let awaitingVoice = false
  let timer = 0
  let ringEnd = 0
  let start = 0
  let limit = 300
  let ticket = ''
  let supportsScene = false
  let expires = 0
  let audio: PhoneAudio | undefined
  let socket: WebSocket | undefined
  let resumeSong: string | undefined
  let ownsAudioFocus = false
  function claimAudioFocus() {
    ownsAudioFocus = true
    music.cancelResume = false
    music.phoneActive = true
  }
  let closed = false
  const session = new AbortController()
  const status = computed(() => {
    if (chat.value) {
      if (state.value === 'ended') return '已断开'
      if (pending.value) return '正在输入…'
      return ready.value ? '在线' : '连接中'
    }
    switch (state.value) {
      case 'live': return duration.value
      case 'opening': return priestess ? '正在同步信号…' : '正在接通…'
      case 'incoming': return priestess ? '等待接听' : occasions[scene.value] + ' · 邀请你视频通话'
      case 'ended': return '通话已结束'
      default: return '视频电话'
    }
  })
  function pose(name: Pose) {
    expression.value = name
    props.actor?.pose(name, name === 'surp1' ? 'surp' : name === 'wait' || name === 'think1' ? 'wait' : 'smile')
  }
  // An automatic invitation stays invisible until the grant is ready.
  const presented = ref(props.mode !== 'incoming')
  watch(() => presented.value ? props.actor : undefined, model => {
    if (model && !session.signal.aborted) {
      pose(state.value === 'live' ? expression.value : ringing.value ? 'smile3' : 'smile1')
      model.setVocalTrack(chat.value ? undefined : () => audio?.mouth() ?? 0)
    }
  }, { immediate: true })
  function disconnect(keepLastReply = false) {
    // The last guest turn can finish speaking after its socket is closed.
    // A real dismissal must still cancel that timer and release the actor.
    if (!keepLastReply) {
      clearTimeout(speakEnd)
      if (presented.value || textSpeech.value) props.actor?.speaking(false)
      textSpeech.value = false
    }
    if (session.signal.aborted) return
    endListening()
    clearTimeout(ringEnd)
    clearTimeout(outputEnd)
    clearInterval(timer)
    session.abort()
    const old = socket
    socket = undefined
    if (old) {
      old.onclose = old.onerror = old.onmessage = old.onopen = null
      old.close()
    }
    audio?.close()
    audio = undefined
    if (presented.value) props.actor?.setVocalTrack(undefined)
    presented.value = false
    if (ownsAudioFocus) {
      music.phoneActive = false
      if (resumeSong && !music.cancelResume && music.currentStreamUrl === resumeSong) music.isPlaying = true
      music.cancelResume = false
      ownsAudioFocus = false
      resumeSong = undefined
    }
  }
  function leave() {
    if (closed) return
    closed = true
    disconnect()
    exit()
  }
  function fail(message: string) {
    if (closed || state.value === 'ended') return
    const keepLastReply = guest && remaining.value === 0 && textSpeech.value
    disconnect(keepLastReply)
    ready.value = pending.value = false
    // A final failed turn receives retry followed by end. Keep both the
    // provider failure and the reason the visitor can no longer send.
    notice.value = guest && remaining.value === 0 && notice.value ? notice.value + ' ' + message : message
    state.value = 'ended'
    // A two-line limit notice can shorten the log after done's scroll.
    if (keepLastReply) pin()
    else pose('wait')
  }
  function previewRing() {
    if (!preview || !admin.isLoggedIn || state.value !== 'dial') return
    if (scene.value === 'outgoing') scene.value = priestess ? 'signal' : 'christmas'
    state.value = 'incoming'
    if (priestess) unknownSignal.value = true
    else pose('smile3')
    clearTimeout(ringEnd)
    ringEnd = window.setTimeout(leave, 28000)
  }
  function pin() {
    void nextTick(() => {
      if (transcript.value) transcript.value.scrollTop = transcript.value.scrollHeight
    })
  }
  function submit() {
    const text = draft.value.trim()
    if (!text || text.length > maxLength || pending.value || !chat.value || !ready.value ||
      remaining.value === 0 || socket?.readyState !== 1) return
    notice.value = draft.value = ''
    pending.value = true
    clearTimeout(speakEnd)
    textSpeech.value = false
    props.actor?.speaking(false)
    pose('think1')
    messages.value.push({ me: true, text }, { me: false, text: '' })
    const cameo = supportsScene ? props.cameo?.() : undefined
    socket.send(JSON.stringify({ text, cameo }))
    pin()
  }
  function stopReaction() {
    if (!reacting) return
    clearTimeout(speakEnd)
    if (reacting.glance) props.actor?.cancelGlance?.()
    reacting = undefined
    if (expression.value !== 'wait') pose('wait')
  }
  function endListening() {
    listening = false
    interruptedAt = -Infinity
    rhythm.clear()
    stopReaction()
  }
  function muted() {
    return micOff.value || audio?.inputMuted === true
  }
  function canReact() {
    return silenceAware && state.value === 'live' && !document.hidden && !muted()
      && !audio?.isPlaying && !awaitingVoice
  }
  function react(action: Reaction) {
    if (!canReact()) return
    stopReaction()
    if (action.pose) pose(action.pose)
    if (action.glance) {
      props.actor?.glance(action.glance)
      if (!priestess && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
        props.actor?.tilt?.('listen', action.glance === 'eye_right' ? -1 : 1)
    }
    reacting = action
    speakEnd = window.setTimeout(stopReaction, action.ms)
  }
  function listen() {
    if (listening || !silenceAware || muted() || document.hidden) return
    listening = true
    // A transcript can precede the provider's interrupt. Do not animate
    // over speech, or stop playback just because the microphone got loud.
    if (!canReact()) return
    const now = performance.now()
    if (sensePauses) rhythm.begin(now)
    if (now - interruptedAt < 900) {
      react(manner.interrupted)
      return
    }
    stopReaction()
    const acknowledge = turns % manner.listenEvery === 0
    turns++
    if (acknowledge && now - lastGreeting >= reactionCooldown) {
      lastGreeting = now
      react(manner.listen)
    }
  }
  function sendMicFrame(chunk: ArrayBuffer) {
    if (state.value !== 'live' || socket?.readyState !== 1 || socket.bufferedAmount >= 16000) {
      if (listening) endListening()
      return
    }
    socket.send(chunk)
    if (!rhythm.active) return
    if (!canReact()) return endListening()
    const now = performance.now()
    const event = rhythm.frame(chunk, now)
    if (event === 'reset') return endListening()
    if (event && now - lastPause >= reactionCooldown) {
      lastPause = now
      react(manner[event])
    }
  }
  function reportPresence() {
    if (!silenceAware || socket?.readyState !== 1) return
    const presence = { type: 'presence', muted: muted(), hidden: document.hidden }
    if (presence.muted || presence.hidden) endListening()
    socket.send(JSON.stringify(presence))
  }
  function waitForOutput(replyId?: string) {
    // done finishes the text. Only playback_end guarantees no more PCM
    // will be queued. Recheck the device clock after the estimated drain.
    clearTimeout(outputEnd)
    function check() {
      if (!audio || socket?.readyState !== 1) return
      const remaining = replyId ? audio.remainingMs : audio.voiceRemainingMs
      if (remaining > 0) {
        outputEnd = window.setTimeout(check, Math.max(60, Math.ceil(remaining)))
        return
      }
      if (expression.value !== 'wait') pose('wait')
      if (replyId) socket.send(JSON.stringify({ type: 'played', replyId }))
    }
    // Legacy gateways accept binary PCM only. Keep their short grace
    // period for trailing packets, but never cut off a longer utterance.
    if (replyId) check()
    else outputEnd = window.setTimeout(check, 1900)
  }
  function receive(evt: MessageEvent) {
    if (session.signal.aborted) return
    if (evt.data instanceof ArrayBuffer) {
      if (state.value !== 'live') return
      const voiced = audio?.play(evt.data)
      if (voiced && (reacting || rhythm.active)) endListening()
      if (awaitingVoice && voiced) {
        awaitingVoice = false
        pose('smile1')
      }
      return
    }
    const packet = JSON.parse(evt.data)
    if (unknownSignal.value && packet.type !== 'ready' && packet.type !== 'end') return
    if (guest && Number.isInteger(packet.remaining) && packet.remaining >= 0) {
      remaining.value = packet.remaining
    }
    switch (packet.type) {
      case 'ready':
        supportsScene = priestess && chat.value && packet.cameo === 1
        ready.value = true
        if (!chat.value) {
          audio?.setOutputRate(packet.sampleRate ?? 16000)
          if (session.signal.aborted) return
          unknownSignal.value = false
          start = performance.now()
          state.value = 'live'
          silenceAware = packet.silenceAware === true
          if (silenceAware) {
            document.addEventListener('visibilitychange', reportPresence, { signal: session.signal })
            reportPresence()
          }
        }
        break
      case 'listening':
        // Older gateways may omit listening_end after discarding a transcript.
        // A new onset has its own cadence, but shares the reaction cooldown.
        if (listening) endListening()
        listen()
        break
      case 'listening_end':
        endListening()
        break
      case 'quiet':
        endListening()
        react(manner.quiet)
        break
      case 'playback_end':
        if (silenceAware && typeof packet.replyId === 'string' && packet.replyId) waitForOutput(packet.replyId)
        break
      case 'interrupt': {
        clearTimeout(outputEnd)
        // Ordinary completed turns also send interrupt. Require both a
        // queued voice and confirmed caller speech, in either packet order.
        const overlap = !!audio?.voiceRemainingMs && silenceAware && !muted() && !document.hidden
        const heardCaller = listening
        endListening()
        awaitingVoice = false
        audio?.interrupt()
        if (expression.value !== 'wait') pose('wait')
        live.value = translated.value = ''
        if (overlap) {
          interruptedAt = performance.now()
          if (heardCaller) listen()
        }
        break
      }
      case 'thinking':
        clearTimeout(outputEnd)
        clearTimeout(speakEnd)
        endListening()
        awaitingVoice = !chat.value
        live.value = translated.value = ''
        pose('think1')
        break
      case 'text':
        if (chat.value) {
          const last = messages.value.at(-1)
          if (last && !last.me) last.text += packet.delta
          pin()
        } else live.value += packet.delta
        break
      case 'done':
        pending.value = false
        awaitingVoice = false
        if (chat.value || expression.value !== packet.pose) pose(packet.pose)
        if (chat.value) {
          const last = messages.value.at(-1)
          if (last && !last.me) last.text = packet.text
          clearTimeout(speakEnd)
          textSpeech.value = true
          props.actor?.speaking(true)
          speakEnd = window.setTimeout(() => {
            textSpeech.value = false
            if (state.value === 'ended') pose('wait')
            else if (priestess) expression.value = 'wait'
            props.actor?.speaking(false)
          }, Math.min(4600, packet.text.length * 90))
          pin()
        } else {
          live.value = packet.text
          translated.value = packet.translation
          if (!silenceAware) waitForOutput()
        }
        break
      case 'retry':
        if (!chat.value || !pending.value) return
        pending.value = false
        notice.value = packet.message
        messages.value.pop()
        const failed = messages.value.pop()
        if (!draft.value) draft.value = failed?.text || ''
        pose('wait')
        break
      case 'end':
        fail(packet.message || '连接已断开，请重新打开')
    }
  }
  function connect() {
    const route = guest ? 'guest-chat' : chat.value ? 'chat' : 'phone'
    const url = new URL('/api/nichika/' + route, location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = socket = new WebSocket(url)
    ws.binaryType = 'arraybuffer'
    ws.onmessage = receive
    ws.onopen = () => {
      ws.send(JSON.stringify(chat.value ? { ticket } : { ticket, occasion: scene.value }))
      ticket = ''
    }
    ws.onclose = ws.onerror = () => fail(remaining.value === 0
      ? '今天的聊天次数已用完，明天再来吧' : '连接已断开，请重新打开')
    session.signal.addEventListener('abort', () => clearTimeout(deadline), { once: true })
    const deadline = window.setTimeout(() => { if (!ready.value) fail('连接超时，请稍后再试') }, 18000)
  }

  async function authorize() {
    if (!guest && !admin.isLoggedIn) return leave()
    ready.value = false
    const timeout = window.setTimeout(() => {
      if (ringing.value) leave()
      else fail('验证权限超时，请稍后再试')
    }, 7000)
    try {
      if (guest) {
        const grant = await guestTicket(props.character ?? 'nichika', session.signal)
        if (session.signal.aborted) return
        ticket = grant.ticket
        remaining.value = grant.remaining
        dailyLimit.value = grant.limit
        return
      }
      const mode = chat.value ? 'chat' : 'phone'
      const path = priestess
        ? `/api/nichika/access?mode=${mode}&character=priestess`
        : chat.value ? '/api/nichika/access?mode=chat' : '/api/nichika/access'
      const response = await fetch(path, { method: 'POST', credentials: 'omit',
        redirect: 'error', headers: { 'X-Admin-Secret': admin.secret }, signal: session.signal })
      if (!response.ok) throw Error(response.status === 403 ? '请重新登录管理员账户' :
        response.status === 409 ? '电话占线，请稍后再拨' :
        response.status === 502 ? '暂时连不上语音服务，可以先用自由聊天' :
        response.status === 429 ? '今日额度不足或请求过于频繁' : '服务暂不可用，请稍后再试')
      const data = await response.json()
      if (session.signal.aborted) return
      // An older gateway may ignore the character parameter and issue a Nichika ticket.
      if (priestess && data.character !== 'priestess') {
        throw Error(unknownSignal.value ? '当前服务暂不支持此来电' : '当前服务尚未接入普瑞赛斯')
      }
      if (!data.ticket) throw Error('暂时无法连接')
      ticket = data.ticket
      limit = data.seconds
      expires = performance.now() + 38000
      ready.value = true
    } finally { clearTimeout(timeout) }
  }
  async function accept() {
    if (closed || session.signal.aborted || !admin.isLoggedIn || !ready.value || !['dial', 'incoming'].includes(state.value)) return
    state.value = 'opening'
    clearTimeout(ringEnd)
    try {
      ready.value = false
      // A dial preview is silent. Let an album advance until the user calls,
      // then remember the exact version that was playing at that moment.
      if (!ownsAudioFocus) claimAudioFocus()
      if (music.isPlaying) {
        resumeSong = music.currentStreamUrl
        music.isPlaying = false
      }
      audio = new PhoneAudio(sendMicFrame, fail, reportPresence)
      await audio.open()
      // Opening the audio context must stay inside the click. A slow permission
      // prompt can outlive the preflight ticket. Renew it just before connecting.
      if (!session.signal.aborted && performance.now() >= expires) await authorize()
      if (!session.signal.aborted) {
        ready.value = false
        connect()
      }
    } catch (e) { fail(e instanceof Error ? e.message : '无法打开通话') }
  }
  function toggleMic() {
    micOff.value = !micOff.value
    audio?.setMuted(micOff.value)
    reportPresence()
  }

  watch(() => admin.secret, () => leave(), { flush: 'sync' })
  onMounted(async () => {
    window.addEventListener('pagehide', leave)
    timer = window.setInterval(() => {
      time.value = new Date()
      if (state.value === 'live') {
        elapsed.value = Math.floor((performance.now() - start) / 1000)
        if (elapsed.value >= limit) fail('本次通话已到时')
      }
    }, 1000)
    try {
      await authorize()
      if (closed || session.signal.aborted || (!guest && !admin.isLoggedIn)) return
      if (chat.value) {
        ready.value = false
        connect()
      } else if (ringing.value) {
        if (music.isPlaying) return leave()
        shown()
        if (session.signal.aborted) return
        claimAudioFocus()
        presented.value = true
        ringEnd = window.setTimeout(leave, 28000)
      }
    } catch (e) {
      if (ringing.value) return leave()
      fail(e instanceof Error ? e.message : '通话服务不可用')
    }
  })
  onBeforeUnmount(() => {
    closed = true
    window.removeEventListener('pagehide', leave)
    disconnect()
  })
  return { priestess, unknownSignal, expression, textSpeech, voiceLevel: () => audio?.mouth() ?? 0,
    chat, guest, remaining, dailyLimit, maxLength, ringing, state, messages, transcript, draft, submit, ready, pending, accept, leave,
    scene, preview, previewRing, status, duration, live, translated, notice, micOff, toggleMic, captions, clock }
}
