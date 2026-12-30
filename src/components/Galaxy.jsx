import { useEffect, useRef, useState } from 'react'
import { heartPoint3D } from '../lib/heart3d.js'
import './Galaxy.css'

const COLORS = ['#fff3ea', '#ffc2d1', '#ff5c8a', '#f2c48d']
const TAU = Math.PI * 2
const FONT = 'italic 600 100px "Cormorant Garamond", Georgia, serif'
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5

function makeParticles(count) {
  const p = []
  for (let i = 0; i < count; i++) {
    // galaxy position: bright core + three spiral arms in the x/z plane
    const core = Math.random() < 0.2
    const r = core ? Math.abs(gauss()) * 0.22 : 0.12 + Math.random() ** 0.7 * 0.88
    const arm = Math.floor(Math.random() * 3)
    const ang = (arm * TAU) / 3 + r * 4.6 + gauss() * (core ? 3 : 0.42 * (1.15 - r))
    const [hx, hy, hz] = heartPoint3D()
    p.push({
      gx: Math.cos(ang) * r,
      gy: gauss() * (core ? 0.1 : 0.035 + (1 - r) * 0.04),
      gz: Math.sin(ang) * r,
      hx, hy, hz,
      x: 0, y: 0, z: 0, // where it is right now
      placed: false,
      c: core && Math.random() < 0.6 ? 3 : Math.floor(Math.random() * 4),
      size: 0.7 + Math.random() * 1.5,
      tw: Math.random() * TAU,
      rate: 1.8 + Math.random() * 3.6, // how eagerly it flies to a new place
      wz: gauss() * 0.07,
    })
  }
  // group by colour so the draw loop sets fillStyle only four times
  return p.sort((a, b) => a.c - b.c)
}

// Turns a word into a cloud of points (units of R, centred on 0,0).
function sampleWord(text, boxW, maxH, R) {
  const c = document.createElement('canvas')
  const g = c.getContext('2d', { willReadFrequently: true })
  g.font = FONT
  const size = Math.min(maxH, (100 * boxW) / g.measureText(text).width)
  c.width = Math.ceil(boxW + 40)
  c.height = Math.ceil(size * 1.7)
  g.font = FONT.replace('100px', `${size}px`)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#fff'
  g.fillText(text, c.width / 2, c.height / 2)
  const data = g.getImageData(0, 0, c.width, c.height).data
  const pts = []
  const step = Math.max(1, Math.round(size / 60))
  for (let y = 0; y < c.height; y += step) {
    for (let x = 0; x < c.width; x += step) {
      if (data[(y * c.width + x) * 4 + 3] > 120) pts.push((x - c.width / 2) / R, (y - c.height / 2) / R)
    }
  }
  return pts
}

// A spiral galaxy you can spin with a finger. Every tap gathers its stars into the next word,
// and after the last word into a beating 3D heart.
export default function Galaxy({ words, caption, onBurst, onDone }) {
  const canvasRef = useRef(null)
  const sceneRef = useRef(null)
  const api = useRef({ advance: () => {}, tap: () => {} })
  const [stage, setStage] = useState('galaxy') // galaxy -> words -> heart -> leaving
  const done = useRef(false)
  const formedAt = useRef(0)
  const onBurstRef = useRef(onBurst)
  useEffect(() => {
    onBurstRef.current = onBurst
  })

  useEffect(() => {
    const canvas = canvasRef.current
    const scene = sceneRef.current
    const ctx = canvas.getContext('2d')
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const HEART = words.length + 1 // shape index: 0 galaxy, 1..n words, n+1 heart
    let w = 0, h = 0, dpr = 1, R = 100
    let raf = 0, last = 0, time = 0, alive = true
    let spin = 0, spinVel = 0.22, pitch = 1.08
    let turn = 0, turnVel = 0 // extra rotation from dragging a word or the heart
    let shape = 0, shapeAt = 0, heartSaid = false
    let coreGlow = 1, heartGlow = 0, appear = 0
    let clouds = [] // one point cloud per word
    let parts = []

    const buildWords = () => {
      const boxW = Math.min(w * 0.88, 860)
      clouds = words.map((t) => sampleWord(t, boxW, Math.min(h * 0.2, 170), R))
    }
    const resize = () => {
      const r = scene.getBoundingClientRect()
      w = r.width; h = r.height
      dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
      R = Math.min(w * 0.46, h * 0.3)
      buildWords()
    }
    resize()
    parts = makeParticles(Math.round(Math.min(5200, Math.max(1900, (w * h) / 130))))
    // the real font may arrive a moment later: sample the words again with it
    document.fonts?.load(FONT, words.join('')).then(() => alive && buildWords()).catch(() => {})

    // soft glow sprite
    const glow = document.createElement('canvas')
    glow.width = glow.height = 256
    {
      const g = glow.getContext('2d')
      const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128)
      grad.addColorStop(0, 'rgba(255, 236, 214, 0.95)')
      grad.addColorStop(0.18, 'rgba(255, 170, 190, 0.5)')
      grad.addColorStop(0.5, 'rgba(255, 92, 138, 0.14)')
      grad.addColorStop(1, 'rgba(255, 92, 138, 0)')
      g.fillStyle = grad
      g.fillRect(0, 0, 256, 256)
    }

    const centre = () => {
      const r = scene.getBoundingClientRect()
      return [r.left + w / 2, r.top + h * 0.44]
    }

    api.current.advance = () => {
      if (shape >= HEART) return
      shape += 1
      shapeAt = time
      spinVel = 2.6 // a whirl on the way
      turnVel += (Math.random() < 0.5 ? -1 : 1) * 2.2
      navigator.vibrate?.(8)
      if (shape < HEART) {
        onBurstRef.current?.(...centre(), 10)
        setStage('words')
      }
    }

    const frame = (now) => {
      const dt = Math.min(0.05, (now - (last || now)) / 1000)
      last = now
      time += dt
      appear = Math.min(1, appear + dt / 1.6)

      spin += spinVel * dt
      spinVel += ((reduced ? 0.05 : 0.22) - spinVel) * Math.min(1, dt * 0.8)
      turn += turnVel * dt
      turnVel += (-turn * 6 - turnVel * 3.2) * dt // springs back to facing the viewer

      // nobody gets stuck: it moves on by itself after a while
      if (shape < HEART && time - shapeAt > (shape === 0 ? 11 : 4.5)) api.current.advance()
      if (shape === HEART && !heartSaid && time - shapeAt > 1.5) {
        heartSaid = true
        onBurstRef.current?.(...centre(), 46)
        navigator.vibrate?.(25)
        setStage('heart')
      }

      const isHeart = shape === HEART
      coreGlow += ((shape === 0 ? 1 : 0) - coreGlow) * Math.min(1, dt * 3)
      heartGlow += ((isHeart ? 1 : 0) - heartGlow) * Math.min(1, dt * 1.5)

      // double-thump heartbeat
      const beatT = (time % 1.2) / 1.2
      const thump = Math.exp(-((beatT - 0.08) ** 2) / 0.003) + 0.6 * Math.exp(-((beatT - 0.3) ** 2) / 0.004)
      const beat = 1 + thump * 0.06 * heartGlow

      const cx = w / 2, cy = h * 0.44
      const cs = Math.cos(spin), sn = Math.sin(spin)
      const cp = Math.cos(pitch), sp = Math.sin(pitch)
      const sway = Math.sin(time * 0.7) * (isHeart ? 0.55 : 0.28) + turn
      const cw = Math.cos(sway), sw = Math.sin(sway)
      const F = 3.2 // camera distance in units of R
      const cloud = shape > 0 && !isHeart ? clouds[shape - 1] : null
      const cloudN = cloud ? cloud.length / 2 : 0

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'lighter'

      if (coreGlow > 0.01) {
        ctx.globalAlpha = appear * coreGlow * 0.9
        const gw = R * 1.5, gh = R * 1.5 * Math.max(0.35, Math.abs(cp))
        ctx.drawImage(glow, cx - gw / 2, cy - gh / 2, gw, gh)
      }
      if (heartGlow > 0.02) {
        ctx.globalAlpha = heartGlow * 0.5 * (0.8 + thump * 0.4)
        const s = R * 2.6 * beat
        ctx.drawImage(glow, cx - s / 2, cy - s / 2, s, s)
      }

      let color = -1
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i]
        // where this particle wants to be in the current shape
        let tx, ty, tz
        if (shape === 0) {
          const x1 = p.gx * cs - p.gz * sn
          const z1 = p.gx * sn + p.gz * cs
          tx = x1
          ty = p.gy * cp - z1 * sp
          tz = p.gy * sp + z1 * cp
        } else if (cloud && cloudN) {
          const j = ((i * 7919) % cloudN) * 2 // a fixed pseudo-random point of the word
          const wx = cloud[j], wy = cloud[j + 1]
          tx = wx * cw - p.wz * sw
          tz = wx * sw + p.wz * cw
          ty = wy
        } else {
          tx = (p.hx * cw - p.hz * sw) * beat
          tz = (p.hx * sw + p.hz * cw) * beat
          ty = p.hy * beat
        }
        if (!p.placed) {
          p.placed = true
          p.x = tx; p.y = ty; p.z = tz
        } else {
          const k = 1 - Math.exp(-p.rate * (shape === 0 ? 4 : 1) * dt)
          p.x += (tx - p.x) * k
          p.y += (ty - p.y) * k
          p.z += (tz - p.z) * k
        }
        const k3 = F / (F + p.z)
        const tw = 0.62 + 0.38 * Math.sin(time * 2.2 + p.tw)
        const s = p.size * k3 * (shape === 0 ? 1 : 1.25)
        if (p.c !== color) {
          color = p.c
          ctx.fillStyle = COLORS[color]
        }
        ctx.globalAlpha = appear * tw * Math.min(1, 0.5 + k3 * 0.4)
        ctx.fillRect(cx + p.x * R * k3 - s / 2, cy + p.y * R * k3 - s / 2, s, s)
      }
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    // drag spins the galaxy (or turns the word / heart), a plain tap moves on
    let drag = null
    const down = (e) => {
      drag = { x: e.clientX, y: e.clientY, moved: 0 }
      scene.setPointerCapture?.(e.pointerId)
    }
    const move = (e) => {
      if (!drag) return
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      drag.x = e.clientX; drag.y = e.clientY
      drag.moved += Math.abs(dx) + Math.abs(dy)
      if (shape === 0) {
        spinVel = Math.max(-6, Math.min(6, spinVel + dx * 0.035))
        pitch = Math.max(0.35, Math.min(1.45, pitch + dy * 0.006))
      } else {
        turnVel = Math.max(-8, Math.min(8, turnVel + dx * 0.05))
      }
    }
    const up = () => {
      const tap = drag && drag.moved < 12
      drag = null
      if (tap) api.current.tap()
    }
    scene.addEventListener('pointerdown', down)
    scene.addEventListener('pointermove', move)
    scene.addEventListener('pointerup', up)
    scene.addEventListener('pointercancel', up)
    window.addEventListener('resize', resize)

    return () => {
      alive = false
      cancelAnimationFrame(raf)
      scene.removeEventListener('pointerdown', down)
      scene.removeEventListener('pointermove', move)
      scene.removeEventListener('pointerup', up)
      scene.removeEventListener('pointercancel', up)
      window.removeEventListener('resize', resize)
    }
  }, [words])

  useEffect(() => {
    if (stage !== 'heart') return
    formedAt.current = performance.now()
    const t = setTimeout(() => api.current.tap(true), 7000) // auto-continue
    return () => clearTimeout(t)
  }, [stage])

  // one handler for taps in every stage (kept fresh through the ref)
  useEffect(() => {
    api.current.tap = (auto) => {
      if (stage === 'galaxy' || stage === 'words') api.current.advance()
      else if (stage === 'heart' && !done.current && (auto || performance.now() - formedAt.current > 900)) {
        done.current = true
        setStage('leaving')
        setTimeout(onDone, 700)
      }
    }
  })

  const key = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      api.current.tap()
    }
  }

  const hint =
    stage === 'galaxy' ? 'покрути пальцем · коснись' : stage === 'words' ? 'коснись ещё' : 'коснись, чтобы продолжить'

  return (
    <section
      ref={sceneRef}
      className={`galaxy galaxy--${stage}`}
      tabIndex={0}
      role="button"
      aria-label={`Галактика. ${words.join(', ')}`}
      onKeyDown={key}
    >
      <canvas ref={canvasRef} className="galaxy__canvas" aria-hidden="true" />
      <p className="galaxy__caption">{caption}</p>
      <p className="galaxy__hint" aria-live="polite">{hint}</p>
    </section>
  )
}
