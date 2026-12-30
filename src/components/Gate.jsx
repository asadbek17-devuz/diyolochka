import { useEffect, useRef, useState } from 'react'
import { heartPoint3D } from '../lib/heart3d.js'
import './Gate.css'

const COLORS = ['#ff5c8a', '#ffc2d1', '#fff3ea', '#f2c48d']

const HOLD_MS = 1300
const R = 92
const CIRC = 2 * Math.PI * R

// Opening screen: press and hold the heart until the ring fills, then let go.
// Opening on release matters: iOS only lets audio start on the end of a touch.
export default function Gate({ onOpen }) {
  const [charged, setCharged] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const ringRef = useRef(null)
  const heartRef = useRef(null)
  const canvasRef = useRef(null)
  const state = useRef({ progress: 0, holding: false, raf: 0, last: 0, done: false })

  useEffect(() => {
    const s = state.current
    // the heart: a cloud of points on a puffy 3D heart, turning slowly
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const pts = Array.from({ length: 2400 }, (_, i) => {
      const [x, y, z] = heartPoint3D()
      return { x, y, z, c: i % 5 === 0 ? 2 : i % 7 === 0 ? 3 : i % 2, size: 0.8 + Math.random() * 1.4, tw: Math.random() * 6.28 }
    }).sort((a, b) => a.c - b.c)
    let angle = 0
    let time = 0
    const draw = (dt) => {
      const size = canvas.clientWidth
      if (canvas.width !== Math.round(size * dpr)) canvas.width = canvas.height = Math.round(size * dpr)
      time += dt
      // faces the viewer with a slow sway; charging winds it through two full turns
      angle = Math.sin(time * 0.9) * 0.62 + s.progress * s.progress * Math.PI * 4
      const bt = (time % 1.3) / 1.3
      const thump = Math.exp(-((bt - 0.08) ** 2) / 0.003) + 0.6 * Math.exp(-((bt - 0.3) ** 2) / 0.004)
      const R = size * (0.35 + s.progress * 0.05) * (1 + thump * 0.06)
      const cs = Math.cos(angle), sn = Math.sin(angle)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, size, size)
      ctx.globalCompositeOperation = 'lighter'
      let color = -1
      for (const p of pts) {
        const x = p.x * cs - p.z * sn
        const z = p.x * sn + p.z * cs
        const k = 3 / (3 + z)
        const sz = p.size * k * (size / 190)
        const c = s.done ? 2 : p.c
        if (c !== color) {
          color = c
          ctx.fillStyle = COLORS[c]
        }
        ctx.globalAlpha = (0.72 + 0.28 * Math.sin(time * 2.4 + p.tw)) * (0.8 + s.progress * 0.2) * Math.min(1, 0.45 + k * 0.5)
        ctx.fillRect(size / 2 + x * R * k - sz / 2, size / 2 + p.y * R * k - sz / 2, sz, sz)
      }
      ctx.globalAlpha = 1
    }
    const tick = (now) => {
      const dt = Math.min(50, now - (s.last || now))
      s.last = now
      if (s.holding) s.progress = Math.min(1, s.progress + dt / HOLD_MS)
      else if (!s.done) s.progress = Math.max(0, s.progress - dt / 500)
      if (s.progress >= 1 && !s.done) {
        s.done = true
        setCharged(true)
        navigator.vibrate?.(30)
      }
      if (ringRef.current) ringRef.current.style.strokeDashoffset = String(CIRC * (1 - s.progress))
      if (heartRef.current) heartRef.current.style.setProperty('--charge', s.progress.toFixed(3))
      draw(dt / 1000)
      s.raf = requestAnimationFrame(tick)
    }
    s.raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(s.raf)
  }, [])

  const open = (x, y) => {
    if (leaving) return
    setLeaving(true)
    onOpen(x, y)
  }

  const down = (e) => {
    state.current.holding = true
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const up = (e) => {
    const s = state.current
    s.holding = false
    if (s.done) open(e.clientX, e.clientY)
  }
  const cancel = () => {
    state.current.holding = false
  }
  // Keyboard users open with Enter or Space, no hold needed.
  const key = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const r = e.currentTarget.getBoundingClientRect()
      open(r.left + r.width / 2, r.top + r.height / 2)
    }
  }

  return (
    <section className={`gate${leaving ? ' gate--leaving' : ''}`}>
      <p className="gate__eyebrow">здесь кое-что для тебя</p>
      <button
        ref={heartRef}
        type="button"
        className={`gate__heart${charged ? ' is-charged' : ''}`}
        aria-label="Открыть"
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={cancel}
        onKeyDown={key}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg className="gate__ring" viewBox="0 0 200 200" aria-hidden="true">
          <circle className="gate__ring-track" cx="100" cy="100" r={R} />
          <circle
            ref={ringRef}
            className="gate__ring-fill"
            cx="100"
            cy="100"
            r={R}
            strokeDasharray={CIRC}
            strokeDashoffset={CIRC}
          />
        </svg>
        <canvas ref={canvasRef} className="gate__canvas" aria-hidden="true" />
      </button>
      <p className="gate__hint" aria-live="polite">
        {charged ? 'а теперь отпусти' : 'нажми на сердце и держи'}
      </p>
    </section>
  )
}
