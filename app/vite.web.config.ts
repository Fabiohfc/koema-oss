import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Web-only config (no Electron)
// avaliação da prévia (C): data-hora exata deste build, gravada no código da tela (o selo de ambiente e Sobre mostram)
const BUILD = new Date().toISOString()
export default defineConfig({
  define: { __KOEMA_BUILD__: JSON.stringify(BUILD) },
    // Abas abertas ainda podem importar chunks do build anterior.
    build: { emptyOutDir: false },
    plugins: [
        react(),
    ],
})
