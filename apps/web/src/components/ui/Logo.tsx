import { useId } from 'react';

/**
 * JoRapha mark: a care cross in a rounded square, deep sky blue to light sky blue, with a soft light arc and the
 * orange "care point". Decorative; the link around it carries the name. Keep in sync with scripts/brand-icons.mjs.
 */
export function LogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  // Own ids: a page shows the mark more than once, and a gradient defined in a hidden copy is not painted.
  const id = useId();
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7dd3fc" />
          <stop offset="0.45" stopColor="#0ea5e9" />
          <stop offset="1" stopColor="#0279b8" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.45" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${id}m)`} />
      <path d="M2 14C9 6 24 3 38 8V11C38 5 33 2 29 2H11C6 2 2 6 2 11Z" fill={`url(#${id}s)`} />
      <path
        d="M17.2 9h5.6a1.2 1.2 0 0 1 1.2 1.2V16h5.8a1.2 1.2 0 0 1 1.2 1.2v5.6a1.2 1.2 0 0 1-1.2 1.2H24v5.8a1.2 1.2 0 0 1-1.2 1.2h-5.6a1.2 1.2 0 0 1-1.2-1.2V24h-5.8A1.2 1.2 0 0 1 9 22.8v-5.6a1.2 1.2 0 0 1 1.2-1.2H16v-5.8A1.2 1.2 0 0 1 17.2 9Z"
        fill="#fff"
      />
      <circle cx="31" cy="9" r="4" fill="#f97316" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}
