import fs from 'node:fs';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';
import type { Writable } from 'node:stream';

export type EstadoSaidaOpenBot = 'cooperativa' | 'sem-sucesso' | 'prazo' | 'sem-canal';
const UNPUBLISH = '{"type":"unpublish"}\n';

type Filho = Pick<ChildProcess, 'exitCode' | 'signalCode' | 'once' | 'removeListener'>;

/** Canal já possuído pelo host. Fechar a escrita não confirma que o servidor recebeu ou cooperou. */
export function pedirSaidaServidor(filho: Filho, controle: Writable | null, prazoMs = 1500): Promise<EstadoSaidaOpenBot> {
    if (!controle || controle.destroyed || controle.writableEnded) return Promise.resolve('sem-canal');
    if (filho.exitCode !== null || filho.signalCode !== null)
        return Promise.resolve(filho.exitCode === 0 ? 'cooperativa' : 'sem-sucesso');
    return new Promise(resolve => {
        let terminou = false;
        const prazo = setTimeout(() => concluir('prazo'), prazoMs);
        const saiu = (codigo: number | null) => concluir(codigo === 0 ? 'cooperativa' : 'sem-sucesso');
        const erro = () => concluir('sem-canal');
        function concluir(estado: EstadoSaidaOpenBot) {
            if (terminou) return;
            terminou = true;
            clearTimeout(prazo);
            filho.removeListener('exit', saiu);
            controle!.removeListener('error', erro);
            resolve(estado);
        }
        filho.once('exit', saiu);
        controle.once('error', erro);
        try { controle.end(UNPUBLISH); } catch { erro(); }
    });
}

/** Continua no will-quit legado depois do trabalho. Pedidos repetidos não reabrem o prazo. */
export function criarPortaoSaidaOpenBot(preparar: () => Promise<unknown> | null, sair: () => void) {
    let fase: 'aberto' | 'aguardando' | 'liberado' = 'aberto';
    return (evento: { preventDefault(): void }) => {
        if (fase === 'liberado') return;
        if (fase === 'aguardando') { evento.preventDefault(); return; }
        let trabalho: Promise<unknown> | null;
        try { trabalho = preparar(); } catch { trabalho = null; }
        if (!trabalho) { fase = 'liberado'; return; }
        fase = 'aguardando';
        evento.preventDefault();
        const retomar = () => { fase = 'liberado'; sair(); };
        void trabalho.then(retomar, retomar);
    };
}

type RastroLinux = { pid: number; inicio: string };
function inicioVivo(pid: number, raiz: string) {
    if (!Number.isSafeInteger(pid) || pid < 2 || pid === process.pid) return null;
    try {
        const s = fs.readFileSync(path.join(raiz, String(pid), 'stat'), 'utf8');
        const k = s.lastIndexOf(')');
        if (k < 0) return null;
        const partes = s.slice(k + 2).trim().split(/\s+/);
        return !['X', 'Z', 'x'].includes(partes[0]) && /^\d+$/.test(partes[19] ?? '') ? partes[19] : null;
    } catch { return null; }
}

/** Apenas os descendentes da árvore já pertencente ao host, obtidos antes do EOF. */
export function rastrearFilhosLinux(pids: number[], raiz = '/proc'): RastroLinux[] {
    return [...new Set(pids)].flatMap(pid => {
        const inicio = inicioVivo(pid, raiz);
        return inicio === null ? [] : [{ pid, inicio }];
    });
}

export async function limparFilhosLinux(rastros: RastroLinux[], { raiz = '/proc',
    esperar = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms)),
    matar = (pid: number, sinal: 'SIGTERM' | 'SIGKILL') => { process.kill(pid, sinal); } } = {}) {
    const vivos = (r: RastroLinux) => inicioVivo(r.pid, raiz) === r.inicio;
    const sinalizar = (sinal: 'SIGTERM' | 'SIGKILL') => {
        let houve = false;
        for (const r of rastros) {
            if (!vivos(r)) continue;
            try { matar(r.pid, sinal); houve = true; } catch { /* saiu entre a checagem e o sinal */ }
        }
        return houve;
    };
    if (sinalizar('SIGTERM')) { await esperar(200); sinalizar('SIGKILL'); }
}
