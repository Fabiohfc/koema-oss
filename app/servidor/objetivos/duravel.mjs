// Ponte do /objetivo do app com o registro durável comum a todos os hosts (~/.local/bin/koema-objetivo, store em KOEMA_OBJETIVOS).
// Só observa eventos do log da conversa; nunca decide nada no harness. Cada chamada é execFile com argumentos (sem shell), prazo curto e
// falha silenciosa logada: CLI ausente, lento ou quebrado não pode travar nem derrubar a conversa. Chamadas em fila única, na ordem dos eventos.
import { execFile } from 'node:child_process';

const fecha = (e) => e.type === 'task.closed' || (e.type === 'task.updated' && e.payload?.estado === 'parou');
// Objetivo ativo considerando só os eventos até `seq` (mesma regra de objetivoAtivo do harness).
export function objetivoAte(eventos, seq) {
  let ativo = null;
  for (const e of eventos) {
    if (e.seq > seq) break;
    if (e.type === 'task.marked' && e.origin === 'tela' && e.payload?.objetivo === true) ativo = e.payload;
    else if (ativo && fecha(e)) ativo = null;
  }
  return ativo;
}

// Passo curto só com dados estruturais do turno (motivo do fim e nomes de ferramentas): nenhum texto do modelo, arquivo ou argumento.
export function resumoDoTurno(eventos, turno, motivo) {
  const n = new Map();
  for (const e of eventos) if (e.turn === turno && e.type === 'tool.start') n.set(e.payload?.name, (n.get(e.payload?.name) || 0) + 1);
  const ferr = [...n].map(([k, v]) => `${String(k).replace(/[^\w.-]/g, '').slice(0, 40)}×${v}`).join(', ');
  return `turno ${turno} do app: ${String(motivo || 'fim').replace(/[^\w-]/g, '')}${ferr ? `; ferramentas: ${ferr}` : '; sem ferramentas'}`.slice(0, 200);
}

export function criarPonteObjetivo({ cli, dono, env = process.env, eventos, prazoMs = 5000, log = (m) => console.error(m) }) {
  let fila = Promise.resolve();
  const vez = (f) => (fila = fila.then(f).catch((e) => log(`objetivo durável: ${e?.message || e}`)));
  const roda = (args) => new Promise((ok) => {
    try {
      execFile(cli, args, { env, timeout: prazoMs, windowsHide: true, maxBuffer: 64 * 1024 }, (erro, saida) => {
        const cod = !erro ? 0 : typeof erro.code === 'number' ? erro.code : -1;
        if (cod) log(`koema-objetivo ${args[0]} (${cod}): ${erro.code === 'ENOENT' ? 'CLI ausente' : erro.killed ? 'prazo esgotado' : String(saida || '').trim().slice(0, 160)}`);
        ok(cod);
      });
    } catch (e) { log(`koema-objetivo ${args[0]}: ${e.message}`); ok(-1); }
  });
  // CLI instalado sem --host recusa o argumento: tenta de novo sem ele (o campo é opcional).
  const abre = async (oid, o) => { const base = ['abrir', oid, String(o.proximo), '--criterio', String(o.criterio || o.proximo)]; if (await roda([...base, '--host', 'app'])) await roda(base); };
  // --parado-apos 0: o objetivo app-<sessão> só é tocado por esta conversa, então a instância nova assume do dono que caiu com o app.
  const pega = (oid) => roda(['pegar', oid, dono, '--parado-apos', '0']);
  return {
    ouvir(sessao, e) { try { ouve(sessao, e); } catch (x) { log(`objetivo durável: ${x?.message || x}`); } }, // nunca derruba o ouvinte da conversa
    pronto: () => fila,
  };
  function ouve(sessao, e) {
    if (!e) return;
    const oid = `app-${sessao}`, ev = () => eventos(sessao);
    if (e.type === 'task.marked' && e.origin === 'tela' && e.payload?.objetivo === true) {
      const antes = objetivoAte(ev(), e.seq - 1), o = e.payload;
      vez(async () => { if (antes) await roda(['concluir', oid, dono, 'substituído por novo /objetivo no app']); await abre(oid, o); await pega(oid); });
    } else if (e.type === 'turn.start') {
      const o = objetivoAte(ev(), e.seq);
      if (o) vez(async () => { if (await pega(oid) === 1) { await abre(oid, o); await pega(oid); } }); // 1 = não existe ou já fechado no store
    } else if (e.type === 'turn.end') {
      if (objetivoAte(ev(), e.seq)) { const passo = resumoDoTurno(ev(), e.turn, e.payload?.reason); vez(() => roda(['passo', oid, dono, passo])); }
    } else if (e.type === 'objetivo.pausado' && e.origin === 'servidor' && objetivoAte(ev(), e.seq)) {
      // Falha que só o dono resolve: pausa no store; a próxima mensagem do dono abre turno e o turn.start acima reabre (pegar=1 → abrir).
      vez(async () => { await pega(oid); await roda(['pausar', oid, dono, `app: ${String(e.payload?.motivo || 'falha').replace(/[^\w-]/g, '')}; espera o dono`]); }); // instância nova do app assume antes (dono muda a cada partida)
    } else if (fecha(e) && objetivoAte(ev(), e.seq - 1)) {
      if (e.type === 'task.updated') vez(async () => { if (await roda(['pausar', oid, dono, 'teto de retomadas do app'])) await roda(['concluir', oid, dono, 'pausado: teto de retomadas do app']); });
      else vez(() => roda(['concluir', oid, dono, e.origin === 'tela' ? 'encerrado pelo dono no app' : 'cumprido segundo o juiz do app']));
    }
  }
}
