// NativeWind 4 requires Tailwind 3. Colours mirror @jorapha/ui tokens (packages/ui/src/index.ts).
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eff6ff',
          100: '#dbeafe',
          500: '#3b82f6',
          600: '#1d4ed8',
          700: '#1e40af',
          900: '#172554',
        },
        ink: { 900: '#0f172a', 600: '#475569', 400: '#94a3b8' },
      },
      minHeight: { 12: '48px' },
    },
  },
  plugins: [],
};
