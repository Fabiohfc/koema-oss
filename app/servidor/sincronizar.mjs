// Onda 18f (P1-3) · Configurações › Sincronizar: exportar um pacote (configurações, mods, automações, habilidades), validar, importar com
// prévia + confirmação + cópia do que muda, e desfazer. Pacote = UM arquivo JSON (sem zip, sem dependência):
//   { tipo: 'koema-pacote', versao: '1', gerado_em, conteudo: [categorias], itens: [{ categoria, caminho, texto }] }
// Onda 18h: campo de texto livre (comando, script, cabeçalhos, corpo, notas, env) só vai se a pessoa marcar o item, e então passa pelo detector.
// SEM SEGREDOS (melhor esforço): arquivo com nome de segredo não entra; texto que a régua `limpa` alteraria (chave, token, senha) não entra; JSON com campo
// de segredo preenchido não entra. O que ficou de fora é dito no resultado, com o motivo. Nada aqui executa o que vem no pacote.
// Onda 18i (P1-2) · REGRA NOVA, sem depender de detector: o pacote só leva sozinho DADO ESTRUTURADO de lista branca, campo a campo, com tipo
// conhecido e sem texto livre. Onda 18k: só booleano e valor de enum fixo (ver estruturado). Todo o resto é TEXTO: vai desmarcado,
// com a prévia do texto inteiro; só entra se a pessoa marcar o item e confirmar que leu e não há senha (`li_sem_senha`). O detector vira aviso.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { recusa, exigeConfirmacao, limpa, tenta } from './onda2/comum.mjs';

export const CATEGORIAS = { configuracoes: 'Configurações', mods: 'Mods', automacoes: 'Automações', habilidades: 'Habilidades' };
// Onda 18g · LISTA BRANCA: só viaja (e só é importado) o que casa aqui. Configurações: os arquivos que o servidor nomeia em `fontes`, se .json.
const ACEITOS = {
  configuracoes: /^[^/]+\.json$/,
  mods: /^(instalados\/)?[^/]+\/mod\.json$/, // só o manifesto; estado.json (ligado/desligado) e registro NUNCA viajam
  automacoes: /^(definicoes|desenho)\/.+\.json$/,
  habilidades: /^[^/]+\/[^/]+\.md$/,
};
const NOME_SEGREDO = /segredo|secret|token|chave|senha|password|credencia|cofre|\.env$|\.pem$|\.key$|id_rsa|pareamento/i;
// Nome de campo com cara de segredo, em qualquer caixa/separador (comparado sem `_ - . espaço`): accessToken, bot_token, X-Api-Key, "Senha"…
// Onda 18h (P1-2): + PT/ES/EN (acesso, contraseña, clave, pin, passphrase) e `auth` só poupa "author(s)" (antes poupava "authorization").
const CHAVE_SEGREDO = /token|secret|segredo|senha|passw|passwd|pwd|passphrase|apikey|accesskey|privatekey|chave|clave|contras|acesso|access|cookie|auth(?!ors?$)|credenc|credential|webhook|dsn|session|sessao|bearer|signature|connectionstring|^pass$|pass$|^pin($|code|number|numero)|pincode|key$/;
const normaliza = (k) => String(k).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const chaveSegredo = (k) => CHAVE_SEGREDO.test(normaliza(k));
// Valor com cara de segredo, qualquer que seja o nome do campo
const PADROES = [
  [/\bsk-[A-Za-z0-9_-]{3,}/, 'chave de API (sk-)'], [/\b(gh[pousr]_[A-Za-z0-9]{8,}|github_pat_\w{8,})/, 'token do GitHub'], [/\bxox[abposr]-[A-Za-z0-9-]{5,}/, 'token do Slack'],
  [/\b(AKIA|ASIA)[0-9A-Z]{12,}/, 'chave da AWS'], [/\beyJ[A-Za-z0-9_-]{8,}/, 'token JWT'], [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/i, 'cabeçalho de autorização'],
  [/\b\d{6,12}:[A-Za-z0-9_-]{25,}/, 'token de bot'], [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'chave privada'],
  [/[a-z][a-z0-9+.-]*:\/\/[^\s/:@"']+:[^\s/@"']+@/i, 'URL com usuário e senha'], [/hooks\.slack\.com\/(services|workflows|triggers)\//i, 'webhook do Slack'],
  [/discord(app)?\.com\/api\/webhooks\//i, 'webhook do Discord'], [/[?&#](access_?token|token|api_?key|apikey|key|secret|sig|signature|password|senha|auth|code)=[^&\s"']+/i, 'URL com token'],
  [/(^|[\s"'{,;])[\w .-]{0,40}?(senha|password|passw|pwd|secret|segredo|token|api[ _-]?key|apikey|chave|credencial|credential|cookie|authorization)\b[^\n:=]{0,30}[:=]\s*["']?[^\s"'#]{3,}/im, 'campo de segredo no texto'],
  // Onda 18h (P1-2): nome de campo colado em qualquer separador (`&pwd=`, `;Pwd=`), em PT/ES/EN
  [/(senha|contrase(ñ|n)a|clave|passw(or)?d|pwd|pass_?phrase|pin_?code|acesso|secret|segredo|token|api_?key|auth(orization)?|cookie)\s*[=:]\s*["']?[^\s"';&]{2,}/i, 'campo de segredo no texto'],
  // linha de comando: curl -u usuario:senha, mysql -pSENHA, --password, PGPASSWORD=, sshpass -p
  [/(^|\s)(-u|--user)\s+["']?[^\s:"']+:[^\s"']+/, 'usuário:senha na linha de comando'],
  [/\b(mysql|mysqldump|mariadb|mongosh?|redis-cli|sshpass)\b[^\n]*?\s-p["']?[^\s"']+/i, 'senha na linha de comando (-p)'],
  [/--pass(word|wd)?(=|\s+)["']?[^\s"'-][^\s"']*/i, 'senha na linha de comando (--password)'],
  [/\b[A-Z0-9_]*(PASS|PWD|SENHA|TOKEN|SECRET|API_?KEY|ACCESS_?KEY)[A-Z0-9_]*=\S+/, 'variável de ambiente com segredo'],
  // frase: "a senha do banco é X", "password is X", "senha X1234", "PIN do cartão 4821"
  [/\b(senha|password|passwd|contrase(ñ|n)a|clave|pin|pass ?phrase|segredo|secret|token)\b[^\n.]{0,40}?\s(é|eh|era|is|was|es|fica)\s*:?\s*["']?\S{3,}/i, 'senha escrita no texto'],
  [/\b(senha|password|contrase(ñ|n)a|clave|pass ?phrase)\s+["']?(?=[^\s"']*\d)[^\s"']{4,}/i, 'senha escrita no texto'],
  [/\b(senha|password|pin|clave)\b[^\n]{0,30}?\b\d{4,}\b/i, 'senha escrita no texto'],
];
const LONGO = /[A-Za-z0-9+_-]{32,}={0,2}/g, UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function padraoSegredo(s) {
  if (typeof s !== 'string' || s.length < 3) return null;
  for (const [re, nome] of PADROES) if (re.test(s)) return nome;
  for (const m of s.match(LONGO) || []) if (/\d/.test(m) && /[A-Za-z]/.test(m) && !UUID.test(m)) return 'sequência longa (hex/base64)'; // identificador UUID não conta
  return null;
}
/** Tira de um JSON todo campo que pareça segredo. Devolve { valor, removidos: ['a.b[2].c'] }. */
function tiraSegredos(o, onde = '', removidos = [], fundo = 0) {
  if (fundo > 40) { removidos.push(onde || '(raiz)'); return { valor: null, removidos }; }
  if (Array.isArray(o)) return { valor: o.flatMap((v, i) => { const p = `${onde}[${i}]`; if (typeof v === 'string' && padraoSegredo(v)) { removidos.push(p); return []; } return [tiraSegredos(v, p, removidos, fundo + 1).valor]; }), removidos };
  if (o && typeof o === 'object') {
    const saida = {};
    for (const [k, v] of Object.entries(o)) {
      const p = onde ? `${onde}.${k}` : k, vazio = v == null || v === '' || v === false;
      if ((chaveSegredo(k) && !vazio) || padraoSegredo(k) || (typeof v === 'string' && padraoSegredo(v))) { removidos.push(p); continue; }
      saida[k] = tiraSegredos(v, p, removidos, fundo + 1).valor;
    }
    return { valor: saida, removidos };
  }
  return { valor: o, removidos };
}
/** Exportação: { texto (sem segredo) | null (sai inteiro), removidos: [campos], motivo }. Nunca devolve o valor do segredo. */
export function semSegredos(caminho, texto) {
  if (NOME_SEGREDO.test(caminho)) return { texto: null, removidos: [], motivo: 'removido: possível segredo (o nome do arquivo)' };
  if (caminho.endsWith('.json')) {
    const j = tenta(() => JSON.parse(texto), undefined);
    if (j !== undefined) {
      const { valor, removidos } = tiraSegredos(j); if (!removidos.length) return { texto, removidos, motivo: null };
      const limpo = JSON.stringify(valor, null, 1); // confere o resultado de novo: se ainda sobrar algo, sai inteiro
      return padraoSegredo(limpo) || limpa(limpo) !== limpo ? { texto: null, removidos, motivo: 'removido: possível segredo' } : { texto: limpo, removidos, motivo: 'removido: possível segredo' };
    }
  }
  const tipo = padraoSegredo(texto) || (limpa(texto) !== texto ? 'chave, token ou senha' : null);
  return tipo ? { texto: null, removidos: [], motivo: `removido: possível segredo (${tipo})` } : { texto, removidos: [], motivo: null };
}
/** Motivo para o texto NÃO entrar como está (ou null). Usado na importação: pacote com segredo é recusado. */
export function motivoSegredo(caminho, texto) {
  const r = semSegredos(caminho, texto);
  return r.motivo ? (r.removidos.length ? `${r.motivo} (${r.removidos.length === 1 ? 'campo' : 'campos'} ${r.removidos.slice(0, 5).join(', ')})` : r.motivo) : null;
}
// ── Onda 18k (P2) · REGRA POR CONSTRUÇÃO. Vai sozinho só (a) booleano e (b) texto que é um valor de ENUM fixo daqui, debaixo de chave que
// é um NOME FIXO daqui (só letras). Número, texto livre, cor, tamanho, lista, chave de objeto que não é nome fixo, nome de pasta ou de
// arquivo: tudo é TEXTO, vai desmarcado, com a prévia inteira e o li_sem_senha. Não há detector no caminho do padrão: o que não é da
// lista fechada não sai. Caminho de item estruturado: nome fixo do servidor (fontes.arquivos) ou um nome neutro gerado aqui.
const CAMPO = /^(tema|theme|aparencia|appearance|modo|mode|preferencias|preferences|prefs|tela|telas|ui|visual|layout|disposicao|painel|paineis|panel|panels|barra|barralateral|sidebar|densidade|density|idioma|lingua|language|lang|locale|ordem|order|posicao|position|lado|side|ligado|ligada|ativo|ativa|habilitado|habilitada|desligado|desligada|disabled|enabled|visivel|visible|oculto|oculta|hidden|recolhido|recolhida|collapsed|fixo|fixado|pinned|mostrar|show|exibir|tamanho|size|escala|scale)$/;
const nomeFixo = (k) => /^[A-Za-z]{1,40}$/.test(k) && CAMPO.test(k.toLowerCase());
const ENUM = /^(claro|escuro|sistema|light|dark|system|auto|automatico|padrao|default|compacto|compacta|confortavel|normal|grande|pequeno|pequena|medio|media|esquerda|direita|topo|baixo|left|right|top|bottom|centro|center|lista|grade|cartoes|grid|list|cards|alto|alta|high|low|on|off|nenhum|none|pt|pt-br|en|en-us|es|es-es|horizontal|vertical|aberto|fechado|open|closed|solido|vidro|glass|solid)$/i;
/** Parte estruturada de um JSON pela regra acima (undefined = nada estruturado). */
export function estruturado(o, fundo = 0) {
  if (typeof o === 'boolean') return o;
  if (typeof o === 'string') return ENUM.test(o) ? o : undefined;
  if (fundo > 12 || !o || typeof o !== 'object' || Array.isArray(o)) return undefined;
  const saida = {};
  for (const [k, v] of Object.entries(o)) {
    if (!nomeFixo(k)) continue;
    const r = estruturado(v, fundo + 1);
    if (r !== undefined && !(r && typeof r === 'object' && !Object.keys(r).length)) saida[k] = r;
  }
  return Object.keys(saida).length ? saida : undefined;
}
const folhas = (o, onde = '') => (o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o).flatMap(([k, v]) => folhas(v, onde ? `${onde}.${k}` : k)) : [onde]);
const juntaFundo = (a, b) => {
  if (!a || typeof a !== 'object' || Array.isArray(a) || !b || typeof b !== 'object' || Array.isArray(b)) return b;
  const r = { ...a }; for (const [k, v] of Object.entries(b)) r[k] = juntaFundo(a[k], v); return r;
};
const SEGMENTO = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,120}$/;
const TETO = { arquivo: 256 * 1024, pacote: 5 * 1024 * 1024, itens: 400 };
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const caminhoSeguro = (c) => typeof c === 'string' && c.length <= 300 && !path.isAbsolute(c) && c.split('/').every((s) => SEGMENTO.test(s) && s !== '..' && s !== '.');
// realpath do ancestral que existe + o resto (a pasta pode ainda não existir: ela será criada dentro de um lugar real)
const realDe = (p) => { let a = p; while (!fs.existsSync(a) && path.dirname(a) !== a) a = path.dirname(a); return path.join(fs.realpathSync(a), path.relative(a, p)); };
const aceito = (cat, c) => Boolean(ACEITOS[cat]?.test(c));
/** Nome para gente: "Mod tema", "Habilidade resumir", "Automação manha"; configuração fica com o nome do arquivo. */
export function nomeLegivel(cat, c) {
  const p = c.split('/');
  if (cat === 'mods') return `Mod ${p[p.length - 2]}`;
  if (cat === 'habilidades') return `Habilidade ${p[0]}${p[1] === 'SKILL.md' ? '' : ` (${p[1]})`}`;
  if (cat === 'automacoes') return `${p[0] === 'desenho' ? 'Desenho da automação' : 'Automação'} ${(p[1] || '').replace(/\.json$/, '')}`;
  return c;
}
// Diferença curta, linha a linha (LCS), para a prévia. JSON é formatado antes para a diferença sair por campo.
const formata = (t) => tenta(() => JSON.stringify(JSON.parse(t), null, 1), t);
export function diferenca(antes, depois, teto = 40) {
  const a = antes == null ? [] : formata(antes).split('\n'), b = formata(depois).split('\n'), out = [];
  if (a.length * b.length > 250000) out.push(...a.map((x) => ({ t: '-', x })), ...b.map((x) => ({ t: '+', x }))); // grande demais para LCS: mostra tudo como troca
  else {
    const L = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; } else if (i < a.length && (j >= b.length || L[i + 1][j] >= L[i][j + 1])) out.push({ t: '-', x: a[i++] }); else out.push({ t: '+', x: b[j++] });
    }
  }
  return { linhas: out.slice(0, teto).map((l) => ({ t: l.t, x: l.x.length > 200 ? `${l.x.slice(0, 200)}…` : l.x })), mais: Math.max(0, out.length - teto) };
}

/** `fontes`: { categoria: { base, arquivos?: [nomes] (só estes, na base) | recursivo?: true | so?: RegExp } } */
export function criarSincronizar({ fontes, copias, agora = () => new Date(), aoImportar = () => [], aoDesfazer = () => {} }) {
  const destino = (cat, c) => {
    const f = fontes[cat]; if (!f) recusa(400, `categoria desconhecida: ${cat}`);
    if (!aceito(cat, c)) recusa(400, `"${c}" não é um tipo de arquivo aceito em ${CATEGORIAS[cat]}`);
    const base = path.resolve(f.base), d = path.join(base, ...c.split('/')); if (!d.startsWith(base + path.sep)) recusa(400, 'caminho fora da pasta');
    if (f.arquivos && !f.arquivos.includes(c)) recusa(400, `"${c}" não é um arquivo aceito em ${CATEGORIAS[cat]}`); if (f.so && !f.so.test(c)) recusa(400, `"${c}" não é aceito em ${CATEGORIAS[cat]}`);
    // realpath: link (no arquivo ou numa pasta do caminho) que leve para fora da pasta de dados não pode desviar a gravação.
    // shortcut: confere antes de gravar (sem O_NOFOLLOW na escrita); troca do disco entre a conferência e a gravação não é coberta.
    if (tenta(() => fs.lstatSync(d).isSymbolicLink(), false)) recusa(400, `${nomeLegivel(cat, c)}: o destino é um atalho (link); importação recusada`);
    const raiz = realDe(base), real = realDe(path.dirname(d));
    if (real !== raiz && !real.startsWith(raiz + path.sep)) recusa(400, `${nomeLegivel(cat, c)}: a pasta de destino aponta para fora da pasta de dados; importação recusada`);
    return d;
  };
  // Mod importado entra DESLIGADO: grava ligado:false no <mods>/estado.json (o mesmo arquivo que servidor/mods/mods.mjs lê). Devolve o estado anterior p/ desfazer.
  const arqEstadoMods = () => fontes.mods && path.join(path.resolve(fontes.mods.base), 'estado.json');
  const leEstadoMods = () => { const d = tenta(() => JSON.parse(fs.readFileSync(arqEstadoMods(), 'utf8')), null); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; };
  const gravaEstadoMods = (d) => { const a = arqEstadoMods(); fs.writeFileSync(`${a}.tmp`, JSON.stringify(d), { mode: 0o600 }); fs.renameSync(`${a}.tmp`, a); };
  function desligaMods(itens) {
    if (!itens.length || !arqEstadoMods()) return {};
    const e = leEstadoMods(), antes = {};
    for (const x of itens) {
      const pasta = x.caminho.split('/').slice(-2)[0], id = tenta(() => JSON.parse(x.texto).id, null);
      for (const k of new Set([pasta, typeof id === 'string' ? id : pasta])) { if (!(k in antes)) antes[k] = e[k] ?? null; e[k] = { ...(e[k] || {}), ligado: false }; }
    }
    gravaEstadoMods(e); return antes;
  }
  function lista(cat) {
    const f = fontes[cat]; if (!f || !tenta(() => fs.statSync(f.base).isDirectory(), false)) return [];
    if (f.arquivos) return f.arquivos.filter((n) => tenta(() => fs.lstatSync(path.join(f.base, n)).isFile(), false));
    const saida = [], anda = (dir, rel, fundo) => {
      if (fundo > 6) return;
      for (const e of tenta(() => fs.readdirSync(dir, { withFileTypes: true }), [])) {
        if (e.name.startsWith('.')) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory() && f.recursivo) anda(path.join(dir, e.name), r, fundo + 1);
        else if (e.isFile() && (!f.so || f.so.test(r))) saida.push(r); // link não é seguido (isFile/isDirectory de Dirent não seguem)
      }
    };
    anda(f.base, '', 0); return saida.sort();
  }
  function exportar(c = {}) {
    const conteudo = Array.isArray(c.conteudo) ? c.conteudo.filter((x) => CATEGORIAS[x]) : [];
    const incluir = new Set(Array.isArray(c.incluir) ? c.incluir.filter((x) => typeof x === 'string').slice(0, TETO.itens) : []); // "categoria:caminho" que a pessoa marcou
    if (!conteudo.length) recusa(400, 'escolha pelo menos um tipo de conteúdo');
    if (incluir.size && c.li_sem_senha !== true) recusa(400, 'para levar um texto, abra o texto inteiro e confirme que leu e não há senha nele');
    const itens = [], textos = [], fora = [];
    const neutros = {}; // caminho neutro por categoria: nome de pasta/arquivo do disco é texto e não vai sozinho
    const neutro = (cat, c) => {
      if (fontes[cat]?.arquivos?.includes(c)) return c; // nome fixo do servidor
      const n = (neutros[cat] = (neutros[cat] || 0) + 1);
      if (cat === 'mods') return `mod-${n}/mod.json`;
      if (cat === 'automacoes') { const sub = c.startsWith('desenho/') ? 'desenho' : 'definicoes'; return `${sub}/${sub === 'desenho' ? 'desenho' : 'automacao'}-${n}.json`; }
      return `${cat}-${n}.json`;
    };
    let total = 0;
    const poe = (item, nome) => {
      if ((total += Buffer.byteLength(item.texto)) > TETO.pacote || itens.length >= TETO.itens) { fora.push({ categoria: item.categoria, caminho: item.caminho, nome, motivo: 'o pacote chegou ao teto' }); return; }
      itens.push(item);
    };
    for (const categoria of conteudo) for (const caminho of lista(categoria)) {
      const nome = nomeLegivel(categoria, caminho), chave = `${categoria}:${caminho}`;
      if (!caminhoSeguro(caminho)) { fora.push({ categoria, caminho, nome, motivo: 'nome fora do padrão' }); continue; }
      if (!aceito(categoria, caminho)) continue; // fora da lista branca: não entra (estado de mod, registro, log… são internos do app)
      if (NOME_SEGREDO.test(caminho)) { fora.push({ categoria, caminho, nome, motivo: 'fica: o nome do arquivo é de segredo' }); continue; }
      const buf = tenta(() => fs.readFileSync(path.join(fontes[categoria].base, ...caminho.split('/'))), null);
      if (!buf) continue;
      if (buf.length > TETO.arquivo) { fora.push({ categoria, caminho, nome, motivo: 'fica: grande demais' }); continue; }
      const bruto = buf.toString('utf8');
      if (bruto.includes('\0') || Buffer.from(bruto, 'utf8').length !== buf.length) { fora.push({ categoria, caminho, nome, motivo: 'fica: não é texto' }); continue; }
      const json = caminho.endsWith('.json') ? tenta(() => JSON.parse(bruto), undefined) : undefined;
      const est = json === undefined ? undefined : estruturado(json);
      const inteiro = est !== undefined && JSON.stringify(est) === JSON.stringify(json); // o arquivo todo é dado estruturado: vai como está
      if (incluir.has(chave)) { poe({ categoria, caminho, texto: bruto, marcado: true }, nome); continue; } // a pessoa leu e marcou: vai o texto inteiro, com o nome real
      // sai re-serializado (nunca o bruto: espaço e ordem do arquivo também são texto)
      if (est !== undefined) poe({ categoria, caminho: neutro(categoria, caminho), texto: JSON.stringify(est, null, 1), ...(inteiro ? {} : { parcial: true }), campos: folhas(est), origem: caminho }, nome);
      if (inteiro && fontes[categoria]?.arquivos?.includes(caminho)) continue; // nome fixo e tudo estruturado: não sobrou texto
      const aviso = padraoSegredo(bruto) || (limpa(bruto) !== bruto ? 'chave, token ou senha' : null);
      textos.push({ categoria, caminho, nome, chave, texto: bruto, ...(aviso ? { aviso } : {}), ...(est !== undefined ? { campos_que_vao: folhas(est) } : {}) });
    }
    const vao = itens.map((x) => ({ categoria: x.categoria, caminho: x.caminho, nome: nomeLegivel(x.categoria, x.caminho), ...(x.origem && x.origem !== x.caminho ? { de: nomeLegivel(x.categoria, x.origem) } : {}), como: x.marcado ? 'texto inteiro (você marcou)' : x.parcial ? 'só os campos da lista' : 'arquivo inteiro (só dado estruturado)', ...(x.campos ? { campos: x.campos } : {}) }));
    if (c.previa) return { previa: true, itens: itens.length, vao, textos, fora };
    const em = agora().toISOString(), pacote = { tipo: 'koema-pacote', versao: '1', gerado_em: em, conteudo, itens: itens.map(({ categoria, caminho, texto, parcial }) => ({ categoria, caminho, texto, ...(parcial ? { parcial: true } : {}) })) };
    const nome = `koema-pacote-${em.slice(0, 10)}.json`, texto = JSON.stringify(pacote, null, 1);
    return { nome, tamanho: Buffer.byteLength(texto), itens: itens.length, vao, ficaram: textos.map(({ categoria, caminho, nome: n }) => ({ categoria, caminho, nome: n, motivo: 'fica: texto não marcado' })), fora, pacote: texto };
  }
  function ler(bruto) {
    if (typeof bruto !== 'string' || !bruto) recusa(400, 'mande o conteúdo do pacote');
    if (bruto.length > TETO.pacote * 1.5) recusa(413, 'pacote grande demais');
    const p = tenta(() => JSON.parse(bruto), null);
    if (!p || p.tipo !== 'koema-pacote') recusa(400, 'isto não é um pacote da Koema');
    if (p.versao !== '1') recusa(400, `versão de pacote não suportada: ${String(p.versao).slice(0, 10)}`);
    if (!Array.isArray(p.itens) || p.itens.length > TETO.itens) recusa(400, 'pacote sem lista de itens válida');
    const erros = [];
    const itens = p.itens.map((x, i) => {
      if (!x || !CATEGORIAS[x.categoria] || !caminhoSeguro(x.caminho) || typeof x.texto !== 'string' || x.texto.length > TETO.arquivo) { erros.push(`item ${i + 1}: formato inválido`); return null; }
      const m = motivoSegredo(x.caminho, x.texto); if (m) { erros.push(`${CATEGORIAS[x.categoria]} › ${x.caminho}: ${m} (segredo não é importado)`); return null; }
      try { destino(x.categoria, x.caminho); } catch (e) { erros.push(e.message); return null; }
      if (x.parcial === true && (!x.caminho.endsWith('.json') || tenta(() => { const j = JSON.parse(x.texto); return !j || typeof j !== 'object' || Array.isArray(j); }, true))) { erros.push(`item ${i + 1}: parte estruturada inválida`); return null; }
      return { categoria: x.categoria, caminho: x.caminho, texto: x.texto, ...(x.parcial === true ? { parcial: true } : {}) };
    });
    if (erros.length) recusa(400, `pacote recusado: ${erros.slice(0, 3).join('; ')}${erros.length > 3 ? ` (e mais ${erros.length - 3})` : ''}`, { erros });
    return { gerado_em: typeof p.gerado_em === 'string' ? p.gerado_em.slice(0, 40) : null, conteudo: [...new Set(itens.map((x) => x.categoria))], itens };
  }
  // Item parcial (onda 18i): só os campos estruturados; na importação eles entram POR CIMA do arquivo que já existe (o resto dele fica).
  const finalDe = (x, atual) => {
    if (!x.parcial) return x.texto;
    const a = atual == null ? {} : tenta(() => JSON.parse(atual), null);
    return JSON.stringify(juntaFundo(a && typeof a === 'object' && !Array.isArray(a) ? a : {}, JSON.parse(x.texto)), null, 1);
  };
  const previa = (p) => p.itens.map((x) => {
    const atual = tenta(() => fs.readFileSync(destino(x.categoria, x.caminho), 'utf8'), null), fim = finalDe(x, atual);
    const estado = atual == null ? 'novo' : atual === fim || (x.parcial && formata(atual) === formata(fim)) ? 'igual' : 'muda';
    return { categoria: x.categoria, rotulo: CATEGORIAS[x.categoria], caminho: x.caminho, nome: nomeLegivel(x.categoria, x.caminho), estado, texto: fim, ...(estado === 'igual' ? {} : { diferenca: diferenca(atual, fim) }) };
  });
  const contagem = (pv) => ({ novos: pv.filter((x) => x.estado === 'novo').length, mudam: pv.filter((x) => x.estado === 'muda').length, iguais: pv.filter((x) => x.estado === 'igual').length });
  function validar(c = {}) {
    const p = ler(c.pacote), pv = previa(p);
    return { valido: true, manifesto: { tipo: 'koema-pacote', versao: '1', gerado_em: p.gerado_em, conteudo: p.conteudo }, previa: pv.map(({ texto: _t, ...x }) => x), ...contagem(pv) };
  }
  function importar(c = {}) {
    const p = ler(c.pacote), pv = previa(p), n = contagem(pv), muda = pv.filter((x) => x.estado !== 'igual');
    if (!muda.length) recusa(409, 'nada a importar: tudo no pacote já é igual ao que está aqui');
    const pl = (k, um, varios) => `${k} ${k === 1 ? um : varios}`;
    const resumo = [`Importar o pacote de ${p.gerado_em ? new Date(p.gerado_em).toLocaleDateString('pt-BR') : 'data desconhecida'}: ${pl(n.novos, 'arquivo novo', 'arquivos novos')}, ${pl(n.mudam, 'que muda', 'que mudam')}, ${pl(n.iguais, 'igual', 'iguais')}.`,
      ...muda.map((x) => `${x.estado === 'novo' ? 'Novo' : 'Muda'}: ${x.rotulo} › ${x.nome}`), ...(muda.some((x) => x.categoria === 'mods') ? ['Mod importado entra DESLIGADO: ligar é outro passo, em Mods.'] : []),
      'Antes de gravar, o app guarda uma cópia do que muda: dá para desfazer.'].join('\n');
    exigeConfirmacao(c, resumo);
    const id = `${agora().toISOString().replace(/[-:.]/g, '').slice(0, 15)}-${crypto.randomBytes(3).toString('hex')}`, dir = path.join(copias, id);
    fs.mkdirSync(path.join(dir, 'antes'), { recursive: true, mode: 0o700 });
    const registro = [];
    for (const [i, x] of p.itens.entries()) {
      if (pv[i].estado === 'igual') continue;
      const d = destino(x.categoria, x.caminho), antes = tenta(() => fs.readFileSync(d), null), copia = antes == null ? null : `${registro.length}.antes`;
      if (copia) fs.writeFileSync(path.join(dir, 'antes', copia), antes, { mode: 0o600 });
      fs.mkdirSync(path.dirname(d), { recursive: true });
      fs.writeFileSync(d, pv[i].texto, { mode: 0o600 });
      registro.push({ categoria: x.categoria, caminho: x.caminho, copia, sha: sha(pv[i].texto) });
    }
    const modsAntes = desligaMods(p.itens.filter((x, i) => x.categoria === 'mods' && pv[i].estado !== 'igual'));
    const extras = tenta(() => aoImportar(registro), []) || []; // ex.: habilidade nova entra na lista do app DESLIGADA
    fs.writeFileSync(path.join(dir, 'registro.json'), JSON.stringify({ id, em: agora().toISOString(), gerado_em: p.gerado_em, itens: registro, extras, modsAntes }), { mode: 0o600 });
    return { feito: `pacote importado: ${registro.length === 1 ? '1 arquivo gravado' : `${registro.length} arquivos gravados`}`, itens: registro.length, desfazer: id };
  }
  const registroDe = (id) => { if (typeof id !== 'string' || !/^[0-9TZ]{15}-[0-9a-f]{6}$/.test(id)) recusa(400, 'importação inválida'); return tenta(() => JSON.parse(fs.readFileSync(path.join(copias, id, 'registro.json'), 'utf8')), null) || recusa(404, 'importação não encontrada'); };
  function importacoes() {
    const ids = tenta(() => fs.readdirSync(copias), []).filter((n) => /^[0-9TZ]{15}-[0-9a-f]{6}$/.test(n)).sort().reverse().slice(0, 10);
    return { importacoes: ids.map((id) => tenta(() => { const r = registroDe(id); return { id, em: r.em, itens: r.itens.length, desfeita: Boolean(r.desfeita_em) }; }, null)).filter(Boolean) };
  }
  function desfazer(c = {}) {
    const r = registroDe(c.id); if (r.desfeita_em) recusa(409, 'esta importação já foi desfeita');
    const linhas = r.itens.map((x) => {
      const atual = tenta(() => fs.readFileSync(destino(x.categoria, x.caminho), 'utf8'), null);
      return { ...x, mexido: atual != null && sha(atual) !== x.sha };
    });
    const resumo = [`Desfazer a importação de ${new Date(r.em).toLocaleString('pt-BR')}: ${linhas.length === 1 ? '1 arquivo' : `${linhas.length} arquivos`}.`,
      ...linhas.map((x) => `${x.copia ? 'Volta ao que era' : 'Sai (não existia antes)'}: ${CATEGORIAS[x.categoria]} › ${x.caminho}${x.mexido ? ' (mudou depois da importação: fica como está)' : ''}`)].join('\n');
    exigeConfirmacao(c, resumo);
    let feitos = 0;
    for (const x of linhas) {
      if (x.mexido) continue;
      const d = destino(x.categoria, x.caminho);
      if (x.copia) fs.writeFileSync(d, fs.readFileSync(path.join(copias, r.id, 'antes', x.copia)), { mode: 0o600 }); else tenta(() => fs.unlinkSync(d));
      feitos++;
    }
    tenta(() => aoDesfazer(r.extras || []));
    if (r.modsAntes && Object.keys(r.modsAntes).length) tenta(() => { const e = leEstadoMods(); for (const [id, v] of Object.entries(r.modsAntes)) { if (v == null) delete e[id]; else e[id] = v; } gravaEstadoMods(e); });
    fs.writeFileSync(path.join(copias, r.id, 'registro.json'), JSON.stringify({ ...r, desfeita_em: agora().toISOString() }), { mode: 0o600 });
    return { feito: `importação desfeita: ${feitos} de ${linhas.length} ${linhas.length === 1 ? 'arquivo voltou' : 'arquivos voltaram'}`, voltaram: feitos };
  }
  return { exportar, validar, importar, importacoes, desfazer };
}

export function registrarSincronizar(roteador, s) {
  roteador.escrita('/api/k/sync/exportar', (c) => s.exportar(c)); // POST com token: o pacote sai só para a tela da sessão
  roteador.escrita('/api/k/sync/validar', (c) => s.validar(c));
  roteador.escrita('/api/k/sync/importar', (c) => s.importar(c));
  roteador.escrita('/api/k/sync/desfazer', (c) => s.desfazer(c));
  roteador.leitura('/api/k/sync/importacoes', () => s.importacoes());
}
