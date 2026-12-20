import { Icon, type IconName } from './Icon';

/**
 * Our own drawing for page banners, in place of stock photos of staff: the page's icon on a white tile, a gold
 * ring, soft circles and a dot grid, with two small chips. Purely decorative, hidden from screen readers;
 * the caller positions it (relative or absolute).
 */
export function HeaderArt({ icon, className = '' }: { icon: IconName; className?: string }) {
  return (
    <div aria-hidden="true" className={`pointer-events-none h-48 w-72 ${className}`}>
      <span className="absolute top-1/2 left-1/2 h-60 w-60 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/45" />
      <span className="absolute top-1/2 left-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-dashed border-gold-300/80" />
      <svg
        viewBox="0 0 80 48"
        className="absolute top-2 right-0 h-16 w-28 text-brand-400/60"
        fill="currentColor"
      >
        {Array.from({ length: 24 }, (_, i) => (
          <circle key={i} cx={4 + (i % 8) * 10} cy={4 + Math.floor(i / 8) * 14} r="2" />
        ))}
      </svg>
      <span className="absolute top-1/2 left-1/2 flex h-24 w-24 -translate-x-1/2 -translate-y-1/2 rotate-[-6deg] items-center justify-center rounded-[1.75rem] bg-white text-brand-600 shadow-lift ring-1 ring-brand-100">
        <Icon name={icon} className="h-11 w-11" />
      </span>
      <span className="absolute top-6 left-8 flex h-10 w-10 items-center justify-center rounded-2xl bg-gold-400 text-brand-950 shadow-card">
        <Icon name="check" className="h-5 w-5" />
      </span>
      <span className="absolute right-10 bottom-5 flex h-11 w-11 items-center justify-center rounded-full bg-brand-500 text-white shadow-card">
        <Icon name="heart" className="h-5 w-5" />
      </span>
      <span className="absolute bottom-8 left-4 h-3 w-3 rounded-full bg-gold-300" />
      <span className="absolute top-4 right-24 h-2 w-2 rounded-full bg-brand-500" />
    </div>
  );
}
