// Onda 19b · abrir rápido (Ctrl+P) na tela Arquivos: digite um pedaço do nome, setas escolhem, Enter abre. Usa a busca por nome que o
// servidor já tem (mesma jaula e mesma recusa de segredo); procura na raiz inteira, não só na pasta aberta.
import { useEffect, useRef, useState } from 'react';
import { Search, FileText } from 'lucide-react';
import { pega, erroLegivel } from '../api';
import { useEsc } from '../kit';

interface Achado { caminho: string; tipo: string }
export default function AbrirRapido({ raiz, abre, fecha }: { raiz: string; abre: (caminho: string) => void; fecha: () => void }) {
    const [q, setQ] = useState(''), [itens, setItens] = useState<Achado[]>([]), [i, setI] = useState(0), [estado, setEstado] = useState<'digite' | 'buscando' | 'pronto' | string>('digite');
    const campo = useRef<HTMLInputElement>(null);
    useEsc(true, fecha);
    useEffect(() => { campo.current?.focus(); }, []);
    useEffect(() => {
        const t = q.trim();
        if (t.length < 2) { setItens([]); setEstado('digite'); return; }
        setEstado('buscando');
        let vale = true;
        const espera = window.setTimeout(() => pega<{ resultados: Achado[] }>(`arquivos/busca?raiz=${encodeURIComponent(raiz)}&caminho=&q=${encodeURIComponent(t)}&limite=40`)
            .then((d) => { if (vale) { setItens(d.resultados.filter((x) => x.tipo !== 'pasta').slice(0, 12)); setI(0); setEstado('pronto'); } }, (e) => { if (vale) setEstado(erroLegivel(e)); }), 160);
        return () => { vale = false; window.clearTimeout(espera); };
    }, [q, raiz]);
    const escolhe = (a?: Achado) => { if (a) { abre(a.caminho); fecha(); } };
    return <>
        <button aria-hidden tabIndex={-1} className="fixed inset-0 z-[90] bg-black/30 cursor-default" onClick={fecha} />
        <section role="dialog" aria-modal="true" aria-label="Abrir arquivo pelo nome" data-abrir-rapido className="k-shell fixed z-[95] top-[14vh] inset-x-3 mx-auto max-w-[560px] p-2 text-left">
            <div className="flex items-center gap-2 h-11 px-3.5 rounded-full border border-koema-line/[0.14] bg-koema-surface focus-within:border-koema-accent/60">
                <Search size={15} className="shrink-0 text-koema-faint" aria-hidden />
                <input ref={campo} value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} role="combobox" aria-expanded={itens.length > 0} aria-controls="abrir-rapido-lista" aria-activedescendant={itens[i] ? `ar-${i}` : undefined}
                    aria-label="Nome do arquivo" placeholder={`Abrir arquivo em ${raiz}`} spellCheck={false} className="min-w-0 flex-1 bg-transparent outline-none text-koema-text placeholder:text-koema-faint"
                    onKeyDown={(e) => {
                        if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(itens.length - 1, x + 1)); }
                        else if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
                        else if (e.key === 'Enter') { e.preventDefault(); escolhe(itens[i]); }
                    }} />
            </div>
            <ul id="abrir-rapido-lista" role="listbox" aria-label="Arquivos encontrados" className="mt-1.5 max-h-[46vh] overflow-y-auto">
                {itens.map((a, n) => <li key={a.caminho} id={`ar-${n}`} role="option" aria-selected={n === i} onMouseEnter={() => setI(n)} onClick={() => escolhe(a)}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-k-sm cursor-pointer text-k-sm ${n === i ? 'bg-koema-line/[0.08]' : ''}`}>
                    <FileText size={14} className="shrink-0 text-koema-muted" aria-hidden />
                    <span className="min-w-0 flex-1"><span className="block text-koema-text truncate">{a.caminho.split('/').at(-1)}</span><span className="block k-meta truncate">{a.caminho}</span></span>
                </li>)}
            </ul>
            <p role="status" className="k-meta px-3 py-1.5">{estado === 'digite' ? 'Digite ao menos duas letras do nome. Setas escolhem, Enter abre, Esc fecha.' : estado === 'buscando' ? 'Buscando…' : estado === 'pronto' ? (itens.length ? `${itens.length} ${itens.length === 1 ? 'arquivo' : 'arquivos'}` : 'Nenhum arquivo com esse nome.') : `A busca não respondeu: ${estado}.`}</p>
        </section>
    </>;
}
