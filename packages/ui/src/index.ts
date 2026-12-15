/**
 * @jorapha/ui — shared design tokens (and, later, components).
 * Tokens only for now: web uses Tailwind 4 and mobile uses NativeWind/Tailwind 3,
 * so class-based components wait until one Tailwind major is chosen.
 */
export const PACKAGE_NAME = '@jorapha/ui' as const;

export const colors = {
  brand: {
    50: '#ecfdf5',
    100: '#d1fae5',
    500: '#10b981',
    600: '#047857',
    700: '#065f46',
    900: '#053b2d',
  },
  gold: {
    500: '#c9a063',
    600: '#a17533',
    700: '#8f6527',
  },
  ink: {
    900: '#0f172a',
    600: '#475569',
    400: '#94a3b8',
  },
  surface: {
    base: '#ffffff',
    muted: '#f1f7f4',
  },
  // OFF-006: one colour per sync state, used by every sync badge.
  sync: {
    pending: '#b45309',
    syncing: '#1d4ed8',
    synced: '#15803d',
    rejected: '#b91c1c',
    conflict: '#7e22ce',
  },
} as const;

export const radii = { sm: 6, md: 10, lg: 16 } as const;

/** Minimum touch target in dp/px for low-literacy, small-screen use (PRD §10 accessibility). */
export const MIN_TOUCH_TARGET = 48;
