// Cache de metadados do grafo. Nunca contém os blobs ou uma chave de captura.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { semLinkDoSistema } from '../onda2/comum.mjs';

const MAX_CACHE_BYTES = 3 * 1024 * 1024;
const NOME_CACHE = /^[a-f0-9]{64}\.json$/;
const ESTAGIO_CACHE = /^\.[a-f0-9]{64}\.json\.[a-f0-9]{24}\.tmp$/;
const flags = fs.constants;
const dono = st => st.uid === process.getuid();
const arquivoPrivado = st => st.isFile() && st.nlink === 1 && dono(st) && (st.mode & 0o777) === 0o600;

export function criarCacheGrafo({ diretorio, somenteLeitura, limite }) {
    function comDir(criar, usa) {
        if (!diretorio || process.platform !== 'linux') return undefined;
        const dest = semLinkDoSistema(diretorio);
        let fd;
        try {
            if (criar && fs.realpathSync(path.dirname(dest)) === path.dirname(dest)) {
                try { fs.mkdirSync(dest, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
            }
            fd = fs.openSync(dest, flags.O_RDONLY | flags.O_DIRECTORY | flags.O_NOFOLLOW);
            const dir = '/proc/self/fd/' + fd, st = fs.fstatSync(fd);
            if (dono(st) && (st.mode & 0o777) === 0o700 && fs.realpathSync(dir) === dest) return usa(dir, fd);
        } catch { /* cache é opcional; nunca quebra o rebuild */ }
        finally { if (fd !== undefined) fs.closeSync(fd); }
    }
    function carregar(chave) {
        if (!NOME_CACHE.test(chave + '.json')) return null;
        return comDir(false, (dir) => {
            const fd = fs.openSync(path.join(dir, chave + '.json'), flags.O_RDONLY | flags.O_NOFOLLOW | flags.O_NONBLOCK);
            try {
                const st = fs.fstatSync(fd);
                if (!arquivoPrivado(st) || st.size > MAX_CACHE_BYTES || st.size < 2) return null;
                const b = Buffer.alloc(st.size);
                let i = 0;
                while (i < b.length) {
                    const n = fs.readSync(fd, b, i, b.length - i, null);
                    if (!n) return null;
                    i += n;
                }
                if (fs.fstatSync(fd).size !== b.length) return null;
                const dado = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(b));
                return dado?.schema === 1 && dado.chave === chave ? dado.itens : null;
            } finally { fs.closeSync(fd); }
        }) ?? null;
    }
    function gravar(chave, itens) {
        if (somenteLeitura || !NOME_CACHE.test(chave + '.json')) return false;
        return comDir(true, (dir, fdir) => {
            const nome = chave + '.json', local = path.join(dir, nome);
            const corpo = JSON.stringify({schema:1,chave,itens});
            if (Buffer.byteLength(corpo) > MAX_CACHE_BYTES) return false;
            // flock é do mesmo open file description: permanece com o fd do pai
            // após o filho sair e o finally do comDir libera. Sem trava, só RAM.
            if (spawnSync('/usr/bin/flock', ['-n', '3'], {
                stdio: ['ignore', 'ignore', 'ignore', fdir], timeout: 500,
            }).status !== 0) return false;
            const todos = [];
            for (const outro of fs.readdirSync(dir)) {
                if (ESTAGIO_CACHE.test(outro)) {
                    const orfao = path.join(dir, outro);
                    if (arquivoPrivado(fs.lstatSync(orfao))) fs.unlinkSync(orfao);
                    continue;
                }
                if (!NOME_CACHE.test(outro)) continue;
                const arq = path.join(dir, outro), st = fs.lstatSync(arq);
                if (!arquivoPrivado(st)) { if (outro === nome) return false; continue; }
                if (outro !== nome) todos.push({ arq, outro, em: st.mtimeMs });
            }
            todos.sort((a, b) => a.em - b.em || a.outro.localeCompare(b.outro));
            const tmp = path.join(dir, '.' + nome + '.' + randomBytes(12).toString('hex') + '.tmp');
            let f;
            try {
                f = fs.openSync(tmp, 'wx', 0o600);
                fs.writeFileSync(f, corpo);
                fs.fsyncSync(f);
                for (const descartada of todos.slice(0, Math.max(0, todos.length - limite + 1))) fs.unlinkSync(descartada.arq);
                fs.renameSync(tmp, local);
                fs.fsyncSync(fdir);
                return true;
            } finally {
                if (f !== undefined) { fs.closeSync(f); try { fs.unlinkSync(tmp); } catch {} }
            }
        }) === true;
    }
    return { carregar, gravar };
}
