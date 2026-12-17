const tones = {
  primary:
    'bg-brand-400 text-brand-950 shadow-sm hover:bg-brand-300 active:bg-brand-500 focus-visible:ring-brand-700',
  accent:
    'bg-accent-500 text-white shadow-sm hover:bg-accent-600 active:bg-accent-700 focus-visible:ring-accent-100',
  /** Gold: the one main action of a public page. Dark blue text on gold. */
  gold: 'bg-gold-400 text-brand-950 shadow-sm hover:bg-gold-300 active:bg-gold-500',
  secondary:
    'border border-slate-300 bg-white text-ink-900 hover:border-brand-400 hover:bg-brand-50 active:bg-brand-100',
  ghost: 'text-brand-700 hover:bg-brand-50',
  danger: 'border border-red-300 bg-white text-red-800 hover:bg-red-50',
  light: 'bg-white text-brand-800 shadow-sm hover:bg-brand-50',
};
export type ButtonTone = keyof typeof tones;

/** Shared button look (server and client components). 48 px minimum touch target. */
export function buttonClass(tone: ButtonTone = 'primary', extra = ''): string {
  return `inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-6 py-2 font-bold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${tones[tone]} ${extra}`.trim();
}
