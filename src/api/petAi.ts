import type { PetType } from '@/stores/petEnv'

export type PetAIStage = 'thinking' | 'searching'
export interface PetAIReply { reply: string; emoji_id?: string }

export interface PetAIRequest {
  pet_id: PetType
  question_id: string
  answer: string
  context?: {
    previous_answer?: string
    user_name?: string
    city?: string
    weather?: { desc?: string; temp?: number }
  }
}

interface PetAIEvent {
  type: 'status' | 'result' | 'error'
  stage?: PetAIStage
  reply?: string
  emoji_id?: string
  code?: string
}

export class PetAIError extends Error {
  constructor(public readonly code: string) {
    super(code)
    this.name = 'PetAIError'
  }
}

const CLIENT_ID_KEY = 'pet_ai_client_id'
let temporaryClientId: string | undefined

// HTTP previews on a LAN may expose getRandomValues but not randomUUID.
// The rate limiter accepts an opaque ID and does not require UUID syntax.
function newClientId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

export function getPetAIClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY)
    if (existing) return existing
    const generated = newClientId()
    localStorage.setItem(CLIENT_ID_KEY, generated)
    return generated
  } catch {
    return temporaryClientId ??= newClientId()
  }
}

export function parseSSEBlock(block: string): PetAIEvent | null {
  const dataLines = block
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
  if (!dataLines.length) return null
  try {
    return JSON.parse(dataLines.join('\n')) as PetAIEvent
  } catch {
    throw new PetAIError('invalid_stream')
  }
}

export async function streamPetReply(
  payload: PetAIRequest,
  onStage: (stage: PetAIStage) => void,
  timeoutMs = 35_000,
  signal?: AbortSignal,
): Promise<PetAIReply> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  // Multi-round searches may take longer than one chat call. Each valid stage
  // renews the idle timeout, while the hard deadline bounds the entire reply.
  let timer = window.setTimeout(abort, timeoutMs)
  const deadline = window.setTimeout(abort, 90_000)
  try {
    const response = await fetch('/api/pet/reply', {
      method: 'POST', credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        'X-Client-ID': getPetAIClientId(),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { code?: string } | null
      throw new PetAIError(body?.code || `http_${response.status}`)
    }
    if (!response.body) throw new PetAIError('empty_stream')

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let reply: PetAIReply | undefined

    const handleBlock = (block: string) => {
      const event = parseSSEBlock(block)
      if (!event) return
      if (event.type === 'status' && (event.stage === 'thinking' || event.stage === 'searching')) {
        window.clearTimeout(timer)
        timer = window.setTimeout(abort, timeoutMs)
        onStage(event.stage)
      } else if (event.type === 'result' && typeof event.reply === 'string' && event.reply.trim()) {
        reply = { reply: event.reply, ...(typeof event.emoji_id === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(event.emoji_id) ? { emoji_id: event.emoji_id } : {}) }
      } else if (event.type === 'error') {
        throw new PetAIError(event.code || 'reply_failed')
      }
    }

    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      let boundary = buffer.match(/\r?\n\r?\n/)
      while (boundary?.index != null) {
        handleBlock(buffer.slice(0, boundary.index))
        buffer = buffer.slice(boundary.index + boundary[0].length)
        boundary = buffer.match(/\r?\n\r?\n/)
      }
      if (done) break
    }
    if (buffer.trim()) handleBlock(buffer)
    if (!reply) throw new PetAIError('empty_reply')
    return reply
  } catch (error) {
    if (error instanceof PetAIError) throw error
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new PetAIError('timeout')
    }
    throw new PetAIError('network_error')
  } finally {
    signal?.removeEventListener('abort', abort)
    window.clearTimeout(timer)
    window.clearTimeout(deadline)
  }
}
