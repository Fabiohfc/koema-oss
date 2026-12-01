// Onda núcleo 2 (item 2) · INTERFACE DE EXTENSÃO ("mods"), primeira versão: DECLARATIVA, sem executar código de terceiro.
// Um mod é uma pasta com um manifesto JSON (`mod.json`) que declara, de uma lista FECHADA:
//   (a) GANCHO: `quando` = "pedido" (antes de o modelo ver o pedido do dono), "antes" ou "depois" de uma ferramenta; condição por nome de
//       ferramenta e por padrão SIMPLES de argumento (contém, começa, igual; sem expressão regular); `acao` de lista fechada:
//       avisar (acrescenta um lembrete ao contexto do turno), exigir_cartao, confirmar (cartão com um texto), bloquear, registrar.
//   (b) COMANDO DE BARRA: `/nome` expande para um texto-modelo com campos; vai ao compositor para o dono revisar, ou é enviado (sempre visível).
//   (c) PAINEL: dado de UMA rota de leitura do próprio app (lista fechada), em componente pronto (lista, tabela, contador, texto).
// O que um mod NÃO tem: código, HTML, script, rota própria, caminho de arquivo, rede. Gancho só APERTA (não existe ação que libere o que pede
// cartão); a decisão final continua em harness.mjs. Texto de mod é texto fixo do manifesto, lido pelo dono no cartão de instalar: nunca é
// montado com conteúdo de conversa, de ferramenta ou de modelo.
// Instalar, ligar, desligar, remover e desfazer são atos do dono, em dois tempos (o servidor devolve o texto exato; o sim volta com ele).
// A Koema só PROPÕE: um arquivo de texto numa pasta de propostas, que esta tela lista sem carregar nada.
// Chave de servidor `mods` (DESLIGADA de fábrica): com ela desligada nenhum gancho vale, nenhum comando e nenhum painel aparecem.
// shortcut: o gancho com CÓDIGO (rodando na caixa de areia) fica para a segunda versão; ver PENDENTE_TELA.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha, recusa, tenta, exigeConfirmacao } from '../onda2/comum.mjs';
import { verificarMod, exigeModVerificado } from './verificacao.mjs';
import { exigeArvoreSemLinks } from './armazenamento.mjs';

export const P = '/api/k/mods';
export const LIMITES_MODS = Object.freeze({ manifesto: 32 * 1024, mods: 24, ganchos: 12, comandos: 12, paineis: 6, campos: 6, texto: 500, modelo: 2000, propostas: 20, linhasPainel: 50 });
export const ACOES = Object.freeze({ pedido: ['avisar', 'registrar'], antes: ['avisar', 'exigir_cartao', 'confirmar', 'bloquear', 'registrar'], depois: ['avisar', 'registrar'] });
// Rotas de LEITURA que um painel pode mostrar (lista fechada; a tela só busca estas). Rótulo = o que o dono lê no cartão de instalar.
export const ROTAS_PAINEL = Object.freeze({ 'h/precisa-de-mim': 'o que espera você nas conversas', 'h/tarefas': 'as tarefas acompanhadas', hoje: 'decisões, pendências e frentes de hoje', 'h/uso': 'uso por fonte de modelo' });
export const COMPONENTES = Object.freeze(['lista', 'tabela', 'contador', 'texto']);
const RESERVADAS = new Set(['predador', 'ajuda', 'help', 'novo', 'nova', 'limpar', 'parar']); // comandos de barra do próprio app (e nomes que confundiriam)
export { RESERVADAS as COMANDOS_RESERVADOS };
const ID = /^[a-z][a-z0-9-]{1,31}$/, NOME_CAMPO = /^[a-z][a-z0-9_]{0,23}$/, FERRAMENTA = /^(\*|[a-z][a-z0-9_]{1,40})$/, CAMINHO = /^[A-Za-z_][\w]{0,40}(\.[A-Za-z_][\w]{0,40}){0,3}$/;
const DA_CASA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'da_casa');

// ── validação por ESQUEMA FECHADO: campo desconhecido, tipo errado ou valor fora da lista = recusa, com o motivo (nunca "conserta" o manifesto)
const texto = (v, max, onde, erros, { vazio = false } = {}) => { if (typeof v !== 'string' || (!vazio && !v.trim()) || v.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)) { erros.push(`${onde}: texto de ${vazio ? 0 : 1} a ${max} caracteres, sem caractere de controle`); return ''; } return v; };
const soChaves = (o, permitidas, onde, erros) => { if (!o || typeof o !== 'object' || Array.isArray(o)) { erros.push(`${onde}: tem de ser um objeto`); return false; } const fora = Object.keys(o).filter((k) => !permitidas.includes(k)); if (fora.length) erros.push(`${onde}: campo desconhecido (${fora.slice(0, 5).join(', ')})`); return true; };
const lista = (v, max, onde, erros) => { if (v == null) return []; if (!Array.isArray(v) || v.length > max) { erros.push(`${onde}: lista de até ${max} itens`); return []; } return v; };

export function validarManifesto(bruto) {
  const erros = [];
  let m = bruto;
  if (typeof bruto === 'string') { if (Buffer.byteLength(bruto) > LIMITES_MODS.manifesto) return { ok: false, erros: [`manifesto acima de ${LIMITES_MODS.manifesto} bytes`] }; m = tenta(() => JSON.parse(bruto), undefined); if (m === undefined) return { ok: false, erros: ['o manifesto não é JSON válido'] }; }
  if (!soChaves(m, ['id', 'nome', 'versao', 'descricao', 'ganchos', 'comandos', 'paineis'], 'manifesto', erros)) return { ok: false, erros };
  if (typeof m.id !== 'string' || !ID.test(m.id)) erros.push('id: de 2 a 32 letras minúsculas, números e hífen, começando por letra');
  const limpo = { id: String(m.id ?? ''), nome: texto(m.nome, 60, 'nome', erros), versao: texto(String(m.versao ?? ''), 20, 'versao', erros), descricao: texto(m.descricao, 300, 'descricao', erros), ganchos: [], comandos: [], paineis: [] };
  lista(m.ganchos, LIMITES_MODS.ganchos, 'ganchos', erros).forEach((g, i) => {
    const o = `ganchos[${i}]`;
    if (!soChaves(g, ['quando', 'ferramenta', 'argumento', 'acao', 'texto'], o, erros)) return;
    if (!Object.hasOwn(ACOES, g.quando)) return void erros.push(`${o}.quando: pedido, antes ou depois`);
    if (!ACOES[g.quando].includes(g.acao)) return void erros.push(`${o}.acao: em "${g.quando}" só vale ${ACOES[g.quando].join(', ')} (não existe ação que libere o que pede cartão)`);
    const n = { quando: g.quando, acao: g.acao };
    if (g.quando === 'pedido') { if (g.ferramenta != null) erros.push(`${o}: gancho de pedido não tem ferramenta`); }
    else if (typeof g.ferramenta !== 'string' || !FERRAMENTA.test(g.ferramenta)) erros.push(`${o}.ferramenta: nome de ferramenta (letras minúsculas e _) ou "*"`); else n.ferramenta = g.ferramenta;
    if (g.argumento != null) {
      if (soChaves(g.argumento, ['campo', 'contem', 'comeca', 'igual'], `${o}.argumento`, erros)) {
        const modos = ['contem', 'comeca', 'igual'].filter((k) => g.argumento[k] != null);
        if (g.quando === 'pedido' ? g.argumento.campo != null : (typeof g.argumento.campo !== 'string' || !NOME_CAMPO.test(g.argumento.campo))) erros.push(`${o}.argumento.campo: ${g.quando === 'pedido' ? 'gancho de pedido olha o texto do pedido, sem campo' : 'nome do argumento da ferramenta'}`);
        if (modos.length !== 1) erros.push(`${o}.argumento: exatamente um de contem, comeca, igual`);
        else n.argumento = { ...(g.quando === 'pedido' ? {} : { campo: g.argumento.campo }), modo: modos[0], valor: texto(g.argumento[modos[0]], 200, `${o}.argumento.${modos[0]}`, erros) };
      }
    }
    if (g.acao === 'registrar') { if (g.texto != null) n.texto = texto(g.texto, LIMITES_MODS.texto, `${o}.texto`, erros); } else n.texto = texto(g.texto, LIMITES_MODS.texto, `${o}.texto`, erros);
    limpo.ganchos.push(n);
  });
  lista(m.comandos, LIMITES_MODS.comandos, 'comandos', erros).forEach((c, i) => {
    const o = `comandos[${i}]`;
    if (!soChaves(c, ['barra', 'descricao', 'modelo', 'campos', 'enviar'], o, erros)) return;
    if (typeof c.barra !== 'string' || !ID.test(c.barra) || RESERVADAS.has(c.barra)) erros.push(`${o}.barra: nome de 2 a 32 letras minúsculas, números e hífen, que não seja comando do próprio app`);
    if (c.enviar != null && typeof c.enviar !== 'boolean') erros.push(`${o}.enviar: verdadeiro ou falso`);
    const campos = lista(c.campos, LIMITES_MODS.campos, `${o}.campos`, erros).map((f, j) => { const of = `${o}.campos[${j}]`; if (!soChaves(f, ['nome', 'rotulo', 'padrao'], of, erros)) return null;
      if (typeof f.nome !== 'string' || !NOME_CAMPO.test(f.nome)) erros.push(`${of}.nome: letras minúsculas, números e _`); return { nome: String(f.nome), rotulo: texto(f.rotulo ?? f.nome, 60, `${of}.rotulo`, erros), padrao: f.padrao == null ? '' : texto(f.padrao, 200, `${of}.padrao`, erros, { vazio: true }) }; }).filter(Boolean);
    const modelo = texto(c.modelo, LIMITES_MODS.modelo, `${o}.modelo`, erros), usados = [...modelo.matchAll(/\{([a-z][a-z0-9_]*)\}/g)].map((x) => x[1]);
    const semCampo = usados.filter((u) => !campos.some((f) => f.nome === u)); if (semCampo.length) erros.push(`${o}.modelo: usa campo não declarado ({${semCampo[0]}})`);
    if (new Set(campos.map((f) => f.nome)).size !== campos.length) erros.push(`${o}.campos: nome repetido`);
    limpo.comandos.push({ barra: String(c.barra), descricao: texto(c.descricao, 200, `${o}.descricao`, erros), modelo, campos, enviar: c.enviar === true });
  });
  if (new Set(limpo.comandos.map((c) => c.barra)).size !== limpo.comandos.length) erros.push('comandos: nome de barra repetido');
  lista(m.paineis, LIMITES_MODS.paineis, 'paineis', erros).forEach((p, i) => {
    const o = `paineis[${i}]`;
    if (!soChaves(p, ['titulo', 'rota', 'componente', 'caminho', 'campos'], o, erros)) return;
    if (!Object.hasOwn(ROTAS_PAINEL, p.rota)) erros.push(`${o}.rota: só rota de leitura da lista (${Object.keys(ROTAS_PAINEL).join(', ')})`);
    if (!COMPONENTES.includes(p.componente)) erros.push(`${o}.componente: ${COMPONENTES.join(', ')}`);
    if (p.caminho != null && (typeof p.caminho !== 'string' || !CAMINHO.test(p.caminho))) erros.push(`${o}.caminho: nomes de campo separados por ponto (até 4 níveis)`);
    const campos = lista(p.campos, LIMITES_MODS.campos, `${o}.campos`, erros); if (campos.some((c) => typeof c !== 'string' || !/^[A-Za-z_]\w{0,40}$/.test(c))) erros.push(`${o}.campos: nomes de campo do dado`);
    if (['lista', 'tabela'].includes(p.componente) && !campos.length) erros.push(`${o}.campos: lista e tabela dizem quais campos mostrar`);
    limpo.paineis.push({ titulo: texto(p.titulo, 60, `${o}.titulo`, erros), rota: String(p.rota), componente: String(p.componente), caminho: p.caminho ?? null, campos: campos.map(String) });
  });
  if (!limpo.ganchos.length && !limpo.comandos.length && !limpo.paineis.length) erros.push('o manifesto não declara nenhum gancho, comando nem painel');
  return erros.length ? { ok: false, erros: erros.slice(0, 20) } : { ok: true, manifesto: limpo };
}

// O que o mod faz, em frases (é o corpo do texto que o dono confirma: nada do mod vale sem ele ter lido isto)
const NOME_ACAO = { avisar: 'acrescenta este lembrete ao contexto do turno', exigir_cartao: 'exige cartão (e BLOQUEIA se for ferramenta só de leitura, que não tem cartão)', confirmar: 'exige cartão com este texto (e BLOQUEIA se for ferramenta só de leitura)', bloquear: 'BLOQUEIA a chamada', registrar: 'registra a chamada' };
export function descrever(m) {
  const cond = (g) => (g.quando === 'pedido' ? `a cada pedido seu${g.argumento ? ` cujo texto ${{ contem: 'contém', comeca: 'começa por', igual: 'é' }[g.argumento.modo]} "${g.argumento.valor}"` : ''}`
    : `${g.quando} de ${g.ferramenta === '*' ? 'qualquer ferramenta' : `a ferramenta ${g.ferramenta}`}${g.argumento ? ` quando o argumento "${g.argumento.campo}" ${{ contem: 'contém', comeca: 'começa por', igual: 'é' }[g.argumento.modo]} "${g.argumento.valor}"` : ''}`);
  return [...m.ganchos.map((g) => `${cond(g)}: ${NOME_ACAO[g.acao]}${g.texto ? `: "${g.texto}"` : ''}.`),
    ...m.comandos.map((c) => `Acrescenta o comando /${c.barra}: ${c.enviar ? 'envia como pedido seu' : 'põe no campo de mensagem, para você revisar'} o texto "${c.modelo}"${c.campos.length ? ` (campos: ${c.campos.map((f) => f.nome).join(', ')})` : ''}.`),
    ...m.paineis.map((p) => `Painel "${p.titulo}": mostra ${ROTAS_PAINEL[p.rota]} (leitura), como ${p.componente}.`)];
}
const casa = (g, valor) => { if (!g.argumento) return true; const v = String(valor ?? '').toLowerCase(), alvo = g.argumento.valor.toLowerCase(); return g.argumento.modo === 'contem' ? v.includes(alvo) : g.argumento.modo === 'comeca' ? v.startsWith(alvo) : v === alvo; };

// `dir` = <dados>/mods · `ligada` = a chave de servidor · `propostas` = pasta onde a Koema escreve manifestos como TEXTO (opcional)
export function criarMods({ dir, ligada = false, propostas = null, daCasa = DA_CASA, agora = Date.now, configuracao = path.join(path.dirname(dir), 'mods.json'), soLeitura = false } = {}) {
  // Ausente: conserva a partida (fábrica = false). Ilegível/link: fecha.
  const ligadaAgora = () => {
    try {
      exigeArvoreSemLinks(dir); exigeArvoreSemLinks(configuracao);
      if (soLeitura) return false;
      if (!fs.existsSync(configuracao)) return ligada;
      const st = fs.lstatSync(configuracao);
      if (!st.isFile() || st.isSymbolicLink() || st.size > 1024) return false;
      return JSON.parse(fs.readFileSync(configuracao, 'utf8')).ligada === true;
    } catch { return false; }
  };
  const arqEstado = path.join(dir, 'estado.json'), arqRegistro = path.join(dir, 'registro.jsonl'), pastaDe = (id) => path.join(dir, 'instalados', id);
  const leEstado = () => { const d = tenta(() => JSON.parse(fs.readFileSync(arqEstado, 'utf8')), null); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; };
  const gravaEstado = (d) => { exigeArvoreSemLinks(`${arqEstado}.tmp`); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arqEstado}.tmp`, JSON.stringify(d), { mode: 0o600 }); fs.renameSync(`${arqEstado}.tmp`, arqEstado); };
  const registra = (acao, id, extra = {}) => { exigeArvoreSemLinks(arqRegistro); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.appendFileSync(arqRegistro, JSON.stringify({ ts: agora(), acao, id, ...extra }) + '\n', { mode: 0o600 }); };
  const exige = () => { if (!ligadaAgora()) recusa(403, 'os mods estão desligados nesta instalação (desligados de fábrica)'); };
  // Lê UM manifesto do disco sem seguir link, com teto de tamanho, e valida de novo (o que está no disco pode ter sido trocado por fora)
  const leArquivo = (arq) => { let fd; try {
    exigeArvoreSemLinks(arq); fd = fs.openSync(arq, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd); if (!st.isFile() || st.size > LIMITES_MODS.manifesto) return null;
    const b = Buffer.alloc(LIMITES_MODS.manifesto + 1); let n = 0, l;
    while (n < b.length && (l = fs.readSync(fd, b, n, b.length - n, null)) > 0) n += l;
    return n > LIMITES_MODS.manifesto ? null : b.subarray(0, n).toString('utf8');
  } catch { return null; } finally { if (fd != null) fs.closeSync(fd); } };
  // Mods conhecidos: os da casa (dentro do app, só leitura) e os instalados. Só vale o que está no estado com o MESMO sha do manifesto no disco.
  function conhecidos() {
    const est = leEstado(), out = [];
    const poe = (bruto, origem) => { if (bruto == null || out.length >= LIMITES_MODS.mods) return; const v = validarManifesto(bruto); if (!v.ok) return; const id = v.manifesto.id; if (out.some((x) => x.id === id)) return;
      const verificacao = verificarMod(bruto), s = sha(bruto), e = est[id]; out.push({ id, bruto, verificacao, manifesto: v.manifesto, sha: s, da_casa: origem === 'casa', ligado: Boolean(e?.ligado) && e.sha === s && verificacao.veredito !== 'nao_ligo', mudou: Boolean(e?.ligado) && e.sha !== s, procedencia: e?.procedencia ?? (origem === 'casa' ? 'mod da casa (vem com o app)' : 'instalado por você'), de_plugin: e?.de_plugin ?? null, em: e?.em ?? null }); };
    for (const n of tenta(() => fs.readdirSync(path.join(dir, 'instalados')), []).sort()) if (ID.test(n)) poe(leArquivo(path.join(pastaDe(n), 'mod.json')), 'instalado');
    for (const n of tenta(() => fs.readdirSync(daCasa), []).sort()) if (ID.test(n)) poe(leArquivo(path.join(daCasa, n, 'mod.json')), 'casa');
    return out;
  }
  const ativos = () => (ligadaAgora() ? conhecidos().filter((m) => m.ligado) : []);
  const um = (id) => conhecidos().find((m) => m.id === id) ?? recusa(404, 'não há mod com esse nome');
  const vista = (m) => ({ id: m.id, nome: m.manifesto.nome, versao: m.manifesto.versao, descricao: m.manifesto.descricao, da_casa: m.da_casa, ligado: m.ligado, mudou: m.mudou, procedencia: m.procedencia, de_plugin: m.de_plugin, em: m.em, sha: m.sha.slice(0, 12),
    faz: descrever(m.manifesto), ganchos: m.manifesto.ganchos.length, comandos: m.manifesto.comandos.map((c) => ({ barra: c.barra, descricao: c.descricao })), paineis: m.manifesto.paineis.map((p) => p.titulo) });
  // Propostas da Koema: arquivos .json de TEXTO numa pasta. Aqui só são lidos e validados; nada é carregado nem executado.
  function listaPropostas() {
    if (!propostas) return [];
    return tenta(() => fs.readdirSync(propostas), []).filter((n) => /^[a-z][a-z0-9-]{1,31}\.json$/.test(n)).sort().slice(0, LIMITES_MODS.propostas).map((n) => {
      const bruto = leArquivo(path.join(propostas, n)), v = bruto == null ? { ok: false, erros: ['não deu para ler (link, pasta ou arquivo grande demais)'] } : validarManifesto(bruto);
      return { arquivo: n, valida: v.ok, ...(v.ok ? { id: v.manifesto.id, nome: v.manifesto.nome, descricao: v.manifesto.descricao, faz: descrever(v.manifesto), ja_instalado: conhecidos().some((m) => m.id === v.manifesto.id) } : { erros: v.erros }), sha: bruto == null ? null : sha(bruto).slice(0, 12) };
    });
  }
  const textoDe = (verbo, m, extra = []) => [`${verbo} o mod "${m.nome}" (${m.id}, versão ${m.versao}).`, m.descricao, 'O que ele faz, e nada além disto:', ...descrever(m).map((l) => `- ${l}`),
    'Um mod não roda código, não lê arquivo e não fala com a rede. Gancho de mod só aperta (avisa, pede cartão, bloqueia): nunca libera o que pede cartão.', ...extra].join('\n');

  const api = {
    lerProprio(id) {
      if (!ID.test(id ?? '')) recusa(422, 'Use o nome de um mod próprio, sem caminho.');
      const m = um(id); if (m.da_casa) recusa(403, 'Mods da casa e o núcleo não podem ser alterados por propostas.');
      const base = path.join(dir, 'versoes', id); exigeArvoreSemLinks(base);
      const versoes = fs.existsSync(base) ? fs.readdirSync(base).filter((n) => /^[a-f0-9]{64}\.json$/.test(n)).flatMap((n) => { const st = fs.lstatSync(path.join(base, n)); return st.isFile() && !st.isSymbolicLink() ? [{ sha: n.slice(0, -5), em: st.mtimeMs }] : []; }).sort((a, b) => b.em - a.em) : [];
      return { nome: id, exato: m.bruto, sha: sha(m.bruto), versoes };
    },
    trocarProprio(c) {
      exige(); const antes = api.lerProprio(c.nome), v = validarManifesto(c.exato);
      if (sha(antes.exato) !== c.base) recusa(409, 'O mod mudou desde a proposta.');
      if (!v.ok || v.manifesto.id !== c.nome) recusa(422, 'A alteração deve manter o nome e o formato do mod.');
      exigeModVerificado(c.exato);
      exigeConfirmacao(c, `Alterar o mod próprio ${c.nome}, de ${c.base}.\nTexto exato:\n${c.exato}\nA versão anterior fica guardada. O mod fica desligado.`);
      const backup = path.join(dir, 'versoes', c.nome, `${antes.sha}.json`), alvo = path.join(pastaDe(c.nome), 'mod.json');
      exigeArvoreSemLinks(backup); exigeArvoreSemLinks(`${alvo}.tmp`);
      fs.mkdirSync(path.dirname(backup), { recursive: true, mode: 0o700 });
      if (!fs.existsSync(backup)) fs.writeFileSync(backup, antes.exato, { flag: 'wx', mode: 0o600 });
      else fs.utimesSync(backup, new Date(), new Date());
      fs.writeFileSync(`${alvo}.tmp`, c.exato, { mode: 0o600 }); fs.renameSync(`${alvo}.tmp`, alvo);
      const e = leEstado(); e[c.nome] = { ...e[c.nome], ligado: false, sha: sha(c.exato) }; gravaEstado(e); registra('editar', c.nome);
      return { feito: 'Mod alterado e desligado. A versão anterior está guardada.' };
    },
    restaurarProprio(c) {
      const atual = api.lerProprio(c.nome);
      if (!/^[a-f0-9]{64}$/.test(c.versao ?? '') || !atual.versoes.some((v) => v.sha === c.versao)) recusa(404, 'Versão não encontrada.');
      const exato = leArquivo(path.join(dir, 'versoes', c.nome, `${c.versao}.json`));
      if (!exato || sha(exato) !== c.versao) recusa(409, 'A versão guardada mudou.');
      return api.trocarProprio({ ...c, exato, base: atual.sha });
    },
    get ligada() { return ligadaAgora(); },
    configurar(c = {}) {
      if (soLeitura) recusa(403, 'Esta instância só permite leitura.');
      if (typeof c.ligada !== 'boolean') recusa(400, 'Escolha ligar ou desligar os mods.');
      exigeConfirmacao(c, c.ligada ? 'Ligar os mods nesta instalação. Cada mod continua desligado até você conferir e aprovar o que ele faz. A escolha vale agora e nas próximas partidas.' : 'Desligar todos os mods nesta instalação. Nenhum lembrete, comando ou painel de mod fica ativo. A escolha vale agora e nas próximas partidas.');
      exigeArvoreSemLinks(`${configuracao}.tmp`); exigeArvoreSemLinks(configuracao);
      fs.mkdirSync(path.dirname(configuracao), { recursive: true, mode: 0o700 });
      fs.writeFileSync(`${configuracao}.tmp`, JSON.stringify({ ligada: c.ligada }), { mode: 0o600, flag: 'wx' });
      fs.renameSync(`${configuracao}.tmp`, configuracao);
      return { feito: c.ligada ? 'mods: disponíveis; escolha qual ligar' : 'mods: todos desligados' };
    },
    verificar(c = {}) {
      exige();
      if (c.id != null) return um(c.id).verificacao;
      let bruto = c.manifesto;
      if (c.proposta != null) {
        if (!propostas || typeof c.proposta !== 'string' || !/^[a-z][a-z0-9-]{1,31}\.json$/.test(c.proposta)) recusa(400, 'proposta inválida');
        bruto = leArquivo(path.join(propostas, c.proposta)) ?? recusa(404, 'essa proposta não está mais na pasta');
      }
      const v = validarManifesto(bruto);
      if (!v.ok) recusa(422, 'manifesto recusado pelo esquema', { erros: v.erros });
      return verificarMod(bruto);
    },
    estado: () => ({ ligada: ligadaAgora(), mods: ligadaAgora() ? conhecidos().map(vista) : [], propostas: ligadaAgora() ? listaPropostas() : [], rotas_painel: ROTAS_PAINEL,
      ultima: ligadaAgora() ? tenta(() => JSON.parse(fs.readFileSync(arqRegistro, 'utf8').trim().split('\n').at(-1)), null) : null }),
    // Para a TELA: comandos de barra e painéis dos mods ligados (só o que a tela precisa; texto como dado)
    ativos: () => ({ ligada: ligadaAgora(), comandos: ativos().flatMap((m) => m.manifesto.comandos.map((c) => ({ mod: m.id, ...c }))), paineis: ativos().flatMap((m) => m.manifesto.paineis.map((p) => ({ mod: m.id, mod_nome: m.manifesto.nome, ...p }))) }),
    instalar(c = {}, fontePacote = null) {
      exige();
      // Segundo argumento é interno: a rota HTTP só repassa o corpo, nunca esta procedência.
      let bruto = c.manifesto, procedencia = fontePacote ? `plugin ${fontePacote.plugin}, versão ${fontePacote.versao}, sha256 ${fontePacote.hash}` : 'manifesto colado por você na tela';
      if (c.proposta != null) { if (typeof c.proposta !== 'string' || !/^[a-z][a-z0-9-]{1,31}\.json$/.test(c.proposta) || !propostas) recusa(400, 'proposta inválida'); bruto = leArquivo(path.join(propostas, c.proposta)) ?? recusa(404, 'essa proposta não está mais na pasta'); procedencia = `proposta escrita pela Koema (${c.proposta})`; }
      if (typeof bruto !== 'string') recusa(400, 'falta o manifesto (texto JSON)');
      const v = validarManifesto(bruto); if (!v.ok) recusa(422, 'manifesto recusado pelo esquema', { erros: v.erros });
      exigeModVerificado(bruto);
      const m = v.manifesto, ja = conhecidos().find((x) => x.id === m.id);
      if (ja?.da_casa) recusa(409, 'já existe um mod da casa com esse nome'); if (ja) recusa(409, 'já há um mod instalado com esse nome: remova-o antes');
      if (conhecidos().length >= LIMITES_MODS.mods) recusa(409, `teto de ${LIMITES_MODS.mods} mods`);
      const s = sha(bruto);
      exigeConfirmacao(c, textoDe('Instalar', m, [`Procedência: ${procedencia}. Conferência do manifesto: sha256 ${s}.`, 'Instalado, ele fica DESLIGADO: ligar é outro passo.']));
      exigeArvoreSemLinks(path.join(pastaDe(m.id), 'mod.json'));
      fs.mkdirSync(pastaDe(m.id), { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(pastaDe(m.id), 'mod.json'), bruto, { mode: 0o600 });
      const e = leEstado(); e[m.id] = { ligado: false, sha: s, procedencia, de_plugin: fontePacote, em: agora() }; gravaEstado(e); registra('instalar', m.id, { sha: s, procedencia });
      return { feito: `mods: "${m.nome}" instalado (desligado)`, mod: vista(um(m.id)) };
    },
    ligar(c = {}) {
      exige(); const m = um(c.id); if (m.ligado) recusa(409, 'esse mod já está ligado');
      exigeModVerificado(m.bruto);
      exigeConfirmacao(c, textoDe('Ligar', m.manifesto, [`Procedência: ${m.procedencia}. Conferência do manifesto: sha256 ${m.sha}.`, 'Vale para as próximas chamadas, em todas as conversas, até você desligar. Se o manifesto mudar no disco, o mod desliga sozinho.']));
      const e = leEstado(); e[m.id] = { ...(e[m.id] || {}), ligado: true, sha: m.sha, procedencia: m.procedencia, em: e[m.id]?.em ?? agora() }; gravaEstado(e); registra('ligar', m.id, { sha: m.sha });
      return { feito: `mods: "${m.manifesto.nome}" ligado`, mod: vista(um(m.id)) };
    },
    // Desligar também pede o texto: um mod que bloqueia ou pede cartão é um APERTO do dono, e tirá-lo afrouxa.
    desligar(c = {}) {
      exige(); const m = um(c.id); if (!m.ligado && !m.mudou) recusa(409, 'esse mod já está desligado');
      exigeConfirmacao(c, `Desligar o mod "${m.manifesto.nome}" (${m.id}).\nDeixa de valer, e nada além disto:\n${descrever(m.manifesto).map((l) => `- ${l}`).join('\n')}`);
      const e = leEstado(); e[m.id] = { ...(e[m.id] || {}), ligado: false }; gravaEstado(e); registra('desligar', m.id);
      return { feito: `mods: "${m.manifesto.nome}" desligado`, mod: vista(um(m.id)) };
    },
    // Remover não apaga: a pasta do mod vai para `removidos/`, e "desfazer" traz de volta.
    remover(c = {}) {
      exige(); const m = um(c.id); if (m.da_casa) recusa(409, 'mod da casa não se remove: desligue');
      exigeConfirmacao(c, `Remover o mod "${m.manifesto.nome}" (${m.id}).\nEle é desligado e a pasta dele vai para a pasta de removidos do app (nada é apagado; "Desfazer" traz de volta).`);
      const destino = path.join(dir, 'removidos', `${m.id}-${agora()}`); exigeArvoreSemLinks(destino); fs.mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 }); fs.renameSync(pastaDe(m.id), destino);
      const e = leEstado(), antes = e[m.id] ?? null; delete e[m.id]; gravaEstado(e); registra('remover', m.id, { para: path.basename(destino), antes });
      return { feito: `mods: "${m.manifesto.nome}" removido (guardado em removidos)`, id: m.id };
    },
    // Desfaz a ÚLTIMA ação registrada (instalar ↔ remover, ligar ↔ desligar), também em dois tempos.
    desfazer(c = {}) {
      exige(); const linhas = tenta(() => fs.readFileSync(arqRegistro, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), []), u = linhas.at(-1) ?? recusa(409, 'não há ação de mod para desfazer');
      if (u.acao === 'desfazer') recusa(409, 'a última ação já foi um desfazer');
      if (!ID.test(u.id ?? '') || (u.acao === 'remover' && (typeof u.para !== 'string' || !new RegExp(`^${u.id}-[0-9]+$`).test(u.para)))) recusa(409, 'o registro da última ação é inválido');
      exigeArvoreSemLinks(pastaDe(u.id)); exigeArvoreSemLinks(path.join(dir, 'removidos'));
      const nome = tenta(() => um(u.id).manifesto.nome, u.id), frase = { instalar: `remover o mod "${nome}" que você instalou`, ligar: `desligar o mod "${nome}"`, desligar: `ligar de novo o mod "${nome}"`, remover: `trazer de volta o mod "${nome}" (desligado)` }[u.acao] ?? recusa(409, 'essa ação não tem desfazer');
      exigeConfirmacao(c, `Desfazer a última ação de mods: ${frase}.${u.acao === 'desligar' ? `\nAo ligar de novo, volta a valer:\n${descrever(um(u.id).manifesto).map((l) => `- ${l}`).join('\n')}` : ''}`);
      const e = leEstado();
      if (u.acao === 'instalar') { const destino = path.join(dir, 'removidos', `${u.id}-${agora()}`); fs.mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 }); fs.renameSync(pastaDe(u.id), destino); delete e[u.id]; }
      else if (u.acao === 'ligar') e[u.id] = { ...(e[u.id] || {}), ligado: false };
      else if (u.acao === 'desligar') { const m = um(u.id); exigeModVerificado(m.bruto); e[u.id] = { ...(e[u.id] || {}), ligado: true, sha: m.sha }; }
      else { if (fs.existsSync(pastaDe(u.id))) recusa(409, 'já há um mod com esse nome instalado'); fs.mkdirSync(path.join(dir, 'instalados'), { recursive: true, mode: 0o700 }); fs.renameSync(path.join(dir, 'removidos', u.para), pastaDe(u.id)); if (u.antes) e[u.id] = { ...u.antes, ligado: false }; }
      gravaEstado(e); registra('desfazer', u.id, { de: u.acao });
      return { feito: `mods: desfeito (${frase})`, id: u.id };
    },

    // ── para o harness (`efeitos.mods`). Tudo aqui é função pura sobre os mods LIGADOS; o texto devolvido é o texto fixo do manifesto.
    // pedido({ texto }) → { avisos: [{ mod, texto }], registros: [{ mod }] }
    pedido({ texto: t } = {}) {
      const r = { avisos: [], registros: [] };
      for (const m of ativos()) for (const g of m.manifesto.ganchos) if (g.quando === 'pedido' && casa(g, t)) (g.acao === 'avisar' ? r.avisos : r.registros).push({ mod: m.id, ...(g.texto ? { texto: g.texto } : {}) });
      return r;
    },
    // ferramenta(quando, { nome, args }) → { avisos, registros, bloqueio: { mod, texto } | null, cartao: { mod, texto, confirmar } | null }
    ferramenta(quando, { nome, args } = {}) {
      const r = { avisos: [], registros: [], bloqueio: null, cartao: null };
      for (const m of ativos()) for (const g of m.manifesto.ganchos) {
        if (g.quando !== quando || (g.ferramenta !== '*' && g.ferramenta !== nome) || !casa(g, g.argumento ? (args && typeof args === 'object' ? args[g.argumento.campo] : undefined) : null)) continue;
        if (g.acao === 'avisar') r.avisos.push({ mod: m.id, texto: g.texto });
        else if (g.acao === 'registrar') r.registros.push({ mod: m.id, ...(g.texto ? { texto: g.texto } : {}) });
        else if (g.acao === 'bloquear') r.bloqueio ??= { mod: m.id, texto: g.texto };
        else r.cartao ??= { mod: m.id, texto: g.texto, confirmar: g.acao === 'confirmar' };
      }
      return r;
    },
  };
  return api;
}

export function registrarMods(roteador, mods) {
  roteador.leitura(`${P}/estado`, () => mods.estado());
  roteador.leitura(`${P}/ativos`, () => mods.ativos());
  for (const acao of ['configurar', 'verificar', 'instalar', 'ligar', 'desligar', 'remover', 'desfazer']) roteador.escrita(`${P}/${acao}`, (c) => mods[acao](c));
  return mods;
}
