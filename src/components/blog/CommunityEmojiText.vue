<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { loadEmojiManifest, splitEmojiText, subscribeEmojis } from '@/lib/community-emojis'
import { renderCommunityMarkdown } from '@/lib/community-markdown'
import '@/lib/community-markdown.css'

const props = withDefaults(defineProps<{ text: string; compact?: boolean; inlineOnly?: boolean }>(), { compact: true })
const host = ref<HTMLElement | null>(null)
const revision = ref(0)
onBeforeUnmount(subscribeEmojis(() => revision.value++))
onMounted(() => void loadEmojiManifest())

// If a local emoji already matches the manifest, keep its DOM node (and
// focus) intact when the remaining emoji definitions arrive.
const emojiKey = computed(() => {
  if (!props.text.includes(':')) return ''
  void revision.value
  return JSON.stringify(splitEmojiText(props.text).flatMap(part => part.emoji ? [part.emoji] : []))
})
watch([host, () => props.text, () => props.compact, () => props.inlineOnly, emojiKey], () => {
  if (host.value) renderCommunityMarkdown(host.value, props.text, props.compact, props.inlineOnly)
}, { flush: 'post' })
</script>
<template><div ref="host" /></template>
