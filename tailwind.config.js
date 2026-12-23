/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    './shared/**/*.ts',
  ],
  theme: {
    extend: {
      colors: {
        obsidian: '#0B0D12',
        surface: '#141821',
        surfaceHover: '#1A202E',
        viceBg: '#090612',
        viceSurface: '#130D22',
        viceCard: '#19122D',
        vicePink: '#FF2E97',
        viceCyan: '#00F0FF',
        viceGold: '#FF9F43',
        vicePurple: '#B967FF',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
