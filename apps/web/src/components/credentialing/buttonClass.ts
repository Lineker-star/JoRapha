const tones = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700',
  secondary: 'border border-slate-300 text-ink-900 hover:bg-surface-muted',
  danger: 'border border-red-300 text-red-800 hover:bg-red-50',
};
export type ButtonTone = keyof typeof tones;

/** Shared button look; in its own file so server and client components can both call it. */
export function buttonClass(tone: ButtonTone = 'primary'): string {
  return `min-h-12 rounded-lg px-4 font-semibold disabled:opacity-60 ${tones[tone]}`;
}
