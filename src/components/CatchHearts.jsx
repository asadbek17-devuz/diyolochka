import { useEffect, useRef, useState } from 'react'
import './CatchHearts.css'

const HEART = 'M16 27.500S3.500 20.300 3.500 11.600A6.300 6.300 0 0 1 16 8.400a6.300 6.300 0 0 1 12.500 3.200C28.500 20.300 16 27.500 16 27.500z'
const TINTS = ['var(--rose)', 'var(--blush)', 'var(--gold)']

// Mini game: hearts float up, she catches them, the big heart fills. `goal` catches finish it.
export default function CatchHearts({ title, done, goal = 10, onBurst, onDone }) {
  const [hearts, setHearts] = useState([])
  const [caught, setCaught] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const nextId = useRef(0)
  const won = caught >= goal

  // spawn a new heart every so often, a little faster as the meter fills
  useEffect(() => {
    if (won) return
    const spawn = () => {
      const id = nextId.current++
      const size = 46 + Math.random() * 30
      setHearts((h) => [
        ...h.slice(-11), // never more than a dozen on screen
        {
          id,
          size,
          left: 6 + Math.random() * 78, // percent
          dur: 3.6 + Math.random() * 1.8,
          sway: (Math.random() < 0.5 ? -1 : 1) * (18 + Math.random() * 34),
          tint: TINTS[id % TINTS.length],
        },
      ])
    }
    spawn()
    const t = setInterval(spawn, 620)
    return () => clearInterval(t)
  }, [won])

  // after the win: show the line, then move on
  useEffect(() => {
    if (!won) return
    navigator.vibrate?.([20, 60, 40])
    onBurst?.(window.innerWidth / 2, window.innerHeight * 0.3)
    const a = setTimeout(() => setLeaving(true), 3400)
    const b = setTimeout(onDone, 4100)
    return () => {
      clearTimeout(a)
      clearTimeout(b)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [won])

  const pop = (e, id) => {
    e.preventDefault()
    if (won) return
    onBurst?.(e.clientX, e.clientY)
    navigator.vibrate?.(8)
    setHearts((h) => h.filter((x) => x.id !== id))
    setCaught((c) => c + 1)
  }

  const fill = Math.min(1, caught / goal)

  return (
    <section className={`catch${won ? ' catch--won' : ''}${leaving ? ' catch--leaving' : ''}`}>
      <header className="catch__head">
        <h2 className="catch__title">{won ? done : title}</h2>
        <div className="catch__meter" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={caught}>
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <defs>
              <clipPath id="catch-clip">
                {/* the fill rises from the bottom of the heart */}
                <rect x="0" y={28 - fill * 22} width="32" height="32" style={{ transition: 'y 0.5s cubic-bezier(0.16, 1, 0.3, 1)' }} />
              </clipPath>
            </defs>
            <path d={HEART} className="catch__meter-bg" />
            <path d={HEART} className="catch__meter-fill" clipPath="url(#catch-clip)" />
          </svg>
          <span className="catch__count">
            {Math.min(caught, goal)} / {goal}
          </span>
        </div>
      </header>

      {!won &&
        hearts.map((h) => (
          <button
            key={h.id}
            type="button"
            className="catch__heart"
            aria-label="Поймать сердце"
            style={{
              left: `${h.left}%`,
              width: h.size,
              height: h.size,
              color: h.tint,
              '--dur': `${h.dur}s`,
              '--sway': `${h.sway}px`,
            }}
            onPointerDown={(e) => pop(e, h.id)}
            onAnimationEnd={() => setHearts((list) => list.filter((x) => x.id !== h.id))}
          >
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d={HEART} />
            </svg>
          </button>
        ))}
    </section>
  )
}
