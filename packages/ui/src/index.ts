/**
 * @jorapha/ui — shared design tokens (and, later, components).
 * Tokens only for now: web uses Tailwind 4 and mobile uses NativeWind/Tailwind 3,
 * so class-based components wait until one Tailwind major is chosen.
 */
export const PACKAGE_NAME = '@jorapha/ui' as const;

export const colors = {
  brand: {
    50: '#f0f9ff',
    100: '#e0f2fe',
    500: '#0ea5e9',
    600: '#0277b5',
    700: '#0369a1',
    900: '#0c4a6e',
  },
  gold: {
    500: '#d4a12a',
    600: '#a97c14',
    700: '#86620f',
  },
  ink: {
    900: '#0f172a',
    600: '#475569',
    400: '#94a3b8',
  },
  surface: {
    base: '#ffffff',
    muted: '#eef8fe',
  },
  // OFF-006: one colour per sync state, used by every sync badge.
  sync: {
    pending: '#b45309',
    syncing: '#1d4ed8',
    synced: '#334155',
    rejected: '#b91c1c',
    conflict: '#7e22ce',
  },
} as const;

export const radii = { sm: 6, md: 10, lg: 16 } as const;

/** Minimum touch target in dp/px for low-literacy, small-screen use (PRD §10 accessibility). */
export const MIN_TOUCH_TARGET = 48;
