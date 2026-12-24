import { ChartNoAxesCombined, Package, ShoppingCart, UsersRound } from "lucide-react"

// Each module sits on one of the four diagonal traces leading to the CoreDesk mark.
const modules = [
  { x: 145, y: 132, Icon: Package },
  { x: 555, y: 132, Icon: UsersRound },
  { x: 145, y: 366, Icon: ShoppingCart },
  { x: 555, y: 366, Icon: ChartNoAxesCombined },
]

export function WorkspaceArt() {
  return (
    <svg viewBox="0 0 700 490" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="mesh" width="100" height="56" patternUnits="userSpaceOnUse">
          <path d="M0 28 50 0l50 28-50 28Z" stroke="#76aaff" strokeOpacity=".17" />
          <circle cx="50" cy="0" r="1.8" fill="#8ac2ff" opacity=".55" />
        </pattern>
        <radialGradient id="fade">
          <stop offset=".5" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="edge">
          <ellipse cx="350" cy="249" rx="440" ry="245" fill="url(#fade)" />
        </mask>
        <linearGradient id="plate" x2=".7" y2="1">
          <stop stopColor="#87cbff" />
          <stop offset=".42" stopColor="#478bff" />
          <stop offset="1" stopColor="#1749ea" />
        </linearGradient>
        <linearGradient id="rim">
          <stop stopColor="#4e9dff" />
          <stop offset=".09" stopColor="#295cf7" />
          <stop offset=".47" stopColor="#1436c5" />
          <stop offset=".5" stopColor="#5995ff" />
          <stop offset=".54" stopColor="#2357ec" />
          <stop offset=".92" stopColor="#528eff" />
          <stop offset="1" stopColor="#a9e4ff" />
        </linearGradient>
        <linearGradient id="glass" x1="0" y1="1" x2=".95" y2=".1">
          <stop stopColor="#1331b0" />
          <stop offset=".57" stopColor="#387cff" stopOpacity=".4" />
          <stop offset="1" stopColor="#62bbff" />
        </linearGradient>
        <linearGradient id="tile" x2=".25" y2="1">
          <stop stopColor="#274e9a" />
          <stop offset="1" stopColor="#102756" />
        </linearGradient>
        <filter id="light" x="-60%" y="-100%" width="220%" height="300%">
          <feGaussianBlur stdDeviation="10" />
        </filter>
        <path
          id="surface"
          d="M-122-12-22-68Q0-80 22-68L122-12Q144 0 122 12L22 68Q0 80-22 68L-122 12Q-144 0-122-12Z"
        />
        <path
          id="side"
          d="M-133 0Q-133 6-122 12L-22 68Q0 80 22 68L122 12Q133 6 133 0V14Q133 20 122 26L22 82Q0 94-22 82L-122 26Q-133 20-133 14Z"
        />
        <g id="layer">
          <use href="#side" fill="url(#rim)" stroke="#78baff" strokeWidth="1.3" />
          <use href="#surface" fill="url(#glass)" stroke="#a4dbff" strokeWidth="1.6" />
          <use href="#surface" transform="scale(.9)" stroke="#a0d8ff" strokeOpacity=".48" />
        </g>
        <g id="trace">
          <path d="M0 0 205 117h68q12 0 23 7l100 57" stroke="#75abff" strokeWidth="1.4" />
          <path
            d="M75 67 190 133h65q12 0 23 6l72 41"
            stroke="#80bdff"
            opacity=".62"
            strokeDasharray="3 5"
          />
          <circle cx="143" cy="81.6" r="6" fill="#479aff" opacity=".4" />
          <circle cx="143" cy="81.6" r="2.7" fill="#d7faff" />
          <circle cx="275" cy="117" r="3" fill="#95dfff" />
        </g>
      </defs>
      <g mask="url(#edge)">
        <path fill="url(#mesh)" d="M0 0h700v490H0z" />
        <g transform="translate(350 249)">
          <use href="#trace" />
          <use href="#trace" transform="scale(-1 1)" />
          <use href="#trace" transform="scale(1 -1)" />
          <use href="#trace" transform="scale(-1 -1)" />
          <use
            href="#surface"
            transform="translate(0 70) scale(1.36)"
            stroke="#639dff"
            opacity=".5"
          />
          <use
            href="#surface"
            transform="translate(0 70) scale(1.58)"
            stroke="#8ecaff"
            opacity=".45"
            strokeDasharray="4 6"
          />
        </g>
      </g>
      <g transform="translate(350 183)">
        <use href="#surface" transform="translate(0 140)" fill="#10259d" filter="url(#light)" />
        <use href="#layer" y="118" />
        <use href="#surface" y="96" fill="#60d3ff" filter="url(#light)" opacity=".6" />
        <use href="#layer" y="59" />
        <use href="#surface" y="38" fill="#72caff" filter="url(#light)" />
        <use href="#side" fill="url(#rim)" stroke="#9bdfff" strokeWidth="1.5" />
        <use href="#surface" fill="url(#plate)" stroke="#d4f3ff" strokeWidth="2" />
        <path
          fill="white"
          d="M-43-16 0-36 43-16 0 4ZM-43-8 0 12 43-8V3L0 23-43 3ZM-43 11 0 31 43 11V22L0 42-43 22Z"
        />
      </g>
      {modules.map(({ x, y, Icon }) => (
        <g key={x + ":" + y} transform={`translate(${x} ${y})`}>
          <rect x="-34" y="-30" width="68" height="68" rx="18" fill="#08183f" />
          <rect
            x="-34"
            y="-34"
            width="68"
            height="68"
            rx="18"
            fill="url(#tile)"
            stroke="#669cfa"
            strokeWidth="1.4"
          />
          <Icon x="-16" y="-16" size={32} color="#d7ecff" strokeWidth={1.65} />
        </g>
      ))}
    </svg>
  )
}
