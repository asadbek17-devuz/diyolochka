import { useEffect, useRef, useState } from 'react'
import Cosmos from './components/Cosmos.jsx'
import Gate from './components/Gate.jsx'
import NameReveal from './components/NameReveal.jsx'
import Letter from './components/Letter.jsx'
import HeartOfLanguages from './components/HeartOfLanguages.jsx'
import Sticker from './components/Sticker.jsx'
import Bloom from './components/Bloom.jsx'
import CatchHearts from './components/CatchHearts.jsx'
import Ask from './components/Ask.jsx'
import Galaxy from './components/Galaxy.jsx'
import Warp from './components/Warp.jsx'
import Constellation from './components/Constellation.jsx'
import Reasons from './components/Reasons.jsx'
import ScratchCard from './components/ScratchCard.jsx'
import SongPicker from './components/SongPicker.jsx'
import {
  NAME, LETTER, OUTRO, FINALE_CENTER, FINALE_NOTE, TRACKS, MELODY_TITLE,
  CATCH_TITLE, CATCH_DONE, ASK_QUESTION, ASK_YES, ASK_NO, ASK_PLEAS, ASK_ANSWER,
  BLOOM_CAPTION, GALAXY_WORDS, GALAXY_CAPTION, STARS_HINT, STARS_DONE, REASONS_TITLE, REASONS, SCRATCH_TITLE, SCRATCH_SECRET,
} from './config.js'
import { playMusic, findTracks, setMuted } from './lib/audio.js'
import './App.css'

// Scenes in order: gate (hold the heart) -> name -> letter -> galaxy (spin it, gather a heart)
// -> stars (connect the constellation)
// -> reasons (swipe the cards) -> scratch (reveal the secret) -> outro -> finale (heart of 100 languages)
// Which sticker shows up in which scene, and in which bottom corner.
const STICKERS = {
  name: ['wave', 'right'],
  letter: ['shy', 'left'],
  reasons: ['love', 'right'],
  catch: ['dance', 'left'],
  ask: ['shy', 'right'],
  outro: ['kiss', 'left'],
  finale: ['hug', 'right'],
}
const MOOD = { gate: 'gate', name: 'name', finale: 'finale' } // every other scene uses the calm 'letter' sky

export default function App() {
  // For checking one scene while editing: open the page with #galaxy, #finale and so on.
  const [scene, setScene] = useState(() => (import.meta.env.DEV && window.location.hash.slice(1)) || 'gate')
  const [muted, setMute] = useState(false)
  const [run, setRun] = useState(0) // bumps on replay so scenes remount
  const [available, setAvailable] = useState([]) // ids of songs whose mp3 exists
  const [song, setSong] = useState('melody')
  const playing = useRef(false)
  const cosmos = useRef(null)

  // Look for the mp3 files once; the first one found becomes the default song.
  useEffect(() => {
    let alive = true
    findTracks(TRACKS).then((ids) => {
      if (!alive) return
      setAvailable(ids)
      if (ids.length) setSong((s) => (s === 'melody' ? ids[0] : s))
    })
    return () => {
      alive = false
    }
  }, [])

  const options = [
    ...TRACKS.filter((t) => available.includes(t.id)),
    { id: 'melody', title: MELODY_TITLE },
  ]
  const trackOf = (id) => TRACKS.find((t) => t.id === id) || null

  const pickSong = (id) => {
    setSong(id)
    if (playing.current) playMusic(trackOf(id))
  }

  const burst = (x, y, n) => cosmos.current?.burst(x, y, n)

  const open = (x, y) => {
    playing.current = true
    playMusic(trackOf(song)) // inside the release gesture, so phones allow it
    burst(x, y, 46)
    setTimeout(() => setScene('name'), 650)
  }

  // A few celebratory bursts once the heart has assembled.
  useEffect(() => {
    if (scene !== 'finale') return
    const w = window.innerWidth
    const h = window.innerHeight
    const shots = [
      [7600, 0.5, 0.45, 40],
      [8100, 0.22, 0.3, 26],
      [8500, 0.78, 0.32, 26],
      [9300, 0.5, 0.2, 30],
    ]
    const ids = shots.map(([t, fx, fy, n]) => setTimeout(() => burst(w * fx, h * fy, n), t))
    return () => ids.forEach(clearTimeout)
  }, [scene, run])

  const toggleMute = () => {
    setMuted(!muted)
    setMute(!muted)
  }

  const replay = () => {
    setRun(run + 1)
    setScene('name')
  }

  return (
    <main className="stage">
      <Cosmos ref={cosmos} mood={MOOD[scene] || 'letter'} />

      <Warp trigger={`${scene}-${run}`} />

      <div className="stage__scene" key={`${scene}-${run}`}>
        {scene === 'gate' && <Gate onOpen={open} />}
        {scene === 'name' && <NameReveal text={NAME} onDone={() => setScene('letter')} />}
        {scene === 'letter' && (
          <Letter lines={LETTER} onBurst={(x, y) => burst(x, y, 10)} onDone={() => setScene('galaxy')} />
        )}
        {scene === 'galaxy' && (
          <Galaxy words={GALAXY_WORDS} caption={GALAXY_CAPTION} onBurst={(x, y, n) => burst(x, y, n)} onDone={() => setScene('stars')} />
        )}
        {scene === 'stars' && (
          <Constellation
            hint={STARS_HINT}
            done={STARS_DONE}
            onBurst={(x, y) => burst(x, y, 12)}
            onDone={() => setScene('reasons')}
          />
        )}
        {scene === 'reasons' && (
          <Reasons
            title={REASONS_TITLE}
            items={REASONS}
            onBurst={(x, y) => burst(x, y, 12)}
            onDone={() => setScene('bloom')}
          />
        )}
        {scene === 'bloom' && (
          <Bloom caption={BLOOM_CAPTION} onBurst={(x, y) => burst(x, y, 8)} onDone={() => setScene('catch')} />
        )}
        {scene === 'catch' && (
          <CatchHearts
            title={CATCH_TITLE}
            done={CATCH_DONE}
            onBurst={(x, y) => burst(x, y, 14)}
            onDone={() => setScene('scratch')}
          />
        )}
        {scene === 'scratch' && (
          <ScratchCard
            title={SCRATCH_TITLE}
            secret={SCRATCH_SECRET}
            onBurst={(x, y) => burst(x, y, 6)}
            onDone={() => setScene('ask')}
          />
        )}
        {scene === 'ask' && (
          <Ask
            question={ASK_QUESTION}
            yes={ASK_YES}
            no={ASK_NO}
            pleas={ASK_PLEAS}
            answer={ASK_ANSWER}
            onBurst={(x, y) => burst(x, y, 26)}
            onDone={() => setScene('outro')}
          />
        )}
        {scene === 'outro' && (
          <Letter lines={OUTRO} onBurst={(x, y) => burst(x, y, 10)} onDone={() => setScene('finale')} />
        )}
        {scene === 'finale' && (
          <HeartOfLanguages center={FINALE_CENTER} note={FINALE_NOTE} onBurst={(x, y) => burst(x, y, 18)} />
        )}
      </div>

      {STICKERS[scene] && <Sticker key={`sticker-${scene}-${run}`} pose={STICKERS[scene][0]} side={STICKERS[scene][1]} />}

      <SongPicker options={options} current={song} muted={muted} onPick={pickSong} onMute={toggleMute} />

      {scene === 'finale' && (
        <button type="button" className="stage__replay" onClick={replay}>
          посмотреть ещё раз
        </button>
      )}
    </main>
  )
}
