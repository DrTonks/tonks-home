<script setup lang="ts">
/**
 * Galaxy 银河星空背景（WebGL / ogl）。改编自 galaxy.md：
 * - 鼠标监听改到 window（作为全屏底层背景时，canvas pointer-events:none 仍能响应）
 * - 动态参数（hueShift/glowIntensity/starSpeed/saturation/twinkle/density）每帧读 props
 *   并 lerp 平滑更新对应 uniform：实时响应、不重建 WebGL（可接音频联动），
 *   替代原组件对 props 的 deep watch 重建（那会销毁重建整个 WebGL、开销大）
 * - 尊重 prefers-reduced-motion：静止星空、不监听鼠标
 * - 默认配色按项目品牌调（偏蓝 hueShift + 低饱和微品牌色）
 */
import { Renderer, Program, Mesh, Color, Triangle } from 'ogl'
import { onMounted, onUnmounted, ref, useTemplateRef } from 'vue'

defineOptions({ name: 'GalaxySky' })

const vertexShader = `
attribute vec2 uv;
attribute vec2 position;

varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position, 0, 1);
}
`

const fragmentShader = `
precision highp float;

uniform float uTime;
uniform vec3 uResolution;
uniform vec2 uFocal;
uniform vec2 uRotation;
uniform float uStarSpeed;
uniform float uDensity;
uniform float uHueShift;
uniform float uSpeed;
uniform vec2 uMouse;
uniform float uGlowIntensity;
uniform float uSaturation;
uniform float uStarWarmth;
uniform float uFlareMaxRadius;
uniform bool uMouseRepulsion;
uniform float uTwinkleIntensity;
uniform float uRotationSpeed;
uniform float uRepulsionStrength;
uniform float uMouseActiveFactor;
uniform float uAutoCenterRepulsion;
uniform bool uTransparent;

varying vec2 vUv;

#define NUM_LAYER 4.0
#define STAR_COLOR_CUTOFF 0.2
#define FLARE_WARMTH 0.15
#define MAT45 mat2(0.7071, -0.7071, 0.7071, 0.7071)
#define PERIOD 3.0

float Hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float tri(float x) {
  return abs(fract(x) * 2.0 - 1.0);
}

float tris(float x) {
  float t = fract(x);
  return 1.0 - smoothstep(0.0, 1.0, abs(2.0 * t - 1.0));
}

float trisn(float x) {
  float t = fract(x);
  return 2.0 * (1.0 - smoothstep(0.0, 1.0, abs(2.0 * t - 1.0))) - 1.0;
}

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

float Star(vec2 uv, float flare, float size) {
  float d = length(uv);
  float m = (0.05 * uGlowIntensity) / d;
  float rays = smoothstep(0.0, 1.0, 1.0 - abs(uv.x * uv.y * 1000.0));
  m += rays * flare * uGlowIntensity;
  uv *= MAT45;
  rays = smoothstep(0.0, 1.0, 1.0 - abs(uv.x * uv.y * 1000.0));
  m += rays * 0.3 * flare * uGlowIntensity;
  float flareRadius = mix(0.2, uFlareMaxRadius, smoothstep(0.9, 1.0, size));
  m *= 1.0 - smoothstep(flareRadius * 0.55, flareRadius, d);
  return m;
}

vec3 StarLayer(vec2 uv) {
  vec3 col = vec3(0.0);

  vec2 gv = fract(uv) - 0.5;
  vec2 id = floor(uv);

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec2 si = id + vec2(float(x), float(y));
      float seed = Hash21(si);
      float size = fract(seed * 345.32);
      float glossLocal = tri(uStarSpeed / (PERIOD * seed + 1.0));
      float flareSize = smoothstep(0.9, 1.0, size) * glossLocal;

      float red = smoothstep(STAR_COLOR_CUTOFF, 1.0, Hash21(si + 1.0)) + STAR_COLOR_CUTOFF;
      float blu = smoothstep(STAR_COLOR_CUTOFF, 1.0, Hash21(si + 3.0)) + STAR_COLOR_CUTOFF;
      float grn = min(red, blu) * seed;
      vec3 base = vec3(red, grn, blu);

      float hue = atan(base.g - base.r, base.b - base.r) / (2.0 * 3.14159) + 0.5;
      hue = fract(hue + uHueShift / 360.0);
      float sat = length(base - vec3(dot(base, vec3(0.299, 0.587, 0.114)))) * uSaturation;
      float val = max(max(base.r, base.g), base.b);
      base = hsv2rgb(vec3(hue, sat, val));

      vec2 pad = vec2(tris(seed * 34.0 + uTime * uSpeed / 10.0), tris(seed * 38.0 + uTime * uSpeed / 30.0)) - 0.5;

      float star = Star(gv - offset - pad, flareSize, size);
      vec3 color = base;
      vec3 warmFlareColor = vec3(1.0, 0.84, 0.18);
      float warmth = clamp(uStarWarmth + flareSize * FLARE_WARMTH, 0.0, 1.0);
      color = mix(color, warmFlareColor, warmth);

      float twinkle = trisn(uTime * uSpeed + seed * 6.2831) * 0.5 + 1.0;
      twinkle = mix(1.0, twinkle, uTwinkleIntensity);
      star *= twinkle;

      col += star * size * color;
    }
  }

  return col;
}

void main() {
  vec2 focalPx = uFocal * uResolution.xy;
  vec2 uv = (vUv * uResolution.xy - focalPx) / uResolution.y;

  vec2 mouseNorm = uMouse - vec2(0.5);

  if (uAutoCenterRepulsion > 0.0) {
    vec2 centerUV = vec2(0.0, 0.0);
    float centerDist = length(uv - centerUV);
    vec2 repulsion = normalize(uv - centerUV) * (uAutoCenterRepulsion / (centerDist + 0.1));
    uv += repulsion * 0.05;
  } else if (uMouseRepulsion) {
    vec2 mousePosUV = (uMouse * uResolution.xy - focalPx) / uResolution.y;
    float mouseDist = length(uv - mousePosUV);
    vec2 repulsion = normalize(uv - mousePosUV) * (uRepulsionStrength / (mouseDist + 0.1));
    uv += repulsion * 0.05 * uMouseActiveFactor;
  } else {
    vec2 mouseOffset = mouseNorm * 0.1 * uMouseActiveFactor;
    uv += mouseOffset;
  }

  float autoRotAngle = uTime * uRotationSpeed;
  mat2 autoRot = mat2(cos(autoRotAngle), -sin(autoRotAngle), sin(autoRotAngle), cos(autoRotAngle));
  uv = autoRot * uv;

  uv = mat2(uRotation.x, -uRotation.y, uRotation.y, uRotation.x) * uv;

  vec3 col = vec3(0.0);

  for (float i = 0.0; i < 1.0; i += 1.0 / NUM_LAYER) {
    float depth = fract(i + uStarSpeed * uSpeed);
    float scale = mix(20.0 * uDensity, 0.5 * uDensity, depth);
    float fade = depth * smoothstep(1.0, 0.9, depth);
    col += StarLayer(uv * scale + i * 453.32) * fade;
  }

  if (uTransparent) {
    float alpha = length(col);
    alpha = smoothstep(0.0, 0.3, alpha);
    alpha = min(alpha, 1.0);
    gl_FragColor = vec4(col, alpha);
  } else {
    gl_FragColor = vec4(col, 1.0);
  }
}
`

interface GalaxyProps {
  focal?: [number, number]
  rotation?: [number, number]
  starSpeed?: number
  density?: number
  hueShift?: number
  disableAnimation?: boolean
  speed?: number
  mouseInteraction?: boolean
  glowIntensity?: number
  saturation?: number
  starWarmth?: number
  flareMaxRadius?: number
  maxFps?: number
  mouseRepulsion?: boolean
  twinkleIntensity?: number
  rotationSpeed?: number
  repulsionStrength?: number
  autoCenterRepulsion?: number
  transparent?: boolean
}

const props = withDefaults(defineProps<GalaxyProps>(), {
  focal: () => [0.5, 0.5],
  rotation: () => [1.0, 0.0],
  starSpeed: 0.5,
  density: 0.9,
  hueShift: 210,
  disableAnimation: false,
  speed: 1.0,
  mouseInteraction: true,
  glowIntensity: 0.2,
  saturation: 0.25,
  starWarmth: 0.18,
  flareMaxRadius: 0.55,
  maxFps: 45,
  mouseRepulsion: false,
  twinkleIntensity: 0.35,
  rotationSpeed: 0.06,
  repulsionStrength: 2,
  autoCenterRepulsion: 0,
  transparent: true,
})

const ctnDom = useTemplateRef<HTMLDivElement>('ctnDom')
const targetMousePos = ref({ x: 0.5, y: 0.5 })
const smoothMousePos = ref({ x: 0.5, y: 0.5 })
const targetMouseActive = ref(0.0)
const smoothMouseActive = ref(0.0)

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const disableAnim = props.disableAnimation || reduceMotion
const enableMouse = props.mouseInteraction && !reduceMotion

let cleanup: (() => void) | null = null

const setup = () => {
  if (!ctnDom.value) return
  const ctn = ctnDom.value
  // OGL dereferences the context even when both WebGL versions are disabled.
  // Probe on the render canvas itself so the renderer reuses this context.
  const canvas = document.createElement('canvas')
  const options = { alpha: props.transparent, premultipliedAlpha: false, antialias: false }
  if (!canvas.getContext('webgl2', options) && !canvas.getContext('webgl', options)) return
  const renderer = new Renderer({ canvas, ...options })
  const gl = renderer.gl

  if (props.transparent) {
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)
  } else {
    gl.clearColor(0, 0, 0, 1)
  }

  renderer.setSize(ctn.offsetWidth, ctn.offsetHeight)
  const geometry = new Triangle(gl)
  const program = new Program(gl, {
    vertex: vertexShader,
    fragment: fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uResolution: {
        value: new Color(gl.canvas.width, gl.canvas.height, gl.canvas.width / gl.canvas.height),
      },
      uFocal: { value: new Float32Array(props.focal) },
      uRotation: { value: new Float32Array(props.rotation) },
      uStarSpeed: { value: props.starSpeed },
      uDensity: { value: props.density },
      uHueShift: { value: props.hueShift },
      uSpeed: { value: props.speed },
      uMouse: { value: new Float32Array([smoothMousePos.value.x, smoothMousePos.value.y]) },
      uGlowIntensity: { value: props.glowIntensity },
      uSaturation: { value: props.saturation },
      uStarWarmth: { value: props.starWarmth },
      uFlareMaxRadius: { value: props.flareMaxRadius },
      uMouseRepulsion: { value: props.mouseRepulsion },
      uTwinkleIntensity: { value: props.twinkleIntensity },
      uRotationSpeed: { value: props.rotationSpeed },
      uRepulsionStrength: { value: props.repulsionStrength },
      uMouseActiveFactor: { value: 0.0 },
      uAutoCenterRepulsion: { value: props.autoCenterRepulsion },
      uTransparent: { value: props.transparent },
    },
  })

  function resize() {
    renderer.setSize(ctn.offsetWidth, ctn.offsetHeight)
    program.uniforms.uResolution.value = new Color(
      gl.canvas.width,
      gl.canvas.height,
      gl.canvas.width / gl.canvas.height,
    )
  }
  window.addEventListener('resize', resize, false)
  const mesh = new Mesh(gl, { geometry, program })
  let animateId = 0
  let isRunning = false
  let lastRenderAt = 0
  const frameInterval = 1000 / Math.max(1, props.maxFps)

  // 动态参数的当前值（每帧向 props 目标 lerp，实现不重建 WebGL 的平滑过渡）。
  // starSpeed 用增量累积（starAccum），速度突变时不会因 t*speed 而整体跳变。
  let curStarSpeed = props.starSpeed
  let curGlow = props.glowIntensity
  let curHue = props.hueShift
  let curSat = props.saturation
  let curStarWarmth = props.starWarmth
  let curFlareMaxRadius = props.flareMaxRadius
  let curTwinkle = props.twinkleIntensity
  let curDensity = props.density
  let starAccum = 0
  let lastT = 0

  function update(t: number) {
    if (!isRunning) return
    animateId = requestAnimationFrame(update)

    const elapsed = t - lastRenderAt
    if (lastRenderAt && elapsed < frameInterval) return
    lastRenderAt = t - (elapsed % frameInterval)

    const now = t * 0.001
    const dt = lastT ? Math.min(0.1, now - lastT) : 0
    lastT = now

    // 每帧读取最新 props 并平滑逼近（父组件改参数即实时生效，可接音频联动）
    const k = 0.05
    curStarSpeed += (props.starSpeed - curStarSpeed) * k
    curGlow += (props.glowIntensity - curGlow) * k
    curHue += (props.hueShift - curHue) * k
    curSat += (props.saturation - curSat) * k
    curStarWarmth += (props.starWarmth - curStarWarmth) * k
    curFlareMaxRadius += (props.flareMaxRadius - curFlareMaxRadius) * k
    curTwinkle += (props.twinkleIntensity - curTwinkle) * k
    curDensity += (props.density - curDensity) * k

    if (!disableAnim) {
      program.uniforms.uTime.value = now
      starAccum += dt * curStarSpeed * 0.1
      program.uniforms.uStarSpeed.value = starAccum
    }

    program.uniforms.uGlowIntensity.value = curGlow
    program.uniforms.uHueShift.value = curHue
    program.uniforms.uSaturation.value = curSat
    program.uniforms.uStarWarmth.value = curStarWarmth
    program.uniforms.uFlareMaxRadius.value = curFlareMaxRadius
    program.uniforms.uTwinkleIntensity.value = curTwinkle
    program.uniforms.uDensity.value = curDensity

    const lerpFactor = 0.05
    smoothMousePos.value.x += (targetMousePos.value.x - smoothMousePos.value.x) * lerpFactor
    smoothMousePos.value.y += (targetMousePos.value.y - smoothMousePos.value.y) * lerpFactor
    smoothMouseActive.value += (targetMouseActive.value - smoothMouseActive.value) * lerpFactor

    program.uniforms.uMouse.value[0] = smoothMousePos.value.x
    program.uniforms.uMouse.value[1] = smoothMousePos.value.y
    program.uniforms.uMouseActiveFactor.value = smoothMouseActive.value

    renderer.render({ scene: mesh })
  }

  function startAnimation() {
    if (isRunning || document.hidden) return
    isRunning = true
    lastRenderAt = 0
    lastT = 0
    animateId = requestAnimationFrame(update)
  }

  function stopAnimation() {
    if (!isRunning) return
    isRunning = false
    cancelAnimationFrame(animateId)
    animateId = 0
  }

  function handleVisibilityChange() {
    if (document.hidden) stopAnimation()
    else startAnimation()
  }

  ctn.appendChild(gl.canvas)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  startAnimation()

  function handleMouseMove(e: MouseEvent) {
    const x = e.clientX / window.innerWidth
    const y = 1.0 - e.clientY / window.innerHeight
    targetMousePos.value = { x, y }
    targetMouseActive.value = 1.0
  }
  function handleMouseLeave() {
    targetMouseActive.value = 0.0
  }

  if (enableMouse) {
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseout', handleMouseLeave)
  }

  cleanup = () => {
    stopAnimation()
    document.removeEventListener('visibilitychange', handleVisibilityChange)
    window.removeEventListener('resize', resize)
    if (enableMouse) {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseout', handleMouseLeave)
    }
    if (gl.canvas.parentElement === ctn) ctn.removeChild(gl.canvas)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

onMounted(() => {
  cleanup?.()
  setup()
})

onUnmounted(() => {
  cleanup?.()
})
</script>

<template>
  <div ref="ctnDom" class="w-full h-full" v-bind="$attrs" />
</template>
