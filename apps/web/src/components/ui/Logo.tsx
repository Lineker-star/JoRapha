/** JoRapha mark: a care cross inside a rounded square. Decorative; the link around it carries the name. */
export function LogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="jr-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0f9f7a" />
          <stop offset="1" stopColor="#0a5444" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill="url(#jr-mark)" />
      <path d="M16.5 9h7v7.5H31v7h-7.5V31h-7v-7.5H9v-7h7.5Z" fill="#fff" />
      <circle cx="31" cy="9" r="4" fill="#f97316" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}
