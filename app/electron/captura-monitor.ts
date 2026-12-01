import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { crc32 } from 'node:zlib';
import path from 'node:path';

const FF = '/usr/bin/ffmpeg';
const TETO = 32 * 1024 * 1024;
type Geometria = { x: number; y: number; width: number; height: number };
export type Monitor = { id: number; label: string; scaleFactor: number; bounds: Geometria };
type Chave = Pick<Monitor, 'id' | 'scaleFactor' | 'bounds'>;
type Resposta = { estado: 'salvo' | 'cancelado' | 'indisponivel' | 'mudou' | 'falhou' | 'existe' };
const chave = (m: Chave) => [m.id, m.scaleFactor, m.bounds.x, m.bounds.y, m.bounds.width, m.bounds.height].join(':');
const geometria = (m: Monitor) => m.scaleFactor === 1 &&
    [m.id, m.bounds.x, m.bounds.y, m.bounds.width, m.bounds.height].every(Number.isSafeInteger) &&
    m.bounds.x >= 0 && m.bounds.y >= 0 && m.bounds.x <= 16384 && m.bounds.y <= 16384 &&
    m.bounds.width > 0 && m.bounds.height > 0 && m.bounds.width <= 3840 && m.bounds.height <= 2160;

export function displayLocal() {
    if (process.platform !== 'linux' || process.env.XDG_SESSION_TYPE !== 'x11') return null;
    const m = /^:(\d{1,3})(?:\.0)?$/.exec(process.env.DISPLAY || '');
    if (!m) return null;
    try {
        fs.accessSync(FF, fs.constants.X_OK);
        if (!fs.statSync('/tmp/.X11-unix/X' + Number(m[1])).isSocket()) return null;
        return ':' + Number(m[1]) + '.0';
    } catch { return null; }
}
export function opcoesMonitores(lista: Monitor[]) {
    return lista.filter(geometria).map((m, i) => ({
        id: m.id, chave: chave(m), titulo: m.label || 'Monitor ' + (i + 1),
        largura: m.bounds.width, altura: m.bounds.height,
    }));
}
export function consultaMonitor(x: unknown) {
    if (!x || typeof x !== 'object' || Object.keys(x).length !== 2) return null;
    const d = x as Record<string, unknown>;
    return Number.isSafeInteger(d.id) && typeof d.chave === 'string' && /^-?\d+(?::\d+){5}$/.test(d.chave) && d.chave.length <= 60
        ? { id: d.id as number, chave: d.chave } : null;
}
export function pngX11(d: string, m: Monitor): Promise<Buffer> {
    if (d !== displayLocal() || !geometria(m)) return Promise.reject(new Error('Monitor indisponível.'));
    const { x, y, width, height } = m.bounds;
    return new Promise((ok, recusa) => {
        execFile(FF, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '0',
            '-framerate', '2', '-video_size', width + 'x' + height, '-i', d + '+' + x + ',' + y,
            '-frames:v', '1', '-an', '-c:v', 'png', '-threads', '1', '-f', 'image2pipe', 'pipe:1'],
        { encoding: 'buffer', timeout: 7000, maxBuffer: TETO, windowsHide: true }, (erro, bytes) => erro ? recusa(erro) : ok(bytes));
    });
}
export function pngComDimensoes(b: Buffer, w: number, h: number) {
    if (b.length < 57 || b.length > TETO || !b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return false;
    let pos = 8, cabecalho = false, dados = false;
    for (let n = 0; n < 4096 && pos + 12 <= b.length; n++) {
        const l = b.readUInt32BE(pos), tipo = b.toString('latin1', pos + 4, pos + 8), crc = pos + 8 + l;
        if (!/^[A-Za-z]{4}$/.test(tipo) || crc + 4 > b.length || crc32(b.subarray(pos + 4, crc)) !== b.readUInt32BE(crc)) return false;
        if (n === 0 && tipo !== 'IHDR') return false;
        if (tipo === 'IHDR') {
            if (n !== 0 || l !== 13 || b.readUInt32BE(pos + 8) !== w || b.readUInt32BE(pos + 12) !== h) return false;
            cabecalho = true;
        }
        if (tipo === 'IDAT' && l > 0) dados = true;
        if (tipo === 'IEND') return l === 0 && crc + 4 === b.length && cabecalho && dados;
        pos = crc + 4;
    }
    return false;
}
function abrirDestino(destino: string) {
    const pai = path.dirname(destino), canonico = fs.realpathSync(pai);
    const fd = fs.openSync(canonico, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW);
    const dir = '/proc/self/fd/' + fd;
    try {
        const st = fs.fstatSync(fd, { bigint: true });
        const vigente = () => {
            try {
                const agora = fs.statSync(pai, { bigint: true });
                return fs.realpathSync(dir) === canonico && fs.realpathSync(pai) === canonico &&
                    agora.dev === st.dev && agora.ino === st.ino;
            } catch { return false; }
        };
        if (!vigente()) throw Error('Diretório mudou.');
        return { fd, dir, nome: path.join(dir, path.basename(destino)), vigente };
    } catch (e) { fs.closeSync(fd); throw e; }
}
function gravarNovo(destino: ReturnType<typeof abrirDestino>, bytes: Buffer, vigente: () => boolean): Resposta {
    let tmp: string | undefined;
    try {
        if (!vigente() || !destino.vigente()) return { estado: 'mudou' };
        if (fs.lstatSync(destino.nome, { throwIfNoEntry: false })) return { estado: 'existe' };
        tmp = path.join(destino.dir, '.koema-cp1-' + randomUUID() + '.tmp');
        const out = fs.openSync(tmp, 'wx', 0o600);
        try { fs.writeFileSync(out, bytes); fs.fsyncSync(out); } finally { fs.closeSync(out); }
        if (!vigente() || !destino.vigente()) return { estado: 'mudou' };
        fs.linkSync(tmp, destino.nome);
        return { estado: 'salvo' };
    } catch (e) {
        return { estado: (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'existe' : 'falhou' };
    } finally {
        if (tmp) try { fs.unlinkSync(tmp); } catch { /* arquivo final nunca é truncado */ }
    }
}

export async function salvarMonitor(p: ReturnType<typeof consultaMonitor>, d: string | null, efeitos: {
    listar: () => Monitor[];
    vigente: () => boolean;
    escolher: () => Promise<string | null>;
    capturar: (d: string, m: Monitor) => Promise<Buffer>;
    decodifica: (b: Buffer, m: Monitor) => boolean;
}): Promise<Resposta> {
    if (!p || !d) return { estado: 'indisponivel' };
    const obtem = () => efeitos.listar().find(m => m.id === p.id && geometria(m) && chave(m) === p.chave);
    try {
        if (!efeitos.vigente() || !obtem()) return { estado: 'mudou' };
        const destino = await efeitos.escolher();
        if (!destino) return { estado: 'cancelado' };
        const m = obtem();
        if (!m || !efeitos.vigente()) return { estado: 'mudou' };
        if (!path.isAbsolute(destino) || !/\.png$/i.test(destino)) return { estado: 'falhou' };
        const pasta = abrirDestino(destino);
        try {
            if (fs.lstatSync(pasta.nome, { throwIfNoEntry: false })) return { estado: 'existe' };
            if (!pasta.vigente()) return { estado: 'mudou' };
            const bytes = await efeitos.capturar(d, m);
            if (!efeitos.vigente() || !obtem() || !pasta.vigente()) return { estado: 'mudou' };
            if (!pngComDimensoes(bytes, m.bounds.width, m.bounds.height) || !efeitos.decodifica(bytes, m)) return { estado: 'falhou' };
            return gravarNovo(pasta, bytes, efeitos.vigente);
        } finally { fs.closeSync(pasta.fd); }
    } catch { return { estado: 'falhou' }; }
}
