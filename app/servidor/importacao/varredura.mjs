import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ehCredencial } from './seguranca_memoria.mjs';
import { semLinkDoSistema } from '../onda2/comum.mjs';

const IGNORAR = new Set(['node_modules', '.git', '.cache', 'cache', 'caches', '$recycle.bin', 'system volume information', 'windows', 'winsxs', 'proc', 'sys', 'dev', 'lost+found', '.trash', 'trash', 'chromium', 'chrome', 'google-chrome', 'firefox', 'edge', 'microsoftedge', 'brave-browser', 'opera', 'vivaldi']);
const NOMES = /^(?:AGENTS(?:\.override)?|CLAUDE|GEMINI|MEMORY|memory_summary|raw_memories|SOUL|USER)\.md$/i;
const AGENTE = /(?:^|[\\/])(?:\.codex[^\\/]*|\.claude[^\\/]*|\.gemini|\.cursor|cursor|\.agents|\.agent|\.opencode|opencode|\.openclaw|\.koema|koema-memory)(?:[\\/]|$)/i;
const PASTA_MEMORIA = /(?:^|[\\/])(?:memory|memories(?:_v2)?|memoria|memórias|rollout_summaries|agents|skills)(?:[\\/]|$)/i;
const programaDe = caminho => /\.codex/i.test(caminho) ? 'Codex' : /\.claude/i.test(caminho) ? 'Claude Code'
  : /\.gemini/i.test(caminho) ? 'Gemini' : /\.cursor/i.test(caminho) ? 'Cursor' : /opencode/i.test(caminho) ? 'OpenCode'
    : /openclaw/i.test(caminho) ? 'OpenClaw' : /koema/i.test(caminho) ? 'Koema anterior' : 'Memória de projeto';

export function raizesDoComputador({ casa, plataforma = process.platform, existe = fs.existsSync } = {}) {
  const candidatas = plataforma === 'win32'
    ? [casa, ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(letra => `${letra}:\\`)]
    : [casa, '/', ...(plataforma === 'linux' ? [`/run/media/${path.basename(casa)}`] : [])];
  return [...new Set(candidatas.filter(raiz => typeof raiz === 'string' && existe(raiz)))]
    .map(caminho => ({ id: crypto.createHash('sha256').update(caminho).digest('hex').slice(0, 16), caminho }));
}

export function criarVarredura({ arquivo, raizes, excluir = [], maxEntradas = 2000000, maxFontes = 10000, gravarACada = 1000 } = {}) {
  const normalizar = caminho => path.resolve(caminho);
  const exclusoes = excluir.map(normalizar);
  let estado = null, rodando = null, cancelar = false;
  try { estado = JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch {}
  if (estado?.status === 'andando') estado = { ...estado, status: 'interrompida', completa: false, motivo: 'O app fechou antes de concluir. Retome para continuar a busca.' };
  const salvar = () => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(estado), { mode: 0o600 });
    fs.renameSync(`${arquivo}.tmp`, arquivo);
  };
  const retrato = () => estado ? { ...Object.fromEntries(Object.entries(estado).filter(([chave]) => !['visitados', 'fontes', 'pendentes'].includes(chave))),
    pendentes: estado.pendentes.length, fontes: Object.values(estado.fontes) }
    : { status: 'nao_iniciada', completa: false, entradas: 0, diretorios: 0, inacessiveis: 0, ignorados: 0, pendentes: 0, fontes: [] };
  const permitido = caminho => !ehCredencial(caminho) && !exclusoes.some(exclusao => caminho === exclusao || caminho.startsWith(exclusao + path.sep));
  const adicionar = (caminho, info, tipo, formato = 'conferido') => {
    const id = 'desc_' + crypto.createHash('sha256').update(caminho).digest('hex').slice(0, 24);
    estado.fontes[id] = { id, programa: `${programaDe(caminho)} · ${path.basename(caminho)}`, tipo, caminho, formato,
      existe: true, notas_estimadas: tipo === 'arquivo_unico' ? 1 : 0, bytes: info.size, dev: info.dev, ino: info.ino, descoberto: true };
  };
  async function executar() {
    try {
      let nestaRodada = 0;
      const fontesNoInicio = Object.keys(estado.fontes).length;
      const vistos = new Set(estado.visitados || []);
      while (estado.pendentes.length && !cancelar) {
        if (nestaRodada >= maxEntradas || Object.keys(estado.fontes).length - fontesNoInicio >= maxFontes) {
          estado.status = 'parcial'; estado.motivo = 'A busca atingiu o limite desta rodada; retome ou selecione um escopo menor.'; break;
        }
        const caminho = estado.pendentes.pop();
        if (!permitido(caminho)) { estado.ignorados++; continue; }
        let info;
        try { info = await fs.promises.lstat(caminho); } catch { estado.inacessiveis++; continue; }
        estado.entradas++; nestaRodada++;
        if (info.isSymbolicLink()) { estado.ignorados++; continue; }
        if (info.isDirectory()) {
          if (vistos.has(caminho)) continue;
          if (IGNORAR.has(path.basename(caminho).toLowerCase()) || caminho === '/run') { estado.ignorados++; continue; }
          vistos.add(caminho); estado.diretorios++;
          try {
            const diretorio = await fs.promises.opendir(caminho);
            for await (const entrada of diretorio) {
              if (entrada.isSymbolicLink() || ehCredencial(entrada.name) || IGNORAR.has(entrada.name.toLowerCase())) { estado.ignorados++; continue; }
              const filho = path.join(caminho, entrada.name);
              if (entrada.isDirectory() || NOMES.test(entrada.name) || (AGENTE.test(filho) && (/\.(md|jsonl|json|db|vscdb|sqlite)$/i.test(entrada.name)))) estado.pendentes.push(filho);
            }
          } catch { estado.inacessiveis++; }
        } else if (info.isFile()) {
          if (NOMES.test(path.basename(caminho)) || (/\.md$/i.test(caminho) && AGENTE.test(caminho) && PASTA_MEMORIA.test(caminho))) {
            adicionar(caminho, info, 'arquivo_unico', info.size <= 200 * 1024 ? 'conferido' : 'nao_conferido');
          } else if (AGENTE.test(caminho) && /\.jsonl?$/i.test(caminho) && /[\\/](sessions|projects|chats)[\\/]/i.test(caminho)) {
            adicionar(caminho, info, 'registro_agente', /\.(codex|claude|gemini|openclaw)/i.test(caminho) && info.size <= 16 * 1024 * 1024 ? 'conferido' : 'nao_conferido');
          } else if (AGENTE.test(caminho) && /\.(db|vscdb|sqlite)$/i.test(caminho)) {
            adicionar(caminho, info, 'banco_agente', 'nao_conferido');
          }
        }
        if (nestaRodada % gravarACada === 0) { estado.visitados = [...vistos]; salvar(); await new Promise(resolve => setImmediate(resolve)); }
      }
      estado.visitados = [...vistos];
      if (cancelar) { estado.status = 'interrompida'; estado.motivo = 'Busca interrompida por você; os originais não foram alterados.'; }
      else if (!estado.pendentes.length) {
        estado.status = 'concluida'; estado.completa = estado.inacessiveis === 0;
        estado.motivo = estado.inacessiveis ? 'Busca encerrada com locais sem acesso; veja a contagem. Não foi possível examinar tudo.' : 'Busca encerrada nos locais selecionados, respeitando exclusões de credenciais, sistema, caches e links.';
      }
    } catch (erro) { estado.status = 'erro'; estado.completa = false; estado.motivo = `A busca parou: ${erro.code || 'erro de leitura'}. Os originais não foram alterados.`; }
    finally { salvar(); rodando = null; }
  }
  return {
    raizes: () => raizes,
    estado: retrato,
    iniciar({ ids, retomar = false } = {}) {
      if (rodando) throw Object.assign(new Error('Já existe uma busca em andamento.'), { status: 409 });
      if (!retomar) {
        const escolhidas = raizes.filter(raiz => Array.isArray(ids) && ids.includes(raiz.id));
        if (!escolhidas.length || escolhidas.length !== new Set(ids).size) throw Object.assign(new Error('Escolha locais oferecidos pelo aplicativo.'), { status: 400 });
        estado = { status: 'andando', completa: false, inicio: new Date().toISOString(), raizes: escolhidas, entradas: 0, diretorios: 0,
          inacessiveis: 0, ignorados: 0, fontes: {}, pendentes: escolhidas.map(raiz => normalizar(raiz.caminho)), visitados: [] };
      } else {
        if (!estado?.pendentes?.length) throw Object.assign(new Error('Não há busca pendente para retomar.'), { status: 409 });
        estado.status = 'andando'; estado.motivo = null;
      }
      cancelar = false; salvar(); rodando = executar();
      return retrato();
    },
    parar() { cancelar = true; return retrato(); },
    esperar: async () => { if (rodando) await rodando; return retrato(); },
    fonte(id) {
      const fonte = estado?.fontes?.[id];
      if (!fonte || !permitido(fonte.caminho)) return null;
      try {
        const info = fs.lstatSync(fonte.caminho);
        if (!info.isFile() || info.isSymbolicLink() || info.dev !== fonte.dev || info.ino !== fonte.ino || fs.realpathSync(fonte.caminho) !== semLinkDoSistema(fonte.caminho)) return null;
        return fonte;
      } catch { return null; }
    },
  };
}
