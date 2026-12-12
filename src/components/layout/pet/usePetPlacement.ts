import { computed, onMounted, onScopeDispose, ref, type Ref } from 'vue'

type Position = { x: number; y: number }

export function clampPetPosition(x: number, y: number, width: number, height: number): Position {
  return {
    x: Math.max(0, Math.min(window.innerWidth - width, x)),
    y: Math.max(0, Math.min(window.innerHeight - height, y)),
  }
}

export function usePetPlacement(pos: Ref<Position>, width: number, height: number) {
  const viewportWidth = ref(window.innerWidth)

  function onResize() {
    viewportWidth.value = window.innerWidth
    const { x, y } = pos.value
    const next = clampPetPosition(x, y, width, height)
    if (x !== next.x || y !== next.y) pos.value = next
  }

  onMounted(() => {
    onResize()
    window.addEventListener('resize', onResize)
  })
  onScopeDispose(() => window.removeEventListener('resize', onResize))

  // 视口变化时即使坐标仍有效，气泡也可能需要换边。
  return computed(() => pos.value.x + width / 2 > viewportWidth.value / 2 ? 'left' : 'right')
}
