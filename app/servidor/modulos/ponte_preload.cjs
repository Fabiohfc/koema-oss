const { ipcRenderer } = require('electron');
// Só o protocolo de leitura já existente. Não expõe ipcRenderer, chave ou token.
window.addEventListener('message', async (e) => {
  const d = e.data;
  if (e.source !== window || !d || d.koema !== 1 || d.tipo !== 'ler' || !(Number.isSafeInteger(d.id) || (typeof d.id === 'string' && d.id.length <= 80)) || typeof d.leitura !== 'string' || d.leitura.length > 80) return;
  try { const r = await ipcRenderer.invoke('modulo:ler', { id: d.id, leitura: d.leitura }); window.postMessage({ koema: 1, tipo: r.erro ? 'erro' : 'dado', id: d.id, ...r }, '*'); }
  catch { window.postMessage({ koema: 1, tipo: 'erro', id: d.id, erro: 'Leitura indisponível.' }, '*'); }
});
