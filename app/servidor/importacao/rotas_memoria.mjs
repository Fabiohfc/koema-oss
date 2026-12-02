// Onda 29b · rotas da importação de memória de agentes e de Koema de versões anteriores, para quem começa no modo portátil
// (computador sem o kernel do dono — ver servidor/plataforma/partida.mjs). Fluxo: mapa (só existência/contagem, sem ler
// conteúdo) → prévia com confirmação forte (resumo exato, contagens, exemplos, o que foi recusado e por quê) → importação →
// desfazer em grupo. Tudo fica neste computador: a rota nunca sai para a rede, e só grava na pasta de memória local já criada
// por `identidade/memoria_local.mjs` (reaproveitada; nenhuma segunda pasta de memória nasce aqui).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { descobrirFontesMemoria } from '../primeira/mapeamento.mjs';
import { lerFonte, empacotarHabilidadesClaudeCode } from './leitor_notas.mjs';
import { aplicarSeguranca } from './seguranca_memoria.mjs';
import { analisarPlugin } from '../mods/conteudos.mjs'; // onda 29b: mesma varredura do importador de plugins já existente; nenhuma regra nova aqui.
import { recusa, exigeConfirmacao, tenta, sha, tokenInterno } from '../onda2/comum.mjs';
import { criarVarredura, raizesDoComputador } from './varredura.mjs';

const tituloFonte = (f) => f?.programa || f?.id || 'fonte';

export function criarImportacaoMemoria({ memoriaLocal, dados, casa, plataforma = process.platform, raizesVarredura = null, colegas = () => null }) {
  // Sem memória local (instalação do dono, ou ponte em modo ensaio/dono sem o modo portátil): o mapa continua útil (só
  // existência, sem ler nada), mas gravar/desfazer é recusado — aqui, não com 404/405, para a rota continuar existindo.
  const exigeMemoriaLocal = () => memoriaLocal || recusa(409, 'importar memória de versões anteriores só está disponível no modo portátil deste app (computador sem o kernel da Koema do dono).');
  const manifesto = path.join(dados, 'importacoes_memoria.json');
  const lerManifesto = () => { const d = tenta(() => JSON.parse(fs.readFileSync(manifesto, 'utf8')), null); return d && typeof d === 'object' ? d : { lotes: {} }; };
  const gravaManifesto = (d) => { fs.mkdirSync(path.dirname(manifesto), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${manifesto}.tmp`, JSON.stringify(d, null, 1), { mode: 0o600 }); fs.renameSync(`${manifesto}.tmp`, manifesto); };

  const varredura = criarVarredura({ arquivo: path.join(dados, 'varredura_memoria.json'),
    raizes: raizesVarredura || raizesDoComputador({ casa, plataforma }), excluir: [dados] });
  const mapa = () => [...descobrirFontesMemoria({ casa, plataforma }), ...varredura.estado().fontes];
  const fontePorId = (id) => id?.startsWith('desc_') ? varredura.fonte(id) : descobrirFontesMemoria({ casa, plataforma }).find(fonte => fonte.id === id);
  const buscarNoComputador = (corpo = {}) => {
    const retomar = corpo.retomar === true;
    const ids = retomar ? varredura.estado().raizes?.map(raiz => raiz.id) : corpo.raizes;
    const locais = varredura.raizes().filter(raiz => Array.isArray(ids) && ids.includes(raiz.id));
    if (!locais.length) recusa(400, 'escolha os locais oferecidos para procurar memórias');
    exigeConfirmacao(corpo, [
      `${retomar ? 'Retomar' : 'Iniciar'} busca de memórias e registros de agentes neste computador.`,
      ...locais.map(raiz => raiz.caminho),
      'Vou procurar nomes e locais de arquivos. Não importo nem envio seu conteúdo nesta busca.',
      'Credenciais, perfis de navegador, caches, arquivos do sistema e links simbólicos ficam de fora. Locais sem permissão serão informados; não peço acesso de administrador.',
      'Você revisa as fontes encontradas antes de importar. Os originais não são alterados.',
    ].join('\n'));
    return varredura.iniciar({ ids, retomar });
  };

  function escolhidas(corpo) {
    const ids = Array.isArray(corpo?.fontes) ? [...new Set(corpo.fontes.filter((x) => typeof x === 'string'))] : recusa(400, 'escolha ao menos uma fonte de memória (lista "fontes")');
    if (!ids.length) recusa(400, 'nenhuma fonte escolhida');
    const achadas = ids.map((id) => fontePorId(id) || recusa(404, `fonte de memória desconhecida: ${id}`));
    const semLeitor = achadas.filter((f) => f.formato !== 'conferido');
    if (semLeitor.length) recusa(422, `${semLeitor.map(tituloFonte).join(', ')}: ainda não tenho um leitor conferido deste formato. Não importo sem saber ler certo.`);
    const semNada = achadas.filter((f) => !f.existe);
    if (semNada.length === achadas.length) recusa(404, 'nenhuma das fontes escolhidas existe neste computador');
    return achadas.filter((f) => f.existe);
  }

  function previa(corpo) {
    const fontes = escolhidas(corpo);
    const lidas = fontes.map((f) => ({ fonte: f, ...aplicarSeguranca(lerFonte(f)) }));
    const aceitas = lidas.flatMap((l) => l.aceitas), quarentena = lidas.flatMap((l) => l.quarentena), recusadas = lidas.flatMap((l) => l.recusadasPorCredencial);
    return { fontes: fontes.map((f) => f.id), aceitas: aceitas.length, quarentena: quarentena.length, recusadas_credencial: recusadas.length,
      exemplos_aceitas: aceitas.slice(0, 6).map((n) => ({ programa: n.programa, titulo: n.titulo })),
      exemplos_quarentena: quarentena.slice(0, 6).map((n) => ({ programa: n.programa, titulo: n.titulo, motivo: n.motivo })) };
  }

  function importar(corpo = {}) {
    exigeMemoriaLocal();
    const fontes = escolhidas(corpo);
    const lidas = fontes.map((f) => ({ fonte: f, ...aplicarSeguranca(lerFonte(f)) }));
    const aceitas = lidas.flatMap((l) => l.aceitas), quarentena = lidas.flatMap((l) => l.quarentena), recusadas = lidas.flatMap((l) => l.recusadasPorCredencial);
    const resumo = [
      `Importar memória de ${fontes.map(tituloFonte).join(', ')} para este computador (só leitura da origem; nada é apagado ou mudado lá).`,
      `${aceitas.length} ${aceitas.length === 1 ? 'nota aceita' : 'notas aceitas'}.`,
      quarentena.length ? `${quarentena.length} em quarentena, por trazer instrução dirigida ao modelo (não entram agora; ficam de fora e o motivo some junto): ${quarentena.slice(0, 5).map((n) => n.titulo).join('; ')}${quarentena.length > 5 ? '…' : ''}` : 'Nenhuma nota em quarentena.',
      recusadas.length ? `${recusadas.length} arquivo(s) com nome de credencial nunca foram lidos.` : 'Nenhum arquivo de credencial encontrado.',
      'Tudo fica neste computador; nada sai pela rede.',
      `Identidade do lote conferido: ${sha(JSON.stringify(aceitas.map(nota => [nota.caminho, nota.conteudo])))}`,
    ].join('\n');
    exigeConfirmacao(corpo, resumo);
    return gravarLote(fontes, aceitas, quarentena, recusadas);
  }

  function gravarLote(fontes, aceitas, quarentena, recusadas, extra = {}) {
    if (!aceitas.length) return { feito: 'Importação de memória: nada para gravar (só quarentena ou credencial)', importadas: 0, quarentena: quarentena.length, recusadas_credencial: recusadas.length, lote: null };
    const lote = crypto.randomBytes(8).toString('hex');
    const notas = aceitas.map((n) => memoriaLocal.guardar({ titulo: `${n.programa}: ${n.titulo}`, conteudo: `Importado de ${n.programa} (${n.caminho}).\n\n${n.conteudo}`, tipo: n.origem }));
    const m = lerManifesto();
    m.lotes[lote] = { em: new Date().toISOString(), fontes: fontes.map((f) => f.id), notas: notas.map((n) => n.id), ...extra };
    gravaManifesto(m);
    return { feito: `Importação de memória: ${notas.length} ${notas.length === 1 ? 'nota gravada' : 'notas gravadas'}`, importadas: notas.length, quarentena: quarentena.length, recusadas_credencial: recusadas.length, lote };
  }

  // D944 · primeiro uso: importa sozinho TODAS as fontes de formato conferido que existem (depois da cópia de segurança, feita
  // por quem chama). Roda uma vez só (marca no manifesto); a mesma segurança da importação manual (quarentena, credencial) vale,
  // e o lote sai marcado `automatico`, desfazível pela rota de sempre. Listagens (skills/agentes) não viram nota: vão pelo índice.
  function importarAutomatico() {
    if (!memoriaLocal) return { importadas: 0, motivo: 'sem memória local (não é o modo portátil)' };
    const m0 = lerManifesto();
    if (m0.automatico) return { importadas: 0, ja_feito: m0.automatico };
    const fontes = descobrirFontesMemoria({ casa, plataforma }).filter((f) => f.existe && f.formato === 'conferido' && f.tipo !== 'listagem');
    const lidas = fontes.map((f) => tenta(() => ({ fonte: f, ...aplicarSeguranca(lerFonte(f)) }), null)).filter(Boolean);
    const r = gravarLote(lidas.map((l) => l.fonte), lidas.flatMap((l) => l.aceitas), lidas.flatMap((l) => l.quarentena), lidas.flatMap((l) => l.recusadasPorCredencial), { automatico: true });
    const m = lerManifesto(); m.automatico = { em: new Date().toISOString(), lote: r.lote, importadas: r.importadas }; gravaManifesto(m);
    return { ...r, fontes: lidas.map((l) => l.fonte.id) };
  }

  // ── Skills e agentes do Claude Code: empacota como "plugin" e entrega o zip pronto para a tela mandar ao IMPORTADOR DE
  // PLUGINS JÁ EXISTENTE (`/api/k/mods/conteudos/enviar` → `previa` → `importar`), em vez de guardar como nota de texto.
  // A mesma `analisarPlugin` (mods/conteudos.mjs) roda aqui para a PRÉVIA, exatamente a mesma que a rota real vai rodar de
  // novo quando a tela mandar o zip — "passando pela mesma varredura", sem segunda implementação de risco.
  function pacoteHabilidades(fonteId) {
    const f = fontePorId(fonteId) || recusa(404, 'fonte desconhecida');
    if (!['claude_skills', 'claude_agents'].includes(f.id)) recusa(400, 'esta fonte não tem habilidades/agentes para empacotar');
    if (!f.existe) recusa(404, `${tituloFonte(f)} não existe neste computador`);
    const pacote = empacotarHabilidadesClaudeCode(f.caminho, f.id === 'claude_skills' ? 'skill' : 'agent');
    if (!pacote) return { vazio: true, total: 0, ignorados: [], zipBase64: null, itens: [] };
    const hashZip = sha(pacote.zip);
    const p = analisarPlugin(pacote.arqs, hashZip);
    return { vazio: false, total: pacote.total, ignorados: pacote.ignorados, zipBase64: pacote.zip.toString('base64'),
      itens: p.itens.map((i) => ({ tipo: i.tipo, nome: i.nome, descricao: i.descricao, recusado: i.recusado, motivo: i.motivo })) };
  }


  // TIME-PORTATIL 1.1.4 · item 4: agentes próprios do Claude Code viram colegas da Sala (não só "colegas de texto"). Um OK
  // humano cobre o lote inteiro; cada colega passa pela MESMA validação do cadastro da Sala (colegas.salvar), encadeado por
  // tokenInterno depois do OK. Motor "local:auto": responde o modelo local vivo (ordem do Fábio, padrão de fábrica). Sem
  // permissão nenhuma (pode = nada): o papel é texto, não concede acesso.
  function importarColegas(corpo = {}) {
    exigeMemoriaLocal();
    const sala = colegas() || recusa(503, 'a Sala não está disponível nesta instância');
    if (corpo?.fonte !== 'claude_agents') recusa(400, 'só agentes do Claude Code (fonte "claude_agents") viram colegas');
    const f = fontePorId('claude_agents') || recusa(404, 'fonte desconhecida');
    if (!f.existe) recusa(404, `${tituloFonte(f)} não existe neste computador`);
    // F4: UM lote imutável — a mesma leitura decide a recusa, monta o papel e é a que fica salva; o OK cobre o digest do lote inteiro.
    const emp = empacotarHabilidadesClaudeCode(f.caminho, 'agent');
    const pacote = emp ? analisarPlugin(emp.arqs, sha(emp.zip)) : { itens: [] };
    const textos = new Map((emp?.arqs || []).filter((a) => a.rel.startsWith('agents/')).map((a) => [a.rel.slice(7, -3), a.dados.toString('utf8')]));
    const lista = sala.listar(), existentes = new Set(lista.map((c) => c.nome.toLowerCase())), idsSala = new Set(lista.map((c) => c.id)), idsLote = new Set(); // F4: identidade FINAL conferida
    const novos = [], pulados = [];
    for (const i of pacote.itens || []) {
      if (i.tipo !== 'agent' && i.tipo !== 'agente') { continue; }
      if (i.recusado) { pulados.push({ nome: i.nome, motivo: i.motivo || 'recusado na verificação' }); continue; }
      const nomeFinal = String(i.nome).slice(0, 40);
      if (existentes.has(nomeFinal.toLowerCase()) || [...novos].some((n) => n.nome.toLowerCase() === nomeFinal.toLowerCase())) { pulados.push({ nome: i.nome, motivo: 'já existe um colega com esse nome' }); continue; } // F4: nome FINAL, na Sala e no lote
      const corpoAgente = (textos.get(i.nome) || '').replace(/^---\n[\s\S]*?\n---\n?/, '').trim();
      const papel = [i.descricao, corpoAgente].filter(Boolean).join('\n\n').slice(0, 4000);
      if (papel.length < 20) { pulados.push({ nome: i.nome, motivo: 'papel curto demais para virar colega' }); continue; }
      const id = String(i.nome).slice(0, 32);
      if (idsSala.has(id) || idsLote.has(id)) { pulados.push({ nome: i.nome, motivo: 'já existe um colega com esse identificador' }); continue; }
      idsLote.add(id); novos.push({ id, nome: String(i.nome).slice(0, 40), papel, origem: 'subagente', motor: 'local:auto', pode: { ler: false, gravar: false, terminal: false } });
    }
    exigeConfirmacao(corpo, [`Trazer ${novos.length} ${novos.length === 1 ? 'agente' : 'agentes'} do Claude Code como colegas da Sala (só leitura da origem; nada sai do computador).`,
      `Identidade do lote conferido (ids, nomes, papéis, motor e permissões finais): ${sha(JSON.stringify(novos))}`,
      ...novos.map((c) => `${c.nome}: ${c.papel.split('\n')[0].slice(0, 100)}`),
      ...pulados.map((x) => `fica de fora: ${x.nome} (${x.motivo})`),
      'Respondem pelo motor local. Sem permissão de ler, gravar ou abrir terminal.'].join('\n'));
    const salvos = [];
    for (const c of novos) {
      const resumo = `Colega ${c.nome} (${c.origem}, ${c.motor}). Papel:\n${c.papel}`;
      if (sala.listar().some((x) => x.id === c.id)) { pulados.push({ nome: c.nome, motivo: 'apareceu um colega com esse identificador antes de salvar' }); continue; } // inclusão, nunca sobrescreve
      try { sala.salvar({ ...c, confirmacao: tokenInterno(resumo) }); salvos.push(c.nome); }
      catch (e) { pulados.push({ nome: c.nome, motivo: e?.message || 'a Sala recusou' }); }
    }
    return { feito: `${salvos.length} ${salvos.length === 1 ? 'colega trazido' : 'colegas trazidos'} do Claude Code`, salvos, pulados };
  }

  function desfazer(corpo = {}) {
    exigeMemoriaLocal();
    const id = typeof corpo?.lote === 'string' ? corpo.lote : recusa(400, 'informe o lote a desfazer');
    const m = lerManifesto(), l = m.lotes[id] || recusa(404, 'esse lote de importação não existe ou já foi desfeito');
    exigeConfirmacao(corpo, `Desfazer a importação de memória de ${l.fontes.join(', ')} (${l.notas.length} ${l.notas.length === 1 ? 'nota' : 'notas'}), feita em ${l.em}. As outras memórias deste computador não mudam.`);
    for (const notaId of l.notas) tenta(() => fs.rmSync(path.join(memoriaLocal.dir, `${notaId}.md`), { force: true }));
    delete m.lotes[id]; gravaManifesto(m);
    return { feito: `Importação desfeita: ${l.notas.length} ${l.notas.length === 1 ? 'nota removida' : 'notas removidas'}`, removidas: l.notas.length };
  }

  return { mapa, previa, importar, importarAutomatico, desfazer, pacoteHabilidades, importarColegas, buscarNoComputador,
    varredura: () => ({ ...varredura.estado(), raizesDisponiveis: varredura.raizes() }),
    pararVarredura: () => varredura.parar(), esperarVarredura: () => varredura.esperar(),
    lotes: () => Object.entries(lerManifesto().lotes).map(([id, l]) => ({ id, ...l })) };
}

export function registrarMemoriaFontes(roteador, importacao) {
  roteador.leitura('/api/k/h/memoria-fontes/varredura', () => importacao.varredura());
  roteador.escrita('/api/k/h/memoria-fontes/varrer', corpo => importacao.buscarNoComputador(corpo));
  roteador.escrita('/api/k/h/memoria-fontes/parar-varredura', () => importacao.pararVarredura());
  roteador.leitura('/api/k/h/memoria-fontes/mapa', () => ({ fontes: importacao.mapa() }));
  roteador.leitura('/api/k/h/memoria-fontes/previa', (q) => importacao.previa({ fontes: (q.get('fontes') || '').split(',').filter(Boolean) }));
  roteador.escrita('/api/k/h/memoria-fontes/previa', corpo => importacao.previa(corpo));
  roteador.escrita('/api/k/h/memoria-fontes/importar', (c) => importacao.importar(c));
  roteador.escrita('/api/k/h/memoria-fontes/desfazer', (c) => importacao.desfazer(c));
  roteador.escrita('/api/k/h/memoria-fontes/importar-colegas', (c) => importacao.importarColegas(c));
  roteador.leitura('/api/k/h/memoria-fontes/lotes', () => ({ lotes: importacao.lotes() }));
  roteador.leitura('/api/k/h/memoria-fontes/habilidades-pacote', (q) => importacao.pacoteHabilidades(q.get('fonte')));
}
