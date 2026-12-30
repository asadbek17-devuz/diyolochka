import { useRef, useState } from 'react'
import './Ask.css'

// The question. "Нет" runs away from the finger and "Да" grows with every attempt.
export default function Ask({ question, yes, no, pleas, answer, onBurst, onDone }) {
  const [tries, setTries] = useState(0)
  const [pos, setPos] = useState(null) // where the "no" button has fled to, in px
  const [said, setSaid] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const sceneRef = useRef(null)
  const noRef = useRef(null)

  const flee = (e) => {
    e.preventDefault()
    if (said) return
    const scene = sceneRef.current.getBoundingClientRect()
    const btn = noRef.current.getBoundingClientRect()
    const pad = 16
    // pick a spot far from the finger, away from the top-right music button
    let x = 0, y = 0
    for (let i = 0; i < 12; i++) {
      x = pad + Math.random() * (scene.width - btn.width - pad * 2)
      y = 90 + Math.random() * (scene.height - btn.height - 90 - 60)
      if (Math.hypot(x + btn.width / 2 - (e.clientX - scene.left), y + btn.height / 2 - (e.clientY - scene.top)) > 150) break
    }
    setPos({ x, y })
    setTries((t) => t + 1)
    navigator.vibrate?.(10)
  }

  const sayYes = (e) => {
    if (said) return
    setSaid(true)
    const r = e.currentTarget.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    navigator.vibrate?.([30, 50, 60])
    // a small firework of hearts
    onBurst?.(cx, cy)
    const w = window.innerWidth, h = window.innerHeight
    ;[[0.25, 0.3], [0.75, 0.28], [0.5, 0.18], [0.2, 0.6], [0.8, 0.62]].forEach(([fx, fy], i) =>
      setTimeout(() => onBurst?.(w * fx, h * fy), 250 + i * 220),
    )
    setTimeout(() => setLeaving(true), 3600)
    setTimeout(onDone, 4300)
  }

  const plea = tries > 0 ? pleas[(tries - 1) % pleas.length] : ''
  const grow = 1 + Math.min(tries, 8) * 0.16

  return (
    <section ref={sceneRef} className={`ask${said ? ' ask--said' : ''}${leaving ? ' ask--leaving' : ''}`}>
      <h2 className="ask__question" key={said ? 'a' : 'q'}>
        {said ? answer : question}
      </h2>
      <p className="ask__plea" aria-live="polite">
        {said ? '' : plea}
      </p>

      {!said && (
        <div className="ask__buttons">
          <button type="button" className="ask__yes" style={{ transform: `scale(${grow})` }} onClick={sayYes}>
            {yes}
          </button>
          <button
            ref={noRef}
            type="button"
            className={`ask__no${pos ? ' is-fled' : ''}`}
            style={pos ? { left: pos.x, top: pos.y } : undefined}
            onPointerDown={flee}
            onPointerEnter={flee}
            onFocus={(e) => pos === null && e.target.blur()}
            tabIndex={-1}
          >
            {no}
          </button>
        </div>
      )}
    </section>
  )
}
