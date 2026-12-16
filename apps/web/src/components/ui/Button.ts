const tones = {
  primary:
    'bg-brand-700 text-white shadow-sm hover:bg-brand-800 active:bg-brand-900 focus-visible:ring-brand-700',
  accent:
    'bg-accent-500 text-white shadow-sm hover:bg-accent-600 active:bg-accent-700 focus-visible:ring-accent-100',
  /** Gold on navy: for the main action on a dark band. Navy text on gold (9.1:1). */
  gold: 'bg-gold-400 text-brand-950 shadow-sm hover:bg-gold-300 active:bg-gold-500',
  secondary:
    'border border-slate-300 bg-white text-ink-900 hover:border-brand-400 hover:bg-brand-50 active:bg-brand-100',
  ghost: 'text-brand-700 hover:bg-brand-50',
  danger: 'border border-red-300 bg-white text-red-800 hover:bg-red-50',
  light: 'bg-white text-brand-800 shadow-sm hover:bg-brand-50',
  /** Outline on navy. */
  onDark: 'border border-white/40 text-white hover:border-white hover:bg-white/10',
  dark: 'bg-brand-950 text-white shadow-sm hover:bg-brand-900 active:bg-black',
};
export type ButtonTone = keyof typeof tones;

/** Shared button look (server and client components). 48 px minimum touch target. */
export function buttonClass(tone: ButtonTone = 'primary', extra = ''): string {
  return `inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-6 py-2 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${tones[tone]} ${extra}`.trim();
}
