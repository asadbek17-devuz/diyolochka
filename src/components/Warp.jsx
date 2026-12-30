import { useEffect, useRef } from 'react'

const DURATION = 950
const COLORS = ['#fff3ea', '#ffc2d1', '#f2c48d']

// Hyperspace jump between scenes: for a second the stars rush past the camera.
// It plays every time `trigger` changes (not on first mount).
export default function Warp({ trigger }) {
  const canvasRef = useRef(null)
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = window.innerWidth
    const h = window.innerHeight
    canvas.width = w * dpr
    canvas.height = h * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.lineCap = 'round'

    const stars = Array.from({ length: 150 }, () => ({
      x: (Math.random() * 2 - 1) * 1.4,
      y: (Math.random() * 2 - 1) * 1.4,
      z: 0.15 + Math.random() * 0.85,
      c: COLORS[Math.floor(Math.random() * COLORS.length)],
    }))
    const scale = Math.max(w, h) * 0.5
    const start = performance.now()
    let raf = 0
    let last = start

    const frame = (now) => {
      const t = (now - start) / DURATION
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      ctx.clearRect(0, 0, w, h)
      if (t >= 1) return
      const env = Math.sin(Math.PI * t) // speed and brightness rise, then settle
      const speed = 0.15 + env * 1.9
      ctx.globalCompositeOperation = 'lighter'
      for (const s of stars) {
        const z0 = s.z
        s.z -= speed * dt
        if (s.z <= 0.03) {
          s.z += 1
          continue
        }
        const x0 = w / 2 + (s.x / z0) * scale
        const y0 = h / 2 + (s.y / z0) * scale
        const x1 = w / 2 + (s.x / s.z) * scale
        const y1 = h / 2 + (s.y / s.z) * scale
        ctx.globalAlpha = env * Math.min(1, 1.2 - s.z)
        ctx.strokeStyle = s.c
        ctx.lineWidth = Math.min(2.6, 0.6 / s.z)
        ctx.beginPath()
        ctx.moveTo(x0, y0)
        ctx.lineTo(x1, y1)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      ctx.clearRect(0, 0, w, h)
    }
  }, [trigger])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', zIndex: 2, pointerEvents: 'none' }}
    />
  )
}
