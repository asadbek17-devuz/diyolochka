import { useEffect, useRef, useState } from 'react'
import './NameReveal.css'

/*
 * NameReveal — the name is born out of stardust.
 *
 * A transparent full-screen scene: a Canvas 2D particle system morphs scattered
 * "stars" into the given word, then two DOM lines fade in below it. A tap after
 * the hint is visible blows the particles away and calls onDone() exactly once.
 *
 * The animation lives in a small imperative engine (createEngine) so React only
 * owns the DOM text and its stage (0 forming → 1 subtitle → 2 hint → 3 leaving).
 */

// ---------- tuning ----------------------------------------------------------
const FONT_FAMILY = '"Cormorant Garamond", Georgia, "Times New Roman", serif'
const FONT_LOAD_SPEC = 'italic 600 64px "Cormorant Garamond"'
const FONT_TIMEOUT_MS = 1500

const WIDTH_FILL = 0.86 // the word spans this share of the viewport width
const MAX_FONT_PX = 168 // cap so it is not absurdly tall on desktop
const MAX_FONT_H_SHARE = 0.26 // ...nor on a landscape phone
const WORD_CENTER_Y = 0.42 // slightly above the vertical centre

const HOLD = 0.25 // s: stars just hang before the writing starts
const STAGGER = 1.15 // s: left-to-right delay spread
const DELAY_NOISE = 0.25 // s: random extra delay per particle
const SETTLE = 0.7 // s: time the spring needs to land
const FORM_TIME = HOLD + STAGGER + DELAY_NOISE + SETTLE // ≈ 2.35 s
const REDUCED_FORM_TIME = 1.0 // s: plain fade-in for reduced motion

const SUBTITLE_AFTER = 0.1 // s after the name has formed
const HINT_AFTER = 1.2 // s after the subtitle
const EXIT_TIME = 0.7 // s: explosion
const REDUCED_EXIT_TIME = 0.45 // s: plain fade

const REPEL_RADIUS = 70 // css px
const REPEL_FORCE = 6000 // px/s² at the very centre of the finger
const TAP_SLOP = 12 // css px: more movement than this is a drag, not a tap

const SWEEP_PERIOD = 5 // s between light sweeps
const SWEEP_TIME = 1.3 // s one sweep takes

// cream / blush / rose / gold (design tokens), with how often each is picked
const COLORS = [
  { rgb: [255, 243, 234], weight: 0.42 },
  { rgb: [255, 194, 209], weight: 0.3 },
  { rgb: [255, 92, 138], weight: 0.16 },
  { rgb: [242, 196, 141], weight: 0.12 },
]
const HALO_EVERY = 10 // one particle in N also gets a soft glow sprite

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

function pickColor() {
  let r = Math.random()
  for (let c = 0; c < COLORS.length; c++) {
    r -= COLORS[c].weight
    if (r <= 0) return c
  }
  return 0
}

/** Small pre-rendered radial glow, drawn with drawImage (no shadowBlur). */
function makeHaloSprite([r, g, b]) {
  const size = 32
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const g2 = c.getContext('2d')
  if (!g2) return c
  const grad = g2.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, `rgba(${r},${g},${b},0.6)`)
  grad.addColorStop(0.3, `rgba(${r},${g},${b},0.16)`)
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`)
  g2.fillStyle = grad
  g2.fillRect(0, 0, size, size)
  return c
}

/**
 * Renders `text` offscreen and samples it into target points (css px).
 * Returns { xs, ys, bounds, fontSize } or null when nothing can be drawn.
 */
function sampleText(text, w, h) {
  if (!text || w < 10 || h < 10) return null

  const measureCanvas = document.createElement('canvas')
  const mctx = measureCanvas.getContext('2d')
  if (!mctx) return null

  // 1. Font size: measure at 100px, scale so the ink width is WIDTH_FILL of w.
  mctx.font = `italic 600 100px ${FONT_FAMILY}`
  const m100 = mctx.measureText(text)
  const ink100 = (m100.actualBoundingBoxLeft || 0) + (m100.actualBoundingBoxRight || 0) || m100.width
  if (!(ink100 > 0)) return null
  const fontSize = Math.max(
    18,
    Math.min((w * WIDTH_FILL * 100) / ink100, MAX_FONT_PX, h * MAX_FONT_H_SHARE),
  )

  // 2. Real metrics at the final size (italic glyphs overhang their advance box).
  const font = `italic 600 ${fontSize}px ${FONT_FAMILY}`
  mctx.font = font
  const m = mctx.measureText(text)
  const hasBox = m.actualBoundingBoxAscent !== undefined && m.actualBoundingBoxRight !== undefined
  const left = hasBox ? m.actualBoundingBoxLeft : 0
  const right = hasBox ? m.actualBoundingBoxRight : m.width
  const ascent = hasBox ? m.actualBoundingBoxAscent : fontSize * 0.8
  const descent = hasBox ? m.actualBoundingBoxDescent : fontSize * 0.3
  const pad = Math.ceil(fontSize * 0.12) + 2

  // 3. Draw it into an offscreen canvas, supersampled so hairlines survive.
  const scale = Math.min(2, 4096 / w)
  const offHcss = ascent + descent + pad * 2
  const off = document.createElement('canvas')
  off.width = Math.max(1, Math.ceil(w * scale))
  off.height = Math.max(1, Math.ceil(offHcss * scale))
  const octx = off.getContext('2d', { willReadFrequently: true })
  if (!octx) return null
  octx.setTransform(scale, 0, 0, scale, 0, 0)
  octx.font = font
  octx.textAlign = 'left'
  octx.textBaseline = 'alphabetic'
  octx.fillStyle = '#fff'
  octx.fillText(text, (w - (left + right)) / 2 + left, pad + ascent)

  let data
  try {
    data = octx.getImageData(0, 0, off.width, off.height).data
  } catch {
    return null
  }
  const ow = off.width
  const oh = off.height
  const ALPHA_MIN = 96

  // 4. Count ink pixels → grid step that yields the wanted particle count.
  let ink = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] > ALPHA_MIN) ink++
  if (ink === 0) return null
  const wanted = clamp(Math.round(w * 4.6), 1400, 3200) // 360px → ~1650, 430px → ~1980
  const step = Math.max(1, Math.sqrt(ink / wanted))

  // 5. Sample on a slightly jittered grid (pure grid looks mechanical).
  const offTop = h * WORD_CENTER_Y - offHcss / 2
  const xs = []
  const ys = []
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  const HARD_MAX = 4200
  for (let gy = step / 2; gy < oh && xs.length < HARD_MAX; gy += step) {
    for (let gx = step / 2; gx < ow; gx += step) {
      const sx = clamp(Math.round(gx + (Math.random() - 0.5) * step * 0.6), 0, ow - 1)
      const sy = clamp(Math.round(gy + (Math.random() - 0.5) * step * 0.6), 0, oh - 1)
      if (data[(sy * ow + sx) * 4 + 3] <= ALPHA_MIN) continue
      const px = sx / scale
      const py = offTop + sy / scale
      xs.push(px)
      ys.push(py)
      if (px < minX) minX = px
      if (px > maxX) maxX = px
      if (py < minY) minY = py
      if (py > maxY) maxY = py
    }
  }
  if (xs.length === 0) return null
  return { xs, ys, fontSize, bounds: { minX, maxX, minY, maxY } }
}

/**
 * The imperative particle engine. Returns a destroy() function.
 * onStage(n) reports 0/1/2/3 to React; onDone() fires once after the exit.
 */
function createEngine({ scene, canvas, text, onStage, onDone }) {
  const ctx = canvas.getContext('2d')
  const motionQuery =
    typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
  const reduced = !!(motionQuery && motionQuery.matches)

  let destroyed = false
  let finished = false
  let started = false
  let raf = 0
  let lastNow = 0
  let clock = 0 // seconds of animation time (delta-time accumulated)
  let stage = 0
  let mode = 'intro' // 'intro' | 'exit'
  let exitAt = 0
  let canExit = false
  let resizeTimer = 0
  let fontTimer = 0
  let safetyTimer = 0

  // viewport
  let w = 0
  let h = 0
  let dpr = 1

  // particles (struct of arrays)
  let n = 0
  let px = new Float32Array(0) // position
  let py = new Float32Array(0)
  let vx = new Float32Array(0) // velocity
  let vy = new Float32Array(0)
  let tx = new Float32Array(0) // target
  let ty = new Float32Array(0)
  let delay = new Float32Array(0)
  let size = new Float32Array(0)
  let seed = new Float32Array(0)
  let twk = new Float32Array(0) // twinkle speed
  let starA = new Float32Array(0) // alpha while still a scattered star
  let stiff = new Float32Array(0) // spring stiffness
  let damp = new Float32Array(0) // spring damping
  let alpha = new Float32Array(0) // per-frame draw alpha
  let col = new Uint8Array(0)
  let bounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 }

  const fills = COLORS.map(({ rgb }) => `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`)
  const halos = COLORS.map(({ rgb }) => makeHaloSprite(rgb))

  // pointer (css px, relative to the scene)
  const pointer = { x: 0, y: 0, active: false }
  let tap = null // { id, x, y, moved }

  // ----- building targets ---------------------------------------------------
  function build() {
    if (destroyed || !ctx) return
    const cw = scene.clientWidth
    const ch = scene.clientHeight
    if (cw < 10 || ch < 10) return
    w = cw
    h = ch
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)

    const sampled = sampleText(text, w, h)
    const oldN = n
    const old = { px, py, vx, vy }
    const formed = reduced || clock > FORM_TIME

    n = sampled ? sampled.xs.length : 0
    px = new Float32Array(n)
    py = new Float32Array(n)
    vx = new Float32Array(n)
    vy = new Float32Array(n)
    tx = new Float32Array(n)
    ty = new Float32Array(n)
    delay = new Float32Array(n)
    size = new Float32Array(n)
    seed = new Float32Array(n)
    twk = new Float32Array(n)
    starA = new Float32Array(n)
    stiff = new Float32Array(n)
    damp = new Float32Array(n)
    alpha = new Float32Array(n)
    col = new Uint8Array(n)
    if (!sampled) return

    bounds = sampled.bounds
    const span = Math.max(1, bounds.maxX - bounds.minX)
    for (let i = 0; i < n; i++) {
      tx[i] = sampled.xs[i]
      ty[i] = sampled.ys[i]
      if (i < oldN) {
        // resize/orientation change: keep flying from where the particle is now
        px[i] = old.px[i]
        py[i] = old.py[i]
        vx[i] = old.vx[i]
        vy[i] = old.vy[i]
      } else if (formed) {
        px[i] = tx[i]
        py[i] = ty[i]
      } else {
        // scattered like stars all over the screen
        px[i] = Math.random() * w
        py[i] = Math.random() * h
      }
      // left-to-right stagger: the name "writes itself"
      delay[i] = HOLD + ((tx[i] - bounds.minX) / span) * STAGGER + Math.random() * DELAY_NOISE
      size[i] = 1.5 + Math.random() * 0.7
      seed[i] = Math.random() * Math.PI * 2
      twk[i] = 1.2 + Math.random() * 2.4
      starA[i] = 0.18 + Math.random() * 0.5
      stiff[i] = 62 + Math.random() * 30
      damp[i] = 2 * Math.sqrt(stiff[i]) * 0.78 // slightly under-damped: a tiny overshoot
      col[i] = pickColor()
    }

    // tell the CSS where the word ends so the caption sits right below it
    const gap = Math.max(18, sampled.fontSize * 0.2)
    scene.style.setProperty('--nr-caption-top', `${Math.round(bounds.maxY + gap)}px`)
  }

  // ----- exit -----------------------------------------------------------------
  function finish() {
    if (finished || destroyed) return
    finished = true
    cancelAnimationFrame(raf)
    window.clearTimeout(safetyTimer)
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
    onDone()
  }

  function beginExit() {
    if (!canExit || mode === 'exit' || destroyed || finished) return
    mode = 'exit'
    exitAt = clock
    pointer.active = false
    setStage(3)

    if (!reduced) {
      const cx = (bounds.minX + bounds.maxX) / 2
      const cy = (bounds.minY + bounds.maxY) / 2
      for (let i = 0; i < n; i++) {
        let dx = px[i] - cx
        let dy = (py[i] - cy) * 2.4 // the word is wide and flat: push more vertically
        const len = Math.hypot(dx, dy) || 1
        dx /= len
        dy /= len
        const ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.1
        const speed = 200 + Math.random() * 680
        vx[i] = Math.cos(ang) * speed
        vy[i] = Math.sin(ang) * speed - 40
      }
    }
    // rAF can be throttled (background tab): never leave the user stuck here
    const ms = (reduced ? REDUCED_EXIT_TIME : EXIT_TIME) * 1000 + 400
    safetyTimer = window.setTimeout(finish, ms)
  }

  function setStage(next) {
    if (stage === next) return
    stage = next
    onStage(next)
  }

  // ----- frame ----------------------------------------------------------------
  function frame(now) {
    if (destroyed || finished) return
    raf = requestAnimationFrame(frame)

    let dt = (now - lastNow) / 1000
    lastNow = now
    if (!(dt > 0)) dt = 0
    if (dt > 0.05) dt = 0.05 // tab was hidden / long frame: do not explode the springs
    clock += dt

    // DOM timeline is driven by the same clock as the particles
    const formTime = reduced ? REDUCED_FORM_TIME : FORM_TIME
    if (mode === 'intro' && n > 0) {
      if (stage === 0 && clock > formTime + SUBTITLE_AFTER) setStage(1)
      if (stage === 1 && clock > formTime + SUBTITLE_AFTER + HINT_AFTER) {
        canExit = true
        setStage(2)
      }
    }

    const exiting = mode === 'exit'
    let exitFade = 1
    if (exiting) {
      const p = (clock - exitAt) / (reduced ? REDUCED_EXIT_TIME : EXIT_TIME)
      if (p >= 1) {
        finish()
        return
      }
      exitFade = reduced ? 1 - p : (1 - p) * (1 - p)
    }

    // --- update -------------------------------------------------------------
    if (reduced) {
      // no flight, no jitter: the formed name simply fades in / out
      const a = Math.min(1, clock / REDUCED_FORM_TIME) * 0.9 * exitFade
      for (let i = 0; i < n; i++) {
        px[i] = tx[i]
        py[i] = ty[i]
        alpha[i] = a
      }
    } else if (exiting) {
      const drag = Math.exp(-1.8 * dt)
      for (let i = 0; i < n; i++) {
        px[i] += vx[i] * dt
        py[i] += vy[i] * dt
        vx[i] *= drag
        vy[i] *= drag
        alpha[i] = (0.7 + 0.3 * Math.sin(clock * 14 + seed[i])) * exitFade
      }
    } else {
      const fadeIn = Math.min(1, clock / 0.6) // the stars themselves appear softly
      const repel = pointer.active
      const r2 = REPEL_RADIUS * REPEL_RADIUS
      for (let i = 0; i < n; i++) {
        const t = clock - delay[i]
        const tw = 0.5 + 0.5 * Math.sin(clock * twk[i] + seed[i]) // 0..1 twinkle
        if (t <= 0) {
          // still a scattered star, waiting for its turn
          alpha[i] = starA[i] * (0.45 + 0.55 * tw) * fadeIn
          continue
        }
        const k = Math.min(1, t / 0.55) // 0 → 1: star becomes part of the name
        // living shimmer: the target itself breathes by a fraction of a pixel
        const gx = tx[i] + Math.sin(clock * 1.3 + seed[i]) * 0.45 * k
        const gy = ty[i] + Math.cos(clock * 1.1 + seed[i] * 1.7) * 0.45 * k
        let ax = (gx - px[i]) * stiff[i] - vx[i] * damp[i]
        let ay = (gy - py[i]) * stiff[i] - vy[i] * damp[i]
        if (repel) {
          const dx = px[i] - pointer.x
          const dy = py[i] - pointer.y
          const d2 = dx * dx + dy * dy
          if (d2 < r2) {
            const d = Math.sqrt(d2)
            const f = 1 - d / REPEL_RADIUS
            const force = f * f * REPEL_FORCE
            if (d > 0.01) {
              ax += (dx / d) * force
              ay += (dy / d) * force
            } else {
              ax += Math.cos(seed[i]) * force
              ay += Math.sin(seed[i]) * force
            }
          }
        }
        // semi-implicit Euler: stable for these stiffness values at dt ≤ 50 ms
        vx[i] += ax * dt
        vy[i] += ay * dt
        px[i] += vx[i] * dt
        py[i] += vy[i] * dt
        const starAlpha = starA[i] * (0.45 + 0.55 * tw)
        const formedAlpha = 0.68 + 0.27 * tw
        alpha[i] = (starAlpha + (formedAlpha - starAlpha) * k) * fadeIn
      }
    }

    // --- draw ---------------------------------------------------------------
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    ctx.clearRect(0, 0, w, h)
    if (n === 0) return
    ctx.globalCompositeOperation = 'lighter' // additive: overlapping dust glows

    // cores: one pass per colour so fillStyle changes only four times
    for (let c = 0; c < fills.length; c++) {
      ctx.fillStyle = fills[c]
      for (let i = 0; i < n; i++) {
        if (col[i] !== c) continue
        const a = alpha[i]
        if (a < 0.02) continue
        const s = size[i]
        ctx.globalAlpha = a > 1 ? 1 : a
        ctx.fillRect(px[i] - s / 2, py[i] - s / 2, s, s)
      }
    }

    // halos: a sparse subset gets a soft glow sprite
    for (let i = 0; i < n; i += HALO_EVERY) {
      const a = alpha[i] * 0.6
      if (a < 0.02) continue
      const hs = size[i] * 6.5
      ctx.globalAlpha = a > 1 ? 1 : a
      ctx.drawImage(halos[col[i]], px[i] - hs / 2, py[i] - hs / 2, hs, hs)
    }

    // light sweep across the formed word every few seconds
    if (!reduced && !exiting) {
      const sinceFormed = clock - (FORM_TIME + 0.5)
      if (sinceFormed >= 0) {
        const sp = (sinceFormed % SWEEP_PERIOD) / SWEEP_TIME
        if (sp < 1) {
          const band = Math.max(24, (bounds.maxX - bounds.minX) * 0.08)
          const cy = (bounds.minY + bounds.maxY) / 2
          const from = bounds.minX - band * 3
          const to = bounds.maxX + band * 3
          const sweepX = from + (to - from) * sp
          ctx.fillStyle = fills[0]
          for (let i = 0; i < n; i++) {
            // slanted band, like light gliding over italic letters
            const d = (px[i] - sweepX + (py[i] - cy) * 0.35) / band
            if (d > 2.2 || d < -2.2) continue
            const b = Math.exp(-d * d) * alpha[i]
            if (b < 0.04) continue
            const s = size[i] * (1 + 0.6 * b)
            ctx.globalAlpha = b > 1 ? 1 : b * 0.9
            ctx.fillRect(px[i] - s / 2, py[i] - s / 2, s, s)
          }
        }
      }
    }
    ctx.globalAlpha = 1
  }

  // ----- pointer --------------------------------------------------------------
  function setPointer(e) {
    const rect = scene.getBoundingClientRect()
    pointer.x = e.clientX - rect.left
    pointer.y = e.clientY - rect.top
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    setPointer(e)
    pointer.active = !reduced && mode !== 'exit'
    tap = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
  }

  function onPointerMove(e) {
    if (tap && tap.id === e.pointerId && !tap.moved) {
      if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_SLOP) tap.moved = true
    }
    // mouse repels on hover; touch/pen only while pressed
    if (e.pointerType === 'mouse' || (tap && tap.id === e.pointerId)) {
      setPointer(e)
      pointer.active = !reduced && mode !== 'exit'
    }
  }

  function onPointerUp(e) {
    const wasTap = tap && tap.id === e.pointerId && !tap.moved
    if (tap && tap.id === e.pointerId) tap = null
    if (e.pointerType !== 'mouse') pointer.active = false
    if (wasTap) beginExit() // ignored until the hint is visible
  }

  function onPointerCancel(e) {
    if (tap && tap.id === e.pointerId) tap = null
    pointer.active = false
  }

  function onPointerLeave(e) {
    if (e.pointerType === 'mouse') pointer.active = false
  }

  function onKeyDown(e) {
    if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return
    if (canExit && mode !== 'exit') {
      e.preventDefault()
      beginExit()
    }
  }

  // ----- resize ---------------------------------------------------------------
  function scheduleRebuild() {
    window.clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(() => {
      if (destroyed || finished || !started || mode === 'exit') return
      if (scene.clientWidth === w && scene.clientHeight === h) return
      build()
    }, 140)
  }

  // ----- start ----------------------------------------------------------------
  function start() {
    if (destroyed || started || !ctx) return
    started = true
    onStage(0)
    build()
    lastNow = performance.now()
    raf = requestAnimationFrame(frame)
  }

  // Wait for the display font (passing `text` makes the Cyrillic subset load),
  // but never hang: start with the fallback font after a short timeout.
  fontTimer = window.setTimeout(start, FONT_TIMEOUT_MS)
  let fontReady = null
  try {
    fontReady = document.fonts && document.fonts.load ? document.fonts.load(FONT_LOAD_SPEC, text) : null
  } catch {
    fontReady = null
  }
  if (fontReady) {
    fontReady.then(
      () => {
        if (destroyed || finished) return
        window.clearTimeout(fontTimer)
        if (!started) start()
        else if (mode !== 'exit') build() // font arrived late: re-sample, particles re-flow
      },
      () => {
        window.clearTimeout(fontTimer)
        start()
      },
    )
  } else {
    window.clearTimeout(fontTimer)
    start()
  }

  // Safety net: if the @font-face was not declared yet when we asked for it
  // (load() then resolves empty), re-sample once the real face does arrive.
  function onFontsLoaded(e) {
    if (destroyed || finished || !started || mode === 'exit') return
    const faces = (e && e.fontfaces) || []
    for (let i = 0; i < faces.length; i++) {
      if (String(faces[i].family).replace(/["']/g, '') === 'Cormorant Garamond') {
        build()
        return
      }
    }
  }
  const fontSet = document.fonts && document.fonts.addEventListener ? document.fonts : null
  if (fontSet) fontSet.addEventListener('loadingdone', onFontsLoaded)

  scene.addEventListener('pointerdown', onPointerDown)
  scene.addEventListener('pointermove', onPointerMove)
  scene.addEventListener('pointerup', onPointerUp)
  scene.addEventListener('pointercancel', onPointerCancel)
  scene.addEventListener('pointerleave', onPointerLeave)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('resize', scheduleRebuild)
  window.addEventListener('orientationchange', scheduleRebuild)
  let observer = null
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(scheduleRebuild)
    observer.observe(scene)
  }

  return function destroy() {
    destroyed = true
    cancelAnimationFrame(raf)
    window.clearTimeout(resizeTimer)
    window.clearTimeout(fontTimer)
    window.clearTimeout(safetyTimer)
    scene.removeEventListener('pointerdown', onPointerDown)
    scene.removeEventListener('pointermove', onPointerMove)
    scene.removeEventListener('pointerup', onPointerUp)
    scene.removeEventListener('pointercancel', onPointerCancel)
    scene.removeEventListener('pointerleave', onPointerLeave)
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('resize', scheduleRebuild)
    window.removeEventListener('orientationchange', scheduleRebuild)
    if (observer) observer.disconnect()
    if (fontSet) fontSet.removeEventListener('loadingdone', onFontsLoaded)
  }
}

export default function NameReveal({ text = '', onDone }) {
  const sceneRef = useRef(null)
  const canvasRef = useRef(null)
  const onDoneRef = useRef(onDone)
  // 0 forming · 1 subtitle visible · 2 hint visible (tappable) · 3 leaving
  const [stage, setStage] = useState(0)

  // always call the latest onDone without restarting the animation
  useEffect(() => {
    onDoneRef.current = onDone
  }, [onDone])

  useEffect(() => {
    const scene = sceneRef.current
    const canvas = canvasRef.current
    if (!scene || !canvas) return undefined
    // Each mount gets its own engine with its own "finished" flag; StrictMode's
    // first engine is destroyed before it starts, so nothing runs twice.
    return createEngine({
      scene,
      canvas,
      text,
      onStage: setStage,
      onDone: () => {
        if (typeof onDoneRef.current === 'function') onDoneRef.current()
      },
    })
  }, [text])

  const className =
    'name-reveal' +
    (stage >= 1 ? ' is-sub' : '') +
    (stage >= 2 ? ' is-hint' : '') +
    (stage >= 3 ? ' is-leaving' : '')

  return (
    <section ref={sceneRef} className={className}>
      <h1 className="name-reveal__sr">{text}</h1>
      <canvas ref={canvasRef} className="name-reveal__canvas" aria-hidden="true" />
      <div className="name-reveal__caption">
        <p className="name-reveal__sub">это всё для тебя</p>
        <p className="name-reveal__hint">
          <span>коснись, чтобы продолжить</span>
        </p>
      </div>
    </section>
  )
}
