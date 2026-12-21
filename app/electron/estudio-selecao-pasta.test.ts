import assert from 'node:assert/strict';
import test from 'node:test';
import { registrarSelecaoPasta } from './estudio-selecao-pasta.ts';

test('IPC aceita entrada e sub-rotas do Criar e entrega o caminho absoluto do diálogo', async () => {
    let handler: ((evento: { sender: unknown; senderFrame?: { url: string } }, pedido: unknown) => Promise<string | null>) | undefined;
    let dialogos = 0;
    const janela = {};
    registrarSelecaoPasta(
        { handle: (_canal, callback) => { handler = callback; } },
        { showOpenDialog: async () => {
            dialogos += 1;
            return { canceled: false, filePaths: ['/tmp/ensaio-o123/fontes/pasta-sintetica'] };
        } },
        () => janela,
        () => janela,
    );
    assert.ok(handler);
    const caminho = await handler(
        { sender: {}, senderFrame: { url: 'http://127.0.0.1:3062/#/criar/estudio' } },
        { ativo: true },
    );
    assert.equal(caminho, '/tmp/ensaio-o123/fontes/pasta-sintetica');
    assert.equal(dialogos, 1);
});

test('IPC rejeita rotas fora de Criar e não abre o diálogo', async () => {
    let handler: ((evento: { sender: unknown; senderFrame?: { url: string } }, pedido: unknown) => Promise<string | null>) | undefined;
    let dialogos = 0;
    const janela = {};
    registrarSelecaoPasta(
        { handle: (_canal, callback) => { handler = callback; } },
        { showOpenDialog: async () => {
            dialogos += 1;
            return { canceled: false, filePaths: ['/tmp/fora'] };
        } },
        () => janela,
        () => janela,
    );
    assert.ok(handler);
    await assert.rejects(
        () => handler!({ sender: {}, senderFrame: { url: 'http://127.0.0.1:3062/#/criar-roubado' } }, { ativo: true }),
        /entrada do Estúdio/,
    );
    assert.equal(dialogos, 0);
});
