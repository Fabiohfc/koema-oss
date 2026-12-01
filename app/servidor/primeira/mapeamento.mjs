// Onda 29b · mapeamento do computador para o primeiro acesso: só leitura, sem rede, com teto de tempo e de arquivos.
// Caminhos por plataforma vivem TODOS aqui (uma função por família). Sem máquina Windows para testar de verdade nesta onda:
// a cobertura Windows é só sintética (passa `plataforma` e `env`/`casa` de mentira nos testes) — dito também no relatório.
// Este módulo NUNCA lê o conteúdo de um arquivo de memória; só confere existência e conta notas (para a tela e para a próvia
// de importação). Quem lê conteúdo de verdade é `importacao/leitor_notas.mjs`, depois da escolha da pessoa.
import fs from 'node:fs';
import path from 'node:path';

const tenta = (fn, alt) => { try { return fn(); } catch { return alt; } };
export const existeDir = (p) => tenta(() => fs.statSync(p).isDirectory(), false);
export const existeArq = (p) => tenta(() => fs.statSync(p).isFile(), false);
const listar = (p) => tenta(() => fs.readdirSync(p, { withFileTypes: true }), []);
const GIB = 1024 ** 3;

// ── memória que MODELOS locais podem de fato usar (onda 29b, revisão) ───────────────────────────────────────────────────────
// Em placa DEDICADA (NVIDIA/discreta), a VRAM já É a memória que conta — nvidia-smi mede certo, sem mudança.
// Em placa INTEGRADA com memória compartilhada (ex.: AMD Ryzen AI com Radeon integrada), `mem_info_vram_total` é só uma
// fatia pequena fixa (a "VRAM dedicada" da placa); quem decide quanto cabe para um modelo é `mem_info_gtt_total` (GTT =
// Graphics Translation Table — a janela que a GPU pode pedir emprestada da RAM do sistema), tipicamente a maior parte da
// RAM. Mostrar só a VRAM dedicada nesse caso subestima a máquina em uma ordem de grandeza.
// Mesma exclusão de "não é placa de vídeo de verdade" que `gpusDoSys` (plataforma/maquina.mjs) já usa para a dock
// DisplayLink (driver evdi/udl — duas linhas repetidas de propósito, não uma segunda varredura de GPU); só acrescento a
// leitura do campo GTT, que `gpusDoSys` não traz (ela devolve `vram_gib`/`uso_pct`, nunca memória compartilhada).
export function memoriaParaModelos({ plataforma = process.platform, origemGpu = null, vram_gib = null, listar: listarInj, ler = (f) => fs.readFileSync(f, 'utf8'), lerLink = (f) => fs.readlinkSync(f) } = {}) {
  if (plataforma === 'win32') return { gib: vram_gib, medido: false, motivo: 'o Windows não tem, por aqui, uma leitura simples da memória que a placa integrada pode pedir emprestada à RAM (exigiria DXGI/D3DKMT); uso só a VRAM dedicada, quando há.' };
  if (origemGpu === 'nvidia-smi') return { gib: vram_gib, medido: vram_gib != null, motivo: vram_gib == null ? 'o nvidia-smi não informou a memória da placa' : null };
  const cartoes = tenta(() => (listarInj || fs.readdirSync)('/sys/class/drm'), []).filter((c) => /^card\d+$/.test(c));
  let melhorGtt = null;
  for (const c of cartoes) {
    const driver = tenta(() => lerLink(`/sys/class/drm/${c}/device/driver`).split(/[/\\]/).pop());
    if (driver == null || driver === 'evdi' || driver === 'udl') continue; // mesma exclusão de dock que gpusDoSys já usa
    const gtt = tenta(() => { const v = Number(String(ler(`/sys/class/drm/${c}/device/mem_info_gtt_total`)).trim()); return Number.isFinite(v) ? v / GIB : null; });
    if (gtt != null && (melhorGtt == null || gtt > melhorGtt)) melhorGtt = gtt;
  }
  if (melhorGtt == null) return { gib: vram_gib, medido: false, motivo: 'não consegui ler a memória compartilhada da placa (GTT) neste computador; uso só a VRAM dedicada, quando há.' };
  return { gib: Math.max(melhorGtt, vram_gib ?? 0), medido: true, motivo: null };
}

/** Caminho por plataforma (posix fora do Windows; win32 só quando pedido — nunca mistura separador). */
const p = (plataforma) => (plataforma === 'win32' ? path.win32 : path.posix);

// ── pastas de trabalho (Documentos, Área de Trabalho, OneDrive/Google Drive sincronizados) ──────────────────────────────────
export function pastasDeTrabalho({ casa, plataforma = process.platform, env = process.env } = {}) {
  const j = p(plataforma);
  const candidatos = (...nomes) => nomes.map((n) => j.join(casa, n));
  const grupos = [
    ['documentos', candidatos('Documents', 'Documentos')],
    ['area_de_trabalho', candidatos('Desktop', 'Área de Trabalho')],
    ['onedrive', [plataforma === 'win32' && env.OneDrive, ...candidatos('OneDrive')].filter(Boolean)],
    ['google_drive', candidatos('Google Drive', 'GoogleDrive', path.posix.join('Library', 'CloudStorage'))],
  ];
  return grupos.map(([id, lista]) => {
    const achado = lista.find(existeDir) || null;
    return { id, caminho: achado || lista[0], existe: Boolean(achado) };
  });
}

// ── suíte de escritório (além do que `binarios.mjs` já procura no PATH: Word/Excel por lugar fixo no Windows) ──────────────
export function suiteEscritorio({ plataforma = process.platform, env = process.env, achar } = {}) {
  const libre = achar ? achar('libreoffice') : { caminho: null };
  const j = p(plataforma);
  const wordWin = plataforma === 'win32' ? ['ProgramFiles', 'ProgramFiles(x86)'].map((v) => env[v]).filter(Boolean)
    .flatMap((base) => [16, 15].map((ver) => j.join(base, 'Microsoft Office', `root`, `Office${ver}`, 'WINWORD.EXE'))) : [];
  const word = wordWin.find((c) => tenta(() => fs.statSync(c).isFile(), false)) || null;
  return [
    { id: 'libreoffice', nome: 'LibreOffice', achado: Boolean(libre?.caminho) },
    { id: 'microsoft_office', nome: 'Microsoft Office (Word)', achado: Boolean(word) },
  ];
}

// ── modelos locais já baixados (Ollama, LM Studio, llama.cpp/pastas de .gguf) ───────────────────────────────────────────────
const contarArquivos = (dir, { extensao = null, tetoArquivos = 2000, tetoMs = 1500, profundidade = 3 } = {}) => {
  const t0 = Date.now();
  let n = 0;
  const anda = (d, prof) => {
    if (n >= tetoArquivos || Date.now() - t0 > tetoMs || prof > profundidade) return;
    for (const e of listar(d)) {
      if (n >= tetoArquivos || Date.now() - t0 > tetoMs) return;
      const caminho = path.join(d, e.name);
      if (e.isDirectory()) anda(caminho, prof + 1);
      else if (!extensao || e.name.toLowerCase().endsWith(extensao)) n++;
    }
  };
  anda(dir, 0);
  return n;
};
export function modelosLocaisBaixados({ casa, plataforma = process.platform, env = process.env } = {}) {
  const j = p(plataforma);
  const ollamaDir = j.join(casa, '.ollama', 'models', 'manifests');
  const lmstudioDirs = [j.join(casa, '.cache', 'lm-studio', 'models'), j.join(casa, '.lmstudio', 'models'), plataforma === 'win32' && env.USERPROFILE ? j.join(env.USERPROFILE, '.cache', 'lm-studio', 'models') : null].filter(Boolean);
  const ggufDirs = [j.join(casa, 'models'), j.join(casa, 'Documents', 'models'), j.join(casa, '.cache', 'llama.cpp')];
  const lmstudio = lmstudioDirs.find(existeDir) || null;
  const gguf = ggufDirs.filter(existeDir);
  return {
    ollama: { caminho: ollamaDir, existe: existeDir(ollamaDir), modelos: existeDir(ollamaDir) ? contarArquivos(ollamaDir, { profundidade: 4 }) : 0 },
    lmstudio: { caminho: lmstudio, existe: Boolean(lmstudio), modelos: lmstudio ? contarArquivos(lmstudio, { extensao: '.gguf' }) : 0 },
    gguf_avulsos: gguf.map((d) => ({ caminho: d, modelos: contarArquivos(d, { extensao: '.gguf', profundidade: 2 }) })).filter((x) => x.modelos > 0),
  };
}

// ── fontes de memória de agentes e de Koema de versões anteriores (item 2 da onda) ──────────────────────────────────────────
// `formato`: 'conferido' (o leitor real foi testado contra o formato de verdade) | 'nao_conferido' (só existência; sem leitor:
// dito na tela e no relatório, nunca importado sem dizer que o formato não foi verificado).
export function descobrirFontesMemoria({ casa, plataforma = process.platform, tetoMs = 2500, tetoArquivosPorFonte = 1500 } = {}) {
  const j = p(plataforma);
  const t0 = Date.now();
  const contarMd = (dir) => (Date.now() - t0 > tetoMs ? 0 : contarArquivos(dir, { extensao: '.md', tetoArquivos: tetoArquivosPorFonte, tetoMs: 400 }));
  const fontes = [];
  const add = (id, programa, tipo, caminho, formato) => {
    if (Date.now() - t0 > tetoMs) { fontes.push({ id, programa, tipo, caminho, existe: null, notas_estimadas: 0, formato, parou_no_teto: true }); return; }
    const existe = existeDir(caminho) || existeArq(caminho);
    fontes.push({ id, programa, tipo, caminho, existe, formato, notas_estimadas: existe && tipo.startsWith('notas') ? contarMd(caminho) : existe && tipo === 'listagem' ? listar(caminho).length : existe ? 1 : 0 });
  };
  add('koema_antigo', 'Koema (versão anterior deste computador)', 'pasta_koema', j.join(casa, '.koema'), 'conferido');
  add('koema_memory_hub', 'Koema · cofre de memórias (koema-memory)', 'notas_frontmatter', j.join(casa, '.claude', 'koema-memory'), 'conferido');
  // `Koema-area` é a pasta de TRABALHO do próprio app (onde ele grava hoje, não uma memória de versão anterior): nunca entra aqui.
  for (const e of listar(casa)) if (/^koema/i.test(e.name) && e.isDirectory() && e.name !== '.koema' && e.name !== 'Koema-area') add(`koema_pasta_${e.name}`, `Pasta ${e.name}`, 'pasta_koema', j.join(casa, e.name), 'conferido');
  add('claude_memory', 'Claude Code · memória das sessões (MEMORY.md)', 'notas_frontmatter_claude', j.join(casa, '.claude', 'projects'), 'conferido');
  add('claude_md', 'Claude Code · CLAUDE.md', 'arquivo_unico', j.join(casa, '.claude', 'CLAUDE.md'), 'conferido');
  add('claude_skills', 'Claude Code · skills próprias', 'listagem', j.join(casa, '.claude', 'skills'), 'conferido');
  add('claude_agents', 'Claude Code · agentes próprios', 'listagem', j.join(casa, '.claude', 'agents'), 'conferido');
  // Codex: formato conferido pela documentação oficial (developers.openai.com/codex e a spec aberta agents.md) — nome do
  // arquivo tem de ser exatamente "AGENTS.md" (maiúsculas; "agents.md"/"Agents.md" não contam para o Codex de verdade); se
  // existir `AGENTS.override.md`, é ELE que vale (só o primeiro arquivo não vazio no escopo global); a memória nativa
  // (lançada em 16/04/2026) vive em `~/.codex/memories/{MEMORY.md,memory_summary.md,raw_memories.md}`.
  add('codex', 'Codex (AGENTS.md/AGENTS.override.md e memórias)', 'pasta_codex', j.join(casa, '.codex'), 'conferido');
  // Gemini CLI: formato conferido pela documentação oficial (geminicli.com/docs/cli/gemini-md) — o arquivo global fica em
  // `~/.gemini/GEMINI.md` (NÃO solto na raiz da casa); Markdown livre, sem frontmatter.
  add('gemini_md', 'Gemini CLI · GEMINI.md', 'arquivo_unico', j.join(casa, '.gemini', 'GEMINI.md'), 'conferido');
  add('cursor_rules', 'Cursor · regras do projeto', 'listagem', j.join(casa, '.cursor', 'rules'), 'nao_conferido');
  add('opencode', 'OpenCode', 'pasta', j.join(casa, '.config', 'opencode'), 'nao_conferido');
  add('antigravity', 'Antigravity (.agent)', 'listagem', j.join(casa, '.agent'), 'nao_conferido');
  // Obsidian: só 1 nível abaixo da casa e de Documentos/OneDrive (raso de propósito — teto de tempo e de arquivos).
  for (const base of [casa, j.join(casa, 'Documents'), j.join(casa, 'Documentos'), j.join(casa, 'OneDrive')]) {
    if (Date.now() - t0 > tetoMs) break;
    for (const e of listar(base)) { if (!e.isDirectory()) continue; const caminho = j.join(base, e.name); if (existeDir(j.join(caminho, '.obsidian'))) add(`obsidian_${e.name}`, `Obsidian · ${e.name}`, 'notas_frontmatter', caminho, 'conferido'); }
  }
  // AGENTS.md / CLAUDE.md / GEMINI.md soltos na RAIZ de cada pasta de trabalho achada (Documentos, Área de Trabalho, etc.):
  // mesmo formato de arquivo único já conferido acima, só que fora da casa do programa. 1 nível, sem descer em subpastas.
  const pastasVistas = new Set();
  for (const pt of pastasDeTrabalho({ casa, plataforma, env: {} }).filter((x) => x.existe)) {
    if (Date.now() - t0 > tetoMs || pastasVistas.has(pt.caminho)) continue;
    pastasVistas.add(pt.caminho);
    for (const [arq, rotulo] of [['AGENTS.md', 'AGENTS.md'], ['CLAUDE.md', 'CLAUDE.md'], ['GEMINI.md', 'GEMINI.md']]) {
      const caminho = j.join(pt.caminho, arq);
      if (existeArq(caminho)) add(`${rotulo.split('.')[0].toLowerCase()}_pasta_${pt.id}`, `${rotulo} em "${pt.id === 'documentos' ? 'Documentos' : pt.id === 'area_de_trabalho' ? 'Área de Trabalho' : pt.id}"`, 'arquivo_unico', caminho, 'conferido');
    }
  }
  return fontes;
}

/** O retrato inteiro do passo "computador" ampliado (pastas de trabalho, escritório, modelos locais, fontes de memória,
 *  memória que modelos podem usar). `vram_gib`/`origemGpu`: o que o chamador já leu da placa (não leio GPU duas vezes). */
export function mapearComputador({ casa, plataforma = process.platform, env = process.env, achar, vram_gib = null, origemGpu = null } = {}) {
  return {
    pastas_trabalho: pastasDeTrabalho({ casa, plataforma, env }),
    suite_escritorio: suiteEscritorio({ plataforma, env, achar }),
    modelos_locais_baixados: modelosLocaisBaixados({ casa, plataforma, env }),
    fontes_memoria: descobrirFontesMemoria({ casa, plataforma }),
    memoria_para_modelos: memoriaParaModelos({ plataforma, origemGpu, vram_gib }),
  };
}
