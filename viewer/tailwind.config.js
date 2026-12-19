/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['ui-sans-serif', 'Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', '"Helvetica Neue"', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', '"SF Mono"', 'Menlo', 'Consolas', '"Liberation Mono"', 'monospace'],
      },
      colors: {
        bg: '#0b0f0d',
        s1: '#111613',
        s2: '#161c19',
        s3: '#1c2420',
        line: 'rgba(255,255,255,0.08)',
        line2: 'rgba(255,255,255,0.14)',
        fg: '#f0f5f1',
        mute: '#8da295',
        dim: '#6f8276',
        accent: '#5eead4',
      },
      fontSize: { '2xs': ['10.5px', '14px'], xs: ['11.5px', '16px'], sm: ['12.5px', '18px'], base: ['13.5px', '20px'] },
      boxShadow: { pop: '0 8px 30px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.06)' },
    },
  },
  plugins: [],
};
