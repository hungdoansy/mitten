/** The glove: an arched palm, a capsule thumb folded into it, on a 64-unit grid. */
const GLOVE = "M22 45V41.08L11.96 31.04A5 5 0 0 1 19.04 23.96L22 26.92V21A12 12 0 0 1 46 21V45Z"

/**
 * mitten's mark: a white glove with a cream cuff on a red tile. Each copy on a page needs its own
 * `id`, since the gradients are referenced by id.
 */
export function LogoMark({ size = 28, id, className }: { size?: number; id: string; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff7a6c" />
          <stop offset="1" stopColor="#d4372d" />
        </linearGradient>
        <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${id}-fill)`} />
      <rect width="64" height="64" rx="16" fill={`url(#${id}-sheen)`} />
      <g transform="translate(10.8 9) scale(0.7)">
        <path d={GLOVE} fill="#fff" />
        <rect x="20" y="47.5" width="28" height="9" rx="2.5" fill="#f3e8d6" />
      </g>
    </svg>
  )
}
