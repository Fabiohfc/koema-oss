import { strict as a } from 'node:assert';
import { test } from 'node:test';
import { gerarCapturaGrafo, lerCapturaGrafo, MAX_BYTES_CAPTURA_GRAFO, validarCapturaGrafo } from '../src/v2/grafoCaptura.ts';

const f = () => ({
    formato: 'koema-grafo-codigo', versao: 1, commit: 'a'.repeat(40), arquivos: 2, parcial: true,
    nos: [
        { id: '1'.repeat(32), arquivo: 'origem.ts', pontos: [{ id: '3'.repeat(32), linha: 7, tipo: 'declaracao' }] },
        { id: '2'.repeat(32), arquivo: 'src/destino.ts', pontos: [{ id: '4'.repeat(32), linha: 1, tipo: 'inicio' }] },
    ],
    arestas: [{ id: '5'.repeat(24), origem: 'origem.ts', destino: 'src/destino.ts', linha: 7, tipo: 'importa' }],
});

test('projeção mantém ordem, dados e IDs, descartando campos fora do formato em todos os níveis', async () => {
    const x = f();
    const entrada = structuredClone(x);
    entrada.indice = 'nao exportar';
    entrada.nos[0].texto = 'fonte fictícia';
    entrada.nos[1].pontos[0].bloco = '/home/ensaio';
    entrada.arestas[0].url = 'https://docs.example';
    const blob = gerarCapturaGrafo(entrada);
    a.equal(blob.type, 'application/json');
    a.deepEqual(await lerCapturaGrafo(new File([blob], 'captura.json')), x);
});

test('recusa formas futuras, campos extras, IDs repetidos, caminhos não relativos e topologia incompatível', () => {
    for (const altera of [
        x => { x.versao = 2; },
        x => { x.nos[0].extra = ''; },
        x => { x.nos[1].id = x.nos[0].id; },
        x => { x.nos[1].pontos[0].id = x.nos[0].pontos[0].id; },
        x => { x.nos[0].arquivo = '../origem.ts'; },
        x => { x.nos[0].arquivo = 'c:/origem.ts'; },
        x => { x.arestas[0].destino = 'ausente.ts'; },
        x => { x.arestas[0].linha = 8; },
        x => { x.arestas.push(x.arestas[0]); },
        x => { x.nos[0].pontos[0].tipo = 'inicio'; },
    ]) {
        const x = f();
        altera(x);
        a.throws(() => validarCapturaGrafo(x), /não reconhecido/);
    }
});

test('limite acontece antes da leitura, fragmentos e UTF-8 malformado não entram', async () => {
    let lido = false;
    await a.rejects(lerCapturaGrafo({ size: MAX_BYTES_CAPTURA_GRAFO + 1, arrayBuffer() { lido = true; } }), /1 MiB/);
    a.equal(lido, false);
    await a.rejects(lerCapturaGrafo(new File(['{"formato":'], 'truncada.json')), /não reconhecido/);
    await a.rejects(lerCapturaGrafo(new File([Uint8Array.of(0xff)], 'invalid.json')), /não reconhecido/);
});

test('captura parcial sem relações preserva marcador e SHA-256', async () => {
    const v = { ...f(), commit: 'd'.repeat(64), arestas: [], nos: [], arquivos: 0 };
    a.deepEqual(await lerCapturaGrafo(new File([gerarCapturaGrafo(v)], 'captura.json')), v);
});
