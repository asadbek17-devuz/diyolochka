import { useRef, useState } from 'react'
import './Reasons.css'

// "*word*" -> accent span
function rich(text) {
  return text.split('*').map((chunk, i) => (i % 2 ? <em key={i}>{chunk}</em> : chunk))
}

const THROW = 90 // px of drag that sends a card away

// A deck of cards. Swipe the top one away (or tap it) to see the next reason.
export default function Reasons({ title, items, onDone, onBurst }) {
  const [top, setTop] = useState(0) // index of the card on top
  const [gone, setGone] = useState({}) // index -> fly-away direction (-1 | 1)
  const [leaving, setLeaving] = useState(false)
  const drag = useRef(null)
  const cardRef = useRef(null)

  const dismiss = (dir, x, y) => {
    if (leaving || top >= items.length) return
    onBurst?.(x, y)
    navigator.vibrate?.(8)
    setGone((g) => ({ ...g, [top]: dir }))
    const next = top + 1
    setTop(next)
    if (next >= items.length) {
      setLeaving(true)
      setTimeout(onDone, 1000)
    }
  }

  const down = (e) => {
    drag.current = { x: e.clientX, y: e.clientY, dx: 0 }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    e.currentTarget.style.transition = 'none'
  }
  const move = (e) => {
    const d = drag.current
    if (!d) return
    d.dx = e.clientX - d.x
    e.currentTarget.style.transform = `perspective(800px) translate(${d.dx}px, ${(e.clientY - d.y) * 0.25}px) rotate(${d.dx * 0.06}deg) rotateY(${d.dx * 0.16}deg)`
  }
  const up = (e) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    const el = e.currentTarget
    el.style.transition = ''
    el.style.transform = ''
    // a real swipe, or a plain tap (almost no movement), both send the card away
    if (Math.abs(d.dx) > THROW) dismiss(Math.sign(d.dx), e.clientX, e.clientY)
    else if (Math.abs(d.dx) < 8) dismiss(top % 2 ? -1 : 1, e.clientX, e.clientY)
  }
  const cancel = (e) => {
    drag.current = null
    e.currentTarget.style.transition = ''
    e.currentTarget.style.transform = ''
  }
  const key = (e) => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const r = e.currentTarget.getBoundingClientRect()
      dismiss(e.key === 'ArrowLeft' ? -1 : 1, r.left + r.width / 2, r.top + r.height / 2)
    }
  }

  return (
    <section className={`reasons${leaving ? ' reasons--leaving' : ''}`}>
      <h2 className="reasons__title">{title}</h2>

      <div className="reasons__deck">
        {items.map((text, i) => {
          const depth = i - top // 0 = top card, 1 = next, ...
          const isTop = depth === 0
          const flown = gone[i]
          const style = flown
            ? { transform: `perspective(800px) translate(${flown * 130}vw, -6vh) rotate(${flown * 28}deg) rotateY(${flown * 75}deg)`, opacity: 0 }
            : {
                transform: `perspective(800px) translateY(${Math.min(depth, 3) * 12}px) scale(${1 - Math.min(depth, 3) * 0.05}) rotate(${depth ? (i % 2 ? 2.5 : -2.5) : 0}deg)`,
                opacity: depth > 2 ? 0 : 1,
              }
          return (
            <article
              key={i}
              ref={isTop ? cardRef : null}
              className={`reasons__card${isTop ? ' is-top' : ''}`}
              style={{ ...style, zIndex: items.length - i }}
              tabIndex={isTop ? 0 : -1}
              aria-hidden={!isTop}
              onPointerDown={isTop ? down : undefined}
              onPointerMove={isTop ? move : undefined}
              onPointerUp={isTop ? up : undefined}
              onPointerCancel={isTop ? cancel : undefined}
              onKeyDown={isTop ? key : undefined}
            >
              <span className="reasons__num">
                {String(i + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
              </span>
              <p className="reasons__text">{rich(text)}</p>
              <svg className="reasons__heart" viewBox="0 0 32 32" aria-hidden="true">
                <path d="M16 27.500S3.500 20.300 3.500 11.600A6.300 6.300 0 0 1 16 8.400a6.300 6.300 0 0 1 12.500 3.200C28.500 20.300 16 27.500 16 27.500z" />
              </svg>
            </article>
          )
        })}
      </div>

      <p className="reasons__hint">смахни карточку в сторону</p>
    </section>
  )
}
