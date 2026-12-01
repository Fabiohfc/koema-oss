import { useEffect, useState } from 'react';
import { comToken, erroLegivel } from '../api';
import { leituraComPrazo } from './leitura';

/** Mantém o último registro visível, mas informa quando a releitura falhou. */
export function useLeituraViva<T>(rota: string, cadaMs = 0) {
    const [dado, setDado] = useState<T | null>(null);
    const [erro, setErro] = useState<string | null>(null);
    const [versao, setVersao] = useState(0);
    useEffect(() => {
        let fim = false, ocupada = false;
        const cancelamento = new AbortController();
        const busca = async () => {
            if (ocupada) return;
            ocupada = true;
            try { const d = await leituraComPrazo<T>(async (signal) => {
                const r = await comToken(`/api/k/${rota}`, { signal });
                if (!r.ok) { const e = await r.json().catch(() => null); throw new Error(e?.erro || `${rota}: ${r.status}`); }
                return r.json();
            }, 15000, cancelamento.signal); if (!fim) { setDado(d); setErro(null); } }
            catch (e) { if (!fim) setErro(erroLegivel(e)); }
            finally { ocupada = false; }
        };
        void busca();
        const t = cadaMs ? window.setInterval(() => { if (!document.hidden) void busca(); }, cadaMs) : 0;
        return () => { fim = true; cancelamento.abort(); window.clearInterval(t); };
    }, [rota, cadaMs, versao]);
    return { dado, erro, denovo: () => setVersao((v) => v + 1) };
}
