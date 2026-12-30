import { useState } from 'react'
import './SongPicker.css'

// Round sound button in the corner. Tapping it opens the list of songs and the mute switch.
export default function SongPicker({ options, current, muted, onPick, onMute }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="songs">
      <button
        type="button"
        className="songs__toggle"
        aria-label="Музыка"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 17.500V5.500l10-2v12" />
          <circle cx="6.500" cy="17.500" r="2.500" />
          <circle cx="16.500" cy="15.500" r="2.500" />
        </svg>
      </button>

      {open && (
        <div className="songs__sheet">
          <p className="songs__title">Выбери песню</p>
          <ul className="songs__list">
            {options.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  className={`songs__item${o.id === current ? ' is-current' : ''}`}
                  aria-pressed={o.id === current}
                  onClick={() => {
                    onPick(o.id)
                    setOpen(false)
                  }}
                >
                  <span className="songs__mark" aria-hidden="true" />
                  {o.title}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="songs__mute" onClick={onMute}>
            {muted ? 'Включить звук' : 'Выключить звук'}
          </button>
        </div>
      )}
    </div>
  )
}
