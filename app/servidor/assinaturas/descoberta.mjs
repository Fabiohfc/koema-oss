// Onda servidor (item D) · descoberta dos programas de conta pelo PATH. A lista de NOMES continua fechada (a do terminal e da tabela de
// assinaturas): aqui só se procura ONDE cada um está instalado, além do lugar de sempre. Nada é executado.
import fs from 'node:fs';
import path from 'node:path';

const NOME = /^[a-z][a-z0-9-]{0,31}$/;
const executavel = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } };

// No Windows o mesmo nome vale com as extensões do PATHEXT (o Claude Code nativo instala `claude.exe`; sem isso o catálogo dava 404 com login ok).
// Sem extensão no Windows não vale: o npm deixa ali um script de shell que o Windows não executa.
const extensoes = (env, plataforma) => (plataforma === 'win32' ? String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase()) : ['']);
const lerTexto = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
// Teste real no maquina-b (27/11): o Claude Code do npm é `claude.cmd`, e o execFile recusa .cmd/.bat sem shell (spawn EINVAL), então a conta
// logada sumia do passo 4/7. O atalho do npm aponta para um .exe na própria pasta ("%dp0%\...\claude.exe"): usa-se esse .exe, nunca o shell.
function semAtalho(achado, { plataforma, instalado, ler }) {
  if (plataforma !== 'win32' || !/\.(cmd|bat)$/i.test(achado)) return achado;
  const m = /"%~?dp0%?\\([^"%]+\.exe)"/i.exec(ler(achado)), alvo = m && path.win32.join(path.win32.dirname(achado), m[1]);
  // shortcut: atalho sem .exe (ex.: codex do npm roda .js pelo node) fica como estava e o execFile ainda recusa; resolver com node + .js na 1.1.5.
  return alvo && alvo.startsWith(path.win32.dirname(achado) + '\\') && instalado(alvo) ? alvo : achado;
}
const comExtensao = (base, { env, plataforma, instalado, ler = lerTexto }) => {
  for (const c of extensoes(env, plataforma).map((e) => base + e)) { if (!instalado(c)) continue; const r = semAtalho(c, { plataforma, instalado, ler }); if (r) return r; }
  return null;
};

// Primeiro arquivo executável com esse nome nas pastas ABSOLUTAS do PATH (entrada relativa ou vazia é ignorada: dependeria da pasta atual).
export function noPath(nome, { env = process.env, plataforma = process.platform, instalado = executavel, ler = lerTexto } = {}) {
  if (typeof nome !== 'string' || !NOME.test(nome)) return null;
  const p = plataforma === 'win32' ? path.win32 : path.posix;
  for (const d of String(env.PATH ?? env.Path ?? '').split(p.delimiter)) {
    if (!d || !p.isAbsolute(d)) continue;
    const achado = comExtensao(p.join(d, nome), { env, plataforma, instalado, ler });
    if (achado) return achado;
  }
  return null;
}

// O estado de cada programa de conta para a tela de fontes, a partir do que `descobrir` achou e do catálogo do motor de assinaturas
// (que só lê "logado ou não" do subcomando de estado do próprio programa; e-mail e organização nunca são guardados).
// estado: nao_instalado | nao_suportado | logado | nao_logado | desconhecido.
export function estadoDasContas(descobertos, catalogo) {
  const ok = new Map((catalogo?.assinaturas || []).map((a) => [a.id, a])), fora = new Map((catalogo?.nao_suportadas || []).map((a) => [a.id, a]));
  return descobertos.filter((l) => l.id !== 'shell').map((l) => {
    const a = ok.get(l.id), f = fora.get(l.id), instalado = Boolean(a || f);
    return { id: l.id, nome: l.nome, instalado, onde: instalado ? l.onde ?? 'padrão' : null, caminho: instalado ? l.bin : null, suportado: instalado ? Boolean(a) : null, local: a ? !a.nuvem : false,
      estado: !instalado ? 'nao_instalado' : f ? 'nao_suportado' : a.estado === 'conectado' ? 'logado' : a.estado === 'precisa_entrar' ? 'nao_logado' : 'desconhecido',
      motivo: f?.motivo ?? a?.motivo ?? null, ...(a?.bloqueada ? { bloqueada: true, bloqueio: a.bloqueio } : {}) };
  });
}

// Cada lançador fica onde já estava se o programa existe lá; senão, vale o que o PATH achar. `onde` diz de onde veio ('padrão', 'PATH' ou null).
export function descobrir(lancadores, { env = process.env, instalado = executavel, plataforma = process.platform, ler = lerTexto } = {}) {
  return lancadores.map((l) => {
    if (l.id === 'shell') return l;
    const padrao = comExtensao(l.bin, { env, plataforma, instalado, ler });
    if (padrao) return { ...l, bin: padrao, onde: 'padrão' };
    const p = noPath(l.id, { env, plataforma, instalado, ler });
    return p ? { ...l, bin: p, onde: 'PATH' } : { ...l, onde: null };
  });
}

// r23 · programa instalado DEPOIS de abrir o app (o Claude Code que o TI instala com o app aberto) é achado sem reiniciar: refaz a procura e
// troca o conteúdo da MESMA lista que o motor de assinaturas já segura (a referência não muda).
export function atualizarLista(lista, origem, opc) { lista.splice(0, lista.length, ...descobrir(origem, opc)); return lista; }
