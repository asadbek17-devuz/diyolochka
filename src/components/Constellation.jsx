import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import './Constellation.css'

const STAR_COUNT = 12
const IDLE_MS = 6000 // nothing happened: the next star connects itself
const AUTO_CHAIN_MS = 1600 // ...and keeps going at this pace until the viewer joins in
const CLOSE_MS = 700 // last star -> closing line has finished drawing
const HOLD_MS = 3200 // how long the finished heart stays on screen
const FADE_MS = 600 // must match the opacity transition in the CSS
const SKIP_GUARD_MS = 700 // a tap this soon after completion is not a "skip"

// The classic heart curve, sampled once. Returns everything in "unit" space:
// bounding box centred on 0,0 and the heart's width equal to 1 (y grows down).
function buildHeart(count) {
  const STEPS = 720
  const raw = []
  for (let k = 0; k <= STEPS; k++) {
    const t = (k / STEPS) * Math.PI * 2
    const s = Math.sin(t)
    raw.push({
      x: 16 * s * s * s,
      // minus: screen y points down. t = 0 is the dip between the two lobes.
      y: -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)),
    })
  }

  // Cumulative arc length, so the stars can be spaced evenly along the outline.
  const cum = [0]
  for (let k = 1; k < raw.length; k++) {
    cum.push(cum[k - 1] + Math.hypot(raw[k].x - raw[k - 1].x, raw[k].y - raw[k - 1].y))
  }
  const total = cum[cum.length - 1]

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const p of raw) {
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
    minY = Math.min(minY, p.y)
    maxY = Math.max(maxY, p.y)
  }
  const width = maxX - minX
  const midX = (minX + maxX) / 2
  const midY = (minY + maxY) / 2
  const norm = (p) => ({ x: (p.x - midX) / width, y: (p.y - midY) / width })

  const stars = []
  let seg = 1
  for (let i = 0; i < count; i++) {
    const target = (total * i) / count
    while (seg < cum.length - 1 && cum[seg] < target) seg++
    const span = cum[seg] - cum[seg - 1] || 1
    const f = (target - cum[seg - 1]) / span
    stars.push(
      norm({
        x: raw[seg - 1].x + (raw[seg].x - raw[seg - 1].x) * f,
        y: raw[seg - 1].y + (raw[seg].y - raw[seg - 1].y) * f,
      }),
    )
  }

  // A lighter copy of the smooth outline for the glow that fills in at the end.
  const outline = []
  for (let k = 0; k < STEPS; k += 6) outline.push(norm(raw[k]))

  return { stars, outline, bottom: (maxY - midY) / width }
}

const HEART = buildHeart(STAR_COUNT)

// Distance from point (px, py) to the segment (ax, ay)-(bx, by).
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t))
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const r1 = (n) => Math.round(n * 10) / 10

// A four-pointed glint with radius r, centred on 0,0.
const glint = (r) =>
  `M0 ${-r}Q0 0 ${r} 0Q0 0 0 ${r}Q0 0 ${-r} 0Q0 0 0 ${-r}Z`

// "Connect the stars": twelve stars on a heart outline, joined in order by taps
// or by one long drag. When the loop closes the heart glows and the scene ends.
export default function Constellation({ hint, done, onBurst, onDone }) {
  const sceneRef = useRef(null)
  const dragLineRef = useRef(null)
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')

  const [size, setSize] = useState({ w: 0, h: 0 })
  const [count, setCount] = useState(0) // how many stars are lit
  const [phase, setPhase] = useState('play') // 'play' -> 'done' -> 'leaving'

  // Source of truth for handlers: several stars can connect within one pointer
  // event, before React has re-rendered.
  const countRef = useRef(0)
  const autoRef = useRef(false) // was the last connection made by the idle timer?
  const dragRef = useRef(null) // { id, x, y, rect } while a finger is down
  const idleRef = useRef(0)
  const doneAtRef = useRef(0)
  const firedRef = useRef(false) // onDone has been called
  const latest = useRef({ onBurst, onDone, geo: null })

  // --- measure the scene ---------------------------------------------------
  useEffect(() => {
    const el = sceneRef.current
    if (!el) return undefined
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      const h = el.clientHeight
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }))
    })
    ro.observe(el) // fires once right away with the initial size
    return () => ro.disconnect()
  }, [])

  // --- geometry in scene pixels (the viewBox is the scene's pixel size) ------
  const geo = useMemo(() => {
    const { w, h } = size
    if (!w || !h) return null
    const heart = Math.min(w * 0.78, h * 0.46) // heart width in px
    const cx = w / 2
    const cy = h * 0.45 // slightly above the middle
    const place = (p) => ({ x: r1(cx + p.x * heart), y: r1(cy + p.y * heart) })
    const stars = HEART.stars.map(place)
    const outline =
      HEART.outline.map((p, i) => `${i ? 'L' : 'M'}${r1(cx + p.x * heart)} ${r1(cy + p.y * heart)}`).join('') + 'Z'
    const spacing = Math.hypot(stars[1].x - stars[0].x, stars[1].y - stars[0].y)
    return {
      w,
      h,
      cx,
      cy,
      stars,
      outline,
      bottom: cy + HEART.bottom * heart,
      k: clamp(heart / 280, 0.85, 1.5), // star size follows the heart size
      // Finger-sized target: never under 44px across, never reaching the neighbour.
      hit: clamp(spacing * 0.48, 22, 38),
    }
  }, [size])

  // Keep the newest props/geometry reachable from timers and stable callbacks.
  useEffect(() => {
    latest.current = { onBurst, onDone, geo }
  })

  // --- connecting ------------------------------------------------------------
  // Lights the next star (and with it the line from the previous one).
  const connect = useCallback((auto) => {
    const g = latest.current.geo
    const i = countRef.current
    if (!g || i >= STAR_COUNT) return false
    countRef.current = i + 1
    autoRef.current = auto
    setCount(i + 1)
    try {
      navigator.vibrate?.(8)
    } catch {
      /* vibration is a nicety */
    }
    const rect = sceneRef.current?.getBoundingClientRect()
    if (rect) latest.current.onBurst?.(rect.left + g.stars[i].x, rect.top + g.stars[i].y)
    return true
  }, [])

  const armIdle = useCallback(
    (ms) => {
      clearTimeout(idleRef.current)
      idleRef.current = setTimeout(() => connect(true), ms)
    },
    [connect],
  )

  // Idle helper: (re)armed after every connection, cleared on unmount.
  const ready = geo !== null
  useEffect(() => {
    if (!ready || phase !== 'play' || count >= STAR_COUNT) return undefined
    armIdle(autoRef.current ? AUTO_CHAIN_MS : IDLE_MS)
    return () => clearTimeout(idleRef.current)
  }, [ready, phase, count, armIdle])

  // --- finishing -------------------------------------------------------------
  // All twelve lit: wait for the closing line to draw, then celebrate.
  useEffect(() => {
    if (count < STAR_COUNT || phase !== 'play') return undefined
    const id = setTimeout(() => setPhase('done'), CLOSE_MS)
    return () => clearTimeout(id)
  }, [count, phase])

  useEffect(() => {
    if (phase !== 'done') return undefined
    doneAtRef.current = performance.now()
    const timers = []
    const g = latest.current.geo
    const rect = sceneRef.current?.getBoundingClientRect()
    if (g && rect) {
      const x = rect.left + g.cx
      const y = rect.top + g.cy
      const d = g.k * 46
      // One burst in the middle, then a small ring of them: a "big" burst.
      latest.current.onBurst?.(x, y)
      const ring = [
        [-d, -d * 0.7],
        [d, -d * 0.7],
        [0, d * 0.9],
        [0, 0],
      ]
      ring.forEach(([dx, dy], i) => {
        timers.push(setTimeout(() => latest.current.onBurst?.(x + dx, y + dy), 130 * (i + 1)))
      })
    }
    try {
      navigator.vibrate?.([12, 60, 18])
    } catch {
      /* ignore */
    }
    timers.push(setTimeout(() => setPhase('leaving'), HOLD_MS))
    return () => timers.forEach(clearTimeout)
  }, [phase])

  useEffect(() => {
    if (phase !== 'leaving') return undefined
    const id = setTimeout(() => {
      if (firedRef.current) return
      firedRef.current = true
      latest.current.onDone?.()
    }, FADE_MS)
    return () => clearTimeout(id)
  }, [phase])

  // A tap (or key) once the heart is complete skips the wait.
  const skip = () => {
    if (phase === 'done' && performance.now() - doneAtRef.current > SKIP_GUARD_MS) {
      setPhase('leaving')
    }
  }

  // --- pointer handling ------------------------------------------------------
  // The faint line from the last lit star to the finger. Updated straight on
  // the DOM node so dragging never re-renders the scene.
  const paintDragLine = (x, y) => {
    const line = dragLineRef.current
    if (!line) return
    const n = countRef.current
    if (!geo || x === null || n === 0 || n >= STAR_COUNT) {
      line.style.opacity = '0'
      return
    }
    const from = geo.stars[n - 1]
    line.setAttribute('x1', from.x)
    line.setAttribute('y1', from.y)
    line.setAttribute('x2', x)
    line.setAttribute('y2', y)
    line.style.opacity = '1'
  }

  // Connect every "next" star the finger passed over between two samples
  // (a segment test, so fast swipes do not jump over a star).
  const sweep = (ax, ay, bx, by) => {
    if (!geo) return
    for (let guard = 0; guard < STAR_COUNT; guard++) {
      const next = geo.stars[countRef.current]
      if (!next || distToSegment(next.x, next.y, ax, ay, bx, by) > geo.hit) break
      if (!connect(false)) break
    }
  }

  const noteActivity = () => {
    if (countRef.current >= STAR_COUNT) return
    autoRef.current = false
    armIdle(IDLE_MS)
  }

  const onPointerDown = (e) => {
    if (phase === 'done') {
      skip()
      return
    }
    if (phase !== 'play' || !geo || (e.pointerType === 'mouse' && e.button !== 0)) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    dragRef.current = { id: e.pointerId, x, y, rect }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* capture is optional */
    }
    noteActivity()
    sweep(x, y, x, y)
    paintDragLine(x, y)
  }

  const onPointerMove = (e) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    const x = e.clientX - d.rect.left
    const y = e.clientY - d.rect.top
    if (phase === 'play') {
      noteActivity()
      sweep(d.x, d.y, x, y)
    }
    d.x = x
    d.y = y
    paintDragLine(x, y)
  }

  const onPointerEnd = (e) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    dragRef.current = null
    paintDragLine(null, null)
  }

  const onKeyDown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    if (phase === 'done') skip()
    else if (phase === 'play') {
      connect(false)
      paintDragLine(null, null)
    }
  }

  // Let the keyboard work without an extra Tab.
  useEffect(() => {
    sceneRef.current?.focus({ preventScroll: true })
  }, [])

  // --- render ----------------------------------------------------------------
  const finished = phase !== 'play'
  const closed = count >= STAR_COUNT

  // Lines between consecutive lit stars, plus the one that closes the loop.
  const lines = []
  if (geo) {
    for (let i = 1; i < count; i++) lines.push({ key: i, a: geo.stars[i - 1], b: geo.stars[i] })
    if (closed) {
      lines.push({ key: 'close', a: geo.stars[STAR_COUNT - 1], b: geo.stars[0], closing: true })
    }
  }

  return (
    <section
      ref={sceneRef}
      className={`constellation${finished ? ' is-done' : ''}${phase === 'leaving' ? ' is-leaving' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={finished ? done : hint}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      {geo && (
        <svg
          className="constellation__svg"
          viewBox={`0 0 ${geo.w} ${geo.h}`}
          width={geo.w}
          height={geo.h}
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={`${uid}-fill`} cx="50%" cy="42%" r="62%">
              <stop offset="0%" stopColor="#ff5c8a" stopOpacity="0.5" />
              <stop offset="60%" stopColor="#ff5c8a" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#ff5c8a" stopOpacity="0.04" />
            </radialGradient>
            <radialGradient id={`${uid}-halo`}>
              <stop offset="0%" stopColor="#ffc2d1" stopOpacity="0.5" />
              <stop offset="45%" stopColor="#ffc2d1" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#ffc2d1" stopOpacity="0" />
            </radialGradient>
            <radialGradient id={`${uid}-halo-lit`}>
              <stop offset="0%" stopColor="#f2c48d" stopOpacity="0.75" />
              <stop offset="45%" stopColor="#f2c48d" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#f2c48d" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* everything that pulses together at the end */}
          <g className="constellation__sky" style={{ transformOrigin: `${geo.cx}px ${geo.cy}px` }}>
            <path className="constellation__fill" d={geo.outline} fill={`url(#${uid}-fill)`} />

            {/* dotted suggestion towards the next star */}
            {count > 0 && !closed && (
              <line
                key={count}
                className="constellation__guide"
                x1={geo.stars[count - 1].x}
                y1={geo.stars[count - 1].y}
                x2={geo.stars[count].x}
                y2={geo.stars[count].y}
              />
            )}

            {/* follows the finger; painted imperatively */}
            <line ref={dragLineRef} className="constellation__drag" style={{ opacity: 0 }} />

            {lines.map(({ key, a, b, closing }) => {
              const d = `M${a.x} ${a.y}L${b.x} ${b.y}`
              return (
                <g key={key} className={`constellation__link${closing ? ' constellation__link--closing' : ''}`}>
                  <path className="constellation__link-glow" d={d} pathLength="1" />
                  <path className="constellation__link-core" d={d} pathLength="1" />
                </g>
              )
            })}

            {geo.stars.map((s, i) => {
              const lit = i < count
              const next = i === count && !finished
              return (
                <g
                  key={i}
                  transform={`translate(${s.x} ${s.y})`}
                  className={`constellation__star${lit ? ' is-lit' : ''}${next ? ' is-next' : ''}`}
                  style={{
                    // each star twinkles at its own pace
                    '--tw-dur': `${(2.6 + ((i * 0.37) % 1.4)).toFixed(2)}s`,
                    '--tw-delay': `${(-((i * 0.83) % 3)).toFixed(2)}s`,
                  }}
                >
                  {next && (
                    <>
                      <circle className="constellation__ring" r={11 * geo.k} />
                      <circle className="constellation__ring constellation__ring--late" r={11 * geo.k} />
                    </>
                  )}
                  <g className="constellation__twinkle">
                    <circle
                      className="constellation__halo"
                      r={(lit ? 22 : 17) * geo.k}
                      fill={`url(#${uid}-halo${lit ? '-lit' : ''})`}
                    />
                    <g className="constellation__body">
                      <path className="constellation__glint" d={glint((lit ? 10 : 7.5) * geo.k)} />
                      <circle className="constellation__core" r={(lit ? 3.6 : 2.8) * geo.k} />
                    </g>
                  </g>
                </g>
              )
            })}
          </g>
        </svg>
      )}

      <header className="constellation__head">
        <p className="constellation__hint">{hint}</p>
        <p className="constellation__progress">
          {count} / {STAR_COUNT}
        </p>
      </header>

      <p
        className="constellation__done"
        style={geo ? { top: `${Math.round(geo.bottom + 30)}px` } : undefined}
        aria-live="polite"
      >
        {finished ? done : ''}
      </p>
    </section>
  )
}
