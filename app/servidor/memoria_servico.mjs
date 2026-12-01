// D887 · fatia 4 · manutenção da memória como serviço da KOEMA (não mais gancho do Claude Code).
// (a) `fiarHub`: porte do obsidian_wire.py — dá a cada nota do hub `date:` e `tags:` no frontmatter. Só ACRESCENTA linhas, nunca reescreve corpo nem frontmatter existente.
// (b) `refrescarGrafo`: roda o gerador do grafo de skills (script Python existente, com a trava de escritor/assinatura dele), achando-o primeiro na casa da Koema.
// Nada roda sozinho: a prévia é leitura; escrever (fiar de verdade, refrescar) exige o `exige` injetado (confirmação pelo texto exato).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { planejarRefresh, aplicarRefresh } from './memoria/grafo_skills.mjs';

const DATA = /(\d{4}-\d{2}-\d{2})/, FM_DATA = /^date:\s*\S/m, FM_TAGS = /^tags:/m, MOD = /modified:\s*(\d{4}-\d{2}-\d{2})/, TIPO = /^\s*type:\s*(.+?)\s*$/m;
const PREFIXO_TAG = [['HANDOFF', 'timeline'], ['handoff', 'timeline'], ['episode_', 'episode'], ['session_', 'timeline'], ['codex_thread', 'codex'], ['_COORD', 'coord'], ['BUS', 'coord'],
  ['README', 'index'], ['CLAUDE', 'index'], ['TOOLBOX', 'index'], ['TROUBLESHOOTING', 'index'], ['MEMORY', 'index'], ['active_context', 'index'], ['architecture', 'reference'], ['hardware', 'hardware']];
const TETO_NOTA = 2 * 1024 * 1024; // nota maior que isso não é lida nem mexida (um .md de memória não chega perto)
const sanea = (t) => t.trim().replace(/^['"]+|['"]+$/g, '').toLowerCase().replace(/[^a-z0-9_-]/g, '') || null;
const dia = (ms) => { const d = new Date(ms), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };

// Frontmatter só existe se a 1ª linha for exatamente '---'; ele vai até a PRÓXIMA linha que seja só '---' (um '---' dentro de um valor não conta). Sem a linha de fecho, é o resto do texto (como no original).
const ABRE = /^---[ \t]*\r?\n/, FECHA = /^---[ \t]*$/m;
function frontmatter(texto) { const m = ABRE.exec(texto); if (!m) return null; const resto = texto.slice(m[0].length), f = FECHA.exec(resto); return f ? resto.slice(0, f.index) : resto; }

// Decide o que uma nota ganharia. `null` = já fiada (tem `date:` no topo).
export function planejarNota(nome, texto, mtimeMs) {
  const fmOuNulo = frontmatter(texto), temFm = fmOuNulo !== null, fm = fmOuNulo ?? '';
  if (FM_DATA.test(fm)) return null;
  const data = DATA.exec(nome)?.[1] ?? MOD.exec(texto)?.[1] ?? dia(mtimeMs);
  let tag = null; const t = TIPO.exec(fm); if (t) tag = sanea(t[1]);
  tag ??= PREFIXO_TAG.find(([p]) => nome.startsWith(p))?.[1] ?? 'note';
  const linhas = [`date: ${data}`]; if (!FM_TAGS.test(fm)) linhas.push(`tags: [${tag}]`);
  const bloco = linhas.join('\n');
  const prefixo = temFm ? `---\n${bloco}` : `---\n${bloco}\n---\n\n`, corte = temFm ? 3 : 0; // a nota nova = prefixo + os bytes originais a partir de `corte` (nada do original é reconvertido)
  return { nome, data, tag, prefixo, corte, novo: prefixo + texto.slice(corte) };
}

function mesmoConteudo(arq, esperado) {
  let fd; try { fd = fs.openSync(arq, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch { return false; }
  try { const st = fs.fstatSync(fd); if (!st.isFile() || st.size !== esperado.length) return false; const b = Buffer.alloc(esperado.length); let n = 0, k; while (n < b.length && (k = fs.readSync(fd, b, n, b.length - n, n)) > 0) n += k; return n === esperado.length && b.equals(esperado); } catch { return false; } finally { fs.closeSync(fd); }
}

// Percorre só o topo do hub (notas .md regulares; link simbólico, pasta e nota gigante ficam de fora, e são contados).
// `aplicar:false` (padrão) só LÊ. Com `aplicar:true` grava cada nota por temporário privado + rename, e só se ela não mudou desde a leitura.
export function fiarHub({ hub, aplicar = false, _antesDeLer = null, _antesDeGravar = null, _antesDeRenomear = null } = {}) { // _antes*: só para o teste simular a corrida em cada ponto (nota trocada antes de ler, de gravar e de renomear)
  const r = { hub, aplicado: aplicar, notas: [], total: 0, ignoradas: { simbolico: 0, grande: 0, ilegivel: 0, mudou: 0 }, existe: true };
  let nomes; try { nomes = fs.readdirSync(hub).filter((f) => f.endsWith('.md')).sort(); } catch { r.existe = false; return r; }
  for (const nome of nomes) {
    const arq = path.join(hub, nome); let st; try { st = fs.lstatSync(arq); } catch { r.ignoradas.ilegivel++; continue; }
    if (st.isSymbolicLink()) { r.ignoradas.simbolico++; continue; }
    if (!st.isFile()) continue;
    _antesDeLer?.(arq);
    // Abre SEM seguir link (O_NOFOLLOW) e decide pelo que o descritor mostra: troca por link depois da checagem não faz ler fora do hub, e o teto vale para o que foi lido.
    let fd; try { fd = fs.openSync(arq, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch (e) { r.ignoradas[e.code === 'ELOOP' ? 'simbolico' : 'ilegivel']++; continue; }
    let texto, bytes;
    try {
      st = fs.fstatSync(fd); if (!st.isFile()) { r.ignoradas.ilegivel++; continue; }
      if (st.size > TETO_NOTA) { r.ignoradas.grande++; continue; }
      const buf = Buffer.alloc(Math.min(st.size, TETO_NOTA) + 1); let n = 0, k; while (n < buf.length && (k = fs.readSync(fd, buf, n, buf.length - n, n)) > 0) n += k;
      if (n > TETO_NOTA) { r.ignoradas.grande++; continue; }
      bytes = buf.subarray(0, n); texto = bytes.toString('utf8');
    } catch { r.ignoradas.ilegivel++; continue; } finally { fs.closeSync(fd); }
    const p = planejarNota(nome, texto, st.mtimeMs); if (!p) continue;
    if (aplicar) {
      const tmp = path.join(hub, `.koema-fiar-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
      try {
        _antesDeGravar?.(arq);
        fs.writeFileSync(tmp, Buffer.concat([Buffer.from(p.prefixo), bytes.subarray(p.corte)]), { mode: 0o600, flag: 'wx' }); fs.chmodSync(tmp, st.mode & 0o777);
        _antesDeRenomear?.(arq);
        // Última conferência colada ao rename (a janela que sobra é a do próprio rename; um editor que salve nela ainda vence: limite do rename, declarado).
        // por conteúdo (não só por tamanho/mtime: um sincronizador pode restaurar o mtime): lê de novo, sem seguir link e sem bloquear, e compara byte a byte.
        if (!mesmoConteudo(arq, bytes)) { r.ignoradas.mudou++; continue; }
        fs.renameSync(tmp, arq);
      } catch { r.ignoradas.ilegivel++; continue; } finally { fs.rmSync(tmp, { force: true }); }
    }
    r.notas.push({ nome: p.nome, data: p.data, tag: p.tag });
  }
  r.total = r.notas.length; return r;
}

// Onde está o gerador do grafo: ambiente (caminho absoluto) → casa da Koema → lugar antigo do Claude Code (compatibilidade).
export function acharGrafo({ casa = os.homedir(), env = process.env, existe = fs.existsSync } = {}) {
  const forcado = env.KOEMA_GRAFO_SCRIPT;
  if (typeof forcado === 'string' && path.isAbsolute(forcado)) return existe(forcado) ? { script: path.normalize(forcado), origem: 'ambiente' } : null;
  const novo = path.join(casa, '.koema', 'bin', 'skills_graph_refresh.py'), antigo = path.join(casa, '.claude', 'koema-index', 'skills_graph_refresh.py');
  if (existe(novo)) return { script: novo, origem: 'koema' };
  if (existe(antigo)) return { script: antigo, origem: 'legado' };
  return null;
}

// `roda(cmd, args, {timeout})` → {ok, saida, erro} (lista de argumentos, nunca shell). `limpa` tira segredo do texto devolvido.
export async function refrescarGrafo({ casa, env = process.env, existe, roda, limpa = (s) => s, achado } = {}) { // `achado`: o gerador que o chamador JÁ confirmou (não se busca de novo)
  const a = achado !== undefined ? achado : acharGrafo({ casa, env, existe });
  if (!a) return { ok: false, feito: false, motivo: 'sem_script', frase: 'Não achei o gerador do grafo de skills (nem em ~/.koema/bin, nem no lugar antigo): nada foi feito.' };
  const py = typeof env.KOEMA_PYTHON === 'string' && path.isAbsolute(env.KOEMA_PYTHON) ? env.KOEMA_PYTHON : 'python3';
  const o = await roda(py, [a.script], { timeout: 120000 });
  const corta = (s) => limpa(String(s ?? '')).slice(0, 2000).trim();
  return { ok: !!o.ok, feito: !!o.ok, script: a.script, origem: a.origem, saida: corta(o.saida), ...(o.ok ? {} : { erro: corta(o.erro) || 'o gerador falhou' }) };
}

// Fábrica para o servidor: `exige(corpo, resumo)` é a confirmação pelo texto exato (428 → clique → mesma chamada com `confirmacao`).
export function criarServicoMemoria({ hub, origemHub = null, casa = os.homedir(), env = process.env, existe = fs.existsSync, roda, exige, limpa = (s) => s }) {
  const resumoFiar = (p) => `Fiar a memória: dar data e etiqueta a ${p.total} nota(s) do hub ${hub} que ainda não têm (só acrescenta linhas no topo; o corpo da nota não muda). Exemplos: ${p.notas.slice(0, 5).map((n) => `${n.nome} (${n.data}, ${n.tag})`).join('; ') || 'nenhum'}.`;
  return {
    estado() { const p = fiarHub({ hub }), g = acharGrafo({ casa, env, existe }); return { hub, origem_hub: origemHub, hub_existe: p.existe, a_fiar: p.total, exemplos: p.notas.slice(0, 20), ignoradas: p.ignoradas, grafo: g ? { origem: g.origem } : null }; },
    fiar(corpo) {
      const p = fiarHub({ hub }); if (!p.existe) return { feito: false, motivo: 'sem_hub', frase: 'O hub de memória não existe: nada a fazer.' };
      if (!p.total) return { feito: true, total: 0, frase: 'Nada a fiar: todas as notas já têm data.' };
      exige(corpo, resumoFiar(p)); const f = fiarHub({ hub, aplicar: true });
      if (!f.existe) return { feito: false, motivo: 'sem_hub', frase: 'O hub de memória sumiu depois da confirmação: nada foi feito.' };
      return { feito: true, total: f.total, previstas: p.total, ignoradas: f.ignoradas, frase: `Fiadas ${f.total} de ${p.total} nota(s) previstas no hub.` };
    },
    async grafo(corpo) {
      // D905 · motor em Node (opt-in `motor:'js'`): mesma trava de escritor (só o maquina-a) e mesma assinatura; GERA primeiro (só lê), mostra no cartão o que vai gravar (com o sha do skills_codep.json) e só então grava. O .py segue o padrão até a paridade passar na cópia do hub real.
      if (corpo?.motor === 'js') {
        const plano = planejarRefresh({ casa, hub, env, forcar: corpo.forcar === true });
        if (!plano.feito) return { feito: false, motor: 'js', motivo: plano.motivo, frase: plano.frase, ...(plano.sig ? { sig: plano.sig } : {}) };
        let velhas = 0; try { velhas = fs.readdirSync(path.join(hub, 'skills')).filter((f) => /^skill_.*\.md$/.test(f)).length; } catch { /* hub sem skills/ */ } const sha = crypto.createHash('sha256').update(plano.arquivos.get('skills_codep.json')).digest('hex').slice(0, 16);
        exige(corpo, `Refrescar o grafo de skills pelo gerador em Node (D905): regravar no hub ${hub} ${plano.arquivos.size} arquivo(s) (${plano.resumo.skills} skills; substitui as ${velhas} notas skills/skill_*.md de hoje, mais skills_codep.json (sha ${sha}), _ramo_*, _familia_*, _TRILHAS.md e _fora_da_arvore.md) e a assinatura. A trava de escritor (só o maquina-a) já passou.`);
        let r; try { r = aplicarRefresh({ plano }); } catch (e) { return { feito: false, motor: 'js', motivo: e.motivo ?? 'escrita_falhou', frase: `O grafo NÃO foi regravado (o que já tinha sido trocado foi devolvido): ${String(e?.message ?? e).slice(0, 200)}` }; }
        return { feito: true, motor: 'js', arquivos: r.arquivos, frase: r.frase, resumo: plano.resumo, ...(r.aviso ? { aviso: r.aviso } : {}) };
      }
      const a = acharGrafo({ casa, env, existe });
      if (!a) return refrescarGrafo({ casa, env, existe, roda, limpa, achado: null }); // sem gerador não há o que confirmar
      exige(corpo, `Refrescar o grafo de skills: rodar ${a.script} (a trava de escritor e a assinatura são do próprio gerador; ele pode regravar skills_codep.json no hub).`);
      return refrescarGrafo({ casa, env, existe, roda, limpa, achado: a }); // roda exatamente o que foi confirmado
    },
  };
}
