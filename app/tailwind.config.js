/** @type {import('tailwindcss').Config} */
module.exports = {
    // tema é a classe .dark no <html> (App.tsx/Settings), não a preferência do OS
    darkMode: 'class',
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                // Valores em CSS vars (index.css) — tema light/dark troca via classe .dark
                koema: {
                    bg: 'rgb(var(--k-bg) / <alpha-value>)',
                    surface: 'rgb(var(--k-surface) / <alpha-value>)',
                    side: 'rgb(var(--k-side) / <alpha-value>)',
                    text: 'rgb(var(--k-text) / <alpha-value>)',
                    muted: 'rgb(var(--k-muted) / <alpha-value>)',
                    faint: 'rgb(var(--k-faint) / <alpha-value>)',
                    surface2: 'rgb(var(--k-surface-2) / <alpha-value>)',
                    violet: 'rgb(var(--k-violet) / <alpha-value>)',
                    accent: 'rgb(var(--k-accent) / <alpha-value>)',
                    glow: 'rgb(var(--k-glow) / <alpha-value>)',
                    // hairline/fill neutro: preto no light, branco no dark (index.css --k-line)
                    line: 'rgb(var(--k-line) / <alpha-value>)',
                    // semânticos de estado (invertem no dark pra manter contraste)
                    ok: 'rgb(var(--k-ok) / <alpha-value>)',
                    warn: 'rgb(var(--k-warn) / <alpha-value>)',
                    danger: 'rgb(var(--k-danger) / <alpha-value>)'
                }
            },
            fontSize: {
                'k-xs': ['var(--k-fs-xs)', '1.45'], 'k-sm': ['var(--k-fs-sm)', '1.5'], 'k-md': ['var(--k-fs-md)', '1.5'],
                'k-lg': ['var(--k-fs-lg)', '1.35'], 'k-xl': ['var(--k-fs-xl)', '1.25'], 'k-2xl': ['var(--k-fs-2xl)', '1.15'],
            },
            borderRadius: { 'k-sm': 'var(--k-r-sm)', 'k-md': 'var(--k-r-md)', 'k-lg': 'var(--k-r-lg)' },
            boxShadow: { k1: 'var(--k-shadow-1)', k2: 'var(--k-shadow-2)' },
            fontFamily: {
                // 'Variable' = pacotes @fontsource-variable importados no main.tsx
                sans: ['Inter Variable', 'Inter', 'Segoe UI Variable Text', 'Segoe UI', 'system-ui', 'sans-serif'],
                mono: ['JetBrains Mono Variable', 'JetBrains Mono', 'Cascadia Mono', 'Consolas', 'monospace'],
            },
            animation: {
                'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
                'glow': 'glow 2s ease-in-out infinite alternate',
            },
            keyframes: {
                glow: {
                    '0%': { boxShadow: '0 0 10px rgba(122, 34, 255, 0.2)' },
                    '100%': { boxShadow: '0 0 30px rgba(157, 92, 255, 0.6)' },
                }
            }
        },
    },
    plugins: [],
}
