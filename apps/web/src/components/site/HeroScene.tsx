/**
 * The landing page picture: our own drawing, so no photo rights and no real person. A phone with a visit, in front of
 * hills where a home, a health centre and a pharmacy are linked. It holds no words, so it needs no translation; the
 * description comes in as `label`.
 */
export function HeroScene({ label, className }: { label: string; className?: string }) {
  return (
    <svg viewBox="0 0 560 540" role="img" aria-label={label} className={className}>
      <defs>
        <linearGradient id="hs-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#bae6fd" />
          <stop offset="1" stopColor="#f0f9ff" />
        </linearGradient>
        <linearGradient id="hs-sun" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff0c2" />
          <stop offset="1" stopColor="#f5c451" />
        </linearGradient>
        <linearGradient id="hs-phone" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7dd3fc" />
          <stop offset="1" stopColor="#0ea5e9" />
        </linearGradient>
        <clipPath id="hs-frame">
          <path d="M280 14c150 0 262 92 262 250s-96 262-262 262S18 424 18 264 130 14 280 14Z" />
        </clipPath>
      </defs>

      <g clipPath="url(#hs-frame)">
        <rect width="560" height="540" fill="url(#hs-sky)" />
        <circle cx="428" cy="118" r="74" fill="#fff7dd" />
        <circle cx="428" cy="118" r="48" fill="url(#hs-sun)" />
        <g fill="#fff" className="drift">
          <path d="M84 128a24 24 0 0 1 45-12 19 19 0 0 1 31 15 15 15 0 0 1-3 29H88a16 16 0 0 1-4-32Z" />
          <path
            d="M300 74a17 17 0 0 1 32-8 14 14 0 0 1 22 10 11 11 0 0 1-2 21h-49a12 12 0 0 1-3-23Z"
            opacity="0.85"
          />
        </g>
        {/* Hills, far to near */}
        <path d="M0 300c90-70 170-60 250-18s190 40 310-40v300H0Z" fill="#cdeafc" />
        <path d="M0 362c110-64 210-40 310-8s170 24 250-22v210H0Z" fill="#a5dbfa" />
        <path d="M0 446c130-52 260-40 360-12s140 18 200-4v112H0Z" fill="#7dd3fc" />
        <path
          d="M250 540c-10-60 40-74 96-92s88-44 78-86"
          fill="none"
          stroke="#f0f9ff"
          strokeWidth="16"
          strokeLinecap="round"
        />
      </g>

      {/* What links them */}
      <path
        d="M106 300C136 214 208 176 280 176s150 34 176 92"
        fill="none"
        stroke="#e2a520"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray="2 13"
      />

      {/* Home */}
      <g>
        <rect x="66" y="334" width="86" height="60" rx="5" fill="#fff" />
        <path
          d="m54 340 55-44 55 44Z"
          fill="#f5c451"
          stroke="#f5c451"
          strokeWidth="7"
          strokeLinejoin="round"
        />
        <rect x="98" y="358" width="22" height="36" rx="3" fill="#0ea5e9" />
        <rect x="76" y="352" width="14" height="14" rx="2" fill="#bae6fd" />
        <rect x="128" y="352" width="14" height="14" rx="2" fill="#bae6fd" />
      </g>

      {/* Health centre */}
      <g>
        <rect x="404" y="296" width="116" height="80" rx="6" fill="#fff" />
        <rect x="396" y="286" width="132" height="15" rx="6" fill="#0ea5e9" />
        <circle cx="462" cy="272" r="22" fill="#fff" stroke="#38bdf8" strokeWidth="4" />
        <path d="M458 261h8v7h7v8h-7v7h-8v-7h-7v-8h7Z" fill="#0277b5" />
        <rect x="450" y="338" width="26" height="38" rx="3" fill="#38bdf8" />
        {[416, 490].map((x) => (
          <g key={x} fill="#bae6fd">
            <rect x={x} y="314" width="18" height="15" rx="2" />
            <rect x={x} y="342" width="18" height="15" rx="2" />
          </g>
        ))}
      </g>

      {/* Pharmacy */}
      <g>
        <rect x="412" y="418" width="88" height="56" rx="5" fill="#fff" />
        <path d="M404 418h104l-8-22h-88Z" fill="#f5c451" />
        <g transform="rotate(-38 456 446)">
          <rect x="436" y="437" width="40" height="18" rx="9" fill="#bae6fd" />
          <path d="M445 437h11v18h-11a9 9 0 0 1 0-18Z" fill="#0ea5e9" />
        </g>
      </g>

      {/* Trees */}
      {[
        [180, 372, 1],
        [38, 392, 0.8],
        [380, 360, 0.8],
      ].map(([x, y, k]) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${k})`}>
          <rect x="-3" y="0" width="6" height="28" rx="3" fill="#0369a1" opacity="0.6" />
          <circle cy="-10" r="20" fill="#38bdf8" />
          <circle cx="-7" cy="-16" r="8" fill="#7dd3fc" />
        </g>
      ))}

      {/* Phone */}
      <g>
        <rect
          x="198"
          y="170"
          width="172"
          height="330"
          rx="32"
          fill="#0c4a6e"
          opacity="0.14"
          transform="translate(8 12)"
        />
        <rect x="198" y="170" width="172" height="330" rx="32" fill="url(#hs-phone)" />
        <rect x="207" y="179" width="154" height="312" rx="25" fill="#fff" />
        <rect x="262" y="188" width="44" height="8" rx="4" fill="#e0f2fe" />
        {/* Logo and greeting */}
        <rect x="221" y="210" width="26" height="26" rx="7" fill="#38a9ec" />
        <path d="M231 215h6v5h5v6h-5v5h-6v-5h-5v-6h5Z" fill="#fff" />
        <rect x="256" y="213" width="62" height="8" rx="4" fill="#0c4a6e" />
        <rect x="256" y="227" width="42" height="6" rx="3" fill="#bae6fd" />
        {/* The visit */}
        <rect x="221" y="250" width="126" height="82" rx="14" fill="#bae6fd" />
        <rect x="231" y="261" width="34" height="38" rx="8" fill="#fff" />
        <rect x="231" y="261" width="34" height="11" rx="5" fill="#f5c451" />
        <rect x="240" y="279" width="16" height="11" rx="3" fill="#0369a1" />
        <rect x="274" y="264" width="58" height="8" rx="4" fill="#0c4a6e" />
        <rect x="274" y="279" width="42" height="6" rx="3" fill="#0277b5" opacity="0.6" />
        <rect x="231" y="308" width="60" height="14" rx="7" fill="#fff" />
        <circle cx="331" cy="315" r="9" fill="#0277b5" />
        <path
          d="m327 315 3 3 5-6"
          fill="none"
          stroke="#fff"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Shortcuts */}
        {[
          [221, 344, '#e0f2fe', '#0ea5e9'],
          [288, 344, '#fdf0cb', '#e2a520'],
          [221, 396, '#fdf0cb', '#e2a520'],
          [288, 396, '#e0f2fe', '#0ea5e9'],
        ].map(([x, y, fill, dot]) => (
          <g key={`${x}-${y}`}>
            <rect x={x} y={y} width="59" height="44" rx="11" fill={fill as string} />
            <circle cx={Number(x) + 15} cy={Number(y) + 16} r="6" fill={dot as string} />
            <rect
              x={Number(x) + 10}
              y={Number(y) + 29}
              width="34"
              height="5"
              rx="2.5"
              fill="#0c4a6e"
              opacity="0.35"
            />
          </g>
        ))}
        <rect x="221" y="452" width="126" height="24" rx="12" fill="#f0f9ff" />
        {[243, 284, 325].map((x) => (
          <circle key={x} cx={x} cy="464" r="5" fill={x === 284 ? '#0ea5e9' : '#bae6fd'} />
        ))}
      </g>
    </svg>
  );
}
