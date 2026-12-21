// Onda 1 · mapa de rotas /api/k/*. Tudo GET (leitura), exceto POST /api/k/anexo, que a ponte só entrega depois das travas
// de escrita dela (Host, Origin local, content-type JSON, token) e que aqui ainda recusa em modo só leitura.
// Rotas marcadas com token:true devolvem conteúdo do disco (arquivo, log, conversa): exigem o cabeçalho x-koema-token também no GET.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Recusa, limpa as limpaPadrao } from './comum.mjs';
import * as servicos from './servicos.mjs';
import * as logs from './logs.mjs';
import * as arquivos from './arquivos.mjs';
import * as sessoes from './sessoes.mjs';
import * as anexos from './anexos.mjs';
import * as memoria from './memoria.mjs';
import * as repos from './repos.mjs';
import * as config from './mcp.mjs';
import * as skills from './skills.mjs';
import * as motor from './motor.mjs';
import { perfil } from './perfil.mjs';
import { caminhosKoema } from '../caminhos_koema.mjs';

// Roteador mínimo: a ponte pergunta `tem()` e chama `atende()`; recusa vira {status, dado:{erro}}, erro inesperado sobe (a ponte responde 500).
export function criarRoteador() {
  const rotas = new Map();
  const poe = (metodo) => (caminho, fn, { token = false } = {}) => { rotas.set(`${metodo} ${caminho}`, { fn, token }); };
  return { rotas, get: poe('GET'), post: poe('POST'), tem: (metodo, caminho) => rotas.has(`${metodo} ${caminho}`),
    async atende(metodo, caminho, { q = new URLSearchParams(), corpo = null, tokenOk = false } = {}) {
      const r = rotas.get(`${metodo} ${caminho}`);
      if (!r) return { status: 404, dado: { erro: 'não encontrado' } };
      if (r.token && !tokenOk) return { status: 403, dado: { erro: 'token ausente ou inválido' } };
      try { return { status: 200, dado: await r.fn({ q, corpo }) }; } catch (e) {
        if (e instanceof Recusa) return { status: e.status, dado: { erro: e.message } };
        throw e;
      }
    } };
}

export function padroes(casa = os.homedir()) {
  const cam = caminhosKoema({ casa }), hub = cam.hub, dados = path.join(casa, '.koema/canvas-v2');
  return {
    casa, hub, llm: 'http://127.0.0.1:8091', soLeitura: false, limpa: limpaPadrao, exec: undefined,
    raizes: { work: path.join(casa, 'work'), documentos: path.join(casa, 'Documents') }, // raiz explícita: nada fora daqui é navegável
    sessoes: { pasta: path.join(dados, 'sessoes'), legado: path.join(casa, 'koema/data/api_sessions.json') },
    anexos: path.join(dados, 'anexos'), rastros: path.join(casa, 'koema/data/session_traces.json'), projetos: path.join(casa, '.claude/projects'),
    indice: cam.indice, codep: path.join(hub, 'skills_codep.json'),
    repos: [{ nome: 'koema', caminho: path.join(casa, 'koema') }, { nome: 'koema-memory', caminho: hub }, { nome: 'KOEMA (arsenal)', caminho: path.join(casa, 'Documents/Antigravity/KOEMA') }],
    upstream: path.join(casa, 'koema/docs/parity/UPSTREAM.md'), eventos: path.join(casa, '.koema/logs/eventos.jsonl'), logBackup: path.join(casa, '.koema/logs/hub_backup_push.log'),
    mcp: { koemaJson: path.join(casa, '.koema/mcp.json'), claudeJson: path.join(casa, '.claude.json'), codexToml: path.join(casa, '.codex/config.toml'), opencodeJson: path.join(casa, '.config/opencode/opencode.json') },
    manifesto: path.join(casa, '.koema/sessoes.tsv'), mods: path.join(casa, '.koema/mods'),
    pacote: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'package.json'),
    sondas: [
      { nome: 'tmux', tipo: 'bin', alvo: 'tmux', para: 'sessões de agentes' }, { nome: 'git', tipo: 'bin', alvo: 'git', para: 'repositórios' },
      { nome: 'journalctl', tipo: 'bin', alvo: 'journalctl', para: 'logs' }, { nome: 'python3', tipo: 'bin', alvo: 'python3', para: 'kernel' },
      { nome: 'pdftotext', tipo: 'bin', alvo: 'pdftotext', para: 'ler PDF anexado' }, { nome: 'tesseract', tipo: 'bin', alvo: 'tesseract', para: 'ler texto em imagem' },
      { nome: 'ffmpeg', tipo: 'bin', alvo: 'ffmpeg', para: 'áudio e vídeo' },
      { nome: 'koema-tela', tipo: 'caminho', alvo: path.join(casa, '.koema/mods/koema-tela'), para: 'visão: print da tela' },
      { nome: 'câmera-IA', tipo: 'caminho', alvo: path.join(casa, '.koema/camera-ia'), para: 'visão: câmera' },
      { nome: 'tessdata', tipo: 'caminho', alvo: path.join(casa, 'koema/data/tessdata'), para: 'visão: idiomas do OCR' },
      { nome: 'kernel', tipo: 'caminho', alvo: path.join(casa, '.koema/koema.py'), para: 'decisões e quadro' },
      { nome: 'hub de memória', tipo: 'caminho', alvo: hub, para: 'memória' },
    ],
  };
}

export function registrar(roteador, opcoes = {}) {
  const c = { ...padroes(opcoes.casa), ...opcoes }, { limpa, exec } = c, serie = motor.criarSerie();
  const s = (q, k) => q.get(k) ?? undefined;

  // serviços, agendamentos, dependências · F47 F43 F60 S01 S06 · F17 F37 S14 · F35 F52
  roteador.get('/api/k/servicos', async () => (await servicos.servicos({ exec })) ?? { unidades: null, erro: 'systemd do usuário não respondeu' });
  roteador.get('/api/k/timers', async () => (await servicos.timers({ exec })) ?? { timers: null, erro: 'systemd do usuário não respondeu' });
  roteador.get('/api/k/sondas', () => ({ sondas: servicos.sondas(c.sondas) }));
  // logs · F56
  roteador.get('/api/k/logs', async ({ q }) => logs.cauda({ servico: s(q, 'servico'), nivel: s(q, 'nivel'), busca: s(q, 'busca') ?? '', linhas: s(q, 'linhas') }, { permitidos: await servicos.permitidos({ exec }), exec, limpa }), { token: true });
  // arquivos em leitura · F32 F33
  roteador.get('/api/k/arquivos/raizes', () => ({ raizes: arquivos.raizes(c.raizes) }));
  roteador.get('/api/k/arquivos', ({ q }) => arquivos.listar(c.raizes, s(q, 'raiz'), s(q, 'caminho') ?? ''), { token: true });
  roteador.get('/api/k/arquivo', ({ q }) => arquivos.ler(c.raizes, s(q, 'raiz'), s(q, 'caminho') ?? '', { limite: s(q, 'limite'), limpa }), { token: true });
  roteador.get('/api/k/arquivo/bruto', ({ q }) => arquivos.lerBruto(c.raizes, s(q, 'raiz'), s(q, 'caminho') ?? ''), { token: true }); // onda 19b: prévia de imagem e PDF
  roteador.get('/api/k/arquivos/busca', ({ q }) => arquivos.buscar(c.raizes, s(q, 'raiz'), { q: s(q, 'q'), conteudo: s(q, 'conteudo') === '1', caminho: s(q, 'caminho') ?? '', limite: s(q, 'limite'), limpa }), { token: true });
  // Conversa: sessões, histórico antigo, fontes de cada resposta, anexos, modelos · F03 F29 F28 F04 F05
  roteador.get('/api/k/sessoes', () => sessoes.listar(c.sessoes, { limpa }), { token: true });
  roteador.get('/api/k/sessoes/busca', ({ q }) => sessoes.buscar(c.sessoes, s(q, 'q'), { limpa }), { token: true }); // D1015: conversas de antes do harness
  roteador.get('/api/k/sessao', ({ q }) => sessoes.ler(c.sessoes, s(q, 'origem') ?? 'disco', s(q, 'id'), { limpa }), { token: true });
  roteador.get('/api/k/transcricao', ({ q }) => sessoes.passos(c.projetos, s(q, 'id'), { limpa }), { token: true });
  roteador.get('/api/k/rastros', () => sessoes.rastros(c.rastros, { limpa }), { token: true });
  roteador.get('/api/k/anexos', () => anexos.listar(c.anexos), { token: true });
  roteador.post('/api/k/anexo', ({ corpo }) => {
    if (c.soLeitura) throw new Recusa(403, 'modo só leitura: escrita desligada nesta instância');
    return anexos.receber(c.anexos, corpo || {}, { exec, limpa });
  }, { token: true });
  roteador.get('/api/k/modelos', () => motor.modelos(c.llm, { fetchFn: c.fetchFn }));
  // memória · F64 F19 F62 S16 S20
  roteador.get('/api/k/memoria/recentes', ({ q }) => memoria.recentes(c.hub, { limite: s(q, 'limite'), tipo: s(q, 'tipo'), limpa }));
  roteador.get('/api/k/memoria/recall', ({ q }) => memoria.recall(c.hub, s(q, 'q') ?? '', { limite: s(q, 'limite'), skills: s(q, 'skills') !== '0', limpa }));
  roteador.get('/api/k/memoria/nota', ({ q }) => memoria.nota(c.hub, s(q, 'id'), s(q, 'origem') ?? 'raiz', { limpa }));
  roteador.get('/api/k/memoria/saude', () => memoria.saude(c.hub, { logBackup: c.logBackup, exec, limpa }));
  roteador.get('/api/k/grafo/skills', ({ q }) => memoria.grafoSkills(c.hub, { limite: s(q, 'limite') }));
  // repositórios e proveniência · F20 F21
  roteador.get('/api/k/repos', () => repos.repositorios(typeof c.listaRepos === 'function' ? c.listaRepos(c.repos) : c.repos, { exec, limpa })); // onda 18f: lista + adicionados − removidos
  roteador.get('/api/k/proveniencia', () => repos.proveniencia(c.upstream, { limpa }));
  // configuração em leitura · S13 S09 S05 S23
  roteador.get('/api/k/mcp', () => config.mcp(c.mcp));
  roteador.get('/api/k/agentes/manifesto', () => config.manifesto(c.manifesto, { limpa }));
  roteador.get('/api/k/mods', () => config.mods(c.mods));
  roteador.get('/api/k/sobre', () => config.sobre(c.pacote));
  // catálogo de skills · S16 F25
  roteador.get('/api/k/skills', ({ q }) => skills.catalogo(c.indice, { q: s(q, 'q') ?? '', tipo: s(q, 'tipo'), limite: s(q, 'limite'), desde: s(q, 'desde'), casa: c.casa, limpa }));
  roteador.get('/api/k/skills/codeps', ({ q }) => skills.codeps(c.codep, s(q, 'nome')));
  // custos e consumo, série, perfil · F53 S21 F48 S02
  roteador.get('/api/k/consumo', async ({ q }) => ({ local: await motor.consumoLocal(c.llm, { fetchFn: c.fetchFn }), nuvem: await motor.usoTranscricoes(c.projetos, { dias: s(q, 'dias') }) }));
  roteador.get('/api/k/serie', () => serie());
  roteador.get('/api/k/perfil', () => perfil(c.eventos));
  return roteador;
}
