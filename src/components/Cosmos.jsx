import { useEffect, useImperativeHandle, useRef } from 'react'
import './Cosmos.css'

/*
 * Cosmos: the living night sky behind the whole experience.
 *
 * One <canvas>, one requestAnimationFrame loop, Canvas 2D only.
 * All painting lives in a plain "engine" (createCosmos) so React only has to
 * create it, destroy it, forward the mood and expose burst().
 *
 * Performance rules followed here:
 *  - no shadowBlur: every glow is a pre-rendered sprite drawn with drawImage
 *  - devicePixelRatio capped at 2
 *  - particles capped at MAX_PARTICLES
 *  - the loop stops while the tab is hidden
 */

// ---- Palette (same values as the CSS tokens in index.css) -----------------
const NIGHT = '#12050b'
const ROSE = [255, 92, 138]
const BLUSH = [255, 194, 209]
const GOLD = [242, 196, 141]
const CREAM = [255, 243, 234]
const WINE_GLOW = [112, 26, 58] // --wine lifted a little so it reads as light

// Indexes into the sprite arrays built from COLORS.
const C_CREAM = 0
const C_BLUSH = 1
const C_GOLD = 2
const C_ROSE = 3
const COLORS = [CREAM, BLUSH, GOLD, ROSE]

// ---- Tuning ---------------------------------------------------------------
const MAX_DPR = 2
const MAX_PARTICLES = 400
const TRAIL_RESERVE = 90 // the trail never eats the room bursts need
const MAX_DT = 0.05 // seconds; a long frame never makes things jump
const TAU = Math.PI * 2
const HEART_SPRITE = 160 // px, sprite canvas size
const HEART_DRAW = 2.9 // sprite size / visible heart width
const STAR_DRIFT = [1.1, 2.4, 4.2] // px per second, per depth layer (parallax)

// Each mood is a set of targets; the live values glide toward them.
const MOODS = {
  gate: { star: 0.62, nebula: 0.7, warm: 0.3, twinkle: 0.8, rise: 0 },
  name: { star: 1.0, nebula: 0.9, warm: 0.45, twinkle: 1.1, rise: 0 },
  letter: { star: 0.72, nebula: 0.88, warm: 1.0, twinkle: 0.7, rise: 0 },
  finale: { star: 1.18, nebula: 1.1, warm: 0.75, twinkle: 1.35, rise: 1 },
}
const MOOD_KEYS = ['star', 'nebula', 'warm', 'twinkle', 'rise']

// ---- Small helpers --------------------------------------------------------
const rand = (min, max) => min + Math.random() * (max - min)
const clamp = (v, min, max) => (v < min ? min : v > max ? max : v)
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`
const mixWhite = (c, t) => [
  Math.round(c[0] + (255 - c[0]) * t),
  Math.round(c[1] + (255 - c[1]) * t),
  Math.round(c[2] + (255 - c[2]) * t),
]

function makeCanvas(size) {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  return c
}

/** Soft round glow with a hot centre: used for stars, sparks and trails. */
function makeGlowSprite(color) {
  const size = 64
  const c = makeCanvas(size)
  const g = c.getContext('2d')
  if (!g) return c
  const r = size / 2
  const grad = g.createRadialGradient(r, r, 0, r, r, r)
  grad.addColorStop(0, rgba(mixWhite(color, 0.7), 1))
  grad.addColorStop(0.14, rgba(color, 0.85))
  grad.addColorStop(0.4, rgba(color, 0.22))
  grad.addColorStop(1, rgba(color, 0))
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return c
}

/** Very soft, wide cloud of light: used for the nebula (drawn scaled up). */
function makeNebulaSprite(color) {
  const size = 256
  const c = makeCanvas(size)
  const g = c.getContext('2d')
  if (!g) return c
  const r = size / 2
  const grad = g.createRadialGradient(r, r, 0, r, r, r)
  // Several stops approximate a gaussian falloff, so there is no visible edge.
  grad.addColorStop(0, rgba(color, 1))
  grad.addColorStop(0.2, rgba(color, 0.78))
  grad.addColorStop(0.42, rgba(color, 0.42))
  grad.addColorStop(0.66, rgba(color, 0.14))
  grad.addColorStop(0.85, rgba(color, 0.035))
  grad.addColorStop(1, rgba(color, 0))
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return c
}

/** Heart outline in unit space: about 1.8 wide, from y = -0.66 to y = 0.9. */
function heartPath(g) {
  g.beginPath()
  g.moveTo(0, 0.9)
  g.bezierCurveTo(-1.5, -0.1, -0.85, -1.25, 0, -0.3)
  g.bezierCurveTo(0.85, -1.25, 1.5, -0.1, 0, 0.9)
  g.closePath()
}

/** A heart with its own halo, rendered once per colour. */
function makeHeartSprite(color) {
  const size = HEART_SPRITE
  const c = makeCanvas(size)
  const g = c.getContext('2d')
  if (!g) return c
  const r = size / 2

  const halo = g.createRadialGradient(r, r, 0, r, r, r)
  halo.addColorStop(0, rgba(color, 0.5))
  halo.addColorStop(0.35, rgba(color, 0.2))
  halo.addColorStop(1, rgba(color, 0))
  g.fillStyle = halo
  g.fillRect(0, 0, size, size)

  const k = size / (1.8 * HEART_DRAW) // unit -> px
  g.translate(r, r - 0.12 * k) // 0.12 = vertical centre of the unit heart
  g.scale(k, k)
  const body = g.createLinearGradient(0, -0.7, 0, 0.9)
  body.addColorStop(0, rgba(mixWhite(color, 0.55), 1))
  body.addColorStop(1, rgba(color, 1))
  heartPath(g)
  g.fillStyle = body
  g.fill()
  return c
}

// ---- The engine -----------------------------------------------------------
function createCosmos(canvas) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const glow = COLORS.map(makeGlowSprite)
  const hearts = COLORS.map(makeHeartSprite)
  const nebWine = makeNebulaSprite(WINE_GLOW)
  const nebRose = makeNebulaSprite(ROSE)
  const nebGold = makeNebulaSprite(GOLD)
  const glintFill = COLORS.map((c) => rgba(c, 1))

  let w = 0 // CSS pixels
  let h = 0
  let dpr = 1
  let raf = 0
  let last = 0
  let time = 0 // seconds of animated time (frozen parts ignore it)
  let destroyed = false

  const motionQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
  let reduced = motionQuery ? motionQuery.matches : false

  // Live mood values and where they are heading.
  const cur = { ...MOODS.gate }
  let target = MOODS.gate
  let moodSet = false

  const stars = []
  const risers = [] // the slow hearts of the finale
  const particles = [] // burst hearts, sparks, flashes, trail sparkles
  let shooter = null
  let shooterIn = rand(2.5, 5)

  // -- Stars ----------------------------------------------------------------
  function makeStar() {
    const roll = Math.random()
    const layer = roll < 0.5 ? 0 : roll < 0.82 ? 1 : 2
    const tint = Math.random()
    return {
      x: Math.random(), // normalised, so a resize keeps the sky intact
      y: Math.random(),
      layer,
      r: layer === 0 ? rand(0.5, 0.85) : layer === 1 ? rand(0.8, 1.25) : rand(1.2, 1.9),
      color: tint < 0.68 ? C_CREAM : tint < 0.85 ? C_BLUSH : C_GOLD,
      base: layer === 0 ? rand(0.3, 0.6) : layer === 1 ? rand(0.5, 0.8) : rand(0.75, 1),
      phase: rand(0, TAU),
      speed: rand(0.6, 2.2),
      glint: layer === 2 && Math.random() < 0.3,
    }
  }

  function syncStars() {
    const count = clamp(Math.round((w * h) / 2400), 120, 180)
    while (stars.length < count) stars.push(makeStar())
    if (stars.length > count) stars.length = count
  }

  // -- Rising hearts (finale) -----------------------------------------------
  function placeRiser(o, firstTime) {
    o.x = rand(0.04, 0.96) * w
    // First time: spread over the screen and below it, so the sky fills
    // gradually. Afterwards: always re-enter from under the bottom edge.
    o.y = firstTime ? rand(0.3, 1.3) * h : h + rand(24, 110)
    o.size = rand(9, 17)
    o.speed = rand(26, 50)
    o.sway = rand(8, 22)
    o.swaySpeed = rand(0.5, 1.1)
    o.phase = rand(0, TAU)
    o.alpha = rand(0.32, 0.6)
    o.tilt = rand(-0.25, 0.25)
    const tint = Math.random()
    o.color = tint < 0.5 ? C_ROSE : tint < 0.82 ? C_BLUSH : C_GOLD
    return o
  }

  function syncRisers(reseed) {
    const count = clamp(Math.round(w / 32), 10, 14)
    while (risers.length < count) risers.push(placeRiser({}, true))
    if (risers.length > count) risers.length = count
    if (reseed) for (const o of risers) placeRiser(o, true)
  }

  // -- Particles ------------------------------------------------------------
  // kind: 0 heart, 1 spark, 2 flash, 3 trail sparkle
  function addParticle(p, important) {
    if (particles.length >= MAX_PARTICLES) {
      if (!important) return
      particles.shift() // make room by dropping the oldest one
    }
    particles.push(p)
  }

  function burst(x, y, count = 24) {
    if (destroyed || !w) return
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    const n = clamp(Math.round(Number(count) || 24), 1, 80)

    // Reduced motion: fewer pieces, slower, shorter.
    const heartCount = reduced ? Math.min(6, n) : Math.max(4, Math.round(n * 0.6))
    const sparkCount = reduced ? 0 : n
    const power = reduced ? 0.45 : 1
    const lifeScale = reduced ? 0.5 : 1

    addParticle(
      { kind: 2, x, y, vx: 0, vy: 0, g: 0, drag: 0, rot: 0, vr: 0, size: reduced ? 60 : 90, life: 0.38, max: 0.38, color: C_BLUSH },
      true,
    )

    for (let i = 0; i < heartCount; i++) {
      // Evenly spread angles with jitter look fuller than pure random.
      const a = (i / heartCount) * TAU + rand(-0.35, 0.35)
      const v = rand(130, 430) * power
      const life = rand(1.2, 1.8) * lifeScale
      const tint = Math.random()
      addParticle(
        {
          kind: 0,
          x,
          y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v - 90 * power, // a little lift before gravity wins
          g: 520 * power,
          drag: 1.7,
          rot: rand(-0.6, 0.6),
          vr: rand(-2.4, 2.4) * power,
          size: rand(11, 22),
          life,
          max: life,
          color: tint < 0.5 ? C_ROSE : tint < 0.8 ? C_BLUSH : C_GOLD,
        },
        true,
      )
    }

    for (let i = 0; i < sparkCount; i++) {
      const a = rand(0, TAU)
      const v = rand(160, 580)
      const life = rand(0.6, 1.25)
      const tint = Math.random()
      addParticle(
        {
          kind: 1,
          x,
          y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v - 60,
          g: 380,
          drag: 2.2,
          rot: 0,
          vr: 0,
          size: rand(1.6, 3.4),
          life,
          max: life,
          color: tint < 0.45 ? C_GOLD : tint < 0.8 ? C_ROSE : C_CREAM,
        },
        true,
      )
    }
  }

  // -- Touch trail ----------------------------------------------------------
  let trailX = 0
  let trailY = 0
  let trailAt = 0
  let trailFlip = 0

  function addTrailSpark(x, y) {
    if (particles.length >= MAX_PARTICLES - TRAIL_RESERVE) return
    const life = rand(0.45, 0.9)
    trailFlip ^= 1
    particles.push({
      kind: 3,
      x: x + rand(-5, 5),
      y: y + rand(-5, 5),
      vx: rand(-16, 16),
      vy: rand(-34, 6),
      g: 46,
      drag: 1.2,
      rot: rand(0, TAU), // used as a twinkle phase
      vr: rand(9, 16),
      size: rand(1.3, 2.7),
      life,
      max: life,
      color: trailFlip ? C_ROSE : Math.random() < 0.7 ? C_GOLD : C_BLUSH,
    })
  }

  function trailTo(x, y, isDown) {
    if (reduced || destroyed || document.hidden) return
    if (isDown) {
      trailX = x
      trailY = y
      for (let i = 0; i < 4; i++) addTrailSpark(x, y)
      return
    }
    const dx = x - trailX
    const dy = y - trailY
    const dist = Math.hypot(dx, dy)
    if (dist < 12) return // also swallows duplicate pointer + touch events
    const now = performance.now()
    if (now - trailAt < 12) return
    trailAt = now
    if (dist < 140) {
      // Fill the gap of a fast swipe so the trail has no holes.
      const steps = Math.min(4, Math.ceil(dist / 22))
      for (let i = 1; i <= steps; i++) {
        addTrailSpark(trailX + (dx * i) / steps, trailY + (dy * i) / steps)
      }
    } else {
      addTrailSpark(x, y) // a jump (finger came down elsewhere), no line
    }
    trailX = x
    trailY = y
  }

  function onPointerDown(e) {
    if (e.isPrimary === false) return
    trailTo(e.clientX, e.clientY, true)
  }
  function onPointerMove(e) {
    if (e.isPrimary === false) return
    trailTo(e.clientX, e.clientY, false)
  }
  // Browsers may cancel pointer events when a touch turns into a pan gesture;
  // touchmove keeps coming, so the trail does not break under the finger.
  function onTouchMove(e) {
    const t = e.touches && e.touches[0]
    if (t) trailTo(t.clientX, t.clientY, false)
  }

  // -- Shooting star --------------------------------------------------------
  function spawnShooter() {
    const dir = Math.random() < 0.5 ? 1 : -1
    const angle = rand(0.3, 0.62) // radians below the horizon
    const speed = Math.max(w, h) * rand(0.75, 1.05)
    const life = rand(0.75, 1.1)
    shooter = {
      x: dir > 0 ? rand(-0.05, 0.55) * w : rand(0.45, 1.05) * w,
      y: rand(-0.04, 0.3) * h,
      vx: Math.cos(angle) * speed * dir,
      vy: Math.sin(angle) * speed,
      speed,
      tail: rand(120, 200),
      life,
      max: life,
    }
  }

  // -- Update ---------------------------------------------------------------
  function update(dt) {
    // Mood cross-fade: exponential glide, frame-rate independent.
    const k = 1 - Math.exp(-dt * 1.8)
    for (const key of MOOD_KEYS) cur[key] += (target[key] - cur[key]) * k

    if (!reduced) {
      time += dt

      for (const s of stars) {
        s.x += (STAR_DRIFT[s.layer] * dt) / w
        if (s.x > 1.02) s.x -= 1.04
      }

      // Shooting star: one at a time, every 4 to 9 seconds.
      if (shooter) {
        shooter.life -= dt
        shooter.x += shooter.vx * dt
        shooter.y += shooter.vy * dt
        if (shooter.life <= 0) shooter = null
      } else {
        shooterIn -= dt
        if (shooterIn <= 0) {
          spawnShooter()
          shooterIn = rand(4, 9)
        }
      }

      // Rising hearts only move while they are (even faintly) visible.
      if (cur.rise > 0.01) {
        for (const o of risers) {
          o.y -= o.speed * dt
          if (o.y < -40) placeRiser(o, false)
        }
      }
    }

    // Particles (bursts still play, shortened, under reduced motion).
    let keep = 0
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i]
      p.life -= dt
      if (p.life <= 0) continue
      const damp = Math.max(0, 1 - p.drag * dt)
      p.vx *= damp
      p.vy = p.vy * damp + p.g * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.rot += p.vr * dt
      particles[keep++] = p
    }
    particles.length = keep
  }

  // -- Render ---------------------------------------------------------------
  function drawNebula() {
    const big = Math.max(w, h)
    const t = time

    // Wine: the body of the sky, low and wide.
    let r = big * 0.85
    let x = w * (0.3 + 0.1 * Math.sin(t * 0.021))
    let y = h * (0.72 + 0.06 * Math.cos(t * 0.017))
    ctx.globalAlpha = clamp(0.62 * cur.nebula, 0, 1)
    ctx.drawImage(nebWine, x - r, y - r, r * 2, r * 2)

    // Rose: a breath of colour drifting across the upper half.
    r = big * 0.62
    x = w * (0.78 + 0.12 * Math.sin(t * 0.027 + 1.3))
    y = h * (0.26 + 0.08 * Math.cos(t * 0.019 + 0.6))
    ctx.globalAlpha = clamp(0.1 * cur.nebula, 0, 1)
    ctx.drawImage(nebRose, x - r, y - r, r * 2, r * 2)

    // Gold: warmth. This is the one that the 'letter' mood turns up.
    r = big * 0.55
    x = w * (0.42 + 0.14 * Math.cos(t * 0.023 + 2.1))
    y = h * (0.5 + 0.1 * Math.sin(t * 0.015 + 4))
    ctx.globalAlpha = clamp(0.075 * cur.warm * (0.6 + 0.4 * cur.nebula), 0, 1)
    ctx.drawImage(nebGold, x - r, y - r, r * 2, r * 2)
  }

  function drawStars(clock) {
    // Reduced motion keeps only a slow, shallow twinkle.
    const depth = reduced ? 0.22 : 0.45
    const rate = reduced ? 0.45 : cur.twinkle
    for (const s of stars) {
      const tw = 1 - depth + depth * Math.sin(clock * s.speed * rate + s.phase)
      const a = s.base * tw * cur.star
      if (a < 0.02) continue
      const x = s.x * w
      const y = s.y * h
      const d = s.r * 6 // sprite is mostly halo; the hot core is about r wide
      ctx.globalAlpha = a > 1 ? 1 : a
      ctx.drawImage(glow[s.color], x - d / 2, y - d / 2, d, d)

      if (s.glint) {
        // Four-point glint: a thin concave star that breathes with the twinkle.
        const len = s.r * (5 + 4 * tw) * (0.7 + 0.3 * cur.star)
        const thin = len * 0.07
        ctx.globalAlpha = clamp(a * 0.7, 0, 1)
        ctx.fillStyle = glintFill[s.color]
        ctx.beginPath()
        ctx.moveTo(x, y - len)
        ctx.quadraticCurveTo(x + thin, y - thin, x + len, y)
        ctx.quadraticCurveTo(x + thin, y + thin, x, y + len)
        ctx.quadraticCurveTo(x - thin, y + thin, x - len, y)
        ctx.quadraticCurveTo(x - thin, y - thin, x, y - len)
        ctx.fill()
      }
    }
  }

  function drawShooter() {
    const s = shooter
    const p = 1 - s.life / s.max // 0 -> 1
    const a = Math.sin(Math.PI * p) * clamp(0.45 + 0.5 * cur.star, 0, 1)
    if (a <= 0.01) return
    const tail = s.tail * Math.min(1, p * 4) // the tail grows out of the head
    const tx = s.x - (s.vx / s.speed) * tail
    const ty = s.y - (s.vy / s.speed) * tail
    const grad = ctx.createLinearGradient(s.x, s.y, tx, ty)
    grad.addColorStop(0, rgba(CREAM, 0.95))
    grad.addColorStop(0.25, rgba(BLUSH, 0.45))
    grad.addColorStop(1, rgba(ROSE, 0))
    ctx.globalAlpha = a
    ctx.strokeStyle = grad
    ctx.lineWidth = 1.6
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(s.x, s.y)
    ctx.lineTo(tx, ty)
    ctx.stroke()
    ctx.drawImage(glow[C_CREAM], s.x - 9, s.y - 9, 18, 18)
  }

  function drawRisers() {
    for (const o of risers) {
      // Fade in just above the bottom edge and out before the top.
      const fadeIn = clamp((h + 10 - o.y) / 90, 0, 1)
      const fadeOut = clamp(o.y / (h * 0.22), 0, 1)
      const a = o.alpha * cur.rise * fadeIn * fadeOut
      if (a < 0.01) continue
      const swing = Math.sin(time * o.swaySpeed + o.phase)
      const x = o.x + swing * o.sway
      const d = o.size * HEART_DRAW
      const rot = o.tilt + swing * 0.14
      const cos = Math.cos(rot) * dpr
      const sin = Math.sin(rot) * dpr
      ctx.setTransform(cos, sin, -sin, cos, x * dpr, o.y * dpr)
      ctx.globalAlpha = a
      ctx.drawImage(hearts[o.color], -d / 2, -d / 2, d, d)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  function drawParticles() {
    let transformed = false
    for (const p of particles) {
      const f = p.life / p.max // 1 -> 0
      if (p.kind === 0) {
        // Heart: pops in, then fades over the last part of its life.
        const age = p.max - p.life
        const pop = age < 0.14 ? 0.35 + 0.65 * (age / 0.14) : 1
        const d = p.size * HEART_DRAW * pop * (0.8 + 0.2 * f)
        const cos = Math.cos(p.rot) * dpr
        const sin = Math.sin(p.rot) * dpr
        ctx.setTransform(cos, sin, -sin, cos, p.x * dpr, p.y * dpr)
        transformed = true
        ctx.globalAlpha = clamp(f * 2.4, 0, 1)
        ctx.drawImage(hearts[p.color], -d / 2, -d / 2, d, d)
        continue
      }
      if (transformed) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        transformed = false
      }
      if (p.kind === 1) {
        const d = p.size * 6 * (0.5 + 0.5 * f)
        ctx.globalAlpha = clamp(f * 1.6, 0, 1)
        ctx.drawImage(glow[p.color], p.x - d / 2, p.y - d / 2, d, d)
      } else if (p.kind === 2) {
        // Flash: a quick bloom of light at the centre of a burst.
        const d = p.size * (0.5 + 1.5 * (1 - f))
        ctx.globalAlpha = f * f * 0.55
        ctx.drawImage(glow[p.color], p.x - d / 2, p.y - d / 2, d, d)
      } else {
        // Trail sparkle: shrinks and flickers out.
        const flicker = 0.7 + 0.3 * Math.sin(p.rot)
        const d = p.size * 7 * (0.35 + 0.65 * f) * flicker
        ctx.globalAlpha = clamp(f * 1.3, 0, 1) * flicker
        ctx.drawImage(glow[p.color], p.x - d / 2, p.y - d / 2, d, d)
      }
    }
    if (transformed) ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  function render(now) {
    if (!w || !h) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    ctx.fillStyle = NIGHT
    ctx.fillRect(0, 0, w, h)

    // Everything after the background is light, so it is added, not painted.
    ctx.globalCompositeOperation = 'lighter'
    drawNebula()
    // Twinkle runs on the wall clock so it also lives under reduced motion.
    drawStars(now / 1000)
    if (shooter && !reduced) drawShooter()
    if (cur.rise > 0.01 && !reduced) drawRisers()
    if (particles.length) drawParticles()

    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }

  // -- Loop -----------------------------------------------------------------
  function frame(now) {
    raf = requestAnimationFrame(frame)
    const dt = last ? clamp((now - last) / 1000, 0, MAX_DT) : 0
    last = now
    update(dt)
    render(now)
  }

  function start() {
    if (destroyed || raf || document.hidden) return
    last = 0 // first frame after a pause gets dt = 0, so nothing jumps
    raf = requestAnimationFrame(frame)
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  // -- Sizing ---------------------------------------------------------------
  function resize() {
    if (destroyed) return
    const nw = Math.round(canvas.clientWidth || window.innerWidth || 0)
    const nh = Math.round(canvas.clientHeight || window.innerHeight || 0)
    const nd = clamp(window.devicePixelRatio || 1, 1, MAX_DPR)
    if (!nw || !nh) return
    if (nw === w && nh === h && nd === dpr) return

    // Rising hearts live in pixels: keep them in place proportionally.
    const firstSize = !w || !h
    if (!firstSize) {
      for (const o of risers) {
        o.x *= nw / w
        o.y *= nh / h
      }
    }
    w = nw
    h = nh
    dpr = nd
    canvas.width = Math.round(w * dpr) // this clears the canvas...
    canvas.height = Math.round(h * dpr)
    syncStars()
    syncRisers(firstSize)
    render(performance.now()) // ...so repaint right away: no blank frame
  }

  // -- Environment listeners ------------------------------------------------
  function onVisibility() {
    if (document.hidden) stop()
    else start()
  }

  function onMotionChange(e) {
    reduced = e.matches
    if (reduced) {
      shooter = null
      // Trail sparkles die at once; burst pieces are allowed to finish.
      let keep = 0
      for (const p of particles) if (p.kind !== 3) particles[keep++] = p
      particles.length = keep
    }
  }

  const passive = { passive: true }
  window.addEventListener('resize', resize, passive)
  window.addEventListener('orientationchange', resize, passive)
  window.addEventListener('pointerdown', onPointerDown, passive)
  window.addEventListener('pointermove', onPointerMove, passive)
  window.addEventListener('touchmove', onTouchMove, passive)
  document.addEventListener('visibilitychange', onVisibility)
  if (motionQuery) {
    if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotionChange)
    else if (motionQuery.addListener) motionQuery.addListener(onMotionChange) // old Safari
  }
  // Catches size changes that fire no window resize (mobile browser chrome).
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null
  if (observer) observer.observe(canvas)

  resize()
  start()

  return {
    burst,

    /** Glide to a new mood. The very first call sets it without a fade. */
    setMood(name) {
      const next = MOODS[name] || MOODS.gate
      // Entering the finale: let the hearts come up from below again.
      if (next.rise > 0 && target.rise === 0 && cur.rise < 0.05) syncRisers(true)
      target = next
      if (!moodSet) {
        moodSet = true
        for (const key of MOOD_KEYS) cur[key] = next[key]
      }
    },

    destroy() {
      destroyed = true
      stop()
      window.removeEventListener('resize', resize, passive)
      window.removeEventListener('orientationchange', resize, passive)
      window.removeEventListener('pointerdown', onPointerDown, passive)
      window.removeEventListener('pointermove', onPointerMove, passive)
      window.removeEventListener('touchmove', onTouchMove, passive)
      document.removeEventListener('visibilitychange', onVisibility)
      if (motionQuery) {
        if (motionQuery.removeEventListener) motionQuery.removeEventListener('change', onMotionChange)
        else if (motionQuery.removeListener) motionQuery.removeListener(onMotionChange)
      }
      if (observer) observer.disconnect()
      particles.length = 0
      stars.length = 0
      risers.length = 0
      shooter = null
    },
  }
}

// ---- The component --------------------------------------------------------
/**
 * <Cosmos ref={ref} mood="gate" />
 *   mood: 'gate' | 'name' | 'letter' | 'finale'
 *   ref.current.burst(clientX, clientY, count = 24)
 */
export default function Cosmos({ ref, mood = 'gate' }) {
  const canvasRef = useRef(null)
  const engineRef = useRef(null)

  // Create the engine once per mount. Under StrictMode this runs twice; the
  // cleanup fully tears the first engine down, so the second starts clean.
  useEffect(() => {
    const engine = canvasRef.current ? createCosmos(canvasRef.current) : null
    engineRef.current = engine
    return () => {
      if (engine) engine.destroy()
      if (engineRef.current === engine) engineRef.current = null
    }
  }, [])

  // Declared after the effect above, so the engine already exists here.
  useEffect(() => {
    if (engineRef.current) engineRef.current.setMood(mood)
  }, [mood])

  // burst() is safe to call at any time, even before mount or after unmount.
  useImperativeHandle(
    ref,
    () => ({
      burst(x, y, count = 24) {
        if (engineRef.current) engineRef.current.burst(x, y, count)
      },
    }),
    [],
  )

  return <canvas ref={canvasRef} className="cosmos" aria-hidden="true" />
}
