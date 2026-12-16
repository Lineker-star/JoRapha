/**
 * @jorapha/ui — shared design tokens (and, later, components).
 * Tokens only for now: web uses Tailwind 4 and mobile uses NativeWind/Tailwind 3,
 * so class-based components wait until one Tailwind major is chosen.
 */
export const PACKAGE_NAME = '@jorapha/ui' as const;

export const colors = {
  brand: {
    50: '#eff6ff',
    100: '#dbeafe',
    500: '#3b82f6',
    600: '#1d4ed8',
    700: '#1e40af',
    900: '#172554',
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
    muted: '#f2f5fb',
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
