import { Recusa } from '../onda2/comum.mjs';

export const ORIGENS_REPO_PUBLICO = Object.freeze(['https://github.com/', 'https://api.github.com/']);
const API = `${ORIGENS_REPO_PUBLICO[1]}repos/`;
const DONO = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;
const PROJETO = /^(?!\.{1,2}$)[A-Z0-9_.-]{1,100}$/i;
const TETO_BYTES = 256 * 1024;
const TETO_EXCERTO = 2400;
const OPCOES = Object.freeze({ method: 'GET', redirect: 'manual', credentials: 'omit',
  headers: Object.freeze({ accept: 'application/vnd.github+json', 'user-agent': 'Koema-Repo-Publico' }) });

export function separaRepo(a) {
  if (!a || typeof a !== 'object' || Object.keys(a).length !== 2 || !Object.hasOwn(a, 'dono') || !Object.hasOwn(a, 'repositorio') ||
      typeof a.dono !== 'string' || typeof a.repositorio !== 'string' || !DONO.test(a.dono) || !PROJETO.test(a.repositorio))
    throw new Recusa(400, 'Informe só o dono e o nome do repositório público, em dois campos; não use URL ou caminho.');
  return { dono: a.dono, repositorio: a.repositorio };
}

const decodificador = () => new TextDecoder('utf-8', { fatal: true });
async function respostaJson(r) {
  if (Number(r.headers?.get('content-length')) > TETO_BYTES) {
    void r.body?.cancel().catch(() => {});
    return { erro: 'resposta acima do teto' };
  }
  const leitor = r.body?.getReader();
  if (!leitor) return { erro: 'JSON sem corpo' };
  const partes = [];
  let soma = 0;
  try {
    while (true) {
      const { value, done } = await leitor.read();
      if (done) break;
      soma += value.byteLength;
      if (soma > TETO_BYTES) {
        void leitor.cancel().catch(() => {});
        return { erro: 'resposta acima do teto' };
      }
      partes.push(value);
    }
  } finally { leitor.releaseLock(); }
  try { return { dado: JSON.parse(decodificador().decode(Buffer.concat(partes, soma))) }; }
  catch { return { erro: 'JSON malformado' }; }
}

async function consulta(url, buscar, signal) {
  try {
    const r = await buscar(url, { ...OPCOES, signal });
    if (r.status !== 200) {
      void r.body?.cancel().catch(() => {});
      return { status: r.status, erro: `HTTP ${r.status}` };
    }
    return await respostaJson(r);
  } catch (err) {
    return { erro: signal.aborted || ['TimeoutError', 'AbortError'].includes(err?.name) ? 'prazo de consulta esgotado' : 'conexão indisponível' };
  }
}

function decodificaReadme(dado) {
  if (dado?.encoding !== 'base64' || typeof dado.content !== 'string') return null;
  const b64 = dado.content.replace(/[\r\n]/g, '');
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.toString('base64') !== b64) return null;
  try { return decodificador().decode(bytes); } catch { return null; }
}

const campo = (x, max) => typeof x === 'string' && x.trim() ? x.replace(/[\u0000-\u001f\u007f]/gu, ' ').slice(0, max) : 'não informado';

export async function lerRepoPublico(a, buscar = fetch) {
  const { dono, repositorio } = separaRepo(a);
  const par = `${dono}/${repositorio}`;
  const url = `${API}${par}`;
  const signal = AbortSignal.timeout(6500);
  const info = await consulta(url, buscar, signal);
  if (info.erro) return { ok: false, erro: `GitHub público: ${info.erro}` };
  const meta = info.dado;
  if (meta?.private !== false || typeof meta.full_name !== 'string' || meta.full_name.toLowerCase() !== par.toLowerCase())
    return { ok: false, erro: 'GitHub público: a resposta não confirmou o repositório público solicitado' };
  const origem = `${ORIGENS_REPO_PUBLICO[0]}${meta.full_name}`;
  const linhas = [`${meta.full_name} — ${origem}`, `Descrição: ${campo(meta.description, 190)}`,
    `Ramo padrão: ${campo(meta.default_branch, 105)}`, `Licença: ${campo(meta.license?.spdx_id, 60)}`];
  const doc = await consulta(`${url}/readme`, buscar, signal);
  if (doc.erro) {
    linhas.push(doc.status === 404 ? 'README ausente.' : `README indisponível (${doc.erro}).`);
  } else {
    const bruto = decodificaReadme(doc.dado);
    if (bruto === null) linhas.push('README indisponível (codificação inválida).');
    else if (!bruto) linhas.push('README vazio.');
    else linhas.push('Trecho do README retornado pela API:', bruto.slice(0, TETO_EXCERTO).replace(/[\uD800-\uDBFF]$/u, ''),
      ...(bruto.length > TETO_EXCERTO ? ['[Trecho truncado.]'] : []));
  }
  return { ok: true, texto: linhas.join('\n') };
}
