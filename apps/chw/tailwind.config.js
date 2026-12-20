// NativeWind 4 requires Tailwind 3. Colours mirror @jorapha/ui tokens (packages/ui/src/index.ts).
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f0f9ff',
          100: '#e0f2fe',
          200: '#bae6fd',
          300: '#7dd3fc',
          400: '#38bdf8',
          500: '#0ea5e9',
          600: '#0277b5',
          700: '#0369a1',
          800: '#075985',
          900: '#0c4a6e',
          950: '#082f49',
        },
        gold: { 100: '#f8ecc7', 400: '#e2b443', 700: '#86620f' },
        ink: {
          50: '#f8fafc',
          100: '#eef2f7',
          200: '#cbd5e1',
          300: '#a3b1c2',
          400: '#94a3b8',
          600: '#475569',
          700: '#334155',
          900: '#0f172a',
        },
      },
      minHeight: { 12: '48px' },
    },
  },
  plugins: [],
};
