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
          500: '#0ea5e9',
          600: '#0279b8',
          700: '#0b6c9e',
          900: '#0e5a82',
        },
        ink: { 900: '#0f172a', 600: '#475569', 400: '#94a3b8' },
      },
      minHeight: { 12: '48px' },
    },
  },
  plugins: [],
};
