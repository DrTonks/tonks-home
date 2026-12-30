<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { History, Send, X } from 'lucide-vue-next'
import { usePhone, type Pose, type CameoScene } from './phone/usePhone'

const props = defineProps<{ scene: () => CameoScene }>()
const emit = defineEmits<{ close: []; pose: [face: Pose, talking: boolean] }>()
const {
  state, expression, textSpeech, remaining, maxLength, status, messages, draft, submit, ready, pending, notice, leave,
} = usePhone({ mode: 'chat', character: 'priestess', occasion: 'outgoing', cameo: props.scene },
  () => emit('close'), () => {})
const history = ref(false)
const input = ref<HTMLInputElement>()
const log = ref<HTMLElement>()
const last = computed(() => messages.value.at(-1))
const ended = computed(() => state.value === 'ended' || remaining.value === 0)
const canSend = computed(() => ready.value && remaining.value !== 0 && !pending.value)
watch([expression, textSpeech], ([pose, speaking]) => emit('pose', pose, speaking))
watch(canSend, async on => {
  if (on) {
    await nextTick()
    if (document.activeElement === document.body) input.value?.focus({ preventScroll: true })
  }
})
watch([history, () => last.value?.text], () => {
  if (log.value) log.value.scrollTop = log.value.scrollHeight
}, { flush: 'post' })
function send() {
  if (!canSend.value || !draft.value.trim()) return
  history.value = false
  submit()
  input.value?.focus({ preventScroll: true })
}
</script>

<template>
  <section class="cameo-chat" aria-label="与普瑞赛斯自由聊天" @pointerdown.stop @click.stop>
    <header>
      <strong>普瑞赛斯</strong><small>{{ status }}{{ remaining == null ? '' : ' · 今日余 ' + remaining + ' 次' }}</small>
      <button v-if="messages.length" aria-label="本次对话记录" :aria-pressed="history" @click="history = !history"><History :size="16" /></button>
      <button title="结束聊天" aria-label="结束聊天" @click="leave"><X :size="17" /></button>
    </header>
    <div ref="log" class="chat-log" role="log">
      <template v-if="history">
        <p v-for="(line, i) in messages" :key="i" :class="{ mine: line.me }">{{ line.text || '…' }}</p>
      </template>
      <p v-else-if="last">{{ last.text || (pending ? '…' : '') }}</p>
      <p v-else-if="!notice">我在听。你想说什么？</p>
    </div>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <form v-if="!ended" @submit.prevent="send">
      <input ref="input" v-model="draft" :maxlength="maxLength" aria-label="给普瑞赛斯的消息"
        placeholder="和她说说话…" autocomplete="off" @keydown.enter="($event.isComposing || $event.keyCode === 229) && $event.preventDefault()" />
      <button type="submit" :disabled="!canSend || !draft.trim()" aria-label="发送消息"><Send :size="16" /></button>
    </form>
    <button v-else class="return" @click="leave">回到桌宠</button>
    <small v-if="!ended">服务支持时，AI 会参考相遇阶段、天气和互动</small>
  </section>
</template>

<style scoped>
.cameo-chat {
  position: absolute; top: 0; right: 0; width: min(320px, 42vw);
  background: var(--cloud-fill); color: hsl(var(--foreground)); box-shadow: var(--cloud-shadow);
  border: 1px solid hsl(var(--border)); border-radius: 18px; padding: 13px 15px;
  display: grid; gap: 10px; max-height: 48dvh; overflow: auto; pointer-events: auto; user-select: text;
  font-size: 14px; line-height: 1.6; backdrop-filter: blur(12px);
}
header, form { display: flex; align-items: center; gap: 6px }
header small, input { flex: 1; min-width: 0 }
small { font-size: 11px; color: hsl(var(--muted-foreground)) }
form { background: hsl(var(--muted)); padding: 4px 5px 4px 10px; border-radius: 12px }
input { background: transparent; color: inherit; outline: none }
form:focus-within { box-shadow: 0 0 0 2px hsl(var(--primary) / .42) }
button { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 9px; cursor: pointer }
button:hover, button[aria-pressed="true"] { background: hsl(var(--primary) / .15) }
.return { width: 100%; background: hsl(var(--muted)); font-size: 13px }
form button { background: hsl(var(--primary)); color: hsl(var(--primary-foreground)) }
form button:hover { background: hsl(var(--primary) / .88) }
button:disabled { opacity: .5; cursor: default }
.chat-log { max-height: 22dvh; overflow: auto; overflow-wrap: anywhere; white-space: pre-wrap }
.chat-log p + p { margin-top: 10px }
.mine { text-align: right; color: hsl(var(--muted-foreground)) }
.notice { font-size: 12px }
</style>
