import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PHRASES } from '../data/phrases.js'
import './HeartOfLanguages.css'

// The finale: "I love you" in 100 languages flies in from beyond the screen and settles into a heart.
//
// Layout idea. A hundred phrases need more room than a phone-sized heart outline can give without
// turning into a blob, so the heart is *typeset*: its silhouette is cut into horizontal rows, every row
// is filled edge to edge with whole phrases, and a small window is left in the middle for the centre text.
// The largest font size at which all 100 phrases fit is found by trying sizes from big to small, so no
// two phrases overlap on any screen. Phrases are plain <span>s moved only with transform + opacity.

const N = PHRASES.length

// ---- timing (ms) ------------------------------------------------------------------------------
const START_DELAY = 160 // lets the first frame with the "outside" positions reach the screen
const STAGGER = 50 // gap between two launches
const FLIGHT = 1400 // must match the transform transition in the CSS
const LAND = 950 // the ease-out is nearly settled by then: the counter ticks at this point
const CALM = { STAGGER: 14, FLIGHT: 450, LAND: 200 } // prefers-reduced-motion: quick fade in place
const TIP_MS = 1600 // how long a tapped phrase stays popped (matches the tooltip animation)

// ---- layout constants (multiples of the phrase font size unless noted) -------------------------
const PITCH = 1.24 // distance between two rows
const GAP = 0.55 // smallest gap between two phrases in a row
const BAND = 0.42 // half height of the band a row must fit inside the outline
const INSET = 0.3 // breathing room between the outline and the text
const FONT_MAX = 15 // px, phrases never get bigger than this on large screens
const FONT_MIN = 4 // px, where the search gives up (only on absurdly small viewports)
const HOLE_DY = -0.045 // centre text sits a little above the middle of the heart box (fraction of size)
const MEASURE_PX = 100 // font size of the hidden measuring layer
const TOP_ROOM = 60 // px kept above the heart for the counter
const BOTTOM_ROOM = 150 // px kept below the heart for the note, the hint and the replay button
const TAP_RADIUS = 18 // px, how far from a phrase a tap still counts as a tap on it
const POP_SCALE = 2 // a tapped phrase grows this much

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// ---- heart geometry ---------------------------------------------------------------------------
// The classic curve x = 16 sin^3 t, y = 13 cos t - 5 cos 2t - 2 cos 3t - cos 4t as a closed polygon,
// normalised so the heart is 1 unit wide, y points down (screen direction) and the origin is the
// centre of its bounding box.
const HEART = (() => {
  const steps = 240
  const raw = []
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2
    const x = 16 * Math.sin(t) ** 3
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))
    raw.push([x, y])
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const midY = (minY + maxY) / 2
  return { pts: raw.map(([x, y]) => [x / 32, (y - midY) / 32]), height: (maxY - minY) / 32 }
})()

// Where a horizontal line at height y is inside the heart: a list of [x0, x1] pairs.
function chordsAt(y) {
  const { pts } = HEART
  const xs = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    if (a[1] <= y !== b[1] <= y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
  }
  xs.sort((p, q) => p - q)
  const out = []
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]])
  return out
}

function intersect(a, b) {
  const out = []
  for (const [a0, a1] of a) {
    for (const [b0, b1] of b) {
      const lo = Math.max(a0, b0)
      const hi = Math.min(a1, b1)
      if (hi > lo) out.push([lo, hi])
    }
  }
  return out
}

// Distance from a point to the outline (all in heart units); used to grade brightness by depth.
function edgeDistance(x, y) {
  let best = Infinity
  for (const [px, py] of HEART.pts) {
    const d = (px - x) ** 2 + (py - y) ** 2
    if (d < best) best = d
  }
  return Math.sqrt(best)
}

// One packing attempt at font size f. `ems` are phrase widths in em, `size` is the heart width in px,
// `hole` = { w, h, y } is the window for the centre text (px, relative to the heart centre).
// Returns positions relative to the heart centre and how many phrases found a place.
function pack(ems, size, hole, f) {
  const gap = GAP * f
  const pitch = PITCH * f
  const height = HEART.height * size
  const rows = Math.max(1, Math.floor(height / pitch))
  const firstY = -height / 2 + (height - rows * pitch) / 2 + pitch / 2
  const narrowest = Math.min(...ems) * f

  // 1. Cut the silhouette into row segments, minus the window in the middle.
  const segs = []
  for (let r = 0; r < rows; r++) {
    const y = firstY + r * pitch
    let spans = chordsAt(y / size)
    spans = intersect(spans, chordsAt((y - BAND * f) / size))
    spans = intersect(spans, chordsAt((y + BAND * f) / size))
    const crossesHole = Math.abs(y - hole.y) < hole.h / 2 + f * 0.55
    for (const [u0, u1] of spans) {
      const x0 = u0 * size + INSET * f
      const x1 = u1 * size - INSET * f
      // `left` / `right` tell whether that end of the segment lies on the outline of the heart
      const parts =
        crossesHole && x0 < hole.w / 2 && x1 > -hole.w / 2
          ? [
              { x0, x1: -hole.w / 2, left: true, right: false },
              { x0: hole.w / 2, x1, left: false, right: true },
            ]
          : [{ x0, x1, left: true, right: true }]
      for (const p of parts) {
        if (p.x1 - p.x0 < narrowest) continue
        const mid = (p.x0 + p.x1) / 2
        segs.push({ ...p, y, row: r, far: Math.hypot(mid, (y - hole.y) * 1.15) })
      }
    }
  }

  // 2. Fill segments starting far from the middle, so that any spare room ends up next to the
  //    window (where it only makes the window look a bit bigger) and the silhouette stays crisp.
  segs.sort((a, b) => b.far - a.far)
  const widestFirst = ems.map((_, i) => i).sort((a, b) => ems[b] - ems[a])
  const used = new Array(ems.length).fill(false)
  const pos = new Array(ems.length).fill(null)
  let placed = 0
  for (const seg of segs) {
    if (placed === ems.length) break
    let room = seg.x1 - seg.x0
    const chosen = []
    for (const i of widestFirst) {
      if (used[i]) continue
      const need = ems[i] * f + (chosen.length ? gap : 0)
      if (need <= room) {
        chosen.push(i)
        used[i] = true
        room -= need
      }
    }
    if (!chosen.length) continue
    placed += chosen.length

    // picked widest first: mix the order so that rows do not all open with their longest phrase
    if (seg.row % 2) chosen.reverse()
    if (chosen.length > 2 && seg.row % 3 === 0) chosen.push(chosen.shift())

    // 3. Spread the leftover room: justify rows that touch the outline on both sides,
    //    keep rows beside the window flush with the outline.
    const n = chosen.length
    let extra = 0
    let x = seg.x0
    if (seg.left && seg.right) {
      extra = n > 1 ? Math.min(room / (n - 1), gap * 2.4) : 0
      x = seg.x0 + (room - extra * (n - 1)) / 2
    } else {
      extra = n > 1 ? Math.min(room / (n - 1), gap * 0.8) : 0
      if (seg.right) x = seg.x0 + room - extra * (n - 1)
    }
    for (const i of chosen) {
      const w = ems[i] * f
      pos[i] = { x: x + w / 2, y: seg.y, w, ring: 0 }
      x += w + gap + extra
    }
  }
  return { pos, placed, f }
}

// Finds the biggest font size at which every phrase fits, and grades each phrase by depth:
// ring 0 = along the outline (brightest), 1 = middle, 2 = around the window (softest).
function layoutHeart(ems, size, hole) {
  const perEm = ems.reduce((sum, e) => sum + e + GAP, 0)
  const area = 0.552 * size * size - hole.w * hole.h // the curve encloses 180*pi/1024 of its width squared
  let f = Math.min(FONT_MAX, Math.sqrt(Math.max(area, 1) / (perEm * PITCH)))
  let best = null
  for (let k = 0; k < 200 && f >= FONT_MIN; k++) {
    const attempt = pack(ems, size, hole, f)
    if (!best || attempt.placed > best.placed) best = attempt
    if (attempt.placed === ems.length) break
    f *= 0.988
  }
  if (!best) best = pack(ems, size, hole, FONT_MIN)
  best.pos.forEach((p, i) => {
    if (!p) {
      // nothing left to pack it into (absurdly small viewport): park it on the outline, nothing is lost
      const q = HEART.pts[Math.floor((i / ems.length) * HEART.pts.length)]
      best.pos[i] = { x: q[0] * size * 0.92, y: q[1] * size * 0.92, w: ems[i] * best.f, ring: 0 }
      return
    }
    const d = edgeDistance(p.x / size, p.y / size)
    p.ring = d < 0.075 ? 0 : d < 0.16 ? 1 : 2
  })
  return best
}

export default function HeartOfLanguages({ center, note, onBurst }) {
  const rootRef = useRef(null)
  const measureRef = useRef(null)
  const centerRef = useRef(null)
  const emsRef = useRef(null) // phrase widths in em, measured once per font change
  const layoutKey = useRef('') // what the current layout was computed for
  const tipTimer = useRef(0)
  const tipCount = useRef(0)

  // Read once: the whole timeline depends on it.
  const [calm] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  )
  // Where every phrase comes from: a direction from the middle of the screen and a starting tilt.
  const [origins] = useState(() =>
    PHRASES.map(() => ({ angle: Math.random() * Math.PI * 2, tilt: Math.random() * 140 - 70 })),
  )
  const [layout, setLayout] = useState(null)
  const [progress, setProgress] = useState({ launched: 0, landed: 0 })
  const [done, setDone] = useState(false)
  const [tip, setTip] = useState(null) // { i, key } of the tapped phrase

  // ---- layout: measure, pack, remember --------------------------------------------------------
  const recompute = useCallback((force) => {
    const root = rootRef.current
    const measure = measureRef.current
    const centerEl = centerRef.current
    if (!root || !measure || !centerEl) return
    const w = root.clientWidth
    const h = root.clientHeight
    if (!w || !h) return
    const key = `${w}x${h}|${centerEl.textContent}`
    if (!force && key === layoutKey.current) return

    if (force || !emsRef.current) {
      const ems = Array.from(measure.children, (el) => el.offsetWidth / MEASURE_PX)
      if (ems.length !== N || ems.some((e) => !(e > 0))) return // not laid out yet
      emsRef.current = ems
    }

    const size = Math.min(w * 0.94, h * 0.6, 640)
    const heartH = HEART.height * size
    const free = h - heartH - TOP_ROOM - BOTTOM_ROOM
    const top = free >= 0 ? TOP_ROOM + free / 2 : Math.max(40, TOP_ROOM + free)

    // The centre text decides how big the window is: size it, then measure it.
    // (React sets the very same values from `layout` on the next render.)
    const centerFont = clamp(size * 0.085, 18, 50)
    const centerMax = size * 0.56
    centerEl.style.fontSize = `${centerFont}px`
    centerEl.style.maxWidth = `${centerMax}px`
    const hole = {
      w: centerEl.offsetWidth + centerFont * 0.6,
      h: centerEl.offsetHeight + centerFont * 0.1,
      y: HOLE_DY * size,
    }

    const packed = layoutHeart(emsRef.current, size, hole)
    layoutKey.current = key
    setLayout({
      w,
      h,
      cx: w / 2,
      cy: top + heartH / 2,
      top,
      bottom: top + heartH,
      holeY: hole.y,
      font: packed.f,
      pos: packed.pos,
      centerFont,
      centerMax,
    })
  }, [])

  useLayoutEffect(() => {
    recompute(false)
    const observer = new ResizeObserver(() => recompute(false))
    observer.observe(rootRef.current)
    // Web fonts arriving change every width: measure again.
    let alive = true
    const onFonts = () => alive && recompute(true)
    const fonts = document.fonts
    fonts?.addEventListener?.('loadingdone', onFonts)
    fonts?.ready?.then(onFonts)
    return () => {
      alive = false
      observer.disconnect()
      fonts?.removeEventListener?.('loadingdone', onFonts)
    }
  }, [recompute, center])

  // ---- timeline: one clock drives launches, the counter and the finale ---------------------------
  const ready = layout !== null
  useEffect(() => {
    if (!ready) return
    const stagger = calm ? CALM.STAGGER : STAGGER
    const flight = calm ? CALM.FLIGHT : FLIGHT
    const land = calm ? CALM.LAND : LAND
    const t0 = performance.now()
    let raf = 0
    const frame = (now) => {
      const t = now - t0 - START_DELAY
      const launched = clamp(Math.floor(t / stagger) + 1, 0, N)
      const landed = clamp(Math.floor((t - land) / stagger) + 1, 0, N)
      setProgress((p) => (p.launched === launched && p.landed === landed ? p : { launched, landed }))
      if (t >= (N - 1) * stagger + flight) {
        setDone(true)
        return
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [ready, calm])

  useEffect(() => () => clearTimeout(tipTimer.current), [])

  // ---- taps: a burst anywhere, and the nearest landed phrase pops and names its language ----------
  const handlePointerDown = (e) => {
    if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return
    onBurst?.(e.clientX, e.clientY)
    if (!layout) return
    const box = rootRef.current.getBoundingClientRect()
    const px = e.clientX - box.left - layout.cx
    const py = e.clientY - box.top - layout.cy
    const halfH = layout.font * 0.6
    let hit = -1
    let nearest = TAP_RADIUS
    for (let i = 0; i < progress.landed; i++) {
      const p = layout.pos[i]
      const dx = Math.max(Math.abs(px - p.x) - p.w / 2, 0)
      const dy = Math.max(Math.abs(py - p.y) - halfH, 0)
      const d = Math.hypot(dx, dy)
      if (d < nearest) {
        nearest = d
        hit = i
      }
    }
    if (hit < 0) return
    clearTimeout(tipTimer.current)
    tipCount.current += 1
    setTip({ i: hit, key: tipCount.current })
    tipTimer.current = setTimeout(() => setTip(null), TIP_MS)
  }

  // ---- render ---------------------------------------------------------------------------------
  const phraseStyle = (i) => {
    const p = layout.pos[i]
    // top-left corner on whole pixels keeps the small text crisp
    const x = Math.round(layout.cx + p.x - p.w / 2)
    const y = Math.round(layout.cy + p.y)
    if (i < progress.launched || calm) {
      const scale = tip?.i === i ? POP_SCALE : 1
      return {
        transform: `translate3d(${x}px, ${y}px, ${(((i * 7) % 5) - 2) * 14}px) translateY(-50%) rotate(0deg) scale(${scale})`,
        opacity: i < progress.launched ? 1 : 0,
      }
    }
    // waiting beyond the edge of the screen: a circle around the scene is outside it everywhere
    const o = origins[i]
    const reach = Math.hypot(layout.w, layout.h) / 2 + 80
    const sx = Math.round(layout.w / 2 + Math.cos(o.angle) * reach - p.w / 2)
    const sy = Math.round(layout.h / 2 + Math.sin(o.angle) * reach)
    return {
      transform: `translate3d(${sx}px, ${sy}px, -700px) translateY(-50%) rotate(${o.tilt.toFixed(1)}deg) scale(0.4)`,
      opacity: 0,
    }
  }

  let tipStyle = null
  if (tip && layout) {
    const p = layout.pos[tip.i]
    const above = layout.cy + p.y - layout.font * POP_SCALE * 0.6 - 10
    const flip = above < 44 // no room above: show it under the phrase
    tipStyle = {
      left: clamp(layout.cx + p.x, 64, Math.max(64, layout.w - 64)),
      top: flip ? layout.cy + p.y + layout.font * POP_SCALE * 0.6 + 10 : above,
      '--hol-tip-shift': flip ? '0%' : '-100%',
    }
  }

  const cls = `hol${done ? ' hol--done' : ''}${calm ? ' hol--calm' : ''}`
  const lastLanded = progress.landed > 0 ? PHRASES[progress.landed - 1] : null

  return (
    <div className={cls} ref={rootRef} onPointerDown={handlePointerDown} translate="no">
      {/* hidden twin of every phrase at a big font size: gives exact widths in em */}
      <div className="hol__measure" ref={measureRef} aria-hidden="true">
        {PHRASES.map((p) => (
          <span key={p.lang}>{p.text}</span>
        ))}
      </div>

      <p
        className={`hol__counter${lastLanded ? ' is-on' : ''}`}
        style={layout ? { top: Math.max(18, layout.top - 46) } : undefined}
        aria-hidden="true"
      >
        <span className="hol__count">
          {progress.landed} / {N}
        </span>
        <span className="hol__lang">{lastLanded?.lang}</span>
      </p>

      {/* everything that beats together: the words and the centre text */}
      <div
        className="hol__heart"
        style={layout ? { fontSize: layout.font, transformOrigin: `${layout.cx}px ${layout.cy}px` } : undefined}
      >
        {layout &&
          PHRASES.map((p, i) => (
            <span
              key={p.lang}
              className={`hol__phrase hol__phrase--c${i % 4} hol__phrase--r${layout.pos[i].ring}${
                tip?.i === i ? ' is-pop' : ''
              }`}
              style={phraseStyle(i)}
            >
              {p.text}
            </span>
          ))}

        <p
          className="hol__center"
          ref={centerRef}
          style={
            layout
              ? {
                  left: layout.cx,
                  top: layout.cy + layout.holeY,
                  fontSize: layout.centerFont,
                  maxWidth: layout.centerMax,
                }
              : undefined
          }
        >
          {center}
        </p>
      </div>

      <div className="hol__caption" style={layout ? { top: layout.bottom + 14 } : undefined}>
        {note ? <p className="hol__note">{note}</p> : null}
        <p className="hol__hint">коснись любого слова</p>
      </div>

      {tipStyle && (
        <span key={tip.key} className="hol__tip" style={tipStyle}>
          {PHRASES[tip.i].lang}
        </span>
      )}
    </div>
  )
}
