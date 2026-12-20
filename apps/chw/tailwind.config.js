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
          500: '#0ea5e9',
          600: '#0277b5',
          700: '#0369a1',
          900: '#0c4a6e',
        },
        ink: { 900: '#0f172a', 600: '#475569', 400: '#94a3b8', 200: '#e2e8f0' },
        gold: { 400: '#e2b443' },
      },
      minHeight: { 12: '48px' },
    },
  },
  plugins: [],
};
