import { contextBridge, ipcRenderer, webUtils } from 'electron';

// Predador (rodada 10): caminho absoluto de um arquivo ou pasta SOLTO na janela (o `File.path` saiu do Electron 32). Só devolve texto.
// Onda 18f (P1-1): o segredo desta janela fica só aqui (mundo isolado do preload); a página recebe só a função `confirmar`.
// `navigator.userActivation.isActive` só é verdadeiro logo depois de um clique/tecla de verdade (evento sintético não ativa).
const segredoJanela: string = ipcRenderer.sendSync('confirmar:segredo') || '';
contextBridge.exposeInMainWorld('koemaOpenDesign', {
    abrir: (id: string, projeto?: string) => ipcRenderer.invoke('opendesign:abrir', id, projeto),
    posicionar: (area: unknown) => ipcRenderer.send('opendesign:posicionar', area),
    fechar: (id: string) => ipcRenderer.invoke('opendesign:fechar', id),
    inicio: () => ipcRenderer.invoke('opendesign:inicio'),
    tema: (tema: unknown) => ipcRenderer.invoke('opendesign:tema', tema),
});
contextBridge.exposeInMainWorld('koemaOpenBot', {
    estado: () => ipcRenderer.invoke('openbot:estado'),
    abrir: (id: string) => ipcRenderer.invoke('openbot:abrir', id),
    posicionar: (area: unknown) => ipcRenderer.send('openbot:posicionar', area),
    fechar: (id: string) => ipcRenderer.invoke('openbot:fechar', id),
    inicio: () => ipcRenderer.invoke('openbot:inicio'),
    tema: (tema: unknown) => ipcRenderer.invoke('openbot:tema', tema),
});
// porta de apps/web/src/components/NewProjectPanel.tsx:1159-1171
contextBridge.exposeInMainWorld('koemaEstudio', {
    selecionarPasta: () => ipcRenderer.invoke('estudio:selecionar-pasta', {
        ativo: Boolean((navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive),
    }),
});
contextBridge.exposeInMainWorld('koemaModulos', {
    abrir: (d: unknown) => ipcRenderer.invoke('modulos:abrir', d),
    posicionar: (d: unknown) => ipcRenderer.send('modulos:posicionar', d),
    fechar: (id: string) => ipcRenderer.invoke('modulos:fechar', id),
    permissoesMudando: (nome: string) => ipcRenderer.invoke('modulos:permissoesMudando', nome),
    estado: (fn: (d: { id: string; texto: string }) => void) => {
        const recebe = (_e: Electron.IpcRendererEvent, d: { id: string; texto: string }) => fn(d);
        ipcRenderer.on('modulos:estado', recebe);
        return () => ipcRenderer.removeListener('modulos:estado', recebe);
    },
    dialogo: (aberto: boolean) => ipcRenderer.sendSync('modulos:dialogo', aberto),
});
contextBridge.exposeInMainWorld('koemaApp', {
    agenda: (passo: 'agendar' | 'abrir' | 'liberar', corpo: unknown, token: string) => ipcRenderer.invoke('agenda:nativa', {
        passo, corpo, token, segredo: segredoJanela,
        ativo: Boolean((navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive),
    }),
    confirmar: (pedido: string, token: string) => ipcRenderer.invoke('confirmar:liberar', { pedido, token, segredo: segredoJanela, ativo: Boolean((navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive) }),
});
contextBridge.exposeInMainWorld('caminhoDoArquivo', (f: File) => webUtils.getPathForFile(f));

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld(
    'api', {
    send: (channel: string, data: any) => {
        // whitelist channels
        const validChannels = ['hide-window', 'janela'];
        if (validChannels.includes(channel)) {
            ipcRenderer.send(channel, data);
        }
    },
    receive: (channel: string, func: Function) => {
        const validChannels = ['fromMain', 'shortcut-pressed', 'janela:maximizada', 'janela:config'];
        if (validChannels.includes(channel)) {
            // Deliberately strip event as it includes `sender` 
            ipcRenderer.on(channel, (event, ...args) => func(...args));
        }
    },
    invoke: (channel: string, data?: any) => {
        const validChannels = ['get-screens', 'janela:maximizada', 'lemonade:status', 'lemonade:load', 'lemonade:unload', 'app:fecharMinimiza', 'app:autostart'];
        if (validChannels.includes(channel)) {
            return ipcRenderer.invoke(channel, data);
        }
    }
}
);

if (process.platform === 'linux') contextBridge.exposeInMainWorld('koemaCapturaMonitor', {
    listar: () => ipcRenderer.invoke('captura-monitor:listar'),
    salvar: (id: number, chave: string) => (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive
        ? ipcRenderer.invoke('captura-monitor:salvar', { id, chave })
        : Promise.resolve({ estado: 'sem_gesto' }),
});
