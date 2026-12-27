import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getQuery, getStatusList, getOnlineCount, type StatusInfo, type QueryResponse } from '@/api/device'

export const useDeviceStore = defineStore('device', () => {
  const currentStatus = ref<QueryResponse | null>(null)
  const statusList = ref<StatusInfo[]>([])
  const onlineCount = ref<{ online_count: number; mobile_count: number } | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  // A breakpoint change may mount the next poller before this request settles.
  let queryRevision = 0
  async function fetchQuery() {
    const revision = ++queryRevision
    loading.value = true
    error.value = null
    try {
      const result = await getQuery()
      if (revision === queryRevision) currentStatus.value = result
    } catch (err) {
      if (revision === queryRevision) error.value = err instanceof Error ? err.message : '无法获取设备状态'
    } finally {
      if (revision === queryRevision) loading.value = false
    }
  }

  async function fetchStatusList() {
    try {
      statusList.value = await getStatusList()
    } catch (e) {
      console.error('fetchStatusList failed:', e)
    }
  }

  async function fetchOnlineCount() {
    try {
      onlineCount.value = await getOnlineCount()
    } catch (e) {
      console.error('fetchOnlineCount failed:', e)
    }
  }

  async function fetchAll() {
    await Promise.all([fetchQuery(), fetchStatusList(), fetchOnlineCount()])
  }

  return {
    currentStatus,
    statusList,
    onlineCount,
    loading,
    error,
    fetchQuery,
    fetchStatusList,
    fetchOnlineCount,
    fetchAll,
  }
})
