// Texto e dados do próprio app. Não carrega plugins como código nem avalia frontmatter.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { recusa, sha, exigeConfirmacao, tokenInterno, limpa } from '../onda2/comum.mjs';
import { criarQuarentenaPacotes, LIMITES_PACOTE } from './pacotes.mjs';
import { exigeArvoreSemLinks } from './armazenamento.mjs';
import { verificarTexto, verificarMod } from './verificacao.mjs';
import { validarManifesto, COMANDOS_RESERVADOS, LIMITES_MODS } from './mods.mjs';
import { diffLinhas } from '../harness/diff.mjs';
import { criarZipTexto } from './exportar.mjs';

const ID = /^[a-z][a-z0-9-]{1,31}$/;
const TIPOS = new Set(['skill', 'command', 'agent']);
const texto = (v, teto = 64000) => typeof v === 'string' && Buffer.byteLength(v) <= teto && !v.includes('\0') && !v.includes('\ufffd');
const json = (b) => { try { return JSON.parse(b); } catch { recusa(422, 'O arquivo de descrição não é válido.'); } };
export const skillExata = (nome, descricao, corpo) => `---\nname: ${JSON.stringify(nome)}\ndescription: ${JSON.stringify(descricao)}\n---\n${corpo}`;
const chave = (tipo, nome) => { if (!TIPOS.has(tipo) || !ID.test(nome ?? '')) recusa(422, 'Escolha um item do app pelo nome, sem caminho de arquivo.'); return `${tipo}:${nome}`; };
const metadado = (t, campo, reserva) => {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(t)?.[1];
  const s = fm && new RegExp(`^${campo}:\\s*(.+)$`, 'm').exec(fm)?.[1];
  if (!s) return reserva;
  if (s.startsWith('"')) { try { return JSON.parse(s); } catch { return s; } }
  return s.replace(/^'|'$/g, '');
};
const verificarItem = (tipo, nome, exato, descricao = metadado(exato, 'description', nome)) => {
  if (tipo === 'mod') return verificarMod(exato);
  const r = verificarTexto(`${tipo} ${nome}`, `${exato}\n${descricao}`);
  if (!texto(descricao, 300)) { r.veredito = 'nao_ligo'; r.anulavel = false; r.cartao.riscos.push('Descrição inválida ou maior que 300 bytes.'); r.cartao.desfecho = 'Texto recusado.'; }
  if (tipo === 'command' && COMANDOS_RESERVADOS.has(nome)) { r.veredito = 'nao_ligo'; r.anulavel = false; r.cartao.riscos.push('Este nome de comando é reservado pelo app.'); r.cartao.desfecho = 'Comando recusado.'; }
  return r;
};

export function analisarPlugin(arqs, hash) {
  const capa = arqs.find((a) => a.rel === '.claude-plugin/plugin.json');
  if (!capa) recusa(422, 'Não achei a descrição do plugin Claude Code.');
  const p = json(capa.dados.toString('utf8'));
  if (!p || typeof p !== 'object' || !ID.test(p.name ?? '') || !texto(p.version, 40)) recusa(422, 'O plugin precisa de nome simples e versão em texto.');
  const metaScan = verificarTexto('Descrição do plugin', JSON.stringify(p));
  if (metaScan.veredito === 'nao_ligo') recusa(422, 'A descrição do plugin foi recusada.', { verificacao: metaScan });
  const procedencia = { plugin: p.name, versao: p.version, hash, licenca: typeof p.license === 'string' ? p.license : null };
  const itens = [], decisoes = [], ignorados = [];
  for (const a of arqs) {
    let m, tipo, nome;
    if ((m = /^skills\/([^/]+)\/SKILL\.md$/.exec(a.rel))) { tipo = 'skill'; nome = m[1]; }
    else if ((m = /^(commands|agents)\/([^/]+)\.md$/.exec(a.rel))) { tipo = m[1] === 'commands' ? 'command' : 'agent'; nome = m[2]; }
    else if ((m = /^mods\/([^/]+)\/mod\.json$/.exec(a.rel)) && Array.isArray(p.koemaMods) && p.koemaMods.includes(m[1])) { tipo = 'mod'; nome = m[1]; }
    if (tipo) {
      const exato = a.dados.toString('utf8'), v = tipo === 'mod' ? validarManifesto(exato) : null;
      const verificacao = tipo !== 'mod' || v.ok ? verificarItem(tipo, nome, exato) : verificarTexto(`${tipo} ${nome}`, exato);
      const motivo = !ID.test(nome) ? 'Nome fora do padrão do app.' : !texto(exato) ? 'Texto inválido ou maior que 64 KB.' : tipo === 'mod' && (!v.ok || v.manifesto.id !== nome) ? 'Mod fora do formato do app.' : verificacao.veredito === 'nao_ligo' ? verificacao.cartao.riscos.join('; ') : null;
      itens.push({ tipo, nome, descricao: metadado(exato, 'description', nome), exato, procedencia, verificacao, recusado: Boolean(motivo), motivo });
    } else if (a.rel === 'hooks/hooks.json') {
      // O conteúdo é mostrado só como texto escapado, nunca vira configuração executável.
      decisoes.push({ tipo: 'hooks', nome: 'Avisos automáticos', explicacao: 'Hooks com código não são suportados nesta versão.', exato: a.dados.toString('utf8') });
    } else if (a.rel === '.mcp.json') {
      const d = json(a.dados.toString('utf8'));
      if (!d || typeof d !== 'object' || Array.isArray(d)) recusa(422, 'A lista de conexões do plugin é inválida.');
      for (const [nomeMcp, def] of Object.entries(d.mcpServers ?? d)) {
        // Credenciais não atravessam a passagem para o formulário existente.
        const cfg = {};
        if (typeof def?.url === 'string') { try { const u = new URL(def.url); if (!u.username && !u.password && !u.search && !u.hash) cfg.url = u.href; } catch { /* definição incompleta: gate explica */ } }
        if (typeof def?.command === 'string' && limpa(def.command) === def.command) cfg.command = def.command;
        if (Array.isArray(def?.args) && def.args.every((x) => typeof x === 'string' && limpa(x) === x) && !def.args.some((x) => /token|secret|password|api[_-]?key/i.test(x))) cfg.args = def.args;
        decisoes.push({ tipo: 'mcp', nome: nomeMcp, bloco: { mcpServers: { [nomeMcp]: cfg } }, explicacao: 'Precisa da sua decisão em MCP e conectores. Nada foi ativado.' });
      }
    } else if (a.rel !== '.claude-plugin/plugin.json') ignorados.push(a.rel);
  }
  if (!itens.length) recusa(422, 'Não há habilidades, comandos ou colegas de texto neste plugin.');
  const aprovaveis = itens.filter((i) => !i.recusado);
  const verificacao = verificarTexto('Plugin de texto', '');
  verificacao.riscos = itens.flatMap((i) => i.verificacao.riscos);
  verificacao.veredito = aprovaveis.length ? (itens.some((i) => i.recusado || i.verificacao.veredito === 'com_limites') ? 'com_limites' : 'pode_ligar') : 'nao_ligo';
  // Cada item é a unidade de recusa: uma habilidade hostil não contamina textos independentes.
  verificacao.cartao = { ...verificacao.cartao, riscos: itens.filter((i) => i.recusado).map((i) => `${i.tipo} ${i.nome}: ${i.motivo}`), o_que_e: `Plugin ${p.name}, versão ${p.version}.`, pode_mudar: `${aprovaveis.length} itens de texto; ${itens.length - aprovaveis.length} recusados. Colegas não entram na Sala.`, desfecho: aprovaveis.length ? 'Confira os itens antes de importar.' : 'Nenhum item pode ser importado.' };
  return { procedencia, itens, decisoes, ignorados, verificacao };
}

export function criarConteudos({ habilidades, oficina = habilidades, pacotes, mods, soLeitura = false, legadas = () => [] }) {
  // D1019: o catálogo (escrita) mora em `oficina`, pasta do app; `habilidades` só é lida (pode ser link do dono para o arsenal).
  const arquivo = path.join(oficina, 'oficina.json'), antigo = path.join(habilidades, 'oficina.json'), q = criarQuarentenaPacotes(pacotes);
  const propostas = new Map(), uploads = new Map();
  const exige = () => { if (soLeitura) recusa(403, 'Esta instância só permite leitura.'); if (!mods.ligada) recusa(403, 'Habilite os mods para alterar seus conteúdos.'); };
  const le = () => {
    exigeArvoreSemLinks(arquivo);
    const f = fs.existsSync(arquivo) ? arquivo : antigo !== arquivo && fs.existsSync(antigo) ? (exigeArvoreSemLinks(antigo), antigo) : null; // catálogo de antes do D1019: lido até a primeira gravação
    if (!f) return { itens: {}, grupos: {} };
    if (fs.statSync(f).size > 8 * 1024 * 1024) recusa(422, 'O catálogo excedeu o limite.');
    return json(fs.readFileSync(f, 'utf8'));
  };
  const grava = (d) => {
    const b = JSON.stringify(d); if (Buffer.byteLength(b) > 8 * 1024 * 1024) recusa(413, 'O catálogo excedeu o limite. Exporte e remova itens antigos.');
    exigeArvoreSemLinks(`${arquivo}.tmp`); fs.mkdirSync(oficina, { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${arquivo}.tmp`, b, { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo);
  };
  const guarda = (d, i) => {
    const k = chave(i.tipo, i.nome), antes = d.itens[k];
    if (antes?.versoes?.length >= 60) recusa(409, 'Limite de 60 versões atingido; nenhuma versão foi descartada.');
    d.itens[k] = { ...i, sha: sha(i.exato), versoes: [...(antes?.versoes ?? []), ...(antes ? [{ exato: antes.exato, descricao: antes.descricao, sha: antes.sha, em: Date.now() }] : [])] };
  };
  const raizLegadas = () => (fs.existsSync(habilidades) ? fs.realpathSync(habilidades) : habilidades);
  const catalogo = () => {
    const d = le();
    for (const reg of legadas()) {
      if (!ID.test(reg.nome ?? '') || d.itens[`skill:${reg.nome}`]) continue;
      const p = path.join(raizLegadas(), reg.nome, 'SKILL.md'); exigeArvoreSemLinks(p); // link só na raiz (escolha do dono); abaixo dela segue recusado
      if (!fs.existsSync(p) || !fs.statSync(p).isFile() || fs.statSync(p).size > 64000) continue;
      const exato = fs.readFileSync(p, 'utf8'); if (!texto(exato)) continue;
      d.itens[`skill:${reg.nome}`] = { tipo: 'skill', nome: reg.nome, descricao: metadado(exato, 'description', reg.nome), exato, sha: sha(exato), versoes: [], legada: true, ligada: reg.ligada === true, procedencia: { plugin: 'carga anterior do app', versao: 'não informada', hash: reg.sha256 ?? sha(exato), licenca: null } };
    }
    return d;
  };
  const seguros = () => Object.values(catalogo().itens).filter((i) => sha(i.exato) === i.sha && verificarItem(i.tipo, i.nome, i.exato, i.descricao).veredito !== 'nao_ligo');
  const trecho = (i, c) => {
    const de = Number.isInteger(c.de) && c.de >= 0 ? c.de : 0;
    let fim = Math.min(i.exato.length, de + 1800);
    const montar = () => ({ ok: true, nome: i.nome, arquivo: 'SKILL.md', texto: i.exato.slice(de, fim), de, total: i.exato.length, ...(fim < i.exato.length ? { continua_em: fim } : {}), nao_confiavel: true });
    // O harness tem teto de 3500 caracteres por resultado, contando escapes do JSON.
    while (JSON.stringify(montar()).length > 3000 && fim > de + 1) fim = de + Math.floor((fim - de) / 2);
    if (fim > de && /[\uD800-\uDBFF]/.test(i.exato.charAt(fim - 1)) && /[\uDC00-\uDFFF]/.test(i.exato.charAt(fim))) fim--;
    return montar();
  };
  const previa = (r) => ({ id: r.id, sha: r.sha, arquivos: r.arquivos, ...analisarPlugin(r.arqs, r.sha) });
  const api = {
    listar: () => ({ itens: Object.values(catalogo().itens), grupos: le().grupos, propostas: [...propostas.values()], mods: mods.estado().mods.filter((m) => !m.da_casa).map((m) => mods.lerProprio(m.id)) }),
    skills: () => seguros().filter((i) => i.tipo === 'skill' && (!i.legada || i.ligada)).map((i) => ({ ...i, integra: true, nao_confiavel: true })),
    lerSkill(c) { const i = api.skills().find((i) => i.nome === c.nome); if (!i || (c.arquivo && c.arquivo !== 'SKILL.md')) recusa(404, 'Habilidade não encontrada.'); return trecho(i, c); },
    lerAgente(c) { const i = seguros().find((i) => i.tipo === 'agent' && i.nome === c.nome); if (!i) recusa(404, 'Colega não encontrado.'); return { ...trecho(i, c), arquivo: `${i.nome}.md` }; },
    comandos: () => mods.ligada ? seguros().filter((i) => i.tipo === 'command').map((i) => ({ mod: i.procedencia?.plugin ?? 'seu-pacote', barra: i.nome, descricao: i.descricao, modelo: i.exato, campos: [], enviar: false })) : [],
    agentes: () => seguros().filter((i) => i.tipo === 'agent'),
    previa(c) { exige(); const r = q.preparar(c); try { return previa(r); } catch (e) { q.descartar(r.id); throw e; } },
    enviar(c) {
      exige(); const agora = Date.now(); for (const [id, u] of uploads) if (agora - u.em > 600000) uploads.delete(id);
      if (typeof c.parte !== 'string' || c.parte.length > 240000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(c.parte)) recusa(413, 'Parte de arquivo inválida ou grande demais.');
      let id = c.upload;
      if (!id) { if (uploads.size >= LIMITES_PACOTE.quarentenas) recusa(409, 'Muitos envios abertos.'); id = crypto.randomBytes(16).toString('hex'); uploads.set(id, { partes: [], bytes: 0, em: agora }); }
      const u = uploads.get(id); if (!u || c.indice !== u.partes.length) recusa(409, 'Envio fora de ordem ou vencido.');
      const b = Buffer.from(c.parte, 'base64'); if (b.toString('base64') !== c.parte || (u.bytes += b.length) > LIMITES_PACOTE.zip) { uploads.delete(id); recusa(413, 'O arquivo excede 2 MiB ou está corrompido.'); }
      u.partes.push(b);
      if (!c.final) return { upload: id };
      uploads.delete(id); const origem = { zipBase64: Buffer.concat(u.partes).toString('base64') };
      return c.formato === 'plugin' ? api.previa(origem) : c.formato === 'mod' ? api.previaMod(origem) : recusa(400, 'Escolha o tipo de pacote.');
    },
    // Configurada pelo integrador: o upload de mod termina na mesma prévia da rodada 23.
    previaMod: () => recusa(400, 'Importação de mod indisponível.'),
    descartar(c) { exige(); q.descartar(c.id); return { feito: 'Conferência descartada.' }; },
    importar(c) {
      exige(); const r = q.reler(c.id); if (r.sha !== c.sha) recusa(409, 'O pacote mudou. Confira novamente.');
      const p = analisarPlugin(r.arqs, r.sha), bons = p.itens.filter((i) => !i.recusado), d = le();
      if (!bons.length) recusa(422, 'Todos os itens foram recusados.', { verificacao: p.verificacao });
      const nomes = new Set();
      for (const i of bons) {
        const k = `${i.tipo}:${i.nome}`;
        if (nomes.has(k) || (i.tipo === 'mod' ? mods.estado().mods.some((m) => m.id === i.nome) : catalogo().itens[chave(i.tipo, i.nome)])) recusa(409, `Já existe ${i.tipo} ${i.nome}. Nenhum item foi substituído.`);
        nomes.add(k);
      }
      if (mods.estado().mods.length + bons.filter((i) => i.tipo === 'mod').length > LIMITES_MODS.mods) recusa(409, 'O pacote excede a quantidade de mods permitida no app.');
      for (const i of bons) {
        if (i.tipo === 'mod') {
          d.origensMods ??= {}; d.origensMods[i.nome] = p.procedencia;
        } else { const { verificacao, recusado, motivo, ...item } = i; guarda(d, { ...item, grupo: r.id }); }
      }
      d.grupos[r.id] = { ...p.procedencia, mods: bons.filter((i) => i.tipo === 'mod').map((i) => i.nome), decisoes: p.decisoes.map(({ exato, ...decisao }) => decisao) };
      if (Buffer.byteLength(JSON.stringify(d)) > 8 * 1024 * 1024) recusa(413, 'O catálogo excedeu o limite; nenhum item foi instalado.');
      exigeConfirmacao(c, `Importar ${p.procedencia.plugin}, versão ${p.procedencia.versao}, sha256 ${r.sha}.\nRecusados:\n${p.itens.filter((i) => i.recusado).map((i) => `${i.tipo} ${i.nome}: ${i.motivo}`).join('\n') || 'Nenhum.'}\nTextos exatos que serão importados:\n${bons.map((i) => `${i.tipo} ${i.nome}\n${i.exato}`).join('\n')}\nHooks e MCP não são ativados. Scripts não são copiados. Colegas não são adicionados à Sala.`);
      for (const i of bons.filter((i) => i.tipo === 'mod')) {
        let e; try { mods.instalar({ manifesto: i.exato }, p.procedencia); } catch (x) { if (x.status !== 428) throw x; e = x; }
        mods.instalar({ manifesto: i.exato, confirmacao: tokenInterno(e.extra.resumo) }, p.procedencia);
      }
      grava(d); q.descartar(r.id);
      return { feito: `${bons.length} itens importados como texto.`, grupo: r.id };
    },
    removerGrupo(c) {
      exige(); const d = le(), grupo = d.grupos[c.grupo]; if (!grupo) recusa(404, 'Grupo não encontrado.');
      const itens = Object.entries(d.itens).filter(([, i]) => i.grupo === c.grupo);
      const ms = (grupo.mods ?? []).filter((nome) => mods.estado().mods.some((m) => m.id === nome));
      exigeConfirmacao(c, `Remover os textos do grupo ${grupo.plugin} (${grupo.hash}) e suas versões:\n${itens.map(([k, i]) => `${k} ${i.sha}`).join('\n')}\nMods: ${ms.map((nome) => `${nome} ${mods.lerProprio(nome).sha}`).join(', ')}\nMods são desligados e guardados em removidos para Desfazer. O registro de origem é mantido para impedir exportação sem a seleção de conteúdo de terceiros.`);
      for (const nome of ms) { let e; try { mods.remover({ id: nome }); } catch (x) { if (x.status !== 428) throw x; e = x; } mods.remover({ id: nome, confirmacao: tokenInterno(e.extra.resumo) }); }
      for (const [k] of itens) delete d.itens[k]; delete d.grupos[c.grupo]; grava(d); return { feito: 'Grupo removido.' };
    },
    conferirSkill(c) {
      chave('skill', c.nome);
      if (!texto(c.descricao, 300) || !texto(c.corpo, 60000)) recusa(422, 'Descrição ou corpo excede o limite.');
      const exato = skillExata(c.nome, c.descricao, c.corpo);
      return { exato, sha: sha(exato), verificacao: verificarTexto(c.nome, exato) };
    },
    salvarSkill(c) {
      exige(); const p = api.conferirSkill(c), d = le(), k = chave('skill', c.nome), antes = catalogo().itens[k];
      if (p.verificacao.veredito === 'nao_ligo') recusa(422, 'Habilidade recusada. Nada foi salvo.', p);
      if ((antes?.sha ?? null) !== (c.base ?? null)) recusa(409, 'A habilidade mudou. Reabra antes de salvar.');
      exigeConfirmacao(c, `Salvar a habilidade ${c.nome}.\nAntes: ${antes?.sha ?? 'nova'}\nTexto exato que o modelo vai ler:\n${p.exato}\nA versão anterior fica guardada.`);
      if (antes && !d.itens[k]) d.itens[k] = antes;
      guarda(d, { ...antes, legada: false, tipo: 'skill', nome: c.nome, descricao: c.descricao, exato: p.exato }); grava(d); return { feito: 'Habilidade salva. A versão anterior está disponível em Desfazer.' };
    },
    restaurar(c) {
      exige(); if (c.tipo === 'mod') return mods.restaurarProprio(c);
      const d = le(), k = chave(c.tipo, c.nome), i = d.itens[k], v = i?.versoes?.find((v) => v.sha === c.versao);
      if (!v) recusa(404, 'Versão anterior não encontrada.');
      const verificacao = verificarItem(i.tipo, i.nome, v.exato, v.descricao); if (verificacao.veredito === 'nao_ligo') recusa(422, 'Versão recusada pela verificação.', { verificacao });
      exigeConfirmacao(c, `Restaurar ${k}, de ${i.sha} para ${v.sha}.\nTexto exato:\n${v.exato}`);
      guarda(d, { ...i, exato: v.exato, descricao: v.descricao }); grava(d); return { feito: 'Versão anterior restaurada.' };
    },
    propor(c) {
      exige(); if (propostas.size >= 20) recusa(409, 'Há muitas propostas abertas.');
      const k = c.tipo === 'mod' ? (ID.test(c.nome ?? '') ? `mod:${c.nome}` : recusa(422, 'Nome inválido.')) : chave(c.tipo, c.nome);
      if (!['mod', 'skill'].includes(c.tipo) || !texto(c.exato)) recusa(422, 'Só habilidades e mods declarativos podem ser propostos.');
      if (c.tipo === 'skill' && metadado(c.exato, 'name', c.nome) !== c.nome) recusa(422, 'Mantenha o nome da habilidade na proposta.');
      const antes = c.tipo === 'mod' ? mods.lerProprio(c.nome) : catalogo().itens[k]; if (!antes) recusa(404, 'Item próprio não encontrado.');
      const verificacao = verificarItem(c.tipo, c.nome, c.exato);
      if (c.tipo === 'mod') { const v = validarManifesto(c.exato); if (!v.ok || v.manifesto.id !== c.nome) recusa(422, 'A proposta deve manter o nome e o formato do mod.'); }
      const p = { id: crypto.randomBytes(16).toString('hex'), tipo: c.tipo, nome: c.nome, antes: antes.exato, base: sha(antes.exato), exato: c.exato, verificacao, diff: diffLinhas(antes.exato, c.exato), recusado: verificacao.veredito === 'nao_ligo' };
      // Recusa não escreve nem mesmo um arquivo de proposta. Cartões vivem apenas neste processo.
      propostas.set(p.id, p); return p;
    },
    aplicar(c) {
      exige(); const p = propostas.get(c.id); if (!p) recusa(404, 'Proposta não encontrada ou vencida após reiniciar.');
      if (p.recusado) recusa(422, 'Proposta recusada. Nada foi alterado.', { verificacao: p.verificacao });
      const d = le(), k = p.tipo === 'skill' ? chave('skill', p.nome) : null, antes = k ? catalogo().itens[k] : mods.lerProprio(p.nome);
      if (!antes || sha(antes.exato) !== p.base) recusa(409, 'O item mudou após a proposta. Peça uma nova.');
      const v = verificarItem(p.tipo, p.nome, p.exato); if (v.veredito === 'nao_ligo') recusa(422, 'Proposta recusada.', { verificacao: v });
      exigeConfirmacao(c, `Aplicar proposta a ${p.tipo} ${p.nome}.\nAntes sha256 ${p.base}:\n${p.antes}\nDepois, texto exato:\n${p.exato}\nA versão anterior fica guardada para Desfazer.`);
      if (k) { if (!d.itens[k]) d.itens[k] = antes; guarda(d, { ...antes, legada: false, descricao: metadado(p.exato, 'description', antes.descricao), exato: p.exato }); grava(d); }
      else { let e; try { mods.trocarProprio({ nome: p.nome, exato: p.exato, base: p.base }); } catch (x) { if (x.status !== 428) throw x; e = x; } mods.trocarProprio({ nome: p.nome, exato: p.exato, base: p.base, confirmacao: tokenInterno(e.extra.resumo) }); }
      propostas.delete(c.id); return { feito: 'Proposta aplicada. Desfazer está disponível.' };
    },
    descartarProposta(c) { exige(); propostas.delete(c.id); return { feito: 'Proposta descartada.' }; },
    exportar(c) {
      exige(); const itens = seguros().filter((i) => !i.procedencia || c.incluirTerceiros === true), entradas = [];
      const d = le(), terceiros = new Set([...Object.keys(d.origensMods ?? {}), ...Object.values(d.grupos).flatMap((g) => g.mods ?? [])]);
      const ms = mods.estado().mods.filter((m) => !m.da_casa && ((!m.de_plugin && !terceiros.has(m.id)) || c.incluirTerceiros === true));
      entradas.push({ nome: '.claude-plugin/plugin.json', texto: JSON.stringify({ name: 'meu-pacote', version: '1', description: 'Textos exportados do app.', koemaMods: ms.map((m) => m.id) }) });
      for (const i of itens) entradas.push({ nome: i.tipo === 'skill' ? `skills/${i.nome}/SKILL.md` : `${i.tipo === 'agent' ? 'agents' : 'commands'}/${i.nome}.md`, texto: i.exato });
      for (const m of ms) entradas.push({ nome: `mods/${m.id}/mod.json`, texto: mods.lerProprio(m.id).exato });
      if (entradas.length === 1) recusa(422, 'Não há conteúdos próprios para exportar. Se quiser levar textos de plugins, marque a seleção de conteúdo de terceiros.');
      // O exportador recebe só a lista positiva; jamais percorre a pasta de dados.
      const b = criarZipTexto(entradas); return { nome: 'meu-pacote.zip', base64: b.toString('base64'), itens: itens.length + ms.length };
    },
  };
  return api;
}

export function registrarConteudos(r, api) {
  r.leitura('/api/k/mods/conteudos', () => api.listar());
  r.leitura('/api/k/mods/colegas', () => ({ colegas: api.agentes().map(({ nome, descricao, exato, procedencia }) => ({ nome, descricao, exato, procedencia })) }));
  for (const a of ['previa', 'enviar', 'importar', 'descartar', 'removerGrupo', 'conferirSkill', 'salvarSkill', 'restaurar', 'propor', 'aplicar', 'descartarProposta', 'exportar']) r.escrita(`/api/k/mods/conteudos/${a}`, (c) => api[a](c));
}
