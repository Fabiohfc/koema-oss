// Onda 19e · ponto de entrada da ponte quando quem a sobe é o próprio app (Electron › utilityProcess). Espera a chave de confirmação pelo
// canal privado do pai, guarda em `do_app.mjs` e só então carrega a ponte. `argv[1]` passa a ser o caminho da ponte porque é assim que ela
// decide escutar (a mesma condição de quando é rodada direto pelo Node).
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { entregarSafeStorage } from '../cofre/safe-storage.mjs';
import { entregarChave } from './do_app.mjs';
import { cicloAgendaDoApp } from './ciclo-agenda.mjs';

const porta = process.parentPort;
const chave = await new Promise((ok) => {
  if (!porta) return ok(null);
  const t = setTimeout(() => ok(null), 5000); // sem chave em 5 s: a ponte sobe assim mesmo e a confirmação forte fica recusada (falha segura)
  porta.once('message', (m) => { clearTimeout(t); ok(m?.data?.chave ?? null); });
});
if (porta) entregarChave(chave); // rodado direto pelo Node (sem pai do app), nada é entregue e a guarda de partida vale como para qualquer cópia
// As operações de ciclo não são rotas HTTP. A confirmação de entrega sai
// pelo mesmo canal nativo, ordenado entre estes dois processos.
if (porta && typeof chave === 'string' && /^[0-9a-f]{64}$/.test(chave)) {
    let ordemCofre = 0;
    const cofrePendente = new Map();
    entregarSafeStorage((acao, valor) => new Promise((resolve) => {
        const id = ++ordemCofre;
        const responde = (resultado) => { clearTimeout(timer); cofrePendente.delete(id); resolve(resultado); };
        const timer = setTimeout(() => responde(null), 4000);
        cofrePendente.set(id, responde);
        try { porta.postMessage({ chaveFonte: { id, acao, valor } }); } catch { responde(null); }
    }));
    porta.on('message', (m) => {
        const d = m?.data?.chaveFonte;
        if (d) cofrePendente.get(d.id)?.(d.valor);
    });
    porta.on('close', () => {
        entregarSafeStorage(undefined);
        for (const responde of cofrePendente.values()) responde(null);
    });
    let ultima = 0;
    porta.on('message', m => {
        const d = m?.data?.agendaCiclo;
        if (!d || !Number.isSafeInteger(d.ordem) || d.ordem <= ultima) return;
        if (!['registrar', 'revogar'].includes(d.acao)) return;
        ultima = d.ordem;
        const ok = d.acao === 'registrar' ? cicloAgendaDoApp.registrar(d.id) : (cicloAgendaDoApp.revogar(d.id), true);
        porta.postMessage({ agendaCiclo: { ordem: d.ordem, ok } });
    });
    porta.on('close', () => cicloAgendaDoApp.encerrar());
} else cicloAgendaDoApp.encerrar();
const ponte = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'koema-ui.mjs');
process.argv[1] = ponte;
await import(pathToFileURL(ponte).href);
porta?.postMessage({ noAr: true });
