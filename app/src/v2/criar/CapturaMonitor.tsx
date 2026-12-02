import { useState } from 'react';

type Item = { id: number; chave: string; titulo: string; largura: number; altura: number };
type API = {
    listar: () => Promise<{ pronto: boolean; itens: Item[] }>;
    salvar: (id: number, chave: string) => Promise<{ estado: string }>;
};
const MSG: Record<string, string> = {
    salvo: 'PNG salvo.', cancelado: 'Captura cancelada. Nenhum arquivo foi criado.',
    mudou: 'O monitor ou a janela do app mudou. Atualize a lista e tente de novo.',
    existe: 'Esse arquivo já existe. Escolha outro nome.',
    indisponivel: 'Captura disponível no app Linux em sessão X11, com monitor em escala 100%.',
    sem_gesto: 'Clique em Salvar PNG para escolher o arquivo.',
    ocupado: 'Já há uma captura em andamento.', falhou: 'Não foi possível salvar o PNG. Confira o monitor e o nome do arquivo.',
};

export default function CapturaMonitor() {
    const api = (globalThis as unknown as { koemaCapturaMonitor?: API }).koemaCapturaMonitor; // globalThis: no navegador é a window; fora dele (render no servidor) não quebra
    const [aberto, abrir] = useState(false);
    const [lista, listar] = useState<Item[]>([]);
    const [escolha, escolher] = useState('');
    const [ocupado, ocupar] = useState(false);
    const [aviso, avisar] = useState('');
    if (!api) return null;

    async function mostra() {
        if (!api || ocupado) return;
        abrir(true); ocupar(true); escolher(''); avisar('');
        try {
            const r = await api.listar();
            listar(r.itens);
            if (!r.pronto || !r.itens.length) avisar(MSG.indisponivel);
        } catch { listar([]); avisar(MSG.falhou); }
        finally { ocupar(false); }
    }
    async function salva() {
        const m = lista.find(m => m.chave === escolha);
        if (!api || ocupado || !m) return;
        ocupar(true); avisar('');
        try {
            const r = await api.salvar(m.id, m.chave);
            avisar(Object.hasOwn(MSG, r.estado) ? MSG[r.estado] : MSG.falhou);
        } catch { avisar(MSG.falhou); }
        finally { ocupar(false); }
    }
    return <section className="criar-modos" aria-label="Captura do monitor">
        <button type="button" className="k-btn" aria-expanded={aberto} disabled={ocupado} onClick={() => void mostra()}>
            {aberto ? 'Atualizar monitores' : 'Capturar monitor (PNG)'}
        </button>
        {aberto && lista.length > 0 && <>
            <label>Monitor{' '}<select value={escolha} disabled={ocupado} onChange={e => escolher(e.target.value)}>
                <option value="">Selecione um monitor</option>
                {lista.map(m => <option key={m.chave} value={m.chave}>{m.titulo} · {m.largura} × {m.altura}</option>)}
            </select></label>
            <button type="button" className="k-btn" disabled={ocupado || !escolha} onClick={() => void salva()}>
                Salvar PNG
            </button>
        </>}
        {aviso && <p role="status">{aviso}</p>}
    </section>;
}
