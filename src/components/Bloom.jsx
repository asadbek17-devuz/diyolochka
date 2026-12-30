import { useEffect, useRef, useState } from 'react'
import './Bloom.css'

/* Night garden: every touch grows a glowing flower. One Canvas 2D, no dependencies. */

const MAX_FLOWERS = 14 // hard cap
const NEED_OPEN = 9 // fully opened flowers before the caption appears
const STEM_S = 1.1 // seconds: stem grows from the ground to the touched point
const BLOOM_S = 0.9 // seconds: blossom unfolds
const LEAF_S = 0.55 // seconds: a single leaf unfolds
const IDLE_S = 5 // seconds without a new flower before one plants itself
const DRAG_STEP = 70 // css px between flowers planted while dragging
const EDGE = 60 // blossoms stay this far from the left/right/top edges
const BOTTOM = 90 // ...and this far above the bottom edge
const CORNER = 70 // top-right square reserved for the music button
const TAP_GUARD = 900 // ms after the caption appears during which taps are ignored
const AUTO_CONTINUE = 7000 // ms, continue by itself if nobody taps
const LEAVE_MS = 600 // scene fade-out, keep in sync with the CSS
const FIREFLIES = 7
const TAU = Math.PI * 2

// Petal colours: base (toward the centre) -> mid -> tip, plus the rgb of the halo.
const PALETTE = [
  { base: '#7d1a3c', mid: '#ff5c8a', tip: '#ff9db8', glow: [255, 92, 138] }, // rose
  { base: '#a34a68', mid: '#ffc2d1', tip: '#ffe6ec', glow: [255, 170, 196] }, // blush
  { base: '#a0612f', mid: '#f2c48d', tip: '#ffe7c4', glow: [242, 196, 141] }, // gold
  { base: '#b98478', mid: '#fff3ea', tip: '#fffdfa', glow: [255, 228, 214] }, // cream
]
const GOLD_GLOW = [255, 214, 150]
const SHAPES = ['round', 'point', 'heart']
// Petal half-width relative to the "natural" width for the petal count.
const SHAPE_WIDTH = { round: 1.3, point: 1.05, heart: 1.25 }

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)) // lo wins on tiny screens
const lerp = (a, b, t) => a + (b - a) * t
const rand = (lo, hi) => lo + Math.random() * (hi - lo)
const easeOutCubic = (t) => 1 - (1 - t) ** 3
const easeOutBack = (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2

// Soft radial sprite used for every additive glow (much cheaper than shadowBlur).
function makeGlow([r, g, b]) {
  const size = 128
  const cv = document.createElement('canvas')
  cv.width = size
  cv.height = size
  const c = cv.getContext('2d')
  if (!c) return cv
  const grad = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, `rgba(${r},${g},${b},0.6)`)
  grad.addColorStop(0.22, `rgba(${r},${g},${b},0.26)`)
  grad.addColorStop(0.55, `rgba(${r},${g},${b},0.07)`)
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`)
  c.fillStyle = grad
  c.fillRect(0, 0, size, size)
  return cv
}

// One petal outline. Local space: base at the origin, the petal points up (-y).
function petalPath(c, shape, L, W) {
  c.beginPath()
  c.moveTo(0, 0)
  if (shape === 'point') {
    c.bezierCurveTo(-W * 1.25, -L * 0.3, -W * 0.7, -L * 0.76, 0, -L)
    c.bezierCurveTo(W * 0.7, -L * 0.76, W * 1.25, -L * 0.3, 0, 0)
  } else if (shape === 'heart') {
    c.bezierCurveTo(-W * 1.3, -L * 0.35, -W * 1.15, -L * 1.02, -W * 0.5, -L)
    c.quadraticCurveTo(-W * 0.12, -L * 0.98, 0, -L * 0.82)
    c.quadraticCurveTo(W * 0.12, -L * 0.98, W * 0.5, -L)
    c.bezierCurveTo(W * 1.15, -L * 1.02, W * 1.3, -L * 0.35, 0, 0)
  } else {
    c.bezierCurveTo(-W * 1.15, -L * 0.28, -W * 1.0, -L * 0.99, 0, -L)
    c.bezierCurveTo(W * 1.0, -L * 0.99, W * 1.15, -L * 0.28, 0, 0)
  }
  c.closePath()
}

// Draws a blossom around the origin. `open` 0..1 is how far it has unfolded.
// Used live while the flower opens and once more to bake the finished sprite.
function drawBlossom(c, f, open) {
  const { pal, petals: n, shape, R } = f
  c.lineWidth = 0.6
  c.lineCap = 'round'

  for (let layer = 0; layer < f.layers; layer++) {
    const L = R * (layer === 0 ? 1 : 0.62)
    const W = L * Math.sin(Math.PI / n) * SHAPE_WIDTH[shape]
    const layerOpen = clamp01(open * 1.25 - layer * 0.25) // inner layer starts later
    if (layerOpen <= 0) continue

    // Gradient along the petal; it follows the transform, so one serves the whole layer.
    const grad = c.createLinearGradient(0, 0, 0, -L)
    grad.addColorStop(0, pal.base)
    grad.addColorStop(layer === 0 ? 0.5 : 0.36, pal.mid)
    grad.addColorStop(1, pal.tip)

    for (let i = 0; i < n; i++) {
      // Petal angle in (-PI, PI], 0 = straight up.
      let a = (i / n) * TAU + (layer * Math.PI) / n
      if (a > Math.PI) a -= TAU
      // Petals near the top open first, the rest fan out and down after them.
      const p = clamp01(layerOpen * 1.5 - (Math.abs(a) / Math.PI) * 0.5)
      if (p <= 0) continue
      const s = easeOutBack(p)
      c.save()
      c.rotate(a * (0.25 + 0.75 * easeOutCubic(p)))
      c.scale(s * (0.55 + 0.45 * p), s)
      petalPath(c, shape, L, W)
      c.fillStyle = grad
      c.fill()
      c.strokeStyle = 'rgba(255,255,255,0.2)'
      c.stroke()
      // A faint vein gives the petal some depth.
      c.beginPath()
      c.moveTo(0, -L * 0.14)
      c.lineTo(0, -L * 0.68)
      c.strokeStyle = 'rgba(70,14,36,0.2)'
      c.stroke()
      c.restore()
    }
  }

  // Centre: a dark throat, a glowing golden core and a ring of stamens.
  const cs = clamp01(open * 1.7 - 0.35)
  if (cs <= 0) return
  const k = easeOutBack(cs)
  c.save()
  c.scale(k, k)
  const throat = c.createRadialGradient(0, 0, 0, 0, 0, R * 0.36)
  throat.addColorStop(0, 'rgba(58,13,31,0.75)')
  throat.addColorStop(1, 'rgba(58,13,31,0)')
  c.fillStyle = throat
  c.beginPath()
  c.arc(0, 0, R * 0.36, 0, TAU)
  c.fill()

  c.fillStyle = '#ffe9b8'
  for (let i = 0; i < f.stamens; i++) {
    const a = (i / f.stamens) * TAU + f.phase
    c.beginPath()
    c.arc(Math.cos(a) * R * 0.25, Math.sin(a) * R * 0.25, Math.max(0.8, R * 0.035), 0, TAU)
    c.fill()
  }

  const core = c.createRadialGradient(0, 0, 0, 0, 0, R * 0.17)
  core.addColorStop(0, '#fffbe8')
  core.addColorStop(0.55, '#f8d08c')
  core.addColorStop(1, 'rgba(214,140,70,0.9)')
  c.fillStyle = core
  c.beginPath()
  c.arc(0, 0, R * 0.17, 0, TAU)
  c.fill()
  c.restore()
}

// Finished blossoms never change shape, so they are baked once into a small sprite.
function bakeBlossom(f, dpr) {
  const size = Math.ceil(f.R * 2.2 + 6) // css px, leaves room for heart lobes
  const cv = document.createElement('canvas')
  cv.width = Math.ceil(size * dpr)
  cv.height = Math.ceil(size * dpr)
  const c = cv.getContext('2d')
  if (!c) return null
  c.setTransform(dpr, 0, 0, dpr, (size * dpr) / 2, (size * dpr) / 2)
  drawBlossom(c, f, 1)
  return { cv, size }
}

// Scratch point for bezier evaluation (avoids allocating in the frame loop).
const PT = { x: 0, y: 0, dx: 0, dy: 0 }
function bezierAt(x0, y0, x1, y1, x2, y2, x3, y3, t) {
  const u = 1 - t
  PT.x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3
  PT.y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3
  PT.dx = 3 * u * u * (x1 - x0) + 6 * u * t * (x2 - x1) + 3 * t * t * (x3 - x2)
  PT.dy = 3 * u * u * (y1 - y0) + 6 * u * t * (y2 - y1) + 3 * t * t * (y3 - y2)
}

export default function Bloom({ caption, onBurst, onDone }) {
  const rootRef = useRef(null)
  const canvasRef = useRef(null)
  const [showHint, setShowHint] = useState(true) // first hint, until her own first tap
  const [ready, setReady] = useState(false) // caption is shown, a tap continues
  const [leaving, setLeaving] = useState(false)

  // Latest callbacks, so the engine effect can run exactly once per mount.
  const onBurstRef = useRef(onBurst)
  const onDoneRef = useRef(onDone)
  useEffect(() => {
    onBurstRef.current = onBurst
    onDoneRef.current = onDone
  })

  useEffect(() => {
    const root = rootRef.current
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!root || !canvas || !ctx) return undefined

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

    // ---- engine state: lives in this closure, so a StrictMode remount starts clean ----
    let W = 0
    let H = 0
    let dpr = 1
    let stemGrad = null
    let now = 0 // scene clock, seconds; stands still while the tab is hidden
    let last = 0
    let raf = 0
    let lastPlant = 0
    let autoPlanted = 0 // how many of the two opening flowers are planted
    let opened = 0
    let isReady = false
    let readyAt = 0
    let done = false
    let autoTimer = 0
    let leaveTimer = 0
    let drag = null // { id, x, y }: active pointer and where it last planted
    const flowers = []
    const pollen = []
    const flies = []

    const glows = PALETTE.map((p) => makeGlow(p.glow))
    const goldGlow = makeGlow(GOLD_GLOW)

    // ---- sizing ----
    function resize() {
      const rect = root.getBoundingClientRect()
      const w = Math.round(rect.width)
      const h = Math.round(rect.height)
      if (w < 2 || h < 2) return
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2)
      if (w === W && h === H && nextDpr === dpr) return
      // Keep the garden rooted: stretch horizontally, stay anchored to the bottom edge.
      if (W > 0 && H > 0) {
        const kx = w / W
        const dy = h - H
        for (const f of flowers) {
          f.x0 *= kx
          f.x1 *= kx
          f.x2 *= kx
          f.x3 *= kx
          f.y0 += dy
          f.y1 += dy
          f.y2 += dy
          f.y3 += dy
        }
      }
      W = w
      H = h
      dpr = nextDpr
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      // Stems melt into the dark near the ground.
      stemGrad = ctx.createLinearGradient(0, H, 0, H - 170)
      stemGrad.addColorStop(0, 'rgba(120,160,132,0.05)')
      stemGrad.addColorStop(1, 'rgba(160,200,166,0.9)')
      if (!reduce && flies.length === 0) {
        for (let i = 0; i < FIREFLIES; i++) {
          flies.push({
            x: rand(0, W),
            y: rand(H * 0.12, H * 0.92),
            a: rand(0, TAU),
            turn: rand(-0.5, 0.5),
            speed: rand(7, 15),
            blink: rand(0.7, 1.5),
            phase: rand(0, TAU),
          })
        }
      }
    }

    // ---- planting ----
    function plant(px, py) {
      if (flowers.length >= MAX_FLOWERS || W < 2) return false
      // Clamp the blossom into the safe area and out from under the music button.
      const x3 = clamp(px, EDGE, W - EDGE)
      let y3 = clamp(py, EDGE, H - BOTTOM)
      if (x3 > W - CORNER - 20 && y3 < CORNER + 20) y3 = CORNER + 20

      const y0 = H + 6
      const h = y0 - y3
      const x0 = clamp(x3 + rand(-0.18, 0.18) * W, 8, W - 8)
      const pal = Math.floor(Math.random() * PALETTE.length)
      const shape = SHAPES[Math.floor(Math.random() * SHAPES.length)]

      // 1-3 leaves spread along the middle of the stem, alternating sides.
      const leafCount = h < 130 ? 1 : 1 + Math.floor(Math.random() * 3)
      const leaves = []
      let side = Math.random() < 0.5 ? -1 : 1
      for (let i = 0; i < leafCount; i++) {
        leaves.push({
          t: clamp(0.34 + ((i + rand(0.2, 0.8)) / leafCount) * 0.46, 0.3, 0.82),
          side,
          len: rand(11, 19),
          angle: rand(0.65, 1.0),
        })
        side = -side
      }

      flowers.push({
        // Cubic bezier of the stem: ground point, two handles, blossom point.
        x0,
        y0,
        x1: x0 + rand(-0.12, 0.12) * h,
        y1: y0 - h * 0.38,
        x2: x3 + rand(-1, 1) * Math.min(46, h * 0.2),
        y2: y3 + h * 0.36,
        x3,
        y3,
        // In reduced motion the flower is born fully grown and only fades in.
        born: reduce ? now - STEM_S - BLOOM_S - LEAF_S : now,
        made: now,
        pal: PALETTE[pal],
        glow: glows[pal],
        shape,
        petals: 5 + Math.floor(Math.random() * 5), // 5..9
        layers: Math.random() < 0.55 ? 2 : 1,
        R: rand(19, 31) * (shape === 'point' ? 1.08 : 1),
        stamens: 5 + Math.floor(Math.random() * 4),
        tilt: rand(-0.3, 0.3),
        phase: rand(0, TAU),
        swayAmp: 2.5 + (h / Math.max(H, 1)) * 6,
        leaves,
        burst: false,
        opened: false,
        sprite: null,
        // Per-frame values, written in the stem pass and read in the blossom pass.
        tipX: x3,
        tipY: y3,
        rot: 0,
        open: 0,
        fade: 1,
      })
      lastPlant = now
      return true
    }

    // A random spot in the comfortable middle band, as far from other blossoms as possible.
    function plantSomewhere() {
      let bestX = W / 2
      let bestY = H / 2
      let bestD = -1
      for (let i = 0; i < 14; i++) {
        const x = rand(EDGE, Math.max(EDGE, W - EDGE))
        const y = rand(H * 0.36, H * 0.78)
        let d = Infinity
        for (const f of flowers) d = Math.min(d, Math.hypot(f.x3 - x, f.y3 - y))
        if (d > bestD) {
          bestD = d
          bestX = x
          bestY = y
        }
      }
      return plant(bestX, bestY)
    }

    // ---- finishing ----
    function finish() {
      if (done) return
      done = true
      clearTimeout(autoTimer)
      setLeaving(true)
      leaveTimer = setTimeout(() => onDoneRef.current?.(), LEAVE_MS)
    }

    function becomeReady() {
      isReady = true
      readyAt = performance.now()
      drag = null
      setReady(true)
      autoTimer = setTimeout(finish, AUTO_CONTINUE)
    }

    // ---- simulation ----
    function update(dt) {
      // Two flowers plant themselves first, so the idea needs no explanation.
      if (autoPlanted === 0 && now >= 0.5) {
        autoPlanted = 1
        plant(W * 0.3 + rand(-12, 12), H * 0.57 + rand(-14, 14))
      } else if (autoPlanted === 1 && now >= 1.3) {
        autoPlanted = 2
        plant(W * 0.68 + rand(-12, 12), H * 0.43 + rand(-14, 14))
      } else if (autoPlanted === 2 && !isReady && now - lastPlant >= IDLE_S) {
        plantSomewhere() // nobody is touching: keep the garden growing
      }

      for (const f of flowers) {
        const age = now - f.born
        if (!f.burst && age >= STEM_S) {
          // The blossom starts to open: sparkle, tick, pollen.
          f.burst = true
          const rect = root.getBoundingClientRect()
          onBurstRef.current?.(rect.left + f.tipX, rect.top + f.tipY)
          try {
            navigator.vibrate?.(8)
          } catch {
            /* vibration is a nicety only */
          }
          if (!reduce) {
            for (let i = 0; i < 7; i++) {
              pollen.push({
                x: f.tipX + rand(-6, 6),
                y: f.tipY + rand(-6, 6),
                vx: rand(-16, 16),
                vy: rand(-38, -12),
                age: -rand(0, 0.5), // negative = waits a moment before appearing
                max: rand(1.5, 2.6),
                phase: rand(0, TAU),
                size: rand(7, 13),
              })
            }
          }
        }
        if (!f.opened && age >= STEM_S + BLOOM_S) {
          f.opened = true
          f.sprite = bakeBlossom(f, dpr)
          opened += 1
          if (opened >= NEED_OPEN && !isReady) becomeReady()
        }
      }

      for (let i = pollen.length - 1; i >= 0; i--) {
        const p = pollen[i]
        p.age += dt
        if (p.age < 0) continue
        if (p.age >= p.max) {
          pollen.splice(i, 1)
          continue
        }
        p.x += (p.vx + Math.sin(now * 2.6 + p.phase) * 9) * dt
        p.y += p.vy * dt
        p.vx *= 1 - Math.min(1, dt * 0.9)
      }

      for (const fl of flies) {
        fl.turn = clamp(fl.turn + rand(-1.6, 1.6) * dt, -0.7, 0.7)
        fl.a += fl.turn * dt
        fl.x += Math.cos(fl.a) * fl.speed * dt
        fl.y += Math.sin(fl.a) * fl.speed * 0.6 * dt
        if (fl.x < -24) fl.x = W + 24
        else if (fl.x > W + 24) fl.x = -24
        if (fl.y < -24) fl.y = H + 24
        else if (fl.y > H + 24) fl.y = -24
      }
    }

    // ---- drawing ----
    function drawStem(f) {
      const age = now - f.born
      const grow = easeOutCubic(clamp01(age / STEM_S))
      f.open = clamp01((age - STEM_S) / BLOOM_S)
      f.fade = reduce ? clamp01((now - f.made) / 0.35) : 1

      // Slow wind: the tip drifts, the upper handle follows a little.
      const sway = reduce
        ? 0
        : (Math.sin(now * 0.75 + f.phase) + Math.sin(now * 0.33 + f.phase * 2) * 0.45) *
          f.swayAmp *
          grow
      const x3 = f.x3 + sway
      const x2 = f.x2 + sway * 0.6
      f.rot = f.tilt + sway * 0.014

      ctx.globalAlpha = f.fade
      ctx.beginPath()
      ctx.moveTo(f.x0, f.y0)
      if (grow >= 1) {
        ctx.bezierCurveTo(f.x1, f.y1, x2, f.y2, x3, f.y3)
        f.tipX = x3
        f.tipY = f.y3
      } else {
        // De Casteljau: the first `grow` share of the curve is itself a bezier.
        const ax = lerp(f.x0, f.x1, grow)
        const ay = lerp(f.y0, f.y1, grow)
        const bx = lerp(f.x1, x2, grow)
        const by = lerp(f.y1, f.y2, grow)
        const cx = lerp(x2, x3, grow)
        const cy = lerp(f.y2, f.y3, grow)
        const dx = lerp(ax, bx, grow)
        const dy = lerp(ay, by, grow)
        const ex = lerp(bx, cx, grow)
        const ey = lerp(by, cy, grow)
        f.tipX = lerp(dx, ex, grow)
        f.tipY = lerp(dy, ey, grow)
        ctx.bezierCurveTo(ax, ay, dx, dy, f.tipX, f.tipY)
      }
      ctx.strokeStyle = stemGrad
      ctx.lineWidth = 5
      ctx.globalAlpha = f.fade * 0.13 // soft halo around the stem
      ctx.stroke()
      ctx.lineWidth = 1.5
      ctx.globalAlpha = f.fade
      ctx.stroke()

      // Leaves unfold as the growing tip passes them.
      for (const leaf of f.leaves) {
        const p = clamp01((age - leaf.t * STEM_S) / LEAF_S)
        if (p <= 0) continue
        bezierAt(f.x0, f.y0, f.x1, f.y1, x2, f.y2, x3, f.y3, leaf.t)
        const s = easeOutBack(p)
        const len = leaf.len
        ctx.save()
        ctx.translate(PT.x, PT.y)
        ctx.rotate(Math.atan2(PT.dy, PT.dx) + leaf.side * leaf.angle)
        ctx.scale(s, s * leaf.side)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.quadraticCurveTo(len * 0.42, len * 0.36, len, 0)
        ctx.quadraticCurveTo(len * 0.5, -len * 0.16, 0, 0)
        ctx.fillStyle = 'rgba(126,176,142,0.82)'
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(len * 0.1, len * 0.02)
        ctx.quadraticCurveTo(len * 0.5, len * 0.1, len * 0.9, 0.5)
        ctx.strokeStyle = 'rgba(214,236,210,0.45)'
        ctx.lineWidth = 0.6
        ctx.stroke()
        ctx.restore()
      }
    }

    function glowAt(sprite, x, y, size, alpha) {
      if (alpha <= 0.003) return
      ctx.globalAlpha = Math.min(1, alpha)
      ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size)
    }

    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.clearRect(0, 0, W, H)
      if (!stemGrad) return

      // 1. stems and leaves
      ctx.lineCap = 'round'
      for (const f of flowers) drawStem(f)

      // 2. halos behind the blossoms (additive); a small bud light rides the growing tip
      ctx.globalCompositeOperation = 'lighter'
      for (const f of flowers) {
        const breath = reduce ? 1 : 0.82 + 0.18 * Math.sin(now * 1.25 + f.phase)
        if (f.open <= 0) {
          glowAt(goldGlow, f.tipX, f.tipY, 16, 0.7 * f.fade)
        } else {
          const o = easeOutCubic(f.open)
          glowAt(f.glow, f.tipX, f.tipY, f.R * 4.6 * (0.5 + 0.5 * o), 0.62 * o * breath * f.fade)
        }
      }

      // 3. blossoms
      ctx.globalCompositeOperation = 'source-over'
      for (const f of flowers) {
        if (f.open <= 0) continue
        ctx.globalAlpha = f.fade
        ctx.save()
        ctx.translate(f.tipX, f.tipY)
        ctx.rotate(f.rot)
        if (f.sprite) {
          const s = f.sprite.size
          ctx.drawImage(f.sprite.cv, -s / 2, -s / 2, s, s)
        } else {
          drawBlossom(ctx, f, f.open)
        }
        ctx.restore()
      }

      // 4. light on top: golden cores, pollen, fireflies
      ctx.globalCompositeOperation = 'lighter'
      for (const f of flowers) {
        if (f.open <= 0.3) continue
        const breath = reduce ? 1 : 0.8 + 0.2 * Math.sin(now * 1.25 + f.phase + 1)
        glowAt(goldGlow, f.tipX, f.tipY, f.R * 1.7, clamp01((f.open - 0.3) * 2) * 0.75 * breath * f.fade)
      }
      for (const p of pollen) {
        if (p.age < 0) continue
        const k = p.age / p.max
        const a = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85
        glowAt(goldGlow, p.x, p.y, p.size, a)
      }
      for (const fl of flies) {
        const b = Math.max(0, Math.sin(now * fl.blink + fl.phase))
        const a = 0.22 + 0.78 * b * b
        glowAt(goldGlow, fl.x, fl.y, 20, a * 0.9)
        glowAt(goldGlow, fl.x, fl.y, 6, a)
      }
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
    }

    // ---- loop ----
    function frame(ts) {
      raf = requestAnimationFrame(frame)
      const dt = last ? Math.min(0.05, Math.max(0, (ts - last) / 1000)) : 1 / 60
      last = ts
      now += dt
      if (W < 2) {
        resize()
        return
      }
      update(dt)
      draw()
    }

    function onVisibility() {
      if (document.hidden) {
        cancelAnimationFrame(raf)
        raf = 0
      } else if (!raf) {
        last = 0
        raf = requestAnimationFrame(frame)
      }
    }

    // ---- input ----
    function tryContinue() {
      if (performance.now() - readyAt >= TAP_GUARD) finish()
    }

    function onPointerDown(e) {
      if (done || (e.pointerType === 'mouse' && e.button !== 0)) return
      if (isReady) {
        tryContinue()
        return
      }
      const rect = root.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      if (x > W - CORNER && y < CORNER) return // the music button lives here
      setShowHint(false)
      plant(x, y)
      drag = { id: e.pointerId, x, y }
    }

    function onPointerMove(e) {
      if (!drag || drag.id !== e.pointerId || isReady || done) return
      const rect = root.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      if (Math.hypot(x - drag.x, y - drag.y) < DRAG_STEP) return
      if (x > W - CORNER && y < CORNER) return
      drag.x = x
      drag.y = y
      plant(x, y)
    }

    function onPointerEnd(e) {
      if (drag && drag.id === e.pointerId) drag = null
    }

    function onKeyDown(e) {
      if (e.key !== 'Enter' && e.key !== ' ') return
      if (e.repeat || done || e.altKey || e.ctrlKey || e.metaKey) return
      // Leave real controls (the music button, for one) to handle their own keys.
      const tag = e.target?.tagName
      if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'TEXTAREA') return
      e.preventDefault()
      if (isReady) {
        tryContinue()
        return
      }
      setShowHint(false)
      plantSomewhere()
    }

    resize()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null
    ro?.observe(root)
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVisibility)
    root.addEventListener('pointerdown', onPointerDown)
    root.addEventListener('pointermove', onPointerMove)
    root.addEventListener('pointerup', onPointerEnd)
    root.addEventListener('pointercancel', onPointerEnd)
    window.addEventListener('keydown', onKeyDown)
    if (!document.hidden) raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(autoTimer)
      clearTimeout(leaveTimer)
      ro?.disconnect()
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVisibility)
      root.removeEventListener('pointerdown', onPointerDown)
      root.removeEventListener('pointermove', onPointerMove)
      root.removeEventListener('pointerup', onPointerEnd)
      root.removeEventListener('pointercancel', onPointerEnd)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const hintText = ready ? 'коснись, чтобы продолжить' : 'коснись, и вырастет цветок'
  const hintOn = ready || showHint

  return (
    <section
      ref={rootRef}
      className={`bloom${ready ? ' bloom--ready' : ''}${leaving ? ' bloom--leaving' : ''}`}
      aria-label="Ночной сад. Коснись экрана или нажми Enter, чтобы вырастить цветок."
    >
      <canvas ref={canvasRef} className="bloom__canvas" aria-hidden="true" />
      <p className="bloom__caption" aria-hidden={!ready}>
        {caption}
      </p>
      <p className={`bloom__hint${hintOn ? '' : ' bloom__hint--off'}`} key={ready ? 'go' : 'plant'}>
        <span>{hintText}</span>
      </p>
    </section>
  )
}
