type EventoSelecaoPasta = {
    sender: unknown;
    senderFrame?: { url: string };
};

type DialogoPasta = {
    showOpenDialog(janela: unknown, opcoes: { title: string; properties: string[] }): Promise<{
        canceled: boolean;
        filePaths: string[];
    }>;
};

type IpcPrincipal = {
    handle(canal: string, callback: (evento: EventoSelecaoPasta, pedido: unknown) => Promise<string | null>): void;
};

export function telaCriarPermiteSelecaoPasta(hash: string) {
    return hash === '#/criar' || hash.startsWith('#/criar/');
}

// porta de apps/daemon/src/projects.ts:918-947 — diálogo nativo de pasta no fluxo do OD.
export function registrarSelecaoPasta(
    ipcMain: IpcPrincipal,
    dialog: DialogoPasta,
    obterJanelaPrincipal: () => unknown,
    confiavel: (evento: EventoSelecaoPasta) => unknown,
) {
    ipcMain.handle('estudio:selecionar-pasta', async (evento, pedido) => {
        const janela = confiavel(evento);
        if (janela !== obterJanelaPrincipal() || !evento.senderFrame
            || !telaCriarPermiteSelecaoPasta(new URL(evento.senderFrame.url).hash)) {
            throw new Error('Seleção de pasta disponível na entrada do Estúdio.');
        }
        if (!pedido || typeof pedido !== 'object' || (pedido as { ativo?: unknown }).ativo !== true) {
            throw new Error('Seleção de pasta exige ação direta na tela.');
        }
        const resultado = await dialog.showOpenDialog(janela, {
            title: 'Selecionar pasta para novo projeto',
            properties: ['openDirectory'],
        });
        return resultado.canceled ? null : resultado.filePaths[0] || null;
    });
}
