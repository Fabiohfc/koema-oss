// Onda 18f (P1-3) · Configurações › Repositórios: adicionar (pasta local com .git, ou clonar de um endereço git) e remover DA LISTA.
// Remover nunca apaga disco. Clonar só depois da confirmação, sempre para uma pasta nova dentro da raiz de clones, sem shell
// (git com lista de argumentos). A lista própria mora em <dados>/repos.json: { adicionados: [{ nome, caminho, url? }], ocultos: [nome] }.
import fs from 'node:fs';
import path from 'node:path';
import { recusa, exigeConfirmacao, tenta } from './comum.mjs';
import { git as gitTravado, transporteDeRede } from '../git/git.mjs';
import { SENSIVEIS } from './confiar_pasta.mjs';

// onda 18j (P3b): a saída do git termina em \n (a última linha é vazia) e o ssh fecha com "Please make sure… / and the repository exists."
// O motivo = as linhas com texto até a primeira "fatal:" (sem "fatal:", a última com texto).
export function ultimaLinha(t) {
  const l = String(t ?? '').split('\n').map((x) => x.trim()).filter((x) => x && !/^(Cloning into|Clonando em)\b/.test(x)), f = l.findIndex((x) => /^fatal:/.test(x));
  return f < 0 ? (l.pop() || '') : l.slice(Math.max(0, f - 1), f + 1).join(' · ');
}
const NOME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// https://host/caminho(.git) ou git@host:caminho(.git); file:// só no ensaio (teste sem rede)
const URL_GIT = /^(https:\/\/[A-Za-z0-9.-]+(:\d+)?\/[A-Za-z0-9._~\/-]+|git@[A-Za-z0-9.-]+:[A-Za-z0-9._~\/-]+)$/;

export function criarListaRepos({ arquivo, casa, raizClones, ensaio = false, git = async (args) => gitTravado(raizClones, args, { timeout: 180e3, ajuste: [...await transporteDeRede(raizClones), ['protocol.file.allow', ensaio ? 'user' : 'never']] }).then((r) => ({ ok: r.code === 0, erro: r.err }), (e) => ({ ok: false, erro: e.message })) }) { // onda 18i: porta única do git
  const le = () => { const d = tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), null); return { adicionados: Array.isArray(d?.adicionados) ? d.adicionados : [], ocultos: Array.isArray(d?.ocultos) ? d.ocultos : [] }; };
  const grava = (d) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true }); fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(d, null, 1), { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo); };
  const real = (p) => tenta(() => fs.realpathSync(p), null);
  const curto = (p) => (p.startsWith(casa + path.sep) ? `~/${path.relative(casa, p)}` : p);
  function lista(padrao = []) {
    const d = le(), vistos = new Set();
    // retomada 18/11: repositório PADRÃO (os do dono) só entra se a pasta existe neste computador; no time, aparecia como "não existe mais"
    return [...padrao.filter((r) => fs.existsSync(r.caminho)), ...d.adicionados].filter((r) => !d.ocultos.includes(r.nome) && !vistos.has(r.nome) && vistos.add(r.nome));
  }
  async function adicionar(c = {}, padrao = []) {
    const d = le(), nomes = new Set(lista(padrao).map((r) => r.nome));
    if (typeof c.caminho === 'string' && c.caminho.trim()) {
      const bruto = c.caminho.trim().replace(/^~(?=$|\/)/, casa), p = real(path.resolve(casa, bruto));
      if (!p || !tenta(() => fs.statSync(p).isDirectory(), false)) recusa(404, 'essa pasta não existe neste computador');
      if (p === casa || !p.startsWith(casa + path.sep)) recusa(403, 'escolha uma pasta de projeto dentro da sua pasta pessoal (nunca a pasta pessoal inteira)');
      if (SENSIVEIS.includes(path.relative(casa, p).split(path.sep)[0])) recusa(403, 'pasta sensível não entra na lista');
      if (!fs.existsSync(path.join(p, '.git'))) recusa(400, 'essa pasta não é um repositório git (não tem .git)');
      const nome = path.basename(p).slice(0, 64);
      if (lista(padrao).some((r) => real(r.caminho) === p)) recusa(409, 'esse repositório já está na lista');
      exigeConfirmacao(c, `Adicionar à lista de repositórios: ${nome} (${curto(p)}). Nada é baixado nem mudado na pasta.`);
      grava({ adicionados: [...d.adicionados, { nome: nomes.has(nome) ? `${nome}-${d.adicionados.length + 1}` : nome, caminho: p }], ocultos: d.ocultos.filter((n) => n !== nome) });
      return { feito: `${nome} adicionado à lista` };
    }
    const url = typeof c.url === 'string' ? c.url.trim() : '';
    if (!(URL_GIT.test(url) || (ensaio && /^file:\/\/\/(?:[A-Za-z]:\/)?[A-Za-z0-9._~\/-]+$/.test(url))) || url.includes('..')) recusa(400, 'endereço git não aceito: use https://… ou git@…:…');
    const nome = (url.replace(/\/+$/, '').split(/[/:]/).pop() || '').replace(/\.git$/, '');
    if (!NOME.test(nome)) recusa(400, 'não consegui tirar um nome de pasta desse endereço');
    const destino = path.join(raizClones, nome);
    if (fs.existsSync(destino)) recusa(409, `já existe uma pasta com esse nome em ${curto(raizClones)}: adicione-a como pasta local`);
    exigeConfirmacao(c, `Clonar ${url} para ${curto(destino)} (baixa o histórico pela rede) e adicionar à lista.`);
    fs.mkdirSync(raizClones, { recursive: true });
    const r = await git(['clone', '--no-recurse-submodules', '--', url, destino]);
    if (!r.ok) { tenta(() => fs.rmSync(destino, { recursive: true, force: true })); recusa(502, `o git não conseguiu clonar: ${ultimaLinha(r.erro).slice(0, 200) || 'o git não disse o motivo'}`); }
    grava({ adicionados: [...le().adicionados, { nome: nomes.has(nome) ? `${nome}-clone` : nome, caminho: destino, url }], ocultos: d.ocultos });
    return { feito: `${nome} clonado e adicionado à lista` };
  }
  function remover(c = {}, padrao = []) {
    const r = lista(padrao).find((x) => x.nome === c.nome) || recusa(404, 'esse repositório não está na lista');
    exigeConfirmacao(c, `Tirar ${r.nome} da lista de repositórios. A pasta continua no disco como está.`);
    const d = le(), proprio = d.adicionados.some((x) => x.nome === r.nome);
    grava(proprio ? { ...d, adicionados: d.adicionados.filter((x) => x.nome !== r.nome) } : { ...d, ocultos: [...d.ocultos, r.nome] });
    return { feito: `${r.nome} saiu da lista (a pasta continua no disco)` };
  }
  return { lista, adicionar, remover };
}
