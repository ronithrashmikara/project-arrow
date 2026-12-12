/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Project Arrow Brand Colors
        brand: {
          // Backgrounds
          midnight: "#F3F6F3",        // Soft page background
          forest: {
            deep: "#FFFFFF",          // Card surface
            shadow: "#EAF1EB",        // Soft raised surface
          },
          teal: {
            atmospheric: "#D6E1D8",   // Quiet border
            mountain: "#C7D5CA",      // Standard border
            misty: "#708477",         // Secondary text
          },
          // Primary Accents & CTAs
          emerald: {
            electric: "#16764F",      // Primary action
            fresh: "#216C49",         // Hover action
            mint: "#28704E",          // Accent text
          },
          // Surfaces & Soft Highlights
          seaglass: "#5C6E63",        // Muted text
          // Low-confidence warnings / HITL alerts
          gold: {
            sunset: "#87510D",         // Warm warning
          },
          copper: {
            warm: "#A24C36",          // Error text
          },
          // Typography
          white: "#203129",           // Primary text
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      boxShadow: {
        'glow-emerald': '0 0 18px rgba(22, 118, 79, 0.12)',
        'glow-gold': '0 0 18px rgba(135, 81, 13, 0.10)',
      },
    },
  },
  plugins: [],
}
