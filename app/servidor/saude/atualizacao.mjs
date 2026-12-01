// Onda 19e · procurar atualização: só o encanamento. Compara a versão deste app (`plataforma/versao.json`) com um MANIFESTO
// ({ "versao": "x.y.z", "notas": "...", "url": "https://..." }) lido de um arquivo local ou de um endereço https. Vem DESLIGADO e sem
// endereço: quem decide o canal é o dono, por arquivo (<dados>/atualizacao.json = { "ligada": true, "manifesto": "<arquivo ou https://...>" }).
// Nada é baixado nem instalado aqui: a resposta só diz se há versão nova e onde ela está.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tenta } from '../onda2/comum.mjs';

const ARQ_VERSAO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'plataforma', 'versao.json');
const VERSAO = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
/** → -1, 0 ou 1 (a < b, igual, a > b). Só versões no formato x.y.z. */
export const comparar = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; };

export function criarAtualizacao({ config, arquivoVersao = ARQ_VERSAO, buscar = fetch } = {}) {
  const versao = () => tenta(() => JSON.parse(fs.readFileSync(arquivoVersao, 'utf8')).versao, null);
  const cfg = () => { const c = tenta(() => JSON.parse(fs.readFileSync(config, 'utf8')), null) || {}; return { ligada: c.ligada === true, manifesto: typeof c.manifesto === 'string' && c.manifesto ? c.manifesto : null }; };
  const estado = () => { const c = cfg(); return { versao: versao(), ligada: c.ligada && Boolean(c.manifesto), canal: c.manifesto ? (/^https:\/\//.test(c.manifesto) ? new URL(c.manifesto).host : 'arquivo local') : null }; };
  async function lerManifesto(onde) {
    if (/^https:\/\//.test(onde) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(onde)) {
      const r = await buscar(onde, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error(`o endereço respondeu ${r.status}`);
      const t = await r.text(); if (t.length > 64 << 10) throw new Error('manifesto grande demais'); return JSON.parse(t);
    }
    if (/^[a-z]+:\/\//i.test(onde)) throw new Error('endereço de manifesto só por https');
    return JSON.parse(fs.readFileSync(onde, 'utf8'));
  }
  async function procurar() {
    const c = cfg(), atual = versao();
    if (!c.ligada || !c.manifesto) return { feito: 'Atualização: procura desligada', ok: false, desligada: true, versao: atual, frase: 'A procura por atualização está desligada nesta instalação: ainda não há um canal de atualização definido.' };
    let m; try { m = await lerManifesto(c.manifesto); } catch (e) { return { feito: 'Atualização: o manifesto não pôde ser lido', ok: false, versao: atual, frase: `Não consegui ler o manifesto de atualização (${String(e?.message || e).slice(0, 120)}).` }; }
    if (!m || !VERSAO.test(String(m.versao)) || !VERSAO.test(String(atual))) return { feito: 'Atualização: manifesto inválido', ok: false, versao: atual, frase: 'O manifesto de atualização não tem uma versão no formato esperado.' };
    const ha = comparar(atual, m.versao) < 0, url = typeof m.url === 'string' && /^https:\/\//.test(m.url) ? m.url : null;
    return { feito: `Atualização: ${ha ? `há a versão ${m.versao}` : 'nenhuma versão nova'}`, ok: true, ha, versao: atual, nova: ha ? m.versao : null, notas: ha && typeof m.notas === 'string' ? m.notas.slice(0, 2000) : null, url: ha ? url : null,
      frase: ha ? `Há uma versão nova: ${m.versao} (você está na ${atual}). Nada foi baixado.` : `Você está na versão mais recente (${atual}).` };
  }
  return { estado, procurar };
}

export const P = '/api/k/o2/atualizacao';
export function registrar(roteador, atualizacao) {
  roteador.leitura(`${P}/estado`, () => atualizacao.estado());
  roteador.escrita(`${P}/procurar`, () => atualizacao.procurar());
  return atualizacao;
}
