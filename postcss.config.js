import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'

// Resolve scoped component styles and Tailwind utilities at build time.
// The fallback preserves native cursors outside the fine-pointer media query.
const themedCursors = {
  postcssPlugin: 'tonks-cursors',
  Declaration: {
    cursor(decl) {
      if (/^(pointer|grab|grabbing)$/.test(decl.value)) {
        decl.value = `var(--tonks-${decl.value}, ${decl.value})`
      }
    },
  },
}

export default {
  plugins: [tailwindcss(), autoprefixer(), themedCursors],
}
