import { useRef, useState } from 'react';
import { manda, erroLegivel } from './api';

export default function EscolherPacote<T>({ formato, recebeu, ocupado }: { formato: 'mod' | 'plugin'; recebeu: (p: T) => void; ocupado: boolean }) {
    const input = useRef<HTMLInputElement>(null), [enviando, setEnviando] = useState(false), [erro, setErro] = useState('');
    const enviar = async (f?: File) => {
        if (!f || enviando || ocupado) return;
        setErro('');
        if (!/\.zip$/i.test(f.name) || f.size > 2 * 1024 * 1024) { setErro('Escolha um arquivo .zip de até 2 MiB.'); return; }
        setEnviando(true);
        try {
            let upload: string | undefined;
            const bytes = new Uint8Array(await f.arrayBuffer());
            for (let inicio = 0, indice = 0; inicio < bytes.length; inicio += 160000, indice++) {
                let s = ''; for (const b of bytes.subarray(inicio, inicio + 160000)) s += String.fromCharCode(b);
                const final = inicio + 160000 >= bytes.length;
                const r = await manda<T & { upload?: string }>('mods/conteudos/enviar', { formato, upload, indice, parte: btoa(s), final });
                if (final) recebeu(r); else upload = r.upload;
            }
            if (!bytes.length) setErro('O arquivo está vazio.');
        } catch (e) { setErro(erroLegivel(e)); } finally { setEnviando(false); if (input.current) input.current.value = ''; }
    };
    return <div data-escolher-pacote={formato} className="rounded-k-sm border border-koema-line/15 p-4 space-y-2" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void enviar(e.dataTransfer.files[0]); }} aria-busy={enviando}>
        <input ref={input} type="file" accept=".zip,application/zip" aria-label={`Arquivo .zip de ${formato}`} className="sr-only" disabled={ocupado || enviando} onChange={(e) => void enviar(e.target.files?.[0])} />
        <button type="button" className="k-btn" disabled={ocupado || enviando} onClick={() => input.current?.click()}>{enviando ? 'Enviando e conferindo…' : 'Escolher arquivo .zip'}</button>
        <p className="k-meta">Ou solte o .zip aqui. Até 2 MiB. O app confere antes de pedir sua confirmação.</p>
        {erro && <p role="alert" className="text-koema-danger">{erro}</p>}
    </div>;
}
