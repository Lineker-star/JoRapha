const tones = {
  primary:
    'bg-gradient-to-b from-brand-600 to-brand-700 text-white shadow-glow hover:from-brand-700 hover:to-brand-800 active:to-brand-900 focus-visible:ring-brand-700',
  accent:
    'bg-accent-500 text-white shadow-sm hover:bg-accent-600 active:bg-accent-700 focus-visible:ring-accent-100',
  secondary:
    'border border-slate-300 bg-white text-ink-900 hover:border-brand-400 hover:bg-brand-50 active:bg-brand-100',
  ghost: 'text-brand-700 hover:bg-brand-50',
  danger: 'border border-red-300 bg-white text-red-800 hover:bg-red-50',
  light: 'bg-white text-brand-800 shadow-sm hover:bg-brand-50',
  dark: 'bg-ink-900 text-white shadow-sm hover:bg-slate-800 active:bg-black',
};
export type ButtonTone = keyof typeof tones;

/** Shared button look (server and client components). 48 px minimum touch target. */
export function buttonClass(tone: ButtonTone = 'primary', extra = ''): string {
  return `inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 py-2 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${tones[tone]} ${extra}`.trim();
}
