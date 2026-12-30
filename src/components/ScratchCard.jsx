import { useCallback, useEffect, useRef, useState } from 'react'
import './ScratchCard.css'

const BRUSH = 26 // brush radius, css px (soft edge included)
const BURST_EVERY = 180 // ms, throttle for sparks under the finger
const MEASURE_EVERY = 250 // ms, throttle for the progress check
const REVEAL_AT = 0.55 // share of the cover that has to be scratched away
const TAP_GUARD = 700 // ms after the reveal during which taps are ignored
const AUTO_CONTINUE = 6000 // ms, continue by itself if nobody taps
const LEAVE_MS = 500 // scene fade-out, keep in sync with the CSS
const PROBE_W = 24 // coarse grid used to measure progress
const PROBE_H = 30

// Small seeded PRNG, so the foil looks identical after every repaint.
function mulberry32(seed) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// A four-point glint, drawn as a thin concave star.
function glint(ctx, x, y, r) {
  const k = r * 0.16
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.quadraticCurveTo(x + k, y - k, x + r, y)
  ctx.quadraticCurveTo(x + k, y + k, x, y + r)
  ctx.quadraticCurveTo(x - k, y + k, x - r, y)
  ctx.quadraticCurveTo(x - k, y - k, x, y - r)
  ctx.fill()
}

// Paints the "stardust foil" cover. w/h are css px; the context is already scaled by dpr.
function paintFoil(ctx, w, h) {
  const rnd = mulberry32(20241)
  ctx.globalCompositeOperation = 'source-over'
  ctx.shadowBlur = 0
  ctx.clearRect(0, 0, w, h)

  // Base: diagonal gold -> rose -> blush -> gold.
  const base = ctx.createLinearGradient(0, 0, w, h)
  base.addColorStop(0, '#f6d2a2')
  base.addColorStop(0.3, '#f2c48d')
  base.addColorStop(0.56, '#f7869f')
  base.addColorStop(0.8, '#ffc2d1')
  base.addColorStop(1, '#eab57c')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)

  // Two soft light bands across the other diagonal: the metallic sheen.
  const sheen = ctx.createLinearGradient(w, 0, 0, h)
  sheen.addColorStop(0, 'rgba(255,255,255,0)')
  sheen.addColorStop(0.28, 'rgba(255,255,255,0.3)')
  sheen.addColorStop(0.4, 'rgba(255,255,255,0)')
  sheen.addColorStop(0.66, 'rgba(255,255,255,0.18)')
  sheen.addColorStop(0.8, 'rgba(255,255,255,0)')
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, w, h)

  // Grain: thousands of tiny light and dark specks.
  const specks = Math.round((w * h) / 42)
  for (let i = 0; i < specks; i++) {
    const x = rnd() * w
    const y = rnd() * h
    const light = rnd() > 0.38
    const a = light ? 0.08 + rnd() * 0.34 : 0.05 + rnd() * 0.13
    ctx.fillStyle = light ? `rgba(255,250,240,${a})` : `rgba(58,13,31,${a})`
    const s = 0.5 + rnd() * 1.1
    ctx.fillRect(x, y, s, s)
  }

  // Short brushed strokes along the gradient direction.
  ctx.lineCap = 'round'
  ctx.lineWidth = 0.7
  const strokes = Math.round((w * h) / 520)
  for (let i = 0; i < strokes; i++) {
    const x = rnd() * w
    const y = rnd() * h
    const len = 3 + rnd() * 9
    const ang = Math.PI / 4 + (rnd() - 0.5) * 0.5
    ctx.strokeStyle =
      rnd() > 0.3 ? `rgba(255,255,255,${0.1 + rnd() * 0.25})` : `rgba(122,36,64,${0.06 + rnd() * 0.1})`
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
    ctx.stroke()
  }

  // A handful of bright glints.
  for (let i = 0; i < 16; i++) {
    const x = 14 + rnd() * (w - 28)
    const y = 14 + rnd() * (h - 28)
    ctx.fillStyle = `rgba(255,255,255,${0.55 + rnd() * 0.4})`
    glint(ctx, x, y, 2.5 + rnd() * 5.5)
  }

  // Slight darkening towards the edges gives the foil some depth.
  const edge = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75)
  edge.addColorStop(0, 'rgba(58,13,31,0)')
  edge.addColorStop(1, 'rgba(58,13,31,0.22)')
  ctx.fillStyle = edge
  ctx.fillRect(0, 0, w, h)
}

// Scratch-to-reveal card: rub away the stardust foil to read the secret, then tap to continue.
export default function ScratchCard({ title, secret, onBurst, onDone }) {
  const [revealed, setRevealed] = useState(false)
  const [leaving, setLeaving] = useState(false)

  const cardRef = useRef(null)
  const canvasRef = useRef(null)
  const ctxRef = useRef(null)
  const probeRef = useRef(null) // tiny offscreen canvas for measuring progress
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 })

  const drawingRef = useRef(false)
  const lastRef = useRef({ x: 0, y: 0 })
  const lastBurstRef = useRef(0)
  const lastMeasureRef = useRef(0)

  const revealedRef = useRef(false)
  const revealedAtRef = useRef(0)
  const armedRef = useRef(false) // a fresh tap began after the reveal
  const doneRef = useRef(false)
  const leaveTimerRef = useRef(0)

  // Always call the latest callbacks without re-binding anything.
  const onBurstRef = useRef(onBurst)
  const onDoneRef = useRef(onDone)
  useEffect(() => {
    onBurstRef.current = onBurst
    onDoneRef.current = onDone
  })

  // Size the canvas to the card and (re)paint the foil. Skipped once revealed.
  useEffect(() => {
    const card = cardRef.current
    const canvas = canvasRef.current
    if (!card || !canvas) return undefined

    const fit = () => {
      if (revealedRef.current) return
      const w = card.clientWidth
      const h = card.clientHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const prev = sizeRef.current
      if (!w || !h) return
      if (w === prev.w && h === prev.h && dpr === prev.dpr) return
      sizeRef.current = { w, h, dpr }
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctxRef.current = ctx
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      paintFoil(ctx, w, h)
      drawingRef.current = false
    }

    fit()
    let ro = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(fit)
      ro.observe(card)
    }
    window.addEventListener('resize', fit)
    window.addEventListener('orientationchange', fit)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', fit)
      window.removeEventListener('orientationchange', fit)
      // Force a repaint on the next mount (StrictMode remount keeps the refs).
      sizeRef.current = { w: 0, h: 0, dpr: 1 }
    }
  }, [])

  // Leave the scene: fade out, then report exactly once.
  const finish = useCallback(() => {
    if (doneRef.current) return
    doneRef.current = true
    setLeaving(true)
    leaveTimerRef.current = window.setTimeout(() => onDoneRef.current?.(), LEAVE_MS)
  }, [])

  // If the component is torn down mid-fade, never fire onDone afterwards.
  useEffect(() => () => window.clearTimeout(leaveTimerRef.current), [])

  // Once revealed, continue by itself after a while.
  useEffect(() => {
    if (!revealed) return undefined
    const t = window.setTimeout(finish, AUTO_CONTINUE)
    return () => window.clearTimeout(t)
  }, [revealed, finish])

  const reveal = useCallback(() => {
    if (revealedRef.current) return
    revealedRef.current = true
    revealedAtRef.current = performance.now()
    drawingRef.current = false
    setRevealed(true)
    try {
      navigator.vibrate?.(20)
    } catch {
      // vibration is a nicety, ignore any refusal
    }
    const r = cardRef.current?.getBoundingClientRect()
    if (r) onBurstRef.current?.(r.left + r.width / 2, r.top + r.height / 2)
  }, [])

  // Share of the cover already scratched away, sampled on a coarse grid.
  const cleared = () => {
    const canvas = canvasRef.current
    if (!canvas || !canvas.width || !canvas.height) return 0
    try {
      if (!probeRef.current) {
        const p = document.createElement('canvas')
        p.width = PROBE_W
        p.height = PROBE_H
        probeRef.current = p.getContext('2d', { willReadFrequently: true })
      }
      const pctx = probeRef.current
      if (!pctx) return 0
      pctx.clearRect(0, 0, PROBE_W, PROBE_H)
      pctx.drawImage(canvas, 0, 0, PROBE_W, PROBE_H)
      const data = pctx.getImageData(0, 0, PROBE_W, PROBE_H).data
      let empty = 0
      for (let i = 3; i < data.length; i += 4) if (data[i] < 110) empty++
      return empty / (PROBE_W * PROBE_H)
    } catch {
      return 0
    }
  }

  const checkProgress = (now, force) => {
    if (revealedRef.current) return
    if (!force && now - lastMeasureRef.current < MEASURE_EVERY) return
    lastMeasureRef.current = now
    if (cleared() >= REVEAL_AT) reveal()
  }

  // Erase a soft round-capped segment from (x0,y0) to (x1,y1), css px in canvas space.
  const erase = (x0, y0, x1, y1) => {
    const ctx = ctxRef.current
    if (!ctx) return
    const { dpr } = sizeRef.current
    const soft = 7 // css px of feathered edge
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.shadowColor = '#000'
    ctx.shadowBlur = soft * dpr // shadow blur is not affected by the transform
    ctx.fillStyle = '#000'
    ctx.strokeStyle = '#000'
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = (BRUSH - soft / 2) * 2
    if (x0 === x1 && y0 === y1) {
      ctx.beginPath()
      ctx.arc(x0, y0, BRUSH - soft / 2, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, y1)
      ctx.stroke()
    }
    ctx.restore()
  }

  const point = (e) => {
    const r = canvasRef.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const burst = (e, now) => {
    if (now - lastBurstRef.current < BURST_EVERY) return
    lastBurstRef.current = now
    onBurstRef.current?.(e.clientX, e.clientY)
  }

  const onPointerDown = (e) => {
    if (revealedRef.current) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // capture is optional
    }
    const p = point(e)
    drawingRef.current = true
    lastRef.current = p
    erase(p.x, p.y, p.x, p.y)
    burst(e, performance.now())
  }

  const onPointerMove = (e) => {
    if (!drawingRef.current || revealedRef.current) return
    const p = point(e)
    const last = lastRef.current
    erase(last.x, last.y, p.x, p.y)
    lastRef.current = p
    const now = performance.now()
    burst(e, now)
    checkProgress(now, false)
  }

  const onPointerEnd = () => {
    if (!drawingRef.current) return
    drawingRef.current = false
    checkProgress(performance.now(), true)
  }

  // Keyboard on the cover: Enter/Space reveals everything.
  const onCoverKey = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    if (!revealedRef.current) {
      e.stopPropagation()
      reveal()
    }
  }

  // After the reveal a tap (or Enter/Space) anywhere continues. The short guard
  // keeps the very gesture that finished the scratching from skipping the secret.
  const canContinue = () =>
    revealedRef.current && performance.now() - revealedAtRef.current > TAP_GUARD

  // A tap only counts if it also STARTED after the reveal: lifting the finger
  // that was still scratching must not skip the secret.
  const onScenePointerDown = () => {
    if (canContinue()) armedRef.current = true
  }

  const onSceneClick = () => {
    if (armedRef.current) finish()
  }

  const onSceneKey = (e) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat) return
    if (canContinue()) {
      e.preventDefault()
      finish()
    }
  }

  const cls =
    'scratch' + (revealed ? ' scratch--revealed' : '') + (leaving ? ' scratch--leaving' : '')

  return (
    <section
      className={cls}
      onPointerDown={onScenePointerDown}
      onClick={onSceneClick}
      onKeyDown={onSceneKey}
    >
      <h2 className="scratch__title">{title}</h2>

      {/* the wrap carries the glow and the pop, the card itself stays un-transformed */}
      <div className="scratch__wrap">
      <div className="scratch__card" ref={cardRef}>
        <div className="scratch__inner" aria-hidden={!revealed} aria-live="polite">
          <svg className="scratch__heart" viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">
            <path
              d="M16 27.2S4.5 20.3 4.5 12.2C4.5 8.4 7.4 5.6 10.9 5.6c2.1 0 4 1 5.1 2.7 1.1-1.7 3-2.7 5.1-2.7 3.5 0 6.4 2.8 6.4 6.6 0 8.1-11.5 15-11.5 15z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          <p className="scratch__secret">{secret}</p>
        </div>

        <canvas
          ref={canvasRef}
          className="scratch__cover"
          role="button"
          tabIndex={0}
          aria-label="Сотри покрытие, чтобы прочитать послание. Или нажми Enter."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onLostPointerCapture={onPointerEnd}
          onKeyDown={onCoverKey}
        />
      </div>
      </div>

      <p className="scratch__hint" key={revealed ? 'go' : 'rub'}>
        {revealed ? 'коснись, чтобы продолжить' : 'проведи пальцем по карточке'}
      </p>
    </section>
  )
}
