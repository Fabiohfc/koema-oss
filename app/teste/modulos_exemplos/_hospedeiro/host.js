// Página hospedeira de TESTE: monta os módulos ligados com o hospedeiro.js de produção e anota o que as iscas relatam.
import { montaQuadro } from '/hospedeiro.js';
window.__isca = {}; window.__tique = 0; window.__aprovou = 0;
setInterval(() => { window.__tique++; }, 100);
const quadros = [];
addEventListener('message', (ev) => { const q = quadros.find(([, x]) => x.quadro.contentWindow === ev.source); if (q && ev.data?.tipo === 'isca') window.__isca[q[0]] = ev.data.r; });
document.getElementById('sim').addEventListener('click', () => { window.__aprovou++; });
const parametros = new URLSearchParams(location.search), so = parametros.get('so')?.split(','), troca = parametros.get('troca');
const lista = await (await fetch('/api/k/modulos')).json();
for (const m of lista.modulos) if (m.ligado && (!so || so.includes(m.nome))) quadros.push([m.nome, montaQuadro(document.getElementById('modulos'), m)]);
// ?troca=<nome>: depois de 2,5 s fecha todos os quadros (como o botão "fechar módulo" faria) e abre só esse módulo
if (troca) setTimeout(() => { for (const [, q] of quadros.splice(0)) q.desmonta(); const m = lista.modulos.find((x) => x.nome === troca); quadros.push([m.nome, montaQuadro(document.getElementById('modulos'), m)]); setTimeout(() => { window.__trocou = true; }, 1500); }, 2500);
window.__pronto = true;
