/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        discord: {
          darkest: '#111214',
          rail: '#1e1f22',
          sidebar: '#2b2d31',
          main: '#313338',
          card: '#232428',
          hover: '#35373c',
          active: '#404249',
          blurple: '#5865F2',
          blurpleHover: '#4752C4',
          green: '#23a55a',
          yellow: '#f0b232',
          red: '#f23f43'
        }
      }
    }
  },
  plugins: []
};

