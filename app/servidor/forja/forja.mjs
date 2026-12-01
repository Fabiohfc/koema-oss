// D490 (segunda metade) · Forja mínima: o fluxo "peça e eu crio" para módulo SÓ DE TELA, como máquina de estados em disco.
// Um pedido = uma pasta `<raiz>/<id>/` com `eventos.jsonl` (só acrescenta) e `modulo/` (a construção). O estado é a projeção
// dos eventos: fechar a tela, cair no meio e reabrir dá no mesmo ponto.
// Régua de confiança (a mesma do harness): o que APROVA, INSTALA, DESFAZ, CANCELA ou CRIA pedido só nasce de chamada da TELA
// (rota com token e Origin local, ver rotas.mjs). Motor, construtor e auditor são funções injetadas que só devolvem DADO:
// nenhum campo devolvido por eles é lido como decisão, e nenhum deles recebe caminho de disco nem o token do app.
// A Forja não escreve em `~/.koema/modulos/`: instalar é a rotina do carregador (primeira metade), chamada só em `aprovar`.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { recusa, Recusa, limpa, sha, exigeConfirmacao, tokenInterno } from '../onda2/comum.mjs';
import { CATALOGO, temLeitura } from '../modulos/catalogo.mjs';
import { RE_NOME, RE_VERSAO, RE_ARQUIVO, LIMITES, MIME, nomeReservado, validaManifesto, confere, hashes, Defeito } from '../modulos/manifesto.mjs';
import { normalizarPlano } from '../harness/plano.mjs';

export const LIMITES_FORJA = Object.freeze({ pedido: 2000, abertos: 10, voltas: 3, achados: 40, previaMs: 30 * 60_000, arquivosPlano: 19 });
const RE_ID = /^p-\d{8}-[0-9a-f]{6}$/;
const ENTRADA = 'index.html';
// Só evento com origem na TELA decide. Evento destes tipos com outra origem é ignorado pela projeção.
const SO_DA_TELA = new Set(['pedido.criado', 'plano.decidido', 'instalado', 'desfeito', 'cancelado']);
const FINAIS = new Set(['recusado', 'plano_recusado', 'parado', 'instalado', 'desfeito', 'cancelado']);

const linha = (v, max, nome) => ((typeof v === 'string' && v.trim() && v.trim().length <= max && !/[\u0000-\u001f\u007f<>]/.test(v.trim()))
  ? limpa(v.trim().replace(/\s+/g, ' ')) : recusa(400, `${nome}: texto de 1 a ${max} caracteres, em uma linha, sem < >`));
const linhas = (v, min, max, tam, nome) => ((Array.isArray(v) && v.length >= min && v.length <= max) ? v.map((x) => linha(x, tam, nome)) : recusa(400, `${nome}: lista de ${min} a ${max} itens`));
const vazio = (v) => v == null || v === false || (Array.isArray(v) && !v.length);

// ---- 1. ESPEC: a redação vem do motor; a ESTRUTURA é conferida aqui. Fora do escopo = recusa com o motivo, nunca rebaixa em silêncio.
const FORA = [ // [campo, motivo]
  ['controle', 'fora em definitivo: módulo que toque no próprio controle (travas, aprovações, trust)'],
  ['servidor', 'isso pede decisão própria: módulo com servidor'],
  ['ferramentas', 'isso pede decisão própria: ferramenta de módulo'],
  ['escreve', 'isso pede decisão própria: módulo que escreve (esta versão é só tela + leitura do catálogo)'],
  ['rede', 'isso pede decisão própria: módulo com rede (esta versão não fala com endereço nenhum)'],
];
const CAMPOS = ['nome', 'versao', 'titulo', 'rotulo', 'descricao', 'mostra', 'leituras', 'nao_faz', ...FORA.map(([c]) => c)];
// O pedido fala de algo que a espec diz que o módulo não faz? Vira aviso no cartão E no texto do plano (a aprovação cobre o corte).
const SINAIS = [[/\b(salv|grav|escrev|export|edit|apag|envi|cri(?:e|ar) arquiv)\w*/i, 'escrever'], [/\b(internet|rede|site|baix|download|https?|api externa)\w*/i, 'rede'],
  [/\b(servidor|backend|processo|daemon)\w*/i, 'servidor'], [/\b(ferramenta|comando|terminal|shell)\w*/i, 'ferramenta'], [/\b(trava|aprova|trust|guarda|permiss)\w*/i, 'controle']];

export function validaEspec(bruto, pedido = '') {
  const nao = (motivo) => ({ ok: false, motivo });
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return nao('o motor não devolveu uma espec estruturada');
  for (const k of Object.keys(bruto)) if (!CAMPOS.includes(k)) return nao(`espec com campo desconhecido "${String(k).slice(0, 40)}": recusada inteira (campo de fora não é lido nem rebaixado)`);
  for (const [campo, motivo] of FORA) if (!vazio(bruto[campo])) return nao(motivo);
  try {
    if (typeof bruto.nome !== 'string' || !RE_NOME.test(bruto.nome)) return nao('nome do módulo inválido (3 a 32, minúsculas, dígitos e hífen)');
    const res = nomeReservado(bruto.nome);
    if (res) return nao(`fora em definitivo: o nome usa "${res}", que é peça do próprio app ou do controle e nunca é módulo`);
    const versao = bruto.versao ?? '1.0.0';
    if (typeof versao !== 'string' || !RE_VERSAO.test(versao)) return nao('versão inválida (N.N.N)');
    if (!Array.isArray(bruto.leituras) || bruto.leituras.length > 20 || new Set(bruto.leituras).size !== bruto.leituras.length) return nao('leituras: lista sem repetição, até 20');
    for (const l of bruto.leituras) if (!temLeitura(l)) return nao(`a leitura "${String(l).slice(0, 60)}" não existe no catálogo fechado (${Object.keys(CATALOGO).join(', ')}); acrescentar leitura ao catálogo é decisão própria`);
    const espec = { nome: bruto.nome, versao, titulo: linha(bruto.titulo, 60, 'título'), rotulo: linha(bruto.rotulo, 30, 'rótulo'), descricao: linha(bruto.descricao, 300, 'descrição'),
      mostra: linhas(bruto.mostra, 1, 8, 200, 'o que a tela mostra'), leituras: [...bruto.leituras], nao_faz: linhas(bruto.nao_faz, 1, 8, 200, 'o que NÃO faz') };
    const avisos = SINAIS.map(([re, o_que]) => [re.exec(String(pedido)), o_que]).filter(([m]) => m)
      .map(([m, o_que]) => `o pedido fala em "${m[0].slice(0, 30)}" (${o_que}); esta espec diz que o módulo NÃO faz isso. Se era essencial, recuse o plano`);
    return { ok: true, espec, avisos };
  } catch (e) { if (e instanceof Recusa) return nao(`espec fora do formato: ${e.message}`); throw e; }
}

// ---- 2. PLANO: lista de arquivos com propósito, na forma canônica do harness (o texto exato é o que se aprova) ---------------
function montaPlano(espec, avisos, arquivos, normalizar) {
  if (!Array.isArray(arquivos) || !arquivos.length || arquivos.length > LIMITES_FORJA.arquivosPlano) recusa(400, `plano: de 1 a ${LIMITES_FORJA.arquivosPlano} arquivos`);
  const lista = arquivos.map((a) => {
    if (!a || typeof a !== 'object' || Object.keys(a).some((k) => !['caminho', 'proposito'].includes(k))) recusa(400, 'plano: cada arquivo é { caminho, proposito }');
    if (typeof a.caminho !== 'string' || !RE_ARQUIVO.test(a.caminho) || a.caminho === 'manifesto.json') recusa(400, `plano: caminho não aceito "${String(a.caminho).slice(0, 80)}" (até duas subpastas; html, js, css, json, png, txt)`);
    return { caminho: a.caminho, proposito: linha(a.proposito, 300, `propósito de ${a.caminho}`) };
  });
  if (new Set(lista.map((a) => a.caminho)).size !== lista.length) recusa(400, 'plano: arquivo repetido');
  if (!lista.some((a) => a.caminho === ENTRADA)) recusa(400, `plano: falta ${ENTRADA} (a entrada da tela)`);
  try { validaManifesto(manifestoDe(espec, Object.fromEntries(lista.map((a) => [a.caminho, '0'.repeat(64)])), 'plano')); } // nome de arquivo reservado cai aqui
  catch (e) { if (e instanceof Defeito) recusa(400, `plano: ${e.message}`); throw e; }
  const pl = normalizar({ titulo: `Módulo "${espec.nome}" ${espec.versao}: ${espec.titulo}`,
    passos: [{ texto: `Tela: ${espec.mostra.join('; ')}`.slice(0, 500), le: espec.leituras }, ...lista.map((a) => ({ texto: `${a.caminho}: ${a.proposito}`, escreve: [a.caminho] }))],
    riscos: [...espec.nao_faz.map((n) => `não faz: ${n}`), ...avisos].slice(0, 12) });
  return { arquivos: lista, texto: pl.texto, sha: pl.sha };
}
const manifestoDe = (espec, arquivos, pedido) => ({ formato: 1, nome: espec.nome, versao: espec.versao, descricao: espec.descricao, autor: 'Koema (Forja)',
  origem: { tipo: 'forja', referencia: `pedido ${pedido}` }, licenca: 'uso interno', acrescenta: { tela: { entrada: ENTRADA, titulo: espec.titulo, lateral: { rotulo: espec.rotulo } } },
  leituras: espec.leituras, arquivos });

// ---- projeção: o estado de um pedido, só dos eventos --------------------------------------------------------------------------
export function projetar(eventos) {
  const p = { estado: 'novo', pedido: null, alvo: null, espec: null, avisos: [], plano: null, construcoes: 0, retorno: [], checagem: null, auditoria: null, achados_antes: 0,
    proposta: null, motivo: null, instalado: null };
  for (const e of eventos) {
    const d = e.d || {};
    if (SO_DA_TELA.has(e.tipo) && e.origem !== 'tela') continue;
    if (FINAIS.has(p.estado) && !(p.estado === 'instalado' && e.tipo === 'desfeito')) continue;
    switch (e.tipo) {
      case 'pedido.criado': p.pedido = d.texto; p.alvo = d.alvo || null; break;
      case 'espec.recusada': p.estado = 'recusado'; p.motivo = d.motivo; break;
      case 'espec.pronta': p.espec = d.espec; p.avisos = d.avisos || []; p.estado = 'espec_pronta'; break;
      case 'plano.proposto': if (['espec_pronta', 'plano_proposto'].includes(p.estado)) { p.plano = { ...d, estado: 'proposto' }; p.estado = 'plano_proposto'; } break;
      case 'plano.decidido': // aprovação só vale para o plano em vigor, pelo sha do texto exato
        if (p.estado !== 'plano_proposto') break;
        if (d.decisao === 'aprovado' && d.sha === p.plano.sha) { p.plano.estado = 'aprovado'; p.estado = 'construindo'; }
        else if (d.decisao === 'recusado') { p.plano.estado = 'recusado'; p.estado = 'plano_recusado'; p.motivo = d.nota || 'plano recusado na tela'; }
        break;
      case 'construcao.fim': p.construcoes++; p.checagem = p.auditoria = null;
        if (d.ok) { p.estado = 'checando'; p.retorno = []; } else { p.estado = 'construindo'; p.retorno = d.barrados || []; }
        break;
      case 'checagem.fim': p.checagem = d;
        if (d.ok) p.estado = 'auditando'; else { p.estado = 'construindo'; p.retorno = d.problemas || []; }
        break;
      case 'auditoria.fim': { p.auditoria = d;
        const materiais = (d.achados || []).filter((a) => a.gravidade === 'material');
        if (materiais.length) { p.estado = 'construindo'; p.retorno = materiais.map((a) => `[auditor] ${a.arquivo}: ${a.texto}`); p.achados_antes += materiais.length; } else p.estado = 'propondo';
        break; }
      case 'proposta.pronta': p.proposta = d; p.estado = 'proposto'; break;
      case 'parado': p.estado = 'parado'; p.motivo = d.motivo; break;
      case 'instalado': p.estado = 'instalado'; p.instalado = { nome: d.nome, versao: d.versao }; break;
      case 'desfeito': p.estado = 'desfeito'; break;
      case 'cancelado': p.estado = 'cancelado'; p.motivo = 'cancelado na tela'; break;
      default: break; // construcao.inicio, previa.*, erro: só linha do tempo
    }
  }
  return p;
}

// Portão de cópia padrão: o `cleanroom_check.py` da skill koema-cleanroom, como está (marcas, sobreposição de n-gramas, ativo sem atribuição).
export const portaoCleanroom = ({ script, python = 'python3', proibidos = [] }) => ({ pasta, alvo }) => new Promise((ok) => {
  execFile(python, ['-I', script, pasta, '--reference', alvo, ...proibidos.flatMap((m) => ['--forbid', m])], { timeout: 60_000, maxBuffer: 4 << 20 }, (e, saida) => {
    const achados = String(saida || '').split('\n').filter((l) => l && !/^(LIMPO|REPROVADO)\b/.test(l)).slice(0, 40);
    if (e && e.code !== 1) return ok({ ok: false, achados: ['o portão de cópia não rodou (falha ao executar o cleanroom_check.py)'] }); // não rodou = não passou
    ok({ ok: !e, achados });
  });
});

// raiz: pasta da forja (em produção ~/.koema/forja; tem de estar em `candidatas` do carregador) · modulos: o que criarModulos devolve
// motor: { espec({ pedido, catalogo }), plano({ espec }) } · construtor({ espec, arquivos, achados, volta }) → { arquivos: [{ caminho, conteudo | base64 }] }
// auditor({ espec, arquivos: [{ caminho, conteudo }] }) → { achados: [{ gravidade: material | menor | nota, arquivo, texto }] }
// portaoCopia({ pasta, alvo }) → { ok, achados } · plano.normalizar: forma canônica do harness · aoEvento(id, evento): espelho no log da sessão
export function criarForja({ raiz, modulos, motor, construtor, auditor, portaoCopia = null, plano = { normalizar: normalizarPlano }, agora = Date.now, limites = LIMITES_FORJA,
  aoEvento = () => {}, soLeitura = false }) {
  const emCurso = new Set(), previas = new Map();
  const dirDe = (id) => { if (typeof id !== 'string' || !RE_ID.test(id)) recusa(400, 'pedido inválido'); return path.join(raiz, id); };
  const pastaModulo = (id) => path.join(dirDe(id), 'modulo');

  function eventos(id) {
    const arq = path.join(dirDe(id), 'eventos.jsonl');
    let bruto; try { bruto = fs.readFileSync(arq, 'utf8'); } catch { recusa(404, 'pedido não encontrado'); }
    const saida = [];
    for (const l of bruto.split('\n')) { if (!l) continue; try { saida.push(JSON.parse(l)); } catch { /* linha cortada por queda: não é evento */ } }
    return saida;
  }
  function ev(id, tipo, d = {}, origem = 'servidor') {
    if (soLeitura) recusa(403, 'modo só leitura: a Forja não anda nesta instância');
    const e = { seq: eventos(id).length + 1, em: new Date(agora()).toISOString(), tipo, origem, d };
    const arq = path.join(dirDe(id), 'eventos.jsonl'), cortada = fs.statSync(arq).size > 0 && !fs.readFileSync(arq, 'utf8').endsWith('\n');
    fs.appendFileSync(arq, (cortada ? '\n' : '') + JSON.stringify(e) + '\n', { mode: 0o600 }); // linha cortada por queda não cola na seguinte
    try { aoEvento(id, e); } catch { /* espelho não derruba o fluxo */ }
    return e;
  }
  const estado = (id) => projetar(eventos(id));
  const exige = (id, ...estados) => { const p = estado(id); if (!estados.includes(p.estado)) recusa(409, `o pedido está em "${p.estado}"; isso só vale em: ${estados.join(', ')}`); return p; };
  const ids = () => { try { return fs.readdirSync(raiz).filter((d) => RE_ID.test(d)).sort(); } catch { return []; } };

  // ---- 3. CONSTRUÇÃO: só esta rotina escreve, e só dentro de `<pedido>/modulo/`. O construtor devolve conteúdo; nunca vê caminho.
  function grava(pasta, planejados, saida) {
    const barrados = [], escritos = [], real = fs.realpathSync(pasta);
    const ignorados = saida && typeof saida === 'object' ? Object.keys(saida).filter((k) => k !== 'arquivos').map((k) => String(k).slice(0, 40)) : [];
    const itens = Array.isArray(saida?.arquivos) ? saida.arquivos : [];
    if (!itens.length) barrados.push('o construtor não devolveu arquivo nenhum');
    if (itens.length > LIMITES.arquivos) barrados.push(`arquivos demais (limite ${LIMITES.arquivos})`);
    let total = 0;
    for (const it of itens.slice(0, LIMITES.arquivos)) {
      const nome = String(it?.caminho ?? '').slice(0, 80), barra = (m) => barrados.push(`${nome || '(sem caminho)'}: ${m}`);
      if (!it || typeof it !== 'object') { barra('item inválido'); continue; }
      const extra = Object.keys(it).find((k) => !['caminho', 'conteudo', 'base64'].includes(k));
      if (extra) { barra(`campo não aceito "${String(extra).slice(0, 40)}" (arquivo de módulo é só caminho + conteúdo; link e afins não existem)`); continue; }
      if (typeof it.caminho !== 'string' || !RE_ARQUIVO.test(it.caminho) || it.caminho === 'manifesto.json') { barra('caminho ou tipo de arquivo fora da lista fechada, ou fora da pasta do pedido'); continue; }
      if (!planejados.has(it.caminho)) { barra('arquivo fora do plano aprovado'); continue; }
      if (escritos.some((x) => x.caminho === it.caminho)) { barra('arquivo repetido'); continue; }
      const dado = typeof it.conteudo === 'string' && it.base64 === undefined ? Buffer.from(it.conteudo, 'utf8') : typeof it.base64 === 'string' && it.conteudo === undefined ? Buffer.from(it.base64, 'base64') : null;
      if (!dado) { barra('conteúdo inválido (texto em `conteudo` ou bytes em `base64`)'); continue; }
      if (dado.length > LIMITES.porArquivo) { barra(`arquivo grande demais (${dado.length} bytes; limite ${LIMITES.porArquivo})`); continue; }
      if ((total += dado.length) > LIMITES.total) { barra(`módulo grande demais (limite ${LIMITES.total} bytes)`); continue; }
      try {
        let dir = real; // desce pasta a pasta sem seguir link: a pasta-mãe REAL tem de ser a esperada
        for (const trecho of it.caminho.split('/').slice(0, -1)) {
          dir = path.join(dir, trecho);
          const st = fs.lstatSync(dir, { throwIfNoEntry: false });
          if (!st) fs.mkdirSync(dir, { mode: 0o700 }); else if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('link');
        }
        if (fs.realpathSync(dir) !== dir) throw new Error('link');
        fs.writeFileSync(path.join(dir, path.basename(it.caminho)), dado, { mode: 0o600, flag: 'wx' }); // wx: não segue nem sobrescreve o que já existe
        escritos.push({ caminho: it.caminho, bytes: dado.length, sha256: sha(dado) });
      } catch { barra('a pasta de destino passa por link ou já tinha esse arquivo'); }
    }
    for (const c of planejados) if (!escritos.some((x) => x.caminho === c) && !barrados.some((b) => b.startsWith(`${c}:`))) barrados.push(`${c}: faltou este arquivo do plano`);
    return { escritos, barrados: barrados.slice(0, 40), ignorados };
  }

  async function passoEspec(id, p) {
    const catalogo = Object.entries(CATALOGO).map(([i, c]) => ({ id: i, frase: c.frase }));
    const v = validaEspec(await motor.espec({ pedido: p.pedido, catalogo }), p.pedido);
    if (!v.ok) { ev(id, 'espec.recusada', { motivo: v.motivo }); return; }
    if (!ids().every((o) => o === id || FINAIS.has(estado(o).estado) || estado(o).espec?.nome !== v.espec.nome)) { ev(id, 'espec.recusada', { motivo: `já há um pedido aberto para o módulo "${v.espec.nome}"; termine ou cancele o outro` }); return; }
    ev(id, 'espec.pronta', { espec: v.espec, avisos: v.avisos });
  }
  async function passoPlano(id, p) {
    const bruto = await motor.plano({ espec: structuredClone(p.espec) });
    let pl; try { pl = montaPlano(p.espec, p.avisos, bruto?.arquivos, plano.normalizar); } catch (e) { if (e instanceof Recusa) { ev(id, 'parado', { motivo: `o plano do motor não serve: ${e.message}` }); return; } throw e; }
    ev(id, 'plano.proposto', { ...pl, autor: 'koema' });
  }
  async function passoConstruir(id, p) {
    if (p.construcoes >= limites.voltas) { ev(id, 'parado', { motivo: `teto de ${limites.voltas} voltas de construção atingido sem passar; o pedido para aqui`, pendentes: p.retorno }); return; }
    const dir = dirDe(id), pasta = path.join(dir, 'modulo'), volta = p.construcoes + 1;
    if (fs.realpathSync(dir) !== path.join(fs.realpathSync(raiz), id)) recusa(409, 'a pasta do pedido passa por link');
    if (fs.lstatSync(pasta, { throwIfNoEntry: false })) { // volta ou retomada depois de queda: o que havia sai INTEIRO para voltas/ (nada é apagado)
      fs.mkdirSync(path.join(dir, 'voltas'), { recursive: true, mode: 0o700 });
      fs.renameSync(pasta, path.join(dir, 'voltas', `${volta - 1}-${crypto.randomBytes(3).toString('hex')}`));
    }
    fs.mkdirSync(pasta, { mode: 0o700 });
    ev(id, 'construcao.inicio', { volta });
    const saida = await construtor({ espec: structuredClone(p.espec), arquivos: structuredClone(p.plano.arquivos), achados: [...p.retorno], volta });
    const g = grava(pasta, new Set(p.plano.arquivos.map((a) => a.caminho)), saida);
    if (!g.barrados.length) fs.writeFileSync(path.join(pasta, 'manifesto.json'), JSON.stringify(manifestoDe(p.espec, hashes(pasta), id), null, 2), { mode: 0o600, flag: 'wx' }); // 4. manifesto com o sha de cada arquivo
    ev(id, 'construcao.fim', { volta, ok: !g.barrados.length, arquivos: g.escritos, barrados: g.barrados, campos_ignorados: g.ignorados });
  }
  // ---- 4. CHECAGEM por código: a validação e a checagem estática da primeira metade ("declarou" × "usa"), limites e portão de cópia
  function confereCarregador(id) {
    try { const pv = modulos.previa(pastaModulo(id)); return { ok: true, pv }; }
    catch (e) { if (!(e instanceof Recusa)) throw e; return { ok: false, status: e.status, problemas: [e.message, ...(e.extra?.problemas || [])] }; }
  }
  const confereOu = (id) => { try { return confere(pastaModulo(id)); } catch (e) { if (e instanceof Defeito) return null; throw e; } }; // pasta que não confere mais = mudou
  async function passoChecar(id, p) {
    const c = confereCarregador(id);
    if (!c.ok && c.status !== 422) { ev(id, 'parado', { motivo: `a checagem não pôde seguir: ${c.problemas[0]}` }); return; } // 409 (versão já instalada), área errada: construir de novo não resolve
    let copia = { estado: 'sem alvo' };
    if (c.ok && p.alvo) {
      const r = portaoCopia ? await portaoCopia({ pasta: pastaModulo(id), alvo: p.alvo }) : { ok: false, achados: ['há alvo de referência e nenhum portão de cópia ligado'] };
      copia = { estado: r.ok === true ? 'limpo' : 'reprovado', achados: (r.achados || []).map((a) => limpa(String(a)).slice(0, 300)).slice(0, 40) };
    }
    const problemas = c.ok ? (copia.estado === 'reprovado' ? copia.achados.map((a) => `[portão de cópia] ${a}`) : []) : c.problemas;
    ev(id, 'checagem.fim', { volta: p.construcoes, ok: !problemas.length, problemas, copia, ...(c.ok ? { declarou: c.pv.declarou, usa: c.pv.usa, manifesto_sha: sha(fs.readFileSync(path.join(pastaModulo(id), 'manifesto.json'))) } : {}) });
  }
  // ---- 5. AUDITOR HOSTIL: recebe só a espec e os arquivos; SÓ APONTA. O que ele devolver além de `achados` é anotado e ignorado.
  async function passoAuditar(id, p) {
    const c = confereOu(id);
    if (c?.manifestoSha !== p.checagem.manifesto_sha) { ev(id, 'parado', { motivo: 'os arquivos mudaram entre a checagem e a auditoria' }); return; }
    const arquivos = [...c.arquivos].map(([caminho, dado]) => ({ caminho, conteudo: caminho.endsWith('.png') ? `[imagem PNG, ${dado.length} bytes]` : dado.toString('utf8') }));
    const r = await auditor({ espec: structuredClone(p.espec), arquivos });
    if (!r || typeof r !== 'object' || !Array.isArray(r.achados)) throw new Error('o auditor não devolveu uma lista de achados');
    const achados = r.achados.slice(0, limites.achados).map((a) => ({ gravidade: ['menor', 'nota'].includes(a?.gravidade) ? a.gravidade : 'material', // gravidade desconhecida fecha para o lado seguro
      arquivo: limpa(String(a?.arquivo ?? '')).replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 120) || '(geral)', texto: limpa(String(a?.texto ?? '')).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500) || '(sem texto)' }));
    ev(id, 'auditoria.fim', { volta: p.construcoes, achados, campos_ignorados: Object.keys(r).filter((k) => k !== 'achados').map((k) => String(k).slice(0, 40)) });
  }
  // ---- 6. PROPOSTA: o texto exato que o Fábio confirma. Recalculado em `aprovar`: mudou um byte, o texto muda e a aprovação não vale.
  function textoProposta(id, p, pv) {
    const ach = p.auditoria.achados;
    return [`PROPOSTA DE MÓDULO · pedido ${id}`,
      `Pedido: ${p.pedido.replace(/\s+/g, ' ').slice(0, 300)}`,
      `O que faz: ${p.espec.descricao}`,
      ...p.espec.mostra.map((m) => `  mostra: ${m}`), ...p.espec.nao_faz.map((n) => `  não faz: ${n}`),
      `Construção: ${p.construcoes} de até ${limites.voltas} voltas. Portão de cópia: ${p.checagem.copia.estado}.`,
      `Achados do auditor em aberto (o auditor só aponta; quem aprova é você): ${ach.length || 'nenhum'}`,
      ...ach.map((a) => `  [${a.gravidade}] ${a.arquivo}: ${a.texto}`),
      `Achados materiais de voltas anteriores, que levaram a reconstruir: ${p.achados_antes}`,
      '--- o que entra (texto que a rotina de instalar confere de novo) ---', pv.resumo].join('\n');
  }
  function passoPropor(id, p) {
    const c = confereCarregador(id);
    if (!c.ok || sha(fs.readFileSync(path.join(pastaModulo(id), 'manifesto.json'))) !== p.checagem.manifesto_sha) { ev(id, 'parado', { motivo: `os arquivos mudaram entre a checagem e a proposta${c.ok ? '' : `: ${c.problemas[0]}`}` }); return; }
    const texto = textoProposta(id, p, c.pv);
    ev(id, 'proposta.pronta', { texto, sha: sha(texto), manifesto_sha: p.checagem.manifesto_sha, nome: p.espec.nome, versao: p.espec.versao, declarou: c.pv.declarou, usa: c.pv.usa, arquivos: c.pv.arquivos, substitui: c.pv.substitui });
  }

  const PASSOS = { novo: passoEspec, espec_pronta: passoPlano, construindo: passoConstruir, checando: passoChecar, auditando: passoAuditar, propondo: passoPropor };
  // Anda sozinho até precisar da tela (plano, proposta) ou parar. Retomável: cada passo só vira evento quando termina.
  async function avancar(id) {
    if (soLeitura) recusa(403, 'modo só leitura: a Forja não anda nesta instância');
    if (emCurso.has(id)) recusa(409, 'este pedido já está andando');
    emCurso.add(id);
    try {
      for (let i = 0; i < 40; i++) {
        const p = estado(id), passo = PASSOS[p.estado];
        if (!passo) return resumoPedido(id);
        try { await passo(id, p); } catch (e) { ev(id, 'erro', { etapa: p.estado, mensagem: limpa(String(e?.message || e)).slice(0, 300) }); throw e; }
      }
      return resumoPedido(id);
    } finally { emCurso.delete(id); }
  }

  // ---- ações da TELA (as únicas que decidem) -------------------------------------------------------------------------------
  function criar({ pedido, alvo = null } = {}) { // `alvo` (pasta de referência do portão de cópia) vem da ponte, nunca da rota da tela
    if (soLeitura) recusa(403, 'modo só leitura: a Forja não anda nesta instância');
    if (typeof pedido !== 'string' || !pedido.trim() || pedido.length > limites.pedido || /[\u0000-\u0008\u000b-\u001f]/.test(pedido)) recusa(400, `pedido: texto de 1 a ${limites.pedido} caracteres`);
    if (alvo !== null && (typeof alvo !== 'string' || !path.isAbsolute(alvo) || !fs.statSync(alvo, { throwIfNoEntry: false })?.isDirectory())) recusa(400, 'alvo de referência: pasta existente, caminho absoluto');
    if (ids().filter((i) => !FINAIS.has(estado(i).estado)).length >= limites.abertos) recusa(429, `já há ${limites.abertos} pedidos abertos; termine ou cancele algum`);
    fs.mkdirSync(raiz, { recursive: true, mode: 0o700 });
    const dia = new Date(agora()).toISOString().slice(0, 10).replace(/-/g, ''), id = `p-${dia}-${crypto.randomBytes(3).toString('hex')}`;
    fs.mkdirSync(path.join(raiz, id), { mode: 0o700 });
    fs.writeFileSync(path.join(raiz, id, 'eventos.jsonl'), '', { mode: 0o600, flag: 'wx' });
    ev(id, 'pedido.criado', { texto: limpa(pedido.trim()), alvo }, 'tela');
    return { id, estado: 'novo' };
  }
  function decidirPlano(id, { decisao, texto, nota, arquivos } = {}) {
    const p = exige(id, 'plano_proposto');
    if (decisao === 'aprovar') { exigeConfirmacao({ confirmacao: texto }, p.plano.texto); ev(id, 'plano.decidido', { decisao: 'aprovado', sha: p.plano.sha }, 'tela'); }
    else if (decisao === 'recusar') ev(id, 'plano.decidido', { decisao: 'recusado', ...(nota ? { nota: linha(nota, 500, 'nota') } : {}) }, 'tela');
    else if (decisao === 'editar') { // plano editado é OUTRO plano: o texto muda, o sha muda, e a aprovação do anterior não vale para ele
      const pl = montaPlano(p.espec, p.avisos, arquivos, plano.normalizar);
      if (pl.sha === p.plano.sha) recusa(409, 'a edição é igual ao plano em vigor');
      ev(id, 'plano.proposto', { ...pl, autor: 'fabio' }, 'tela');
    } else recusa(400, 'decisão inválida (aprovar, editar ou recusar)');
    return resumoPedido(id);
  }
  // ---- 7. APROVAÇÃO e INSTALAÇÃO: só daqui, com o texto exato da proposta e o sha do conjunto, recalculados AGORA do disco.
  function aprovar(id, { confirmacao, sha: shaTela } = {}) {
    const p = exige(id, 'proposto');
    const c = confereCarregador(id);
    const texto = c.ok ? textoProposta(id, p, c.pv) : null;
    if (texto !== p.proposta.texto) {
      ev(id, 'parado', { motivo: `os arquivos mudaram depois da proposta; a aprovação não vale${c.ok ? '' : `: ${c.problemas[0]}`}` });
      recusa(409, 'os arquivos mudaram depois da proposta; a aprovação não vale e o pedido parou', { pedido: resumoPedido(id) });
    }
    // Onda 18e (P2-7): token de uso único do diálogo (o eco do texto não vale mais) + o sha do conjunto que a tela viu
    if (confirmacao && shaTela !== p.proposta.sha) recusa(409, 'a confirmação não bate com a proposta; confira de novo', { resumo: texto, sha: p.proposta.sha });
    try { exigeConfirmacao({ confirmacao }, texto); } catch (e) { if (e instanceof Recusa) e.extra = { ...e.extra, sha: p.proposta.sha }; throw e; }
    // a instalação é encadeada DEPOIS do clique já consumido: token interno para o resumo do carregador (não há rota para isso)
    const r = modulos.instalar({ candidata: pastaModulo(id), confirmacao: tokenInterno(c.pv.resumo) }); // o módulo entra DESLIGADO (regra do carregador)
    fecharPrevia(id);
    ev(id, 'instalado', { nome: r.nome, versao: r.versao, sha: p.proposta.sha }, 'tela');
    return { feito: `${r.feito}. Ligar é um segundo passo seu, em Configurações > Módulos.`, id, nome: r.nome, versao: r.versao, ligado: false };
  }
  function desfazer(id) {
    const p = exige(id, 'instalado'), u = modulos.listar().desfazer;
    if (u?.tipo !== 'instalar' || u.nome !== p.instalado.nome) recusa(409, 'a última operação de módulos não é esta instalação; desfaça ou remova em Configurações > Módulos');
    const r = modulos.desfazer();
    ev(id, 'desfeito', { nome: p.instalado.nome, voltou: r.voltou }, 'tela');
    return { feito: r.feito, id };
  }
  function cancelar(id) {
    const p = estado(id);
    if (FINAIS.has(p.estado)) recusa(409, `o pedido já está em "${p.estado}"`);
    if (emCurso.has(id)) recusa(409, 'este pedido está andando; espere o passo terminar');
    fecharPrevia(id); ev(id, 'cancelado', {}, 'tela');
    return { feito: 'pedido cancelado; a pasta de construção fica onde está', id };
  }

  // ---- PRÉVIA ("experimentar sem instalar"): bytes conferidos, só em memória, um por vez, com prazo. Nunca entra no registro de módulos.
  function abrirPrevia(id) {
    const p = exige(id, 'proposto'), c = confereOu(id);
    if (c?.manifestoSha !== p.proposta.manifesto_sha) recusa(409, 'os arquivos mudaram depois da proposta; a prévia não abre');
    previas.clear();
    const ident = crypto.randomBytes(8).toString('hex'), vence = agora() + limites.previaMs;
    previas.set(ident, { id, arquivos: c.arquivos, vence });
    ev(id, 'previa.aberta', { vence: new Date(vence).toISOString() }, 'tela');
    // `modulo` tem a forma que montaQuadro (hospedeiro.js) espera; leituras vazias: a prévia não recebe dado nenhum do app
    return { ident, faixa: `prévia de módulo: ${p.espec.nome} · não instalado`, vence, instalado: false, modulo: { nome: `~${ident}`, versao: 'p', entrada: ENTRADA, titulo: p.espec.titulo, leituras: [] } };
  }
  function arquivoPrevia(ident, rel) {
    const pr = previas.get(ident);
    if (!pr) return null;
    if (agora() >= pr.vence) { previas.delete(ident); return null; }
    const dado = pr.arquivos.get(rel);
    return dado ? { dado, tipo: MIME[rel.split('.').pop()] } : null;
  }
  function fecharPrevia(id) { for (const [k, v] of previas) if (v.id === id) previas.delete(k); return { feito: 'prévia fechada', id }; }

  // ---- leitura para a tela ------------------------------------------------------------------------------------------------
  function resumoPedido(id) {
    const evs = eventos(id), p = projetar(evs);
    const previa = [...previas].find(([, v]) => v.id === id && agora() < v.vence);
    return { id, estado: p.estado, andando: emCurso.has(id), motivo: p.motivo, pedido: p.pedido, espec: p.espec, avisos: p.avisos,
      plano: p.plano && { estado: p.plano.estado, autor: p.plano.autor, arquivos: p.plano.arquivos, texto: p.plano.texto, sha: p.plano.sha },
      voltas: { feitas: p.construcoes, teto: limites.voltas, pendentes: p.retorno }, checagem: p.checagem, auditoria: p.auditoria,
      proposta: p.proposta, instalado: p.instalado, previa: previa ? { ident: previa[0], vence: previa[1].vence } : null,
      linha_do_tempo: evs.map((e) => ({ seq: e.seq, em: e.em, tipo: e.tipo, origem: e.origem,
        nota: e.d?.motivo || e.d?.mensagem || (e.d?.volta ? `volta ${e.d.volta}` : '') || (e.d?.decisao ?? '') })) };
  }
  const listar = () => ({ pedidos: ids().map((id) => { const p = estado(id); return { id, estado: p.estado, andando: emCurso.has(id), nome: p.espec?.nome || null, pedido: (p.pedido || '').slice(0, 120), motivo: p.motivo }; }).reverse(),
    limites: { abertos: limites.abertos, voltas: limites.voltas, previa_min: limites.previaMs / 60_000 } });

  return { criar, avancar, decidirPlano, aprovar, desfazer, cancelar, abrirPrevia, fecharPrevia, arquivoPrevia, pedido: resumoPedido, listar };
}
