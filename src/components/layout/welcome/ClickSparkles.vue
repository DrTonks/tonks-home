<script setup lang="ts">
import { shallowRef } from 'vue'
import type { Particle } from '../pet/state'
import { usePetTasks } from '../pet/usePetTasks'

// Both actors are scaled independently. Keep each burst at its screen-space click
// point, even if the actor jumps away or switches costumes.
const particles = shallowRef<Particle[]>([])
const tasks = usePetTasks()
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let id = 0

function burst(x: number, y: number) {
  if (document.hidden || reduced.matches || particles.value.length >= 40) return
  const batch = Array.from({ length: 8 }, () => ({
    id: ++id,
    originX: x + (Math.random() - .5) * 16,
    originY: y + (Math.random() - .5) * 16,
    dx: (Math.random() - .5) * 200,
    dy: (Math.random() - .5) * 200 - 50,
    delay: Math.random() * 120,
  }))
  tasks.addEffects(particles, batch, 800)
}

defineExpose({ burst })
</script>

<template>
  <span v-for="p in particles" :key="p.id" aria-hidden="true" class="pet-particle"
    :style="{
      left: p.originX + 'px', top: p.originY + 'px',
      '--dx': p.dx + 'px', '--dy': p.dy + 'px', animationDelay: p.delay + 'ms',
    }" />
</template>

<style scoped>
.pet-particle {
  position: absolute; z-index: 3;
  pointer-events: none;
  width: 10px; height: 10px;
  border-radius: 50%;
  background: white;
  box-shadow: 0 0 6px 2px #ffffffb3;
  animation: scatter .8s ease-out forwards;
}
@keyframes scatter {
  from { opacity: 1; transform: scale(1.3); }
  40% { opacity: .8; }
  to { opacity: 0; transform: translate(var(--dx),var(--dy)) scale(.4); }
}
@media (prefers-reduced-motion: reduce) {
  .pet-particle { display: none; }
}
</style>
