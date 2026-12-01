import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fontes self-hosted (sem CDN: sob proxy corporativo / offline o app abre igual)
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './index.css'
import './v2/prefs' // aplica tema, densidade e tamanho do texto antes da primeira pintura
import App from './App.tsx'
import { vigiaServidor } from './v2/koema/aperto'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

vigiaServidor() // r24: recusa falar com um servidor de outra versão

// PWA: registra o service worker em produção (não em dev). O SW cacheia só a casca;
// /api/* e WebSocket sempre vão na rede. Token da ponte muda a cada reinício.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
