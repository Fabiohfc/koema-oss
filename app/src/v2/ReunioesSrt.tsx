import { useEffect, useRef, useState } from 'react';
import { pega } from './api';

const TETO = 2 * 1024 * 1024;
const TEMPO = /^([0-1]\d|2[0-3]):([0-5]\d):([0-5]\d),(\d{3})$/;
function instante(s: string) {
    const m = TEMPO.exec(s);
    if (!m) return -1;
    return Number(m[1]) * 3600000 + Number(m[2]) * 60000 + Number(m[3]) * 1000 + Number(m[4]);
}
function semControles(s: string) {
    for (let i = 0; i < s.length; i++) {
        const n = s.charCodeAt(i);
        if (n < 32 || (n >= 127 && n <= 159)) return false;
    }
    return true;
}
function legendaValida(s: unknown) {
    if (typeof s !== 'string' || !s.endsWith('\n') || s.length > TETO || new TextEncoder().encode(s).length > TETO) return false;
    const blocos = s.slice(0, -1).split('\n\n');
    if (blocos.length > 4000) return false;
    let anterior: number | null = null;
    return blocos.every((bloco, i) => {
        const [n, faixa, texto, ...extras] = bloco.split('\n');
        if (n !== String(i + 1) || !faixa || !texto?.trim() || extras.length ||
            !semControles(texto) || /[<>]|&(?!amp;|lt;|gt;)/.test(texto)) return false;
        const tempos = faixa.split(' --> ');
        if (tempos.length !== 2) return false;
        const ini = instante(tempos[0]), fim = instante(tempos[1]);
        if (ini < 0 || fim <= ini || (anterior !== null && ini !== anterior)) return false;
        anterior = fim;
        return true;
    });
}

export default function ExportarSrt({ pasta }: { pasta: string }) {
    const vive = useRef(false), trava = useRef(false);
    const [ocupado, ocupar] = useState(false), [aviso, avisar] = useState('');
    useEffect(() => { vive.current = true; return () => { vive.current = false; }; }, []);
    async function baixar() {
        if (trava.current) return;
        trava.current = true; ocupar(true); avisar('');
        try {
            const d = await pega<{ nome: string; conteudo: string }>('reunioes/srt?p=' + encodeURIComponent(pasta));
            if (!vive.current) return;
            if (!d || typeof d.nome !== 'string' || !/^reuniao-[0-9]{14}-[0-9a-f]{8}\.srt$/.test(d.nome) ||
                !legendaValida(d.conteudo)) throw new Error('Legenda inválida.');
            const url = URL.createObjectURL(new Blob([d.conteudo], { type: 'application/x-subrip;charset=utf-8' }));
            try {
                const a = document.createElement('a');
                a.href = url; a.download = d.nome; a.click();
                avisar('Legenda SRT enviada para download.');
            } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
        } catch (e) {
            if (!vive.current) return;
            const causa = e instanceof Error ? e.cause : null;
            avisar(causa === 409 ? 'Esta reunião não tem tempos suficientes para exportar uma legenda.'
                : causa === 413 ? 'Esta transcrição excede o tamanho permitido para uma legenda.'
                    : 'Não foi possível exportar a legenda SRT.');
        } finally {
            trava.current = false;
            if (vive.current) ocupar(false);
        }
    }
    return <div>
        <button type="button" className="k-btn" disabled={ocupado} onClick={() => void baixar()}>
            {ocupado ? 'Preparando SRT…' : 'Exportar SRT'}
        </button>
        {aviso && <p className="reuniao-meta" role="status">{aviso}</p>}
    </div>;
}
