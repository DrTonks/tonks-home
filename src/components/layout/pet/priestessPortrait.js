// Spine 3.6 is also used by Nichika. Keep both the runtime and this rig off
// the ordinary desktop path. Only idle and the original face attachments are
// exported for this rig. Speech is driven by the current conversation.
import { decodeTexture, runtime } from '../welcome/actor'

const faces = {
  smile1: 'bright', smile2: 'amused', smile3: 'joy', shy1: 'shy',
  think1: 'focus', think2: 'doubt', surp1: 'wonder', surp2: 'wonder',
  anger1: 'angry', sad1: 'concern', touch: 'wink',
}

async function asset(name, signal) {
  const response = await fetch('/assets/priestess/' + name, { credentials: 'omit', signal })
  if (!response.ok) throw Error('Missing portrait ' + name)
  return response
}

export async function loadPortrait(canvas, signal) {
  signal.throwIfAborted()
  const [model, text, image] = await Promise.all([
    asset('data.json', signal).then(r => r.json()),
    asset('web.atlas', signal).then(r => r.text()),
    asset('sheet.webp', signal).then(r => r.blob()).then(decodeTexture),
    runtime(signal),
  ])
  signal.throwIfAborted()
  const spine = window.spine
  const ctx = new spine.webgl.ManagedWebGLRenderingContext(canvas, {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
  })
  const gl = ctx.gl
  if (!gl) throw Error('WebGL unavailable')
  let renderer, atlas
  function dispose() {
    if (gl.isContextLost()) return
    renderer?.dispose()
    atlas?.dispose()
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  try {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    renderer = new spine.webgl.SceneRenderer(canvas, ctx, true)
    atlas = new spine.TextureAtlas(text, () => new spine.webgl.GLTexture(ctx, image))
    const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(model)
    const rig = new spine.Skeleton(data)
    const idle = data.findAnimation('idle')
    const speech = rig.findSlot('speech')
    const chest = rig.findBone('chest'), neck = rig.findBone('neck'), head = rig.findBone('head')
    const [vowel, top, floor, jaw] = ['vowel', 'lip_top', 'lip_floor', 'jaw'].map(name => rig.findBone(name))
    let elapsed = 0, openness = 0

    function draw(view, face, level, dt) {
      if (gl.isContextLost()) throw Error('Lost portrait context')
      if (!canvas.clientWidth || !canvas.clientHeight) return false
      const density = Math.min(1.5, devicePixelRatio || 1)
      const w = Math.round(canvas.clientWidth * density)
      const h = Math.round(canvas.clientHeight * density)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        gl.viewport(0, 0, w, h)
      }
      // Source space is centred on the torso. Preserve aspect and headroom,
      // cropping below the bust in chat and below the waist in the other views.
      const span = view === 'chat' ? 286 : view === 'video' ? 515 : 563
      renderer.camera.position.x = 10
      renderer.camera.position.y = 1092 - span / 2
      renderer.camera.setViewport(span * w / h, span)

      elapsed += dt
      rig.setToSetupPose()
      rig.time = elapsed
      idle.apply(rig, -1, elapsed, true, null, 1, spine.MixPose.setup, spine.MixDirection.in)
      if (faces[face]) {
        data.findAnimation('expr_' + faces[face]).apply(rig, -1, 0, false, null, 1, spine.MixPose.setup, spine.MixDirection.in)
      }
      // The cameo stays centred. Keep vertical breathing, hair, eyes and lips,
      // including the farewell smile. Calls still use the complete idle track.
      if (view === 'cameo') {
        chest.x = chest.data.x
        chest.rotation = chest.data.rotation
        neck.x = neck.data.x
        head.x = head.data.x
        head.rotation = head.data.rotation
        head.scaleX = head.data.scaleX
      }
      // Follow the played PCM envelope, with a softer release between syllables.
      // Reduced motion renders a still with dt = 0. Release even mid-syllable.
      if (level === undefined) openness = 0
      else openness += (level - openness) * (1 - Math.exp(-dt * (level > openness ? 32 : 18)))
      const amt = Math.max(0, Math.min(1, (openness - .055) / .255))
      const gain = Math.max(0, Math.min(1, (openness - .06) / .9))
      speech.color.a = amt * amt * (3 - 2 * amt)
      vowel.scaleX = 1 - .32 * speech.color.a
      top.y = top.data.y - .94 + 1.64 * gain
      floor.y = floor.data.y + 3.11 - 3.68 * gain
      jaw.y = jaw.data.y - .92 * openness
      rig.updateWorldTransform()
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      renderer.begin()
      renderer.drawSkeleton(rig, true)
      renderer.end()
      return true
    }
    return { draw, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
