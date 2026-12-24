<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { isAxiosError } from 'axios'
import { RefreshCw, Wallet } from 'lucide-vue-next'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { readBalances, type BalanceReport, type BalanceStatus } from '@/api/ai-balances'
import { useAdminStore } from '@/stores/admin'

const open = defineModel<boolean>('open', { required: true })
const admin = useAdminStore()
const heading = ref<HTMLElement>()
const report = shallowRef<BalanceReport>()
const loading = ref(false)
const error = ref('')
let request: AbortController | undefined
const statuses: Record<BalanceStatus, string> = {
  ok: '未返回余额',
  not_configured: '未配置',
  unavailable: '暂时无法查询',
  unauthorized: '服务商鉴权失败',
  rate_limited: '请求过于频繁',
}
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium' })

function cancel() {
  request?.abort()
  request = undefined
  loading.value = false
}
function clear() {
  cancel()
  report.value = undefined
  error.value = ''
}
async function refresh() {
  if (!open.value || !admin.isLoggedIn || loading.value) return
  const job = request = new AbortController()
  loading.value = true
  error.value = ''
  try {
    const result = await readBalances(admin.secret, job.signal)
    if (!job.signal.aborted) report.value = result
  } catch (cause) {
    if (job.signal.aborted) return
    const status = isAxiosError(cause) ? cause.response?.status : undefined
    if (status === 401 || status === 403) {
      report.value = undefined
      error.value = '管理员身份已失效，请重新登录。'
    } else {
      error.value = report.value ? '刷新失败，仍显示上次查询结果。' : '暂时无法查询余额，请稍后重试。'
    }
  } finally {
    if (request === job) {
      loading.value = false
      request = undefined
    }
  }
}
// Retain the current height through the exit animation, never between visits.
watch(open, value => {
  if (!value) return cancel()
  clear()
  void refresh()
}, { immediate: true })
onBeforeUnmount(clear)
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[85dvh] max-w-md gap-0 overflow-y-auto p-0 text-foreground"
      @open-auto-focus.prevent="heading?.focus({ preventScroll: true })"
      @close-auto-focus="!open && clear()">
      <DialogHeader class="border-b border-border px-6 py-5">
        <DialogTitle class="flex items-center gap-2">
          <Wallet class="size-5 text-primary" aria-hidden="true" />
          <span ref="heading" tabindex="-1" class="outline-none">模型余额</span>
        </DialogTitle>
        <DialogDescription>查询结果缓存约 1 分钟，刷新时可能仍显示相同金额。</DialogDescription>
      </DialogHeader>
      <div class="px-6" :aria-busy="loading" aria-live="polite">
        <p v-if="loading && !report" class="py-8 text-center text-sm text-muted-foreground">正在查询余额…</p>
        <p v-if="error" role="alert" class="pt-4 pb-3 text-sm">{{ error }}</p>
        <ul v-if="report" class="divide-y divide-border">
          <li v-for="provider in report.providers" :key="provider.id" class="py-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-semibold">
                {{ provider.name }}
                <span v-if="provider.id === 'fish'" class="ml-1 text-xs font-medium text-muted-foreground">API 余额</span>
              </h3>
              <span v-if="provider.status !== 'ok' || !provider.balances.length" class="text-sm text-muted-foreground">
                {{ provider.id === 'fish' && provider.status === 'unauthorized'
                  ? '需要账单读取权限' : statuses[provider.status] ?? statuses.unavailable }}
              </span>
              <span v-else-if="provider.available === false" class="text-sm font-medium">服务不可用</span>
            </div>
            <a v-if="provider.id === 'fish' && provider.status !== 'ok'"
              class="mt-1 inline-block text-sm underline underline-offset-4"
              href="https://fish.audio/app/developers/billing/" target="_blank" rel="noopener noreferrer">
              前往 Fish Audio 查看 API 余额 ↗
            </a>
            <template v-if="provider.status === 'ok'">
              <div v-for="(amount, i) in provider.balances" :key="i" class="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 tabular-nums">
                <p class="text-xl font-semibold">
                  {{ amount.total }}
                  <span class="text-sm font-medium text-muted-foreground">{{ amount.currency || '未标明币种' }}</span>
                </p>
                <p class="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  <span v-if="amount.granted">赠送 {{ amount.granted }}</span>
                  <span v-if="amount.topped_up">充值 {{ amount.topped_up }}</span>
                </p>
              </div>
            </template>
          </li>
        </ul>
      </div>
      <footer class="flex items-center justify-between gap-3 border-t border-border bg-muted/30 px-6 py-3">
        <time v-if="report" :datetime="report.checked_at" class="text-xs text-muted-foreground">
          查询于 {{ dateFormat.format(Date.parse(report.checked_at)) }}
        </time>
        <Button class="ml-auto text-foreground hover:text-foreground dark:text-primary-foreground dark:hover:text-primary-foreground"
          size="sm" variant="secondary" :disabled="loading" @click="refresh">
          <RefreshCw :class="{ 'motion-safe:animate-spin': loading }" aria-hidden="true" />
          刷新
        </Button>
      </footer>
    </DialogContent>
  </Dialog>
</template>
