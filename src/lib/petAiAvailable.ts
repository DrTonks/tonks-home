import type { PetType } from '@/stores/petEnv'

// Development now uses the same three personas as production. When testing
// an older server, opt out locally with VITE_NICHIKA_AI=false.
export function petAiAvailable(pet: PetType) {
  return pet !== 'nichika' || !import.meta.env.DEV || import.meta.env.VITE_NICHIKA_AI !== 'false'
}
