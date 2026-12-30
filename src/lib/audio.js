// Music: plays an mp3 from public/music/, or a soft generated music-box loop when there is none.

let ctx = null
let master = null
let el = null
let timer = null
let muted = false
const VOLUME = 0.85

// A gentle original loop: four bars, one arpeggiated chord per bar.
const BARS = [
  [220.0, 261.63, 329.63, 440.0, 523.25, 440.0, 329.63, 261.63], // Am
  [174.61, 220.0, 261.63, 349.23, 440.0, 349.23, 261.63, 220.0], // F
  [130.81, 196.0, 261.63, 329.63, 392.0, 329.63, 261.63, 196.0], // C
  [196.0, 246.94, 293.66, 392.0, 493.88, 392.0, 293.66, 246.94], // G
]
const STEP = 0.34 // seconds per note

function pluck(freq, t, gain) {
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq * 2
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6)
  osc.connect(g).connect(master)
  osc.start(t)
  osc.stop(t + 1.7)
}

function pad(freq, t, dur) {
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.value = freq
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(0.05, t + dur * 0.4)
  g.gain.linearRampToValueAtTime(0, t + dur)
  osc.connect(g).connect(master)
  osc.start(t)
  osc.stop(t + dur + 0.05)
}

function startSynth() {
  if (!ctx || timer) return
  let bar = 0
  let next = ctx.currentTime + 0.1
  const barLen = STEP * 8
  const schedule = () => {
    // keep about one second scheduled ahead
    while (next < ctx.currentTime + 1.2) {
      const notes = BARS[bar % BARS.length]
      pad(notes[0], next, barLen)
      pad(notes[2], next, barLen)
      notes.forEach((f, i) => pluck(f, next + i * STEP, i === 0 ? 0.16 : 0.1))
      next += barLen
      bar += 1
    }
  }
  schedule()
  timer = setInterval(schedule, 300)
}

function stopSynth() {
  clearInterval(timer)
  timer = null
  if (master && ctx) {
    // drop the old output so already scheduled notes go silent, then make a fresh one
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.05)
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 0.5
    master.connect(ctx.destination)
  }
}

function stopSong() {
  if (!el) return
  el.pause()
  el.src = ''
  el = null
}

// Which of the given tracks really exist as audio files (resolves to a list of ids).
export async function findTracks(tracks) {
  const found = await Promise.all(
    tracks.map(async (t) => {
      try {
        const r = await fetch(`./${t.file}`, { method: 'HEAD' })
        const type = r.headers.get('content-type') || ''
        return r.ok && type.startsWith('audio') ? t.id : null
      } catch {
        return null
      }
    }),
  )
  return found.filter(Boolean)
}

// Plays a track ({ file, start }) or, with null, the generated melody.
// Call it from inside a tap/click handler.
export function playMusic(track) {
  if (!ctx) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext
      ctx = new AC()
      master = ctx.createGain()
      master.gain.value = muted ? 0 : 0.5
      master.connect(ctx.destination)
    } catch {
      ctx = null
    }
  }
  ctx?.resume?.()
  stopSong()
  stopSynth()

  if (!track) {
    startSynth()
    return
  }

  const a = new Audio(`./${track.file}`)
  el = a
  let fellBack = false
  const fallback = () => {
    if (fellBack || el !== a) return
    fellBack = true
    el = null
    startSynth()
  }
  a.loop = true
  a.volume = 0
  a.muted = muted
  a.addEventListener('error', fallback)
  if (track.start) {
    a.addEventListener('loadedmetadata', () => {
      a.currentTime = track.start
    }, { once: true })
    // when the song ends, come back to the same moment instead of the very beginning
    a.loop = false
    a.addEventListener('ended', () => {
      a.currentTime = track.start
      a.play().catch(() => {})
    })
  }
  a.play()
    .then(() => {
      // fade in over ~2s
      const t0 = performance.now()
      const fade = () => {
        if (el !== a) return
        const k = Math.min(1, (performance.now() - t0) / 2000)
        a.volume = VOLUME * k
        if (k < 1) requestAnimationFrame(fade)
      }
      fade()
    })
    .catch(fallback)
}

export function setMuted(value) {
  muted = value
  if (el) el.muted = value
  if (master && ctx) master.gain.setTargetAtTime(value ? 0 : 0.5, ctx.currentTime, 0.08)
}
