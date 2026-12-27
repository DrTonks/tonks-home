<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { BatteryFull, Captions, ChevronLeft, Mic, MicOff, Phone, PhoneOff, Send, Signal, Video, Wifi, X } from 'lucide-vue-next'
import type { WelcomeActor } from '../../welcome/actor'
import type { Occasion } from './occasions'
import PriestessSignal from './PriestessSignal.vue'
import { usePhone, type Character, type Mode } from './usePhone'

const props = defineProps<{ character?: Character; actor?: WelcomeActor; mode: Mode; occasion: Occasion; canPresent?: () => boolean }>()
const emit = defineEmits<{ close: []; mirror: [node: HTMLElement]; offered: [] }>()
const dialog = ref<HTMLDialogElement>()
const screen = ref<HTMLElement>()
const closing = ref(false)
const info = ref(false)
let pinned = false
function hideInfo() {
  pinned = info.value = false
}
function cancel() {
  if (info.value) hideInfo()
  else leave()
}
function onEscape(event: KeyboardEvent) {
  if (event.isComposing) return
  // Repeated native cancel events can be non-cancelable. Route physical Esc
  // here and keep the dialog close event as the final hangup safeguard.
  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat) cancel()
}
function focusInfo(event: FocusEvent) {
  if ((event.target as Element).matches(':focus-visible')) info.value = true
}
function toggleInfo() {
  pinned = info.value = !pinned
}
let finish = 0
function dismiss() {
  if (!dialog.value?.open || matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return emit('close')
  // Esc can arrive before the phone has risen. Start the descent from
  // the current frame instead of flashing a fully open phone first.
  const handset = dialog.value.querySelector<HTMLElement>('.handset')
  if (handset) {
    const style = getComputedStyle(handset)
    handset.style.transform = style.transform
    handset.style.opacity = style.opacity
  }
  closing.value = true
  finish = window.setTimeout(() => emit('close'), 240)
}
onBeforeUnmount(() => clearTimeout(finish))
const { priestess, expression, textSpeech, voiceLevel, chat, guest, remaining, dailyLimit, maxLength,
  ringing, state, messages, transcript, draft, submit, ready, pending, accept, leave,
  scene, unknownSignal, preview, previewRing, status, live, translated, notice, micOff, toggleMic, captions, clock } =
  usePhone(props, dismiss, () => {
    if (props.canPresent && !props.canPresent()) return leave()
    // A panel or editor may have opened while the incoming ticket was pending.
    if (document.hidden || !document.hasFocus() || document.querySelector(
      'dialog[open], [data-home-dialog], .notebook-overlay, [role="dialog"][data-state="open"], ' +
      'input:focus, textarea:focus, [contenteditable]:focus',
    )) return leave()
    present()
    emit('offered')
  })
function present() {
  dialog.value?.showModal()
  dialog.value?.focus({ preventScroll: true })
  if (screen.value) emit('mirror', screen.value)
}
onMounted(() => {
  if (props.mode !== 'incoming') present()
})
</script>

<template>
  <dialog ref="dialog" class="phone-layer" :class="{ closing, priestess }" @keydown.esc="onEscape"
    @cancel.prevent="cancel" @close="leave" @click.self="leave" @contextmenu.prevent
    :aria-label="priestess ? (chat ? '与普瑞赛斯自由聊天' : unknownSignal ? '接收到未知信号' : '普瑞赛斯的视频电话')
      : chat ? '与日花自由聊天' : '日花的视频电话'">
    <section class="handset" :inert="closing" :class="{ chat, ringing, 'call-preview': preview && state === 'dial' }">
      <div class="glass">
        <PriestessSignal v-if="priestess" :phase="state" :chat="chat" :incoming="scene !== 'outgoing'" :unknown="unknownSignal" :expression="expression"
          :text-speech="textSpeech" :voice-level="voiceLevel" />
        <template v-else>
          <div class="scenery" aria-hidden="true"><i /><i /><i /></div>
          <div class="stage" ref="screen" aria-hidden="true" />
        </template>
        <div class="hud" aria-hidden="true">
          <time>{{ clock }}</time><span class="speaker" /><Signal :size="14"/><Wifi :size="14"/><BatteryFull :size="20"/>
        </div>
        <header>
          <button type="button" class="corner" aria-label="关闭" @click="leave"><ChevronLeft v-if="chat"/><X v-else/></button>
          <h2 v-if="priestess">{{ unknownSignal ? '接收到未知信号' : '普瑞赛斯' }}</h2>
          <h2 v-else>七草日花</h2>
          <div class="status">
            <span class="about" @pointerenter="e => { if (e.pointerType === 'mouse') info = true }"
              @pointerleave="e => { if (e.pointerType === 'mouse' && !pinned) info = false }">
              <button type="button" :aria-label="`${status}，AI 说明`" aria-describedby="phone-info"
                :aria-expanded="info" @focus="focusInfo" @click="toggleInfo" @blur="hideInfo">
                <Video v-if="!chat" :size="14" aria-hidden="true" />{{ status }}
              </button>
              <span v-show="info" id="phone-info" role="tooltip">
                <template v-if="chat">
                  本次对话由 AI 生成，消息交由 DeepSeek 处理，关闭后本站不保存聊天记录。
                  <template v-if="guest">两位桌宠共用访客额度，每条最多 {{ maxLength }} 字，提交给模型即计次。<template v-if="dailyLimit">每天最多 {{ dailyLimit }} 条，北京时间零点重置。</template>本站用随机标识和网络地址限流。</template>
                </template>
                <template v-else>AI 合成语音，接通后按时计费。仅使用麦克风，不开启摄像头。语音由 Fish Audio 处理，识别后的文字交由 DeepSeek 处理。本站不保存录音和聊天记录。</template>
              </span>
            </span>
          </div>
          <button v-if="state === 'live'" type="button" class="corner cc" aria-label="字幕" :aria-pressed="captions" @click="captions = !captions"><Captions /></button>
        </header>
        <template v-if="chat">
          <section class="chat-sheet">
            <div ref="transcript" class="messages" role="log" aria-label="本次对话">
              <p v-if="!messages.length">{{ priestess ? '听得见吗？我一直在这里。' : '来啦？今天想跟我聊点什么？' }}</p>
              <p v-for="(m, i) in messages" :key="i" :class="{ mine: m.me }">{{ m.text || (notice ? '未能回复' : '…') }}</p>
            </div>
            <div v-if="notice" class="notice" role="alert">{{ notice }}</div>
            <div v-if="guest && remaining != null && state !== 'ended'" class="quota">
              <span role="status">今日还可发 <b>{{ remaining }}</b> 条</span>
              <span v-if="draft.length >= maxLength - 20">{{ draft.length }} / {{ maxLength }}</span>
            </div>
            <form @submit.prevent="submit">
              <textarea v-model="draft" rows="1" :maxlength="maxLength" placeholder="发消息…" aria-label="消息"
                :readonly="state === 'ended' || remaining === 0" @keydown.enter="e => { if (!e.shiftKey && !e.isComposing) { e.preventDefault(); submit() } }"/>
              <button class="send" type="submit" :disabled="pending || !draft.trim() || !ready || remaining === 0" aria-label="发送"><Send :size="18" /></button>
            </form>
          </section>
        </template>
        <footer v-else>
          <template v-if="state === 'live' || state === 'opening'">
            <div class="subtitle" aria-live="polite" v-if="captions && (translated || live)">
              <div v-if="live" lang="ja">{{ live }}</div>
              <strong v-if="translated">{{ translated }}</strong>
            </div>
            <div class="controls">
              <button type="button" @click="toggleMic" :aria-pressed="micOff" :disabled="state !== 'live'">
                <span><MicOff v-if="micOff"/><Mic v-else/></span>{{ micOff ? '恢复' : '静音' }}
              </button>
              <button type="button" @click="leave"><span class="red"><PhoneOff /></span>挂断</button>
            </div>
          </template>
          <template v-else-if="state === 'ended'">
            <div class="subtitle" role="alert">{{ notice }}</div>
            <button class="back" type="button" @click="leave">返回</button>
          </template>
          <template v-else>
            <div class="controls">
              <button type="button" @click="leave"><span class="red"><PhoneOff/></span>{{ ringing ? '拒接' : '取消' }}</button>
              <button type="button" :disabled="!ready" @click="accept"><span class="green"><Phone/></span>{{ ringing ? '接听' : '拨打' }}</button>
            </div>
            <button type="button" v-if="preview && !ringing" class="preview" @click="previewRing">预览来电</button>
          </template>
        </footer>
        <span class="indicator" aria-hidden="true"/>
      </div>
    </section>
  </dialog>
</template>

<style scoped src="./phone.css"></style>
