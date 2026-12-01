import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron/simple'

// https://vite.dev/config/
// avaliação da prévia (C): data-hora exata deste build, gravada no código da tela (o selo de ambiente e Sobre mostram)
const BUILD = new Date().toISOString()
export default defineConfig({
  define: { __KOEMA_BUILD__: JSON.stringify(BUILD) },
  build: {
    outDir: 'dist-renderer',
  },
  plugins: [
    react(),
    electron({
      main: {
        entry: 'electron/main.ts',
      },
      preload: {
        input: 'electron/preload.ts',
      },
      renderer: {},
    }),
  ],
})
