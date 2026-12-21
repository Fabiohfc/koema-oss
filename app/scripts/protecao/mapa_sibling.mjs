// Camada 1 · mapa fechado dos módulos de servidor/** que usam import.meta.url (ou new URL(import.meta.url))
// para achar um arquivo/pasta VIZINHO a si mesmos (identidade/pacote, catálogo de modelos, regras de design, etc.).
// Depois do empacotamento em UM arquivo (servidor/koema-ui.mjs), o import.meta.url de um módulo inlinado passa a
// ser o da ponte (o arquivo host), não mais o seu próprio — por isso cada um destes precisa de uma reescrita.
//
// A reescrita troca o token `import.meta.url` (string) por `new URL(<relativo a servidor/>, import.meta.url).href`
// (ver aplicarReescritaSibling.mjs): como o arquivo final da ponte FICA no mesmo lugar de sempre (servidor/koema-ui.mjs),
// isso recria exatamente o caminho que o módulo original enxergava, sem precisar saber o caminho absoluto da instalação.
//
// `koema-ui.mjs` fica de fora deste mapa de propósito: ele é o arquivo de entrada e não muda de lugar, então o próprio
// import.meta.url dele já continua correto depois do empacotamento.
//
// Checagem viva: `conferirCobertura` roda a cada build e falha alto se aparecer um import.meta.url novo em servidor/**
// fora desta lista (ou se um destes arquivos sumir) — para o código nunca apodrecer em silêncio.
export const SIBLING_REESCRITA = Object.freeze([
  'design/gerador_local.mjs',   // __dirname -> REGRAS_DIR = <aqui>/regras
  'modelos/loja.mjs',           // AQUI -> semente = <aqui>/catalogo.semente.json
  'mcp/servidor.mjs',           // PROGRAMA_STDIO = <aqui>/stdio.mjs (programa que outros processos lançam)
  'harness/ferramentas.mjs',    // CANVAS = <aqui>/../.. — cerca de segurança (PROIBIDOS.absolutos)
  'harness/harness.mjs',        // CANVAS_LOCAL = <aqui>/../.. — D716 instalar_skill valida destino fora do código do app
  'mods/mods.mjs',              // DA_CASA = <aqui>/da_casa
  'onda1/rotas.mjs',            // pacote = <aqui>/../../package.json
  'identidade/identidade.mjs',  // PACOTE = <aqui>/pacote (IDENTIDADE.md, habilidades/**)
  'saude/atualizacao.mjs',      // ARQ_VERSAO = <aqui>/../plataforma/versao.json
  'voz/voz.mjs',                // AQUI -> servico padrão = <aqui>/voz_servico.py
  'predador/ferramentas.mjs',   // AQUI/../../predador-tools = runtime embarcado de REA, Craft e CLI-Anything (resources/predador-tools)
  'assinaturas/enxame_lancadores.mjs', // koema-gemini é executável avulso ao lado deste módulo
  'estudio/estudio.mjs',        // ASSETS = <aqui>/od (prompts, craft e sementes do OpenDesign, Apache-2.0)
  'estudio/estudio/legado.mjs', // <aqui>/../od/legado/*.md = prompts legado do OD (core-slim/classic), fora do .mjs pelo scan de nomes
  'estudio/marca/kit-render.mjs', // TEMPLATE = <aqui>/templates/brand-kit.html (kit de marca do OD, OD065)
  'estudio/sistemas-od.mjs',    // DESIGN_SYSTEM_SOURCE = <aqui>/od/design-systems (154 sistemas do OD, Apache-2.0)
  'capacidades/executor.mjs',   // FILHO = <aqui>/executor_filho.cjs; QuickJS = <aqui>/quickjs (cópia do pacote no build do time)
  'estudio/cli/index.mjs',      // entry CLI: import.meta.url === pathToFileURL(process.argv[1]) para detectar execução direta
  'estudio/cli/inicio_padrao.mjs', // PONTE = <aqui>/../../koema-ui.mjs (caminho relativo ao CLI para a ponte do servidor)
  'estudio/marca/engine/build.mjs', // here = dirname(import.meta.url) para resolver templates/assets relativos ao engine
  'estudio/marca/rebuild-system.mjs', // here = dirname(import.meta.url) para resolver design-systems relativos ao rebuild
  'estudio/runtimes/executables.mjs', // dirname(import.meta.url) para resolver bins/defs relativos ao módulo de runtimes
  'estudio/runtimes/local-profiles.mjs', // dirname(import.meta.url) para resolver perfis locais relativos ao módulo
  'plataforma/entrada_app.mjs', // ponte = <aqui>/../koema-ui.mjs (entry Electron/Tauri resolve a ponte do servidor)
]);

// Arquivos com import.meta.url que ficam de fora de propósito e por quê (não entram no bundle principal OU o uso é inofensivo):
const FORA_DE_PROPOSITO = Object.freeze({
  'koema-ui.mjs': 'arquivo de entrada; não muda de lugar; import.meta.url dele já é o certo',
  'inbox.mjs': 'só num bloco "node inbox.mjs --contagens" (CLI direta, morto depois do bundle; não é fluxo do app empacotado)',
  'design/exemplos/gerar_exemplos.mjs': 'ferramenta de dev isolada; não é importada por koema-ui.mjs (confirmado no metafile do esbuild); não entra no pacote do time',
  'plataforma/terminal_app.mjs': 'só createRequire(import.meta.url) para o @lydell/node-pty (external): no bundle vira o da ponte e resolve servidor/node_modules, onde o proteger copia o pacote',
  'estudio/od/skills/web-clone/scripts/lib/playwright-loader.mjs': 'script de skill do OD (Apache-2.0) copiado como dado; o agente roda à parte, não é importado por koema-ui.mjs',
});

import fs from 'node:fs';
import path from 'node:path';

/** Varre servidor/**\/*.mjs atrás de import.meta.url e confere contra o mapa fechado acima. Lança erro se algo mudou. */
export function conferirCobertura(raizServidor) {
  const achados = new Set();
  const varrer = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { varrer(p); continue; }
      if (!e.name.endsWith('.mjs')) continue;
      const texto = fs.readFileSync(p, 'utf8');
      if (texto.includes('import.meta.url')) achados.add(path.relative(raizServidor, p).replaceAll(path.sep, '/'));
    }
  };
  varrer(raizServidor);
  const esperados = new Set([...SIBLING_REESCRITA, ...Object.keys(FORA_DE_PROPOSITO)]);
  const novos = [...achados].filter((f) => !esperados.has(f));
  const sumidos = [...SIBLING_REESCRITA].filter((f) => !achados.has(f));
  if (novos.length || sumidos.length) {
    throw new Error(
      `scripts/protecao/mapa_sibling.mjs ficou desatualizado em relação a servidor/**.\n` +
      (novos.length ? `  Novo(s) uso(s) de import.meta.url não tratado(s): ${novos.join(', ')}\n` : '') +
      (sumidos.length ? `  Arquivo(s) do mapa que sumiram ou pararam de usar import.meta.url: ${sumidos.join(', ')}\n` : '') +
      `Resolva cada um (adicione a SIBLING_REESCRITA ou a FORA_DE_PROPOSITO, com o motivo) antes de empacotar.`
    );
  }
}
