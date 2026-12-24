import { createFrameClock } from './frameRate'

// Isolate the untyped Spine 3.6 WebGL API from Vue. Runtime and license are served together.
const assets = '/assets/welcome/'

function runtime(signal) {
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

export async function loadWelcomeActor(canvas, signal, ready, outfit) {
  signal.throwIfAborted()
  const [look] = await Promise.all([outfit ?? defaultLook(signal), runtime(signal)])
  if (ready) await ready
  signal.throwIfAborted()
  return createActor(canvas, look)
}

function buildRig(canvas, renderer, gl, atlas, model) {
  const spine = window.spine
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(model)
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
  // The outfit's smile animation uses these two attachments. Apply the vocal
  // envelope after the pose track so an arm/face animation cannot reset it.
  const mouth = skeleton.findSlot('mouth_close1')
  const openSmile = skeleton.getAttachmentByName('mouth_close1','mouth_open1')
  const closedSmile = skeleton.getAttachmentByName('mouth_close1','mouth_close6')
  function render(dt, sample) {
    if (gl.isContextLost()) return
    const camera = renderer.camera
    const viewHeight = Math.max(top+cy-offset.y-28,width * canvas.height/canvas.width)
    camera.position.x = cx
    camera.position.y = cy + top - viewHeight/2
    camera.setViewport(viewHeight*canvas.width/canvas.height,viewHeight)
    state.update(dt)
    state.apply(skeleton)
    const vocal = sample?.()
    if (vocal !== undefined) {
      const level = Math.max(0,Math.min(1,vocal))
      mouth.setAttachment(level > .08 ? openSmile : closedSmile)
      mouth.bone.scaleY = level > .08 ? .25 + .75 * level : 1
      mouth.bone.scaleX = level > .08 ? .75 + .25 * level : 1
    }
    skeleton.updateWorldTransform()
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
    const entry = state.setAnimation(1,'lip_'+lip+(open?'':'_s'),open)
    entry.mixDuration = .07
    entry.timeScale = open?1.12:1
  }
  function pose(name, voice='wait') {
    lip = voice
    const loop = model.animations[name].events?.find(e=>e.name==='loop_start')
    const prev = state.getCurrent(0)
    const relay = prev && name!=='wait' && (prev.trackTime>.5 || prev.animationStart>0) &&
      model.animations[prev.animation.name].events?.find(e=>e.name==='relay')?.string
    let entry
    if (relay) {
      const down = state.setAnimation(0,relay,false)
      down.timeScale = 1.65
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
  return { pose, speaking, render }
}

// All outfits share the same renderer, context and clock. Keep the current
// texture until its replacement can draw a valid frame.
function createActor(canvas, initial) {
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
  let rig, sample, currentPose = ['wait'], talking = false
  function change({ model, atlas: text, image }) {
    if (gl.isContextLost()) throw Error('WebGL unavailable')
    const atlas = new spine.TextureAtlas(text, () => new spine.webgl.GLTexture(context, image))
    try {
      const next = buildRig(canvas, renderer, gl, atlas, model)
      next.pose(...currentPose)
      if (talking) next.speaking(true)
      if (rig) next.render(0, sample)
      rig?.atlas.dispose()
      rig = { ...next, atlas }
    } catch (error) {
      atlas.dispose()
      rig?.render(0, sample)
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
    rig.render(0, sample)
  }
  function tick(ms) {
    frame = requestAnimationFrame(tick)
    const dt = step(ms)
    if (dt !== undefined) rig.render(dt, sample)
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
    pose(...args) {
      currentPose = args
      talking = false
      rig.pose(...args)
    },
    speaking(value) {
      talking = value
      rig.speaking(value)
    },
    setVocalTrack(read) { sample = read },
  }
}
