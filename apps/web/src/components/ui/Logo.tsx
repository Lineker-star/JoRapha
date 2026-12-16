import { useId } from 'react';

const CROSS =
  'M17.2 9h5.6a1.2 1.2 0 0 1 1.2 1.2V16h5.8a1.2 1.2 0 0 1 1.2 1.2v5.6a1.2 1.2 0 0 1-1.2 1.2H24v5.8a1.2 1.2 0 0 1-1.2 1.2h-5.6a1.2 1.2 0 0 1-1.2-1.2V24h-5.8A1.2 1.2 0 0 1 9 22.8v-5.6a1.2 1.2 0 0 1 1.2-1.2H16v-5.8A1.2 1.2 0 0 1 17.2 9Z';

/**
 * JoRapha mark: a white care cross on a royal-blue-to-navy tile, inside a fine gold frame, with a gold "care point".
 * Decorative; the link around it carries the name. Keep in sync with scripts/brand-icons.mjs.
 */
export function LogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  // Own ids: a page shows the mark more than once, and a gradient defined in a hidden copy is not painted.
  const id = useId();
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2f5fe0" />
          <stop offset="0.55" stopColor="#1e3a8a" />
          <stop offset="1" stopColor="#0b1638" />
        </linearGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f3d27a" />
          <stop offset="1" stopColor="#c8941f" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="10" fill={`url(#${id}m)`} />
      <rect
        x="3"
        y="3"
        width="34"
        height="34"
        rx="7.5"
        fill="none"
        stroke={`url(#${id}g)`}
        strokeWidth="1.3"
      />
      <path d={CROSS} fill="#fff" />
      <circle cx="29.6" cy="10.4" r="3.1" fill={`url(#${id}g)`} />
    </svg>
  );
}
