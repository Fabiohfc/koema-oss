// Runtime nativo do Estúdio. A composição segue os contratos documentados em
// MECANISMO-0251-BASE.md; nenhuma lógica do daemon externo é carregada.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { nomeProibido } from '../harness/ferramentas.mjs';
import { CSP_PREVIEW } from '../artefatos/previa.mjs';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const EXTENSOES = new Set(['.html', '.htm', '.css', '.js', '.mjs', '.json', '.svg', '.md', '.txt', '.csv', '.yaml', '.yml', '.xml']);
const KINDS = new Set(['prototype', 'ppt', 'marketing', 'hyperframes', 'discovery', 'document', 'image', 'video', 'audio', 'live-artifact', 'motion', 'web-clone', 'webgl']);
// Onda 1b: os nomes em português dos tipos vão pela rota de leitura (a tela não duplica a lista do motor).
const NOMES_KIND_PT = {
  prototype: 'Protótipo de interface', ppt: 'Apresentação (slides)', marketing: 'Página e material de comunicação',
  hyperframes: 'Composição animada em frames', discovery: 'Briefing e descoberta', document: 'Documento',
  image: 'Imagem', video: 'Vídeo', audio: 'Áudio', 'live-artifact': 'Artefato vivo (widget)', motion: 'Motion design',
  'web-clone': 'Clone de site', webgl: 'WebGL 3D',
};
// MIME da prévia: o mesmo mapa cobre a rota crua GET /api/k/estudio/arquivo (o roteador só devolve JSON).
const MIME_ARQUIVO = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8', '.yaml': 'text/plain; charset=utf-8', '.yml': 'text/plain; charset=utf-8', '.xml': 'text/plain; charset=utf-8',
};
const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'od');
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const readText = p => fs.readFileSync(p, 'utf8');
const recusa = (status, message) => { const e = new Error(message); e.status = status; throw e; };

function garantirSemLinks(p) {
  const abs = path.resolve(p), root = path.parse(abs).root;
  let atual = root;
  for (const parte of abs.slice(root.length).split(path.sep).filter(Boolean)) {
    atual = path.join(atual, parte);
    try { if (fs.lstatSync(atual).isSymbolicLink()) recusa(403, 'Link simbólico recusado na raiz do Estúdio.'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
}

function contextoTag(kind, name, value) {
  if (value == null || value === '') return '';
  const seguro = String(value).replace(/<\/od-next-context/gi, '&lt;/od-next-context');
  return `<od-next-context kind="${kind}" name="${name}">\n${seguro}\n</od-next-context>`;
}

export function elegivelOdNext({ politica, cenarioAuto, agenteDeFabrica }) {
  return politica === true && cenarioAuto === true && agenteDeFabrica === true;
}

export function gateCritica({ fase, projeto, env, marca, skill, adaptador, tipo }) {
  const midia = ['image', 'video', 'audio', 'hyperframes', 'motion'].includes(tipo);
  return fase === 'producao' && Boolean(projeto) && env === true && Boolean(marca) && Boolean(skill) && adaptador === 'plain' && !midia;
}

const DIRECOES = [
  { id: 'editorial', label: 'Editorial', mood: 'Serif display, sans body, espaço amplo e acento editorial contido.', palette: ['oklch(98% 0.004 95)', 'oklch(100% 0.002 95)', 'oklch(20% 0.018 70)', 'oklch(52% 0.10 28)'], fonts: "'Iowan Old Style', Charter, Georgia / system sans", posture: 'sem sombras; bordas e espaço; um acento editorial' },
  { id: 'moderno-minimal', label: 'Moderno minimal', mood: 'Interface precisa, neutros limpos, hierarquia compacta e acento de produto.', palette: ['oklch(99% 0.002 240)', 'oklch(100% 0 0)', 'oklch(18% 0.012 250)', 'oklch(58% 0.18 255)'], fonts: 'system display / system body', posture: 'hairlines; numerais tabulares; cor de ação e um sinal secundário' },
  { id: 'humano', label: 'Humano e acessível', mood: 'Base neutra, cor de produto, raios confortáveis e interação acolhedora.', palette: ['oklch(98% 0.004 240)', 'oklch(100% 0 0)', 'oklch(20% 0.02 240)', 'oklch(56% 0.12 170)'], fonts: 'Avenir Next / system sans', posture: 'raios de 12–18px; status claros; gradiente só em momentos de produto' },
  { id: 'tecnico', label: 'Técnico utilitário', mood: 'Alta densidade, numerais tabulares, mono para dados e decoração mínima.', palette: ['oklch(98% 0.005 250)', 'oklch(100% 0 0)', 'oklch(22% 0.02 240)', 'oklch(58% 0.16 145)'], fonts: 'system sans / JetBrains Mono', posture: 'tabelas densas; status inline; sem hero decorativo' },
  { id: 'brutalista', label: 'Brutalista experimental', mood: 'Grade aparente, contraste forte, tipografia expressiva e geometria deliberada.', palette: ['oklch(98% 0.004 240)', 'oklch(100% 0 0)', 'oklch(15% 0.02 100)', 'oklch(60% 0.22 25)'], fonts: 'Times New Roman / IBM Plex Mono', posture: 'assimetria; bordas fortes; sem sombras e sem degradês' },
];

// OD021 — semente/layouts/checklist por tipo, como o legado do OD lê por skill
// (apps/daemon/src/prompts/discovery.ts:140-196): cópia da semente, cola dos
// layouts, checklist P0 obrigatório. Os três arquivos de cada skill são os
// originais copiados em od/skills/.
const SEMENTE_POR_KIND = { ppt: 'simple-deck' };
function sementesLegadas(kind, assets) {
  const nome = SEMENTE_POR_KIND[kind] || 'web-prototype';
  const base = path.join(assets, 'skills', nome);
  const arquivos = [['template.html', path.join(base, 'assets/template.html')], ['layouts.md', path.join(base, 'references/layouts.md')], ['checklist.md', path.join(base, 'references/checklist.md')]];
  if (!arquivos.every(([, p]) => fs.existsSync(p))) return null;
  const lidos = arquivos.map(([, p]) => readText(p));
  return `Use os arquivos da skill \`${nome}\` na ordem do legado do Open Design: copie a semente \`assets/template.html\` para a raiz do projeto e preencha colando esqueletos de \`references/layouts.md\`; antes de gravar, rode \`references/checklist.md\` — todo P0 precisa passar.\n\n### Semente — ${nome}/assets/template.html\n\n${lidos[0]}\n\n### Layouts — ${nome}/references/layouts.md\n\n${lidos[1]}\n\n### Checklist P0 — ${nome}/references/checklist.md\n\n${lidos[2]}`;
}

// OD026 — blocos de uso do sistema de design no formato de seção do OD
// (apps/daemon/src/prompts/system.ts:708 e 1274-1330). Textos de introdução
// são os literais do composer do OD; faltando DESIGN.md/USAGE/ficha no
// pacote, tudo é derivado dos tokens no mesmo formato de seção.
const USO_PADRAO_SISTEMA = 'Read DESIGN.md for visual principles, paste tokens.css verbatim into the first <style> when it is provided, and match component shapes from the reference component manifest or fixture when available. Treat any pull-layer index as optional context for deeper inspection; do not assume those files have already been loaded.';
const DS_INTRO_OD = 'Treat the following DESIGN.md as authoritative for color, typography, spacing, and component rules. Do not invent tokens outside this palette. When you copy the active skill\'s seed template, bind these tokens into its `:root` block before generating any layout.';
const MANIFEST_INTRO_OD = 'A compact structured summary derived from this brand\'s components.html fixture. Use it as the component inventory for generated artifacts: match the listed selectors, component groups, class names, token references, focus behavior, and spacing cadence. Prefer these manifest entries over inventing new component shapes.';
export function designMdDeTokens(s) {
  const celula = v => `\`${v}\``;
  const linhasCor = Object.entries(s.cor || {}).map(([k, v]) => `| \`${k}\` | \`${v}\` |`).join('\n');
  const linhasTipo = Object.entries(s.tipo || {}).map(([papel, t]) => `| \`${papel}\` | ${t?.t ?? '?'}px | ${t?.p ?? '?'} | ${t?.a ?? '?'} | ${t?.e ?? 0} |`).join('\n');
  return [
    `# ${s.nome || s.id} — DESIGN.md derivado dos tokens`,
    '',
    'Pacote local normalizado: este documento é a prosa vinculante derivada de `sistemas.mjs`. Os valores que mandam vivem em `tokens.css` (colado literal abaixo); a prosa decide quando usar o quê.',
    '',
    '## Paleta',
    '| token | valor |',
    '| --- | --- |',
    linhasCor,
    '',
    '## Tipografia',
    `Fonte base: ${celula(s.fonte || '—')}${s.fonteTitulos ? ` · títulos: ${celula(s.fonteTitulos)}` : ''}`,
    '',
    '| papel | tamanho | peso | entrelinha | tracking |',
    '| --- | --- | --- | --- | --- |',
    linhasTipo,
    '',
    '## Forma',
    `- Raio base: ${Number.isFinite(s.raio) ? s.raio : 6} px (unidade do quadro)`,
    '- Um acento por tela, usado no máximo duas vezes; nenhum hex cru fora de `:root`.',
    '- Cor de fundo vem do domínio/produto, nunca de um canvas padrão.',
  ].join('\n');
}
export function fichaDerivadaDeTokens(s) {
  const raio = Number.isFinite(s.raio) ? `${Math.round(s.raio)}px` : '6px';
  const c = k => (s.cor?.[k] != null ? `var(--${String(k).replaceAll('_', '-')})` : 'inherit');
  const t = (papel, campo, dflt) => s.tipo?.[papel]?.[campo] ?? dflt;
  return [
    `button-primary      background: ${c('acento_forte')}; color: ${c('sobre_acento')}; border-radius: ${raio}; focus: outline 2px ${c('acento')}`,
    `card                background: ${c('superficie')}; border: 1px solid ${c('linha')}; border-radius: ${raio}`,
    `badge               background: color-mix(in oklch, ${c('acento')} 14%, transparent); color: ${c('acento')}`,
    `type.display        ${t('display', 't', 84)}px / line-height ${t('display', 'a', 1.06)}; weight ${t('display', 'p', 700)}; letter-spacing ${t('display', 'e', -0.022)}em; color: ${c(t('display', 'cor', 'texto'))}`,
    `type.body           ${t('corpo', 't', 24)}px / line-height ${t('corpo', 'a', 1.5)}; weight ${t('corpo', 'p', 400)}`,
    `surface.page        background: ${c('fundo')}; ink: ${c('texto')}; secondary ink: ${c('texto_suave')}`,
    `status              positivo ${c('positivo')} · negativo ${c('negativo')} · alerta ${c('alerta')}; numerais em mono/tabular`,
  ].join('\n');
}
export function blocosSistemaOD(designSystemCtx = {}) {
  const s = designSystemCtx.sistema;
  if (!s || s.disponivel === false) return [];
  const titulo = s.nome || s.id || '';
  const sufixo = titulo ? ` — ${titulo}` : '';
  const uso = String(designSystemCtx.uso || s.uso || s.usageMd || '').trim() || USO_PADRAO_SISTEMA;
  const corpo = String(designSystemCtx.design || s.design || '').trim() || designMdDeTokens(s);
  const blocos = [
    section(`How to use this design system${sufixo}`, uso),
    section(`Active design system${sufixo}`, `${DS_INTRO_OD}\n\n${corpo}`),
  ];
  const ficha = String(s.manifestoFicha || s.componentsManifest || '').trim();
  const fixture = String(s.fichaHtml || s.fixtureHtml || '').trim();
  if (ficha) blocos.push(section(`Reference component manifest${sufixo}`, `${MANIFEST_INTRO_OD}\n\n\`\`\`text\n${ficha}\n\`\`\``));
  else if (fixture) blocos.push(section(`Reference fixture${sufixo}`, `A self-contained worked artifact in this design system. Match its component shapes when generating new artifacts.\n\n\`\`\`html\n${fixture}\n\`\`\``));
  else blocos.push(section(`Reference component manifest${sufixo}`, `${MANIFEST_INTRO_OD}\n\n\`\`\`text\n${fichaDerivadaDeTokens(s)}\n\`\`\``));
  return blocos;
}

// OD028 — escolha de skill pelo tipo do projeto e pelo pedido (mesma ideia de
// apps/daemon/src/server.ts:10832 resolveCraftRequirements + o registro de
// skills), não "a primeira do catálogo". A ponte só passa o catálogo.
const ALVO_SKILL_POR_KIND = {
  ppt: /slide|deck|apresenta|pitch/i,
  marketing: /landing|marketing|campanha|convers/i,
  document: /documento|relatorio|memorando|notas/i,
  image: /imagem|poster|cartaz|ilustra|arte/i,
  video: /vídeo|video|grava/i,
  motion: /motion|anima|kinetic/i,
  hyperframes: /frame|hyperframe|hype|loop/i,
  audio: /áudio|audio|voz|narra|trilha|som/i,
  'live-artifact': /widget|interativ|dashboard|painel/i,
  'web-clone': /clone|clonar|espelhar|copiar site/i,
  webgl: /three|3d|webgl|shader/i,
  discovery: /brief|discovery|question|entrevista|descoberta/i,
};
const PADRAO_SKILL = /design|criar|prototype|prototipo|presentation|gerad|artifact|artefato|monta/i;
export function resolverSkill({ catalogo, kind = null, texto = '' } = {}) {
  const itens = (Array.isArray(catalogo) ? catalogo : []).filter(i => i && (String(i.exato ?? '').trim() || String(i.caminho ?? '').trim()));
  if (!itens.length) return null;
  const alvo = ALVO_SKILL_POR_KIND[kind] ?? null;
  const palavras = [...new Set(String(texto).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || [])];
  const pontuar = i => {
    const chaveia = `${i.nome ?? ''} ${i.descricao ?? ''}`.toLowerCase();
    let pontos = 0;
    if (alvo?.test(chaveia)) pontos += 3;
    if (PADRAO_SKILL.test(chaveia)) pontos += 1;
    for (const palavra of palavras) if (chaveia.includes(palavra)) pontos += 1;
    return pontos;
  };
  const marcado = itens.map((i, ordem) => ({ i, ordem, pontos: pontuar(i) }));
  const melhor = [...marcado].sort((a, b) => b.pontos - a.pontos || a.ordem - b.ordem)[0];
  if (!melhor || melhor.pontos === 0) return null;
  const principal = melhor.i;
  const compostas = marcado.filter(x => x !== melhor).slice(0, 4).map(({ i }) => ({ nome: i.nome ?? 'skill', conteudo: i.exato ?? '', ...(i.caminho ? { caminho: i.caminho } : {}) }));
  return { conteudo: principal.exato ?? '', ...(principal.nome ? { nome: principal.nome } : {}), ...(principal.caminho ? { caminho: principal.caminho } : {}), ...(compostas.length ? { compostas } : {}) };
}

// OD030 — caminho local de SKILL.md (od.context.skills[{ path: './SKILL.md' }]
// em apps/daemon/src/server.ts:10600): lê só se o arquivo estiver dentro de
// HOME e não for symlink.
export function lerSkillLocal(caminho) {
  if (typeof caminho !== 'string' || !caminho.trim()) return null;
  const abs = path.resolve(caminho);
  const home = os.homedir();
  if (abs !== home && !abs.startsWith(home + path.sep)) return null;
  try {
    const st = fs.lstatSync(abs);
    if (!st.isFile() || st.size > 64 * 1024) return null;
    return readText(abs);
  } catch { return null; }
}

export function parserQuestionForm(texto) {
  const blocos = [...String(texto || '').matchAll(/<question-form\b([^>]*)>([\s\S]*?)<\/question-form>/gi)];
  if (!blocos.length) return null;
  const saida = [];
  for (const [, attrs, body] of blocos.slice(0, 3)) {
    let dados;
    try { dados = JSON.parse(body.trim()); } catch { continue; }
    if (!dados || !Array.isArray(dados.questions) || dados.questions.length > 5) continue;
    const id = /\bid=["']([^"']+)["']/.exec(attrs)?.[1] || 'discovery';
    saida.push({ id, title: String(dados.title || ''), lang: String(dados.lang || 'pt-BR'), questions: dados.questions });
  }
  return saida.length ? saida : null;
}

function inferirKind(kind, texto = '') {
  if (KINDS.has(kind)) return kind;
  const t = String(texto).toLowerCase();
  if (/slide|apresenta|pitch deck/.test(t)) return 'ppt';
  if (/video|vídeo|motion/.test(t)) return 'video';
  if (/imagem|poster|cartaz/.test(t)) return 'image';
  return 'prototype';
}

function section(name, text) { return text ? `## ${name}\n\n${text}` : ''; }

export function comporSistema(ctx = {}) {
  const assets = ctx.assets || ASSETS;
  const next = elegivelOdNext({ politica: ctx.politica, cenarioAuto: ctx.cenarioAuto, agenteDeFabrica: ctx.agenteDeFabrica });
  const perfilLegado = ctx.legado === 'classic' ? 'classic' : 'slim';
  const core = readText(path.join(assets, 'assets/core-system-prompt.md'));
  const orchestration = readText(path.join(assets, 'assets/general-orchestration.md'));
  const kind = inferirKind(ctx.kind || ctx.projeto?.kind, ctx.texto);
  const profiles = path.join(assets, 'assets/task-profiles');
  const profileFile = kind === 'motion' ? 'motion-design.md' : `${kind}.md`;
  let profile = fs.existsSync(path.join(profiles, profileFile)) ? readText(path.join(profiles, profileFile)) : readText(path.join(profiles, 'prototype.md'));
  if (kind === 'ppt') profile += '\n\n## Host contract deck v1\nO HTML raiz precisa incluir `data-od-deck-protocol="1"`; implemente eventos `od:slide-state` e navegação do host, use `id="deck-stage"` e forneça `@media print` para impressão e exportação.';
  const phase = ctx.fase || 'plano';

  const legacyCore = perfilLegado === 'classic'
    ? `[Perfil legado classic]\n\n${core}\n\n${orchestration}`
    : `${core.split(/\n(?=## )/).slice(0, 4).join('\n')}\n\n[Perfil legado slim: carta compacta com foco em hierarquia, especificidade e contenção.]`;
  const stable = [
    contextoTag('fact', 'project-metadata', JSON.stringify(ctx.metadados || { nome: ctx.projeto?.nome, kind }, null, 2)),
    contextoTag('fact', 'template', ctx.template),
    contextoTag('fact', 'example', ctx.exemplo),
    contextoTag('fact', 'device-frame', ctx.moldura),
    contextoTag('fact', 'memory', ctx.memoria),
    contextoTag('instruction', 'instructions', ctx.instrucoes),
    contextoTag('instruction', 'announced-direction', ctx.direcao),
    contextoTag('fact', 'design-system-tokens', ctx.designSystem?.tokensCss),
    contextoTag('instruction', 'design-system', ctx.designSystem?.design || ctx.designSystem?.descricao),
    contextoTag('instruction', 'craft', ctx.craft),
  ].filter(Boolean).join('\n\n');

  const sementes = sementesLegadas(kind, assets);
  const blocosDs = blocosSistemaOD(ctx.designSystem || {});
  const sementeCompacta = 'Use esta semente como base, preservando um único ponto de entrada e tokens em :root:\n\n```html\n<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Projeto</title><style>:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}</style></head><body><main><header><p class="eyebrow">CONTEXTO</p><h1>Título específico</h1><p>Resumo concreto do que a peça resolve.</p></header><section aria-label="Conteúdo principal"><!-- substitua por um layout abaixo --></section></main></body></html>\n```\n\nLayouts reutilizáveis: (1) editorial: título + coluna principal 2/3 e notas 1/3; (2) produto: navegação lateral + área de trabalho + inspector; (3) dashboard: resumo em linha, grade de métricas verificáveis e tabela detalhada; (4) deck: seção por slide em canvas fixo, uma ideia por página. Escolha só o esqueleto que corresponde ao pedido.\n\nChecklist P0 antes de gravar: HTML semântico e idioma; contraste de texto ≥ 4,5:1; corpo legível e hierarquia consistente; conteúdo específico sem lorem ipsum nem métricas inventadas; estados vazios/erro/foco quando interativos; layout sem overflow em viewport estreito; imagens com proporção intrínseca e alt; um acento visual coerente; nenhum clichê de IA; links e controles com nomes acessíveis.';
  if (!next) {
    return [
    section('Execução e segurança', 'Trabalhe somente no projeto desta sessão. Não use rede, shell ou caminhos externos. Toda escrita passa por aprovação. Não alegue entrega sem resultado da ferramenta.'),
      section('Núcleo legado', legacyCore),
      section('Semente, layouts e checklist', sementes || sementeCompacta),
      section('Question form e direções', `${direcaoPrompt()}\n\nSe faltar dado material, emita um único <question-form> JSON válido e encerre o turno. Caso contrário, produza diretamente.`),
      section('Contexto do projeto', stable),
      ...blocosDs,
      section('Autocrítica', 'Avalie filosofia, hierarquia, execução, especificidade e contenção de 1 a 5. Abaixo de 3/5, corrija antes de gravar.'),
    section('Pedido', ctx.texto),
    ].filter(Boolean).join('\n\n');
  }

  const stage = phase === 'producao'
    ? 'FASE PRODUÇÃO: execute o plano aprovado numa passada. Escrever no disco é a entrega; encerre assim que o último arquivo for escrito. Não abra prévia, não rode teste e não inicie rodada extra de correção.'
    : phase === 'edicao'
      ? 'FASE EDIÇÃO DIRETA: altere apenas o trecho pedido, no turno atual, preservando forma, conteúdo e linguagem visual. Não reabra planejamento.'
      : 'FASE PLANO: apresente objetivo, entregas, direção visual declarada em uma frase, passos e suposições. Não escreva arquivos. Se pronto, termine com <od-production-ready key="studio-plan"/> como última linha.';
  const parts = [
    section('Execução e segurança', 'Você é a Koema operando pelo harness da sessão. Use apenas estudio_listar, estudio_ler_arquivo e mcp_chamar no servidor estudio para gravar. Nunca acesse fora da raiz do projeto. Não use rede ou shell.'),
    section('Perfil de execução', 'O agente do harness escreve arquivos HTML/CSS/JS reais no projeto da sessão. Escritas exigem cartão e confirmação do usuário.'),
    section('Identidade da receita', 'Estúdio nativo Koema · composição OD Next compatível · receita local versionada pela cópia licenciada.'),
    section('Plano', 'Peça nova exige plano antes da produção; pedido pequeno sobre peça existente segue edição direta.'),
    section('Contexto estável', stable),
    section('Núcleo OD Next', core),
    section('Orquestração', orchestration),
    section(`Perfil da tarefa: ${kind}`, profile),
    section('Estágio', stage),
    section('Saída', 'Responda no idioma do pedido. Na produção, escreva arquivos e conclua sem etapa adicional de prévia ou teste.'),
    section('Pedido atual', [ctx.texto, ctx.respostas ? `Respostas do formulário:\n${JSON.stringify(ctx.respostas)}` : ''].filter(Boolean).join('\n\n')),
  ].filter(Boolean);
  if (ctx.critica && gateCritica({ ...ctx.critica, fase: phase, projeto: ctx.critica.projeto ?? Boolean(ctx.projeto), tipo: kind })) {
    parts.splice(parts.length - 2, 0, section('Portão da crítica', 'Crítica habilitada: fase de produção, projeto ativo, ambiente ligado, marca e skill presentes, adaptador plain e tipo que não é mídia. Este bloco só declara o portão; a rodada de crítica não faz parte desta onda.'));
  }
  const extrasDs = [...blocosDs];
  if (ctx.designSystem?.tokensCss) extrasDs.push(section('Contrato literal do sistema de design', 'Coloque o conteúdo de tokens.css sem alteração no primeiro bloco <style> do HTML.\n\n' + ctx.designSystem.tokensCss));
  if (extrasDs.length) parts.splice(5, 0, ...extrasDs);
  return parts.join('\n\n');
}

function direcaoPrompt() {
  const options = DIRECOES.map(d => d.id);
  const cards = DIRECOES.map(d => ({ id: d.id, label: d.label, mood: d.mood, palette: d.palette, displayFont: d.fonts.split(' / ')[0], bodyFont: d.fonts.split(' / ').at(-1) }));
  return `Biblioteca de direções; escolha a mais adequada sem perguntar quando não houver ambiguidade material:\n${DIRECOES.map(d => `- ${d.id}: ${d.label}. ${d.mood} Paleta: ${d.palette.join(', ')}. Tipos: ${d.fonts}. Postura: ${d.posture}.`).join('\n')}\nSe a direção ainda for materialmente incerta, esta pergunta usa o formato question-form com type=direction-cards e cards completos:\n<question-form id="direction" title="Direção visual">\n${JSON.stringify({ lang: 'pt-BR', questions: [{ id: 'direction', label: 'Direção', type: 'direction-cards', required: true, options, cards }] }, null, 2)}\n</question-form>`;
}

function tipoCraft(kind, assets) {
  const all = ['typography.md', 'typography-hierarchy.md', 'color.md', 'accessibility-baseline.md', 'anti-ai-slop.md'];
  if (kind === 'ppt' || kind === 'document') all.push('typography-hierarchy-editorial.md');
  if (kind === 'prototype' || kind === 'live-artifact') all.push('state-coverage.md', 'form-validation.md', 'laws-of-ux.md');
  if (kind === 'video' || kind === 'motion' || kind === 'hyperframes') all.push('animation-discipline.md');
  return [...new Set(all)].map(f => {
    const p = path.join(assets, 'craft', f);
    return fs.existsSync(p) ? `### ${f}\n${readText(p)}` : '';
  }).filter(Boolean).join('\n\n');
}

export function criarEstudio({ raiz, harness, sistemas = null, memoria = null, skills = null, assets = ASSETS, enviar = (sessao, texto, origem) => harness().enviar(sessao, texto, origem), agora = () => new Date().toISOString() } = {}) {
  const sistemaSessao = new Map(); // shortcut: some ao reiniciar; o próximo envio recompõe
  if (!raiz || !path.isAbsolute(raiz)) throw new Error('raiz absoluta do Estúdio é obrigatória');
  const base = path.resolve(raiz), arquivoEstado = path.join(base, 'estado.json'), projetoRaiz = path.join(base, 'projetos');
  // Raiz criada só no primeiro uso: subir a ponte não deixa rastro nem lê acima de DADOS (partida_sem_rastro, --permission).
  let pronta = false;
  const preparar = () => {
    if (pronta) return; garantirSemLinks(base);
    fs.mkdirSync(projetoRaiz, { recursive: true, mode: 0o700 });
    fs.chmodSync(base, 0o700); fs.chmodSync(projetoRaiz, 0o700); pronta = true;
  };
  const lerEstado = () => { try { return JSON.parse(readText(arquivoEstado)); } catch (e) { if (e.code === 'ENOENT') return { projetos: {} }; throw e; } };
  const gravarEstado = state => {
    const tmp = `${arquivoEstado}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { flag: 'wx', mode: 0o600 }); fs.renameSync(tmp, arquivoEstado);
  };
  const projeto = id => {
    if (!UUID.test(String(id || ''))) recusa(400, 'Identificador de projeto inválido.');
    const reg = lerEstado().projetos[id]; if (!reg) recusa(404, 'Projeto do Estúdio não encontrado.');
    preparar();
    const dir = path.join(projetoRaiz, id); garantirSemLinks(dir);
    const real = fs.realpathSync(dir); if (real !== dir || path.dirname(real) !== fs.realpathSync(projetoRaiz)) recusa(403, 'Projeto com caminho inválido.');
    return { ...reg, dir };
  };
  const daSessao = sessao => Object.values(lerEstado().projetos).find(p => p.sessao === sessao) || null;
  const alvo = (p, nome, escrita = false) => {
    if (typeof nome !== 'string' || !nome || nome.length > 400 || nome.includes('\\') || nome.includes('\0') || path.isAbsolute(nome)
      || nome.split('/').some(x => !x || x === '.' || x === '..' || x.startsWith('.'))) recusa(403, 'Caminho relativo de projeto inválido.');
    if (nomeProibido(nome)) recusa(403, 'Arquivo de controle ou credencial recusado.');
    if (!EXTENSOES.has(path.extname(nome).toLowerCase())) recusa(415, 'Tipo de arquivo não atendido.');
    let atual = p.dir;
    for (const parte of nome.split('/')) {
      atual = path.join(atual, parte);
      try { if (fs.lstatSync(atual).isSymbolicLink()) recusa(403, 'Link simbólico recusado.'); }
      catch (e) { if (e.code !== 'ENOENT' || !escrita) throw e; }
    }
    return atual;
  };
  const compor = async (p, texto, fase, respostas) => {
    let memory = typeof memoria === 'function' ? await memoria({ sessao: p.sessao, texto }) : memoria;
    if (memory == null && p.sessao && typeof harness().memoriaPara === 'function') memory = await harness().memoriaPara({ texto, sessao: p.sessao, destino: 'local' });
    const ds = p.sistema && sistemas?.pegar?.(p.sistema);
    const tokensCss = ds?.disponivel ? `:root {\n${Object.entries(ds.cor || {}).map(([k, v]) => `  --${k.replaceAll('_', '-')}: ${v};`).join('\n')}\n  --font-family: ${ds.fonte};\n}` : '';
    let skill = typeof skills === 'function' ? await skills({ projeto: p, texto }) : skills;
    if (Array.isArray(skill)) skill = resolverSkill({ catalogo: skill, kind: p.kind, texto });
    if (skill?.localPluginSkill) {
      const pluginSkill = path.resolve(skill.localPluginSkill);
      garantirSemLinks(pluginSkill);
      if (path.basename(pluginSkill) !== 'SKILL.md' || fs.statSync(pluginSkill).size > 64 * 1024) recusa(403, 'SKILL.md local do plugin inválido.');
      skill = { ...skill, conteudo: [skill.conteudo, `## Plugin skill — local\n${readText(pluginSkill)}`].filter(Boolean).join('\n\n') };
    }
    if (skill && typeof skill === 'object') {
      const lido = lerSkillLocal(skill.caminho);
      if (lido != null) {
        const nome = skill.nome || path.basename(path.dirname(path.resolve(skill.caminho)));
        skill = { ...skill, conteudo: [skill.conteudo, `## Composed skill — ${nome}\n${lido}`].filter(Boolean).join('\n\n') };
      }
    }
    if (skill && Array.isArray(skill.compostas)) skill = [skill.conteudo, ...skill.compostas.map(x => { const corpo = [x.conteudo, lerSkillLocal(x.caminho)].filter(v => v && String(v).trim()).join('\n\n'); return corpo.trim() ? `## Composed skill — ${x.nome}\n${corpo}` : ''; })].filter(Boolean).join('\n\n');
    if (typeof skill === 'object' && skill?.conteudo) skill = skill.conteudo;
    const direct = fase !== 'plano' && fs.readdirSync(p.dir).some(f => /\.(html|css|js)$/i.test(f)) && String(texto).trim().length <= 500;
    const faseFinal = direct ? 'edicao' : fase;
    return comporSistema({ assets, politica: true, cenarioAuto: true, agenteDeFabrica: true, kind: p.kind, fase: direct ? 'edicao' : fase,
      texto, respostas, direcao: p.direcao, projeto: p, metadados: { id: p.id, nome: p.nome, kind: p.kind, sistema: p.sistema }, memoria: memory,
      instrucoes: skill, designSystem: ds ? { sistema: ds, design: typeof ds.design === 'string' ? ds.design : null, uso: typeof ds.uso === 'string' ? ds.uso : null, tokensCss } : null,
      craft: tipoCraft(p.kind, assets), template: p.template, exemplo: p.exemplo, moldura: p.moldura,
      critica: { fase: faseFinal, projeto: Boolean(p.id), env: process.env.KOEMA_ESTUDIO_CRITICA === '1', marca: p.sistema || null, skill: skill || null, adaptador: 'plain', tipo: p.kind } });
  };
  const listarArquivos = (p) => {
    const out = [];
    const walk = (dir, depth = 0) => {
      if (depth > 8 || out.length >= 300) return;
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name.startsWith('.') || ent.isSymbolicLink() || nomeProibido(ent.name)) continue;
        const file = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(file, depth + 1);
        else if (ent.isFile() && EXTENSOES.has(path.extname(ent.name).toLowerCase())) out.push(path.relative(p.dir, file));
        if (out.length >= 300) break;
      }
    };
    walk(p.dir); return out.sort();
  };
  const parsearUltimo = p => {
    if (!p.sessao) return null;
    const texto = harness().desde(p.sessao).eventos.filter(e => e.type === 'message.end').at(-1)?.payload?.text || '';
    return parserQuestionForm(texto);
  };
  const tools = {
    estudio_listar: { descricao: 'Lista arquivos do projeto vinculado a esta sessão.', parametros: {}, resumo: r => `${r.arquivos.length} arquivos`, roda: (_a, c) => { const p = daSessao(c?.sessao); if (!p) recusa(403, 'Sessão sem projeto do Estúdio.'); return { projeto: p.id, arquivos: listarArquivos(projeto(p.id)) }; } },
    estudio_ler_arquivo: { descricao: 'Lê um arquivo textual deste projeto.', parametros: { caminho: { type: 'string' }, de: { type: 'integer' } }, obrigatorios: ['caminho'], resumo: r => `${r.caminho}: ${r.texto.length} caracteres`, roda: (a, c) => { const p = daSessao(c?.sessao); if (!p) recusa(403, 'Sessão sem projeto do Estúdio.'); const f = alvo(projeto(p.id), a.caminho); const text = readText(f); if (Buffer.byteLength(text) > 1024 * 1024) recusa(413, 'Arquivo muito grande.'); const de = Math.max(0, Number.isSafeInteger(a.de) ? a.de : 0); return { caminho: a.caminho, sha256: sha(text), total: text.length, de, texto: text.slice(de, de + 2500) }; } },
  };
  const assinar = (sessao, p) => {
    if (typeof harness().assinar !== 'function') return;
    harness().assinar(sessao, evento => {
      if (evento?.type !== 'turn.end' || evento.payload?.reason !== 'completed') return;
      const state = lerEstado(), reg = state.projetos[p.id];
      if (!reg || reg.sessao !== sessao || reg.fase !== 'plano') return;
      const texto = harness().desde(sessao).eventos.filter(e => e.turn === evento.turn && e.type === 'message.end').at(-1)?.payload?.text || '';
      const marker = /(?:^|\n)<od-production-ready key="[A-Za-z0-9_-]{1,100}"\s*\/>\s*$/.test(texto);
      if (!marker || reg.continuacaoTurno === evento.turn) return;
      reg.continuacaoTurno = evento.turn; reg.fase = 'producao'; gravarEstado(state);
      queueMicrotask(async () => {
        try { sistemaSessao.set(sessao, await compor(projeto(p.id), reg.pedido || '', 'producao', reg.respostas)); const turno = enviar(sessao, 'Plano aprovado: siga para a produção.', { id: 'continua_auto', tipo: 'automação' });
          const s2 = lerEstado(); s2.projetos[p.id].turno = turno.turno; gravarEstado(s2);
        } catch (e) { const s2 = lerEstado(); if (s2.projetos[p.id]) { s2.projetos[p.id].erroContinuacao = String(e.message || e).slice(0, 300); gravarEstado(s2); } }
      });
    });
  };
  return {
    sistemaDaSessao: sessao => sistemaSessao.get(sessao) || '',
    tools,
    criarProjeto({ nome, kind = 'prototype', sistema = null, origem = null }) {
      if (typeof nome !== 'string' || !nome.trim() || nome.length > 120 || /[\0-\x1f]/.test(nome)) recusa(400, 'Nome de projeto inválido.');
      if (!KINDS.has(kind)) recusa(400, 'Tipo de projeto inválido.');
      if (sistema && !sistemas?.pegar?.(sistema)) recusa(404, 'Sistema de design não encontrado.');
      preparar();
      const id = crypto.randomUUID(), dir = path.join(projetoRaiz, id); fs.mkdirSync(dir, { mode: 0o700 });
      const sessao = harness().novaSessao({ modo: 'escrita_aprovada' }).sessao;
      const reg = { id, nome: nome.trim(), kind, sistema, sessao, fase: 'plano', criado: agora(), turno: null, pedido: null };
      const state = lerEstado(); state.projetos[id] = reg; gravarEstado(state); assinar(sessao, reg);
      return { id, sessao };
    },
    async enviar({ projeto: id, texto, direcao = null, respostas = null, origem = null }) {
      if (typeof texto !== 'string' || !texto.trim() || texto.length > 120000) recusa(400, 'Pedido vazio ou acima de 120 mil caracteres.');
      const p = projeto(id), state = lerEstado(), reg = state.projetos[id];
      const tipo = listarArquivos(p).length ? 'edicao' : (reg.fase === 'edicao' ? 'plano' : reg.fase);
      if (direcao) reg.direcao = direcao;
      if (respostas) reg.respostas = respostas;
      reg.pedido = texto; reg.fase = tipo; state.projetos[id] = reg; gravarEstado(state);
      const prompt = await compor(p, texto, tipo, respostas);
      // o prompt composto vai como sistema da sessão (harness: efeitos.sistemaDaSessao); a mensagem é só o pedido, como no OD
      sistemaSessao.set(reg.sessao, prompt);
      const turno = enviar(reg.sessao, texto, origem);
      const s2 = lerEstado(); s2.projetos[id].turno = turno.turno; gravarEstado(s2);
      return { sessao: reg.sessao, turno: turno.turno, fase: tipo };
    },
    obter(id) { const p = projeto(id), state = lerEstado().projetos[id]; return { projeto: { id, nome: state.nome, kind: state.kind, sistema: state.sistema }, arquivos: listarArquivos(p), fase: state.fase, perguntas: parsearUltimo(state), sessao: state.sessao, erro: state.erroContinuacao || null }; },
    // Onda 1b · a entrada da tela lista os projetos (sem sessão nem estado interno) e traz os tipos com o nome em português,
    // para a tela não duplicar a lista do motor.
    listarProjetos() {
      const projetos = Object.values(lerEstado().projetos).map(({ id, nome, kind, fase, criado }) => ({ id, nome, kind, fase, criado }));
      projetos.sort((a, b) => String(b.criado || '').localeCompare(String(a.criado || '')));
      return { projetos, tipos: [...KINDS].map(id => ({ id, nome: NOMES_KIND_PT[id] || id })) };
    },
    // Onda 1b · bytes de um arquivo do projeto para a prévia: as MESMAS guardas de alvo/extensão das ferramentas (em modo
    // escrita, que é o que permite o stat falhar sem engolir a resposta), teto de 1 MiB.
    arquivo(id, caminho) {
      const p = projeto(id), f = alvo(p, caminho, true);
      let st; try { st = fs.statSync(f); } catch { recusa(404, 'Arquivo não encontrado no projeto.'); }
      if (!st.isFile()) recusa(404, 'Arquivo não encontrado no projeto.');
      if (st.size > 1024 * 1024) recusa(413, 'Arquivo grande demais para a prévia.');
      return { caminho, mime: MIME_ARQUIVO[path.extname(caminho).toLowerCase()] || 'text/plain; charset=utf-8', texto: readText(f) };
    },
    prompt: async (id, fase = 'plano') => { const p = projeto(id); return compor(p, p.pedido || '', fase, p.respostas); },
    catalogoMcp(sessao) { return daSessao(sessao) ? { nome: 'estudio', estado: 'conectado', local: true, ferramentas: [{ nome: 'escrever_arquivo', descricao: 'Cria ou edita arquivo textual somente no projeto desta conversa, após aprovação.', parametros: { type: 'object', properties: { caminho: { type: 'string' }, conteudo: { type: 'string' }, shaAnterior: { type: ['string', 'null'] } }, required: ['caminho', 'conteudo', 'shaAnterior'] } }] } : null; },
    confere(args, contexto) {
      const p = daSessao(contexto?.sessao); if (!p) recusa(403, 'Esta conversa não está vinculada ao Estúdio.');
      if (args.ferramenta !== 'escrever_arquivo') recusa(400, 'Ferramenta Estúdio desconhecida.');
      const a = args.argumentos || {}; alvo(projeto(p.id), a.caminho, true);
      if (typeof a.conteudo !== 'string' || Buffer.byteLength(a.conteudo) > 256 * 1024 || a.conteudo.includes('\0')) recusa(413, 'Conteúdo inválido ou muito grande.');
      if (a.shaAnterior !== null && !/^[a-f0-9]{64}$/.test(a.shaAnterior || '')) recusa(400, 'Informe shaAnterior ou null.');
      return { servidor: 'estudio', ferramenta: 'escrever_arquivo', sessao: contexto.sessao, argumentos: { ...a }, resumo: `Estúdio: gravar ${a.caminho} no projeto ${p.nome}. Não publica nem executa o arquivo.\n\n${a.conteudo}` };
    },
    chamar(pedido) {
      const p = daSessao(pedido.sessao); if (!p) recusa(403, 'Sessão sem projeto do Estúdio.');
      const f = alvo(projeto(p.id), pedido.argumentos.caminho, true), antes = fs.existsSync(f) ? readText(f) : null;
      if ((antes === null ? null : sha(antes)) !== pedido.argumentos.shaAnterior) recusa(409, 'O arquivo mudou. Leia novamente antes de editar.');
      fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); alvo(projeto(p.id), pedido.argumentos.caminho, true);
      const tmp = `${f}.${crypto.randomUUID()}.tmp`; fs.writeFileSync(tmp, pedido.argumentos.conteudo, { flag: 'wx', mode: 0o600 });
      try { if ((fs.existsSync(f) ? sha(readText(f)) : null) !== pedido.argumentos.shaAnterior) recusa(409, 'Edição concorrente detectada.'); fs.renameSync(tmp, f); }
      finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
      return { ok: true, texto: JSON.stringify({ caminho: pedido.argumentos.caminho, sha256: sha(pedido.argumentos.conteudo), gravado: true }) };
    },
  };
}

export function registrarEstudio(roteador, estudio) {
  roteador.escrita('/api/k/estudio/projeto', corpo => estudio.criarProjeto(corpo));
  roteador.escrita('/api/k/estudio/enviar', (corpo, ctx) => estudio.enviar({ ...corpo, origem: ctx?.origem }));
  // a prévia recebe chave HMAC só deste projeto (nunca o token da sessão: o HTML da prévia roda script e pode navegar o próprio frame)
  roteador.leitura('/api/k/estudio/projeto', query => { const r = estudio.obter(query.get('id')); return roteador.token ? { ...r, chavePrevia: chavePrevia(roteador.token, r.projeto.id) } : r; });
  roteador.leitura('/api/k/estudio/prompt', query => estudio.prompt(query.get('projeto'), query.get('fase') || 'plano').then(prompt => ({ prompt })));
  roteador.leitura('/api/k/estudio/projetos', () => estudio.listarProjetos()); // Onda 1b · a entrada da tela lista projetos e tipos
}

// Onda 1b · bytes do arquivo do projeto saem por rota crua própria (o roteador só devolve JSON): o iframe da prévia consome
// o documento com o CSP de prévia já usado em servidor/artefatos, sem allow-same-origin. Token da sessão
// só no cabeçalho; o iframe leva `k` = chavePrevia(token, projeto), que não abre nenhuma outra rota.
export const chavePrevia = (token, projeto) => crypto.createHmac('sha256', token).update(`estudio-previa:${projeto}`).digest('hex');

export function criarRotaArquivo(estudio, { hosts, token }) {
  const json = (res, status, dado) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(dado)); return true; };
  return async function atende(req, res) {
    const url = new URL(req.url, 'http://local');
    if (url.pathname !== '/api/k/estudio/arquivo') return false;
    if (!hosts.has(req.headers.host || '')) return json(res, 403, { erro: 'host não permitido' });
    if (req.method !== 'GET') return json(res, 405, { erro: 'método não permitido' });
    // token da sessão só pelo cabeçalho; na URL (iframe) vale apenas a chave `k` restrita ao projeto
    const igual = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
    const projeto = String(url.searchParams.get('projeto') || '');
    if (!igual(req.headers['x-koema-token'], token) && !igual(url.searchParams.get('k'), chavePrevia(token, projeto))) return json(res, 403, { erro: 'chave ausente ou inválida' });
    const site = req.headers['sec-fetch-site']; // iframe sandbox vai como same-origin/none; origem estrangeira fica fora
    if (site && site !== 'same-origin' && site !== 'none') return json(res, 403, { erro: 'origem não permitida' });
    try {
      const r = estudio.arquivo(url.searchParams.get('projeto'), url.searchParams.get('caminho'));
      res.writeHead(200, { 'content-type': r.mime, 'content-security-policy': CSP_PREVIEW, 'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN' });
      res.end(r.texto); return true;
    } catch (e) { return json(res, e.status || 500, { erro: e.status ? e.message : 'falha interna' }); }
  };
}
