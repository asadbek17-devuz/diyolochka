import './Sticker.css'

const HEART = 'M0 9C-11 1-13-6-8-10c3-2.500 6.500-1 8 2 1.500-3 5-4.500 8-2 5 4 3 11-8 19z'

// An original animated sticker: a small cream kitten with six moods.
// pose: 'wave' | 'shy' | 'love' | 'kiss' | 'dance' | 'hug'
export default function Sticker({ pose = 'wave', side = 'left' }) {
  const eyesClosed = pose === 'kiss' || pose === 'shy' || pose === 'hug'
  return (
    <div className={`sticker sticker--${pose} sticker--${side}`} aria-hidden="true">
      <svg viewBox="0 0 200 200">
        {/* things floating around the kitten */}
        {pose === 'love' && (
          <g className="sticker__orbit">
            <path d={HEART} transform="translate(46 44) scale(0.9)" className="sticker__heart" />
            <path d={HEART} transform="translate(154 40) scale(0.7)" className="sticker__heart sticker__heart--pale" />
            <path d={HEART} transform="translate(100 22) scale(0.6)" className="sticker__heart" />
          </g>
        )}
        {pose === 'kiss' && (
          <g>
            <path d={HEART} className="sticker__heart sticker__fly sticker__fly--1" />
            <path d={HEART} className="sticker__heart sticker__heart--pale sticker__fly sticker__fly--2" />
            <path d={HEART} className="sticker__heart sticker__fly sticker__fly--3" />
          </g>
        )}
        {pose === 'dance' && (
          <g className="sticker__sparks">
            <path d="M34 60l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" />
            <path d="M168 52l2.500 6.500 6.500 2.500-6.500 2.500-2.500 6.500-2.500-6.500-6.500-2.500 6.500-2.500z" />
            <path d="M160 150l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
          </g>
        )}

        <g className="sticker__body">
          {/* tail */}
          <path className="sticker__tail" d="M150 150c22 0 30-20 20-36" />
          {/* ears */}
          <path className="sticker__fur" d="M52 82L48 38l40 24z" />
          <path className="sticker__fur" d="M148 82l4-44-40 24z" />
          <path className="sticker__ear" d="M59 70l-3-20 19 12z" />
          <path className="sticker__ear" d="M141 70l3-20-19 12z" />
          {/* body */}
          <ellipse className="sticker__fur" cx="100" cy="122" rx="66" ry="58" />
          {/* cheeks */}
          <ellipse className="sticker__blush" cx="60" cy="128" rx="13" ry="8" />
          <ellipse className="sticker__blush" cx="140" cy="128" rx="13" ry="8" />
          {/* eyes */}
          {pose === 'love' ? (
            <g className="sticker__lovey">
              <path d={HEART} transform="translate(74 108) scale(1.05)" className="sticker__heart" />
              <path d={HEART} transform="translate(126 108) scale(1.05)" className="sticker__heart" />
            </g>
          ) : eyesClosed ? (
            <g className="sticker__line">
              <path d="M64 110q10 9 20 0" />
              <path d="M116 110q10 9 20 0" />
            </g>
          ) : (
            <g className="sticker__eyes">
              <ellipse cx="74" cy="108" rx="8" ry="10" />
              <ellipse cx="126" cy="108" rx="8" ry="10" />
              <circle cx="77" cy="104" r="3" className="sticker__glint" />
              <circle cx="129" cy="104" r="3" className="sticker__glint" />
            </g>
          )}
          {/* nose and mouth */}
          <path className="sticker__nose" d="M96 121h8l-4 5z" />
          {pose === 'kiss' ? (
            <circle className="sticker__line" cx="100" cy="134" r="4" />
          ) : (
            <path className="sticker__line" d="M90 130q5 6 10 0q5 6 10 0" />
          )}
          {/* paws and what they hold */}
          {pose === 'hug' && <path d={HEART} transform="translate(100 150) scale(3.1)" className="sticker__heart sticker__pulse" />}
          {pose === 'shy' ? (
            <g>
              <ellipse className="sticker__fur" cx="76" cy="134" rx="15" ry="12" />
              <ellipse className="sticker__fur" cx="124" cy="134" rx="15" ry="12" />
            </g>
          ) : pose === 'wave' ? (
            <g>
              <ellipse className="sticker__fur" cx="72" cy="164" rx="14" ry="10" />
              <ellipse className="sticker__fur sticker__wave" cx="160" cy="96" rx="12" ry="15" />
            </g>
          ) : pose === 'dance' ? (
            <g>
              <ellipse className="sticker__fur" cx="38" cy="100" rx="12" ry="15" />
              <ellipse className="sticker__fur" cx="162" cy="100" rx="12" ry="15" />
            </g>
          ) : (
            <g>
              <ellipse className="sticker__fur" cx="70" cy="160" rx="14" ry="10" />
              <ellipse className="sticker__fur" cx="130" cy="160" rx="14" ry="10" />
            </g>
          )}
        </g>
      </svg>
    </div>
  )
}
