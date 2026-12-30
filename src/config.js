// Everything personal lives here. Change the name or the lines and rebuild.
export const NAME = 'Диёрахон'

// The letter, one screen per entry. Words between *stars* glow in the accent color.
export const LETTER = [
  'Я долго искал слова.',
  'Но рядом с тобой они *теряются*.',
  'Когда ты улыбаешься, мой мир становится *тише и светлее*.',
]

// Galaxy scene: every tap gathers the stars into the next word, then into a heart.
export const GALAXY_WORDS = ['Диёрахон', 'солнышко', 'принцессочка', 'королева', 'любимая', 'Диёш', 'Я тебя люблю']
// the line under the heart at the end of that scene
export const GALAXY_CAPTION = 'Вся моя вселенная это ты'

// Night garden scene
export const BLOOM_CAPTION = 'Рядом с тобой всё расцветает'

// Connect-the-stars scene
export const STARS_HINT = 'Соедини звёзды'
export const STARS_DONE = 'Даже звёзды складываются в сердце, когда я думаю о тебе'

// Swipeable cards
export const REASONS_TITLE = 'За что я тебя люблю'
export const REASONS = [
  'За твою улыбку, от которой всё плохое *исчезает*.',
  'За твой смех. Я готов слушать его *вечно*.',
  'За то, какая ты *настоящая*.',
  'За твои глаза. В них я *пропал* сразу.',
  'За то, что рядом с тобой я становлюсь *лучше*.',
  'Просто за то, что ты *есть*.',
]

// Mini game: catch the floating hearts
export const CATCH_TITLE = 'Поймай моё сердце'
export const CATCH_DONE = 'Хотя ты поймала его уже давно'

// The question with the runaway "no"
export const ASK_QUESTION = 'Ты меня любишь?'
export const ASK_YES = 'Да'
export const ASK_NO = 'Нет'
export const ASK_PLEAS = ['точно?', 'подумай ещё', 'не верю', 'эта кнопка сломана', 'попробуй другую', 'я подожду']
export const ASK_ANSWER = 'А я тебя сильнее'

// Scratch card
export const SCRATCH_TITLE = 'Сотри звёздную пыль'
export const SCRATCH_SECRET = 'Ты лучшее, что со мной случилось'

// Last words before the finale
export const OUTRO = [
  'Ты моё самое *красивое совпадение*.',
  'Одного языка мне мало, чтобы это сказать.',
  'Поэтому я скажу на *ста*.',
]

export const FINALE_CENTER = 'Я тебя люблю'
export const FINALE_NOTE = 'на 100 языках, и на каждом это правда'

// The songs. Each mp3 goes in public/music/ with the file name below; the first one found plays by default.
// start = the second it begins from (set it to the part you like most).
// If the file is missing, a soft generated melody plays instead.
export const TRACKS = [
  { id: 'bosanova', title: 'Баста · Босанова', file: 'music/basta-bosanova.mp3', start: 65 },
  { id: 'lyublyu', title: 'Я тебя люблю', file: 'music/ya-tebya-lyublyu.mp3', start: 0 },
]
export const MELODY_TITLE = 'Нежная мелодия'
