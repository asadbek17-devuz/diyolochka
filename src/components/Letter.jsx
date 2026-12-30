import { useState } from 'react'
import './Letter.css'

// Splits "plain *accent words* plain" into words, flagging the accented ones.
function parse(line) {
  const words = []
  line.split('*').forEach((chunk, i) => {
    chunk
      .split(/\s+/)
      .filter(Boolean)
      // punctuation right after an accent ("*слово*.") sticks to the previous word
      .forEach((w, j) => words.push({ w, accent: i % 2 === 1, glue: j === 0 && /^[.,!?…:;]+$/.test(w) }))
  })
  return words
}

// The letter: one line per screen, each word drifting into focus. Tap for the next.
export default function Letter({ lines, onDone, onBurst }) {
  const [index, setIndex] = useState(0)
  const [leaving, setLeaving] = useState(false)

  const next = (e) => {
    if (leaving) return
    onBurst?.(e.clientX, e.clientY)
    if (index < lines.length - 1) {
      setIndex(index + 1)
    } else {
      setLeaving(true)
      setTimeout(onDone, 900)
    }
  }

  const key = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      next({ clientX: window.innerWidth / 2, clientY: window.innerHeight / 2 })
    }
  }

  const words = parse(lines[index])

  return (
    <section
      className={`letter${leaving ? ' letter--leaving' : ''}`}
      role="button"
      tabIndex={0}
      aria-label="Дальше"
      onClick={next}
      onKeyDown={key}
    >
      {/* key restarts the word animation for every new line */}
      <p className="letter__line" key={index} aria-live="polite">
        {words.map((x, i) => (
          <span
            key={i}
            className={`letter__word${x.accent ? ' is-accent' : ''}`}
            style={{ animationDelay: `${i * 0.13}s` }}
          >
            {i > 0 && !x.glue ? ' ' : ''}{x.w}
          </span>
        ))}
      </p>

      <div className="letter__foot">
        <div className="letter__dots" aria-hidden="true">
          {lines.map((_, i) => (
            <span key={i} className={i <= index ? 'is-on' : ''} />
          ))}
        </div>
        <p className="letter__hint">коснись экрана</p>
      </div>
    </section>
  )
}
