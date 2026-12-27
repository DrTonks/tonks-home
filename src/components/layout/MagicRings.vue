<script setup lang="ts">
import { Color } from 'three'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'

// A single screen-space pass. Keep the effect in the desktop background chunk
// so switching themes never waits for a scene runtime or an extra request.
const vertexShader = `#version 300 es
void main() {
  vec2 uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}
`

const fragmentShader = `#version 300 es
precision highp float;
out vec4 fragColor;

uniform float uTime, uAttenuation, uLineThickness;
uniform float uBaseRadius, uRadiusStep, uScaleRate;
uniform float uOpacity, uNoiseAmount, uRotation, uRingGap;
uniform float uFadeIn, uFadeOut;
uniform float uMouseInfluence, uHoverAmount, uHoverScale, uParallax, uBurst;
uniform vec2 uResolution, uMouse;
uniform vec3 uColor, uColorTwo;
uniform int uRingCount;

const float HP = 1.5707963;
const float CYCLE = 3.45;

float fade(float t) {
  return t < uFadeIn ? smoothstep(0.0, uFadeIn, t) : 1.0 - smoothstep(uFadeOut, CYCLE - 0.2, t);
}

float ring(vec2 p, float ri, float cut, float t0, float px) {
  float t = mod(uTime + t0, CYCLE);
  float r = ri + t / CYCLE * uScaleRate;
  float d = abs(length(p) - r);
  float a = atan(abs(p.y), abs(p.x)) / HP;
  float th = max(1.0 - a, 0.5) * px * uLineThickness;
  float h = (1.0 - smoothstep(th, th * 1.5, d)) + 1.0;
  d += pow(cut * a, 3.0) * r;
  return h * exp(-uAttenuation * d) * fade(t);
}

void main() {
  float px = 1.0 / min(uResolution.x, uResolution.y);
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution.xy) * px;
  float cr = cos(uRotation), sr = sin(uRotation);
  p = mat2(cr, -sr, sr, cr) * p;
  p -= uMouse * uMouseInfluence;
  float sc = mix(1.0, uHoverScale, uHoverAmount) + uBurst * 0.3;
  p /= sc;
  vec3 c = vec3(0.0);
  float rcf = max(float(uRingCount) - 1.0, 1.0);
  for (int i = 0; i < 10; i++) {
    if (i >= uRingCount) break;
    float fi = float(i);
    vec2 pr = p - fi * uParallax * uMouse;
    vec3 rc = mix(uColor, uColorTwo, fi / rcf);
    c = mix(c, rc, vec3(ring(pr, uBaseRadius + fi * uRadiusStep, pow(uRingGap, fi), i == 0 ? 0.0 : 2.95 * fi, px)));
  }
  c *= 1.0 + uBurst * 2.0;
  float n = fract(sin(dot(gl_FragCoord.xy + uTime * 100.0, vec2(12.9898, 78.233))) * 43758.5453);
  c += (n - 0.5) * uNoiseAmount;
  float b = max(c.r, max(c.g, c.b));
  fragColor = vec4(c, b * b * b * uOpacity);
}
`

interface MagicRingsProps {
  color?: string
  colorTwo?: string
  speed?: number
  ringCount?: number
  attenuation?: number
  lineThickness?: number
  baseRadius?: number
  radiusStep?: number
  scaleRate?: number
  opacity?: number
  blur?: number
  noiseAmount?: number
  rotation?: number
  ringGap?: number
  fadeIn?: number
  fadeOut?: number
  followMouse?: boolean
  mouseInfluence?: number
  hoverScale?: number
  parallax?: number
  clickBurst?: boolean
}

const props = withDefaults(defineProps<MagicRingsProps>(), {
  color: '#7CB9E8',
  colorTwo: '#8DC4B0',
  speed: 0.6,
  ringCount: 5,
  attenuation: 8,
  lineThickness: 1.5,
  baseRadius: 0.3,
  radiusStep: 0.08,
  scaleRate: 0.06,
  opacity: 0.35,
  blur: 0,
  noiseAmount: 0.06,
  rotation: 0,
  ringGap: 1.8,
  fadeIn: 0.6,
  fadeOut: 0.4,
  followMouse: true,
  mouseInfluence: 0.15,
  hoverScale: 1.15,
  parallax: 0.04,
  clickBurst: false,
})

const mountRef = useTemplateRef('mountRef')

const mouseRef = ref<[number, number]>([0, 0])
const smoothMouseRef = ref<[number, number]>([0, 0])
const hoverAmountRef = ref(0)
const currentOpacityRef = ref(0)
const isHoveredRef = ref(false)
const burstRef = ref(0)

const primary = computed(() => new Color(props.color))
const secondary = computed(() => new Color(props.colorTwo))

function createPass(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()
  if (!program) return
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertexShader],
    [gl.FRAGMENT_SHADER, fragmentShader],
  ] as const) {
    const shader = gl.createShader(kind)
    if (!shader) {
      gl.deleteProgram(program)
      return
    }
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return
  }

  const uniforms: Record<string, WebGLUniformLocation | null> = {}
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(program, i)!.name
    uniforms[name] = gl.getUniformLocation(program, name)
  }
  gl.useProgram(program)
  // Match the original transparent material on a premultiplied canvas.
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  return { program, uniforms }
}

let cleanup: (() => void) | undefined
onMounted(() => {
  const mount = mountRef.value
  if (!mount) return
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { alpha: true, depth: false })
  if (!gl) return
  let pass = createPass(gl)
  if (!pass) return
  mount.appendChild(canvas)
  let frameId = 0
  let time = 0

  const resize = () => {
    if (!pass) return
    const w = mount.clientWidth
    const h = mount.clientHeight
    const dpr = Math.min(window.devicePixelRatio, 1.5)
    canvas.style.width = w + 'px'
    canvas.style.height = h + 'px'
    canvas.width = Math.floor(w * dpr)
    canvas.height = Math.floor(h * dpr)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(pass.uniforms.uResolution, w * dpr, h * dpr)
  }

  resize()
  window.addEventListener('resize', resize)
  const ro = new ResizeObserver(resize)
  ro.observe(mount)

  const onMouseMove = (e: MouseEvent) => {
    const rect = mount.getBoundingClientRect()
    mouseRef.value[0] = (e.clientX - rect.left) / rect.width - 0.5
    mouseRef.value[1] = -((e.clientY - rect.top) / rect.height - 0.5)
  }

  const onMouseEnter = () => { isHoveredRef.value = true }
  const onMouseLeave = () => { isHoveredRef.value = false; mouseRef.value = [0, 0] }
  const onClick = () => { burstRef.value = 1 }

  window.addEventListener('mousemove', onMouseMove)
  mount.addEventListener('mouseenter', onMouseEnter)
  mount.addEventListener('mouseleave', onMouseLeave)
  mount.addEventListener('click', onClick)

  let lastT = 0
  const animate = (t: number) => {
    if (!pass) return
    frameId = requestAnimationFrame(animate)
    const p = props
    if (!lastT) lastT = t
    const dt = Math.min(0.1, (t - lastT) * 0.001)
    lastT = t
    smoothMouseRef.value[0] += (mouseRef.value[0] - smoothMouseRef.value[0]) * 0.08
    smoothMouseRef.value[1] += (mouseRef.value[1] - smoothMouseRef.value[1]) * 0.08
    hoverAmountRef.value += ((isHoveredRef.value ? 1 : 0) - hoverAmountRef.value) * 0.08
    burstRef.value *= 0.95
    if (burstRef.value < 0.001) burstRef.value = 0
    time += dt * p.speed
    currentOpacityRef.value += (p.opacity - currentOpacityRef.value) * 0.05
    const u = pass.uniforms
    const a = primary.value
    const b = secondary.value
    gl.uniform1f(u.uTime, time)
    gl.uniform1f(u.uAttenuation, p.attenuation)
    gl.uniform3f(u.uColor, a.r, a.g, a.b)
    gl.uniform3f(u.uColorTwo, b.r, b.g, b.b)
    gl.uniform1f(u.uLineThickness, p.lineThickness)
    gl.uniform1f(u.uBaseRadius, p.baseRadius)
    gl.uniform1f(u.uRadiusStep, p.radiusStep)
    gl.uniform1f(u.uScaleRate, p.scaleRate)
    gl.uniform1i(u.uRingCount, p.ringCount)
    gl.uniform1f(u.uOpacity, currentOpacityRef.value)
    gl.uniform1f(u.uNoiseAmount, p.noiseAmount)
    gl.uniform1f(u.uRotation, (p.rotation * Math.PI) / 180)
    gl.uniform1f(u.uRingGap, p.ringGap)
    gl.uniform1f(u.uFadeIn, p.fadeIn)
    gl.uniform1f(u.uFadeOut, p.fadeOut)
    gl.uniform2f(u.uMouse, smoothMouseRef.value[0], smoothMouseRef.value[1])
    gl.uniform1f(u.uMouseInfluence, p.followMouse ? p.mouseInfluence : 0)
    gl.uniform1f(u.uHoverAmount, hoverAmountRef.value)
    gl.uniform1f(u.uHoverScale, p.hoverScale)
    gl.uniform1f(u.uParallax, p.parallax)
    gl.uniform1f(u.uBurst, p.clickBurst ? burstRef.value : 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  const syncVisibility = () => {
    cancelAnimationFrame(frameId)
    lastT = 0
    if (!document.hidden) frameId = requestAnimationFrame(animate)
  }
  document.addEventListener('visibilitychange', syncVisibility)
  syncVisibility()

  function lost(event: Event) {
    event.preventDefault()
    cancelAnimationFrame(frameId)
    pass = undefined
  }
  const restore = () => {
    pass = createPass(gl)
    if (pass) {
      resize()
      syncVisibility()
    }
  }
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', restore)

  cleanup = () => {
    canvas.removeEventListener('webglcontextlost', lost)
    canvas.removeEventListener('webglcontextrestored', restore)
    document.removeEventListener('visibilitychange', syncVisibility)
    cancelAnimationFrame(frameId)
    window.removeEventListener('resize', resize)
    ro.disconnect()
    window.removeEventListener('mousemove', onMouseMove)
    mount.removeEventListener('mouseenter', onMouseEnter)
    mount.removeEventListener('mouseleave', onMouseLeave)
    mount.removeEventListener('click', onClick)
    gl.useProgram(null)
    if (pass) gl.deleteProgram(pass.program)
    canvas.remove()
  }
})

onBeforeUnmount(() => cleanup?.())
</script>

<template>
  <div ref="mountRef" class="w-full h-full" :style="props.blur > 0 ? { filter: `blur(${props.blur}px)` } : undefined" />
</template>
