export const AVISO_NAVEGADOR = 'Módulos com código só abrem no app Koema, que isola cada um da internet.';
export function montaQuadro(alvo, modulo) {
  const doc = alvo.ownerDocument, app = doc.defaultView?.koemaModulos;
  const caixa = doc.createElement('section'); caixa.className = 'k-modulo'; caixa.dataset.modulo = modulo.nome; alvo.append(caixa);
  if (!app) { caixa.textContent = AVISO_NAVEGADOR; return { caixa, quadro: null, desmonta() { caixa.remove(); } }; }
  const faixa = doc.createElement('p'), area = doc.createElement('div');
  faixa.textContent = modulo.faixa || `módulo: ${modulo.nome}`; faixa.className = 'k-modulo-faixa';
  area.style.height = '360px'; area.style.width = '100%'; area.dataset.areaModulo = ''; caixa.append(faixa, area);
  const id = crypto.randomUUID(); let fechou = false;
  const desouve = app.estado?.((d) => { if (d.id === id && !fechou) faixa.textContent = d.texto; });
  const medir = () => {
    if (fechou) return;
    const r = area.getBoundingClientRect();
    let x = Math.max(0, r.left), y = Math.max(0, r.top), direita = Math.min(innerWidth, r.right), baixo = Math.min(innerHeight, r.bottom);
    for (let p = area.parentElement; p; p = p.parentElement) { const b = p.getBoundingClientRect(); x = Math.max(x, b.left); y = Math.max(y, b.top); direita = Math.min(direita, b.right); baixo = Math.min(baixo, b.bottom); }
    app.posicionar({ id, x, y, width: Math.max(0, direita - x), height: Math.max(0, baixo - y), oculto: Boolean(doc.querySelector('[aria-modal="true"]')) || doc.hidden });
  };
  const pronta = app.abrir({ id, nome: modulo.nome, versao: modulo.versao, entrada: modulo.entrada }).then((r) => {
    if (fechou) return app.fechar(id); if (r?.erro) faixa.textContent = r.erro; else medir();
  });
  const resize = new ResizeObserver(medir); resize.observe(area);
  const obs = new MutationObserver(medir); obs.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-modal'] });
  doc.addEventListener('scroll', medir, true); window.addEventListener('resize', medir);
  return { caixa, quadro: area, pronta, desmonta() { fechou = true; desouve?.(); resize.disconnect(); obs.disconnect(); doc.removeEventListener('scroll', medir, true); window.removeEventListener('resize', medir); void app.fechar(id); caixa.remove(); } };
}
