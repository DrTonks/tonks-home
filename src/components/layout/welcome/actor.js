import { createHeadMotion } from './headMotion'
import { createFrameClock } from './frameRate'
import { createMouthMotion } from './mouthMotion'

// Isolate the untyped Spine 3.6 WebGL API from Vue. Runtime and license are served together.
const assets = '/assets/welcome/'

export function runtime(signal) {
  if (window.spine?.webgl) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = assets + 'spine-webgl.js'
    const abort = () => settle(signal.reason)
    function settle(error) {
      signal.removeEventListener('abort', abort)
      script.onload = script.onerror = null
      script.remove()
      if (error) reject(error)
      else resolve()
    }
    signal.addEventListener('abort', abort, { once: true })
    script.onload = () => settle()
    script.onerror = () => settle(new Error('Spine unavailable'))
    document.head.append(script)
  })
}

async function asset(name, signal) {
  const response = await fetch(assets + name, { signal, credentials: 'omit' })
  if (!response.ok) throw new Error('Missing welcome asset ' + name)
  return response
}

export async function decodeTexture(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function defaultLook(signal) {
  const [model, atlas, image] = await Promise.all([
    asset('stand.json', signal).then(r => r.json()),
    asset('stand.atlas', signal).then(r => r.text()),
    asset('sheet.webp', signal).then(r => r.blob()).then(decodeTexture),
  ])
  return { model, atlas, image }
}

export async function loadWelcomeActor(canvas, signal, ready, outfit, extra) {
  signal.throwIfAborted()
  const [look] = await Promise.all([outfit ?? defaultLook(signal), runtime(signal)])
  if (ready) await ready
  signal.throwIfAborted()
  return createActor(canvas, look, extra, signal)
}

// A missing optional pack must not make every quiet phrase and break
// clench both fists. Keep the original lip track and authored arm relays.
export function fallbackPose(name, voice, song) {
  if (!song) return voice === 'smile' ? 'smile1' : 'wait'
  if (voice !== 'smile') return 'wait'
  if (name === 'shy1' || name === 'wait3' || name === 'wait1') return 'think1'
  if (name.startsWith('wait') || name === 'smile2') return 'wait'
  return 'smile1'
}

function buildRig(canvas, renderer, gl, atlas, model) {
  const spine = window.spine
  const reader = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas))
  const data = reader.readSkeletonData(model)
  const clips = { ...model.animations }
  function extend(pack, [poseName, voice, face]) {
    if (!pack) return
    const missing = [poseName, 'lip_' + voice, 'face_' + face].filter(key => !clips[key])
    for (const [key, clip] of Object.entries(pack)) {
      if (clips[key]) continue
      reader.readAnimation(clip, key, data)
      clips[key] = clip
    }
    return missing.some(key => !!clips[key])
  }
  // Body and sleeve relays stay on 0, lips on 1. A glance can briefly
  // override the eyes on 2 without re-starting the facial expression.
  const faceTrack = 2, glanceTrack = 3
  function glance(name) {
    if (!clips[name]) return
    const entry = state.setAnimation(glanceTrack,name,false)
    entry.mixDuration = .22
    state.addEmptyAnimation(glanceTrack,.32, name.startsWith('eye_') ? 1.5 : entry.animationEnd)
  }
  function expression(face) {
    const name = face && clips['face_' + face] ? 'face_' + face : undefined
    const last = state.getCurrent(faceTrack)
    if (last?.animation.name === name) return
    if (!name) {
      if (last && last.animation.name !== '<empty>') state.setEmptyAnimation(faceTrack, .22)
      return
    }
    // The authored two-second loops blink at the seam. Avoid another
    // half-blink as a text bubble hands off to its matching sticker.
    // The closed-eye expressions are single frames. Only loop the animated faces.
    const animated = data.findAnimation(name).duration > 0
    const entry = state.setAnimation(faceTrack, name, animated)
    entry.mixDuration = .20
    if (animated) entry.trackTime = .26
  }
  const skeleton = new spine.Skeleton(data)
  const mix = new spine.AnimationStateData(data)
  mix.defaultMix = .27
  const state = new spine.AnimationState(mix)
  skeleton.setToSetupPose()
  skeleton.updateWorldTransform()
  const offset = new spine.Vector2(), size = new spine.Vector2()
  skeleton.getBounds(offset,size,[])
  const eyeBone = skeleton.findBone('eyeball')
  const cx = eyeBone.worldX, cy = eyeBone.worldY
  const top = Math.max(180, offset.y + size.y - cy + 22)
  const width = 2*Math.max(cx-offset.x,offset.x+size.x-cx)+20
  // Spine 3.6 does not close the eye clipping region when its last slot is empty.
  const eyes = ['L','R'].map(side=>{
    const slot = skeleton.findSlot('eye_clip_'+side)
    const clip = slot.getAttachment()
    const slots = ['hi_', 'eyeball_', 'eyewhite_'].map(name=>skeleton.findSlot(name+side))
    return {slot, clip, slots, end:clip.endSlot}
  })
  const motion = createMouthMotion()
  const tilt = createHeadMotion()
  const head = skeleton.findBone('head'), neck = skeleton.findBone('neck')
  const mouth = skeleton.findSlot('mouth_close1')
  const openSmile = skeleton.getAttachmentByName('mouth_close1','mouth_open1')
  const closedSmile = skeleton.getAttachmentByName('mouth_close1','mouth_close6')
  const forms = {
    normal: openSmile,
    round: skeleton.getAttachmentByName('mouth_close1','mouth_open2'),
    wide: skeleton.getAttachmentByName('mouth_close1','mouth_open4'),
  }
  let sang = false
  function render(dt, sample, mode, talking, vowel) {
    if (gl.isContextLost()) return
    const camera = renderer.camera
    const viewHeight = Math.max(top+cy-offset.y-28,width * canvas.height/canvas.width)
    camera.position.x = cx
    camera.position.y = cy + top - viewHeight/2
    camera.setViewport(viewHeight*canvas.width/canvas.height,viewHeight)
    const vocal = sample?.()
    const song = mode === 'song' && vocal !== undefined
    if (song !== sang) motion.reset()
    // Speech uses the model's expression-specific mouth cycle. The recording
    // only gates the cycle at phrase boundaries, including during phone calls.
    speaking(!song && motion.speech(vocal, dt, talking))
    if (sang && !song) {
      mouth.bone.scaleX = mouth.bone.data.scaleX
      mouth.bone.scaleY = mouth.bone.data.scaleY
    }
    sang = song
    state.update(dt)
    state.apply(skeleton)
    if (song) {
      const jaw = motion.sing(vocal, dt)
      const lips = motion.lips(vowel?.() ?? 'neutral', dt, jaw)
      const opened = jaw && lips.form !== 'closed'
      mouth.setAttachment(opened ? forms[lips.form] ?? openSmile : closedSmile)
      // The mouth inherits a near-quarter-turn from the torso.
      mouth.bone.scaleX = opened ? lips.height : 1
      mouth.bone.scaleY = opened ? lips.width : 1
    }
    // Restore the exact local pose, even for clips with no head keys.
    if (head && neck) {
      const h = head.rotation, n = neck.rotation
      const turn = tilt.step(dt, h - head.data.rotation + n - neck.data.rotation)
      head.rotation += turn * .82
      neck.rotation += turn * .18
      skeleton.updateWorldTransform()
      head.rotation = h
      neck.rotation = n
    } else skeleton.updateWorldTransform()
    for (const eye of eyes) {
      const last = eye.slots.find(slot=>slot.getAttachment())
      if (last) eye.clip.endSlot = last.data
      else eye.slot.setAttachment(null)
    }
    gl.clearColor(0,0,0,0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    renderer.begin()
    renderer.drawSkeleton(skeleton,true)
    renderer.end()
    for (const {slot,clip,end} of eyes) {
      clip.endSlot = end
      if (!slot.getAttachment()) slot.setAttachment(clip)
    }
  }
  let lip = 'wait', open = false
  function speaking(value, force=false) {
    if (!force && open===value) return
    open = value
    // Shy and rebellion have only a talking cycle. Close with the
    // costume's own flat mouth, including when a line pauses.
    const close = lip === 'shy' || lip === 'rebellion' ? 'sad' : lip
    const entry = state.setAnimation(1,open ? 'lip_' + lip : 'lip_' + close + '_s',open)
    entry.mixDuration = .07
    if (open) entry.trackTime = .08 // skip most of the initial 100 ms closed hold
    entry.timeScale = open ? 1.12 : 1
  }
  // A clause break is not a body command. Leave any arm relay and its queued hold intact.
  function changeExpression(voice, face) {
    expression(face)
    lip = clips['lip_' + voice] ? voice : 'wait'
    speaking(false, true)
  }
  function pose(name, voice='wait', song=false, face) {
    // Keep the jaw and vowel blend continuous across singing poses.
    if (!sang) motion.reset()
    expression(song ? undefined : face)
    lip = clips['lip_' + voice] ? voice : 'wait'
    if (!clips[name]) name = fallbackPose(name, voice, song)
    if (!clips[name]) name = 'wait'
    const loop = clips[name].events?.find(e=>e.name==='loop_start')
    const prev = state.getCurrent(0)
    // Wait has no arm slot timelines. Mixing straight into it makes the bent
    // and resting sleeves translucent together. Respect the outgoing pose's
    // authored arm_down / arm_down_L / arm_down_R relay, even on return to idle.
    const relay = prev && clips[prev.animation.name].events?.find(e=>e.name==='relay')?.string
    let entry
    if (prev?.animation.name === name && (!prev.next || prev.next.animation.name === name)) {
      speaking(false,true)
      return
    }
    if (prev?.animation.name.startsWith('arm_down')) {
      // A second command may change the destination, but never cut a sleeve swap.
      state.disposeNext(prev)
      entry = state.addAnimation(0,name,!loop,.65)
      entry.mixDuration = .18
    } else if (relay && clips[relay] && (prev.trackTime > 0 || prev.animationStart > 0)) {
      // The outfits swap to bent sleeves at different times. For an early
      // interruption, finish the raise before lowering instead of guessing
      // which layer is on screen. Replace the queued hold, not the current pose.
      const raising = prev.animationStart === 0 && prev.trackTime < .55
      if (raising) {
        state.disposeNext(prev)
        prev.timeScale = 1.4
      }
      const down = raising ? state.addAnimation(0,relay,false,.55) : state.setAnimation(0,relay,false)
      down.timeScale = name === 'wait' ? 1.32 : 1.65
      down.mixDuration = .17
      entry = state.addAnimation(0,name,!loop,.65)
      entry.mixDuration = .18
    } else {
      entry = state.setAnimation(0,name,!loop)
      if (!prev) entry.mixDuration = 0
    }
    if (loop) {
      const hold = state.addAnimation(0,name,true,entry.animationEnd)
      hold.animationStart = loop.time
      hold.mixDuration = 0
    }
    speaking(false,true)
  }
  function cancelGlance() {
    if (state.getCurrent(glanceTrack)) state.setEmptyAnimation(glanceTrack, .18)
  }
  return { pose, changeExpression, render, extend, glance, cancelGlance, tilt }
}

// All outfits share the same renderer, context and clock. Keep the current
// texture until its replacement can draw a valid frame.
function createActor(canvas, initial, extra, signal) {
  const spine = window.spine
  const context = new spine.webgl.ManagedWebGLRenderingContext(canvas, {
    alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false
  })
  const gl = context.gl
  if (!gl) throw Error('No WebGL')
  const configure = () => gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
  configure()
  canvas.addEventListener('webglcontextrestored',configure,true)
  const renderer = new spine.webgl.SceneRenderer(canvas,context,true)
  let rig, sample, mode, vowel, currentPose = ['wait'], talking = false
  function applyPose(target) {
    target.pose(currentPose[0], currentPose[1], mode === 'song', currentPose[2])
  }
  function change({ model, atlas: text, image }) {
    if (gl.isContextLost()) throw Error('WebGL unavailable')
    const atlas = new spine.TextureAtlas(text, () => new spine.webgl.GLTexture(context, image))
    try {
      const next = buildRig(canvas, renderer, gl, atlas, model)
      applyPose(next)
      if (rig) next.render(0, sample, mode, talking, vowel)
      rig?.atlas.dispose()
      rig = { ...next, atlas }
      // Optional motions must never delay the first frame or the wardrobe.
      const target = rig
      extra?.(model.skeleton.hash,signal).then(pack => {
        // Only restore a pose that was using a fallback on the current rig.
        if (rig === target && !signal.aborted && target.extend(pack, currentPose))
          applyPose(target)
      }).catch(() => { /* Offline: use the original five poses. */ })
    } catch (error) {
      atlas.dispose()
      rig?.render(0, sample, mode, talking, vowel)
      throw error
    }
  }
  let active = false, frame = 0, step
  function resize() {
    if (!canvas.clientHeight || !canvas.clientWidth) return
    const density = Math.min(1.5, window.devicePixelRatio || 1)
    const w = Math.round(canvas.clientWidth * density)
    const h = Math.round(canvas.clientHeight * density)
    if (canvas.width === w && canvas.height === h) return
    canvas.width = w
    canvas.height = h
    gl.viewport(0, 0, w, h)
    rig.render(0, sample, mode, talking, vowel)
  }
  function tick(ms) {
    frame = requestAnimationFrame(tick)
    const dt = step(ms)
    if (dt !== undefined) rig.render(dt, sample, mode, talking, vowel)
  }
  function play(value) {
    if (active === value) return
    active = value
    cancelAnimationFrame(frame)
    if (active) {
      step = createFrameClock()
      frame = requestAnimationFrame(tick)
    }
  }
  const observer = new ResizeObserver(resize)
  function dispose() {
    play(false)
    observer.disconnect()
    canvas.removeEventListener('webglcontextrestored',configure,true)
    if (!gl.isContextLost()) {
      renderer.dispose()
      rig?.atlas.dispose()
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }
  try {
    change(initial)
    resize()
    observer.observe(canvas)
  } catch (error) {
    dispose()
    throw error
  }
  return {
    play, dispose, change,
    glance(name) { rig.glance(name) },
    cancelGlance() { rig.cancelGlance(); rig.tilt.release() },
    tilt(kind, direction) {
      if (kind && active) rig.tilt.cue(kind, direction)
      else rig.tilt.release()
    },
    pose(...args) {
      currentPose = args
      talking = false
      applyPose(rig)
    },
    expression(voice, face) {
      currentPose = [currentPose[0], voice, face]
      talking = false
      rig.changeExpression(voice, face)
    },
    speaking(value) {
      talking = value
    },
    setVocalTrack(read, kind = 'speech', shape) {
      vowel = shape
      sample = read
      mode = kind
    },
  }
}
