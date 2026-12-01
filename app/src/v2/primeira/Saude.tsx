// Onda 19e · tela Saúde: o que o app conferiu de si mesmo, em linguagem comum, com "Consertar" quando ele mesmo resolve.
// Direção (design pack): para quem quer saber "está tudo certo?"; em destaque, a frase do estado geral; cada item em uma linha.
import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { pega, manda, erroLegivel } from '../api';
import { Ponto, Secao, TituloTela, Esqueleto, Falha, avisa } from '../kit';
import type { Tom } from '../kit';
import type { Atualizacao, ItemSaude, Saude as SaudeT } from './api';

const TOM: Record<ItemSaude['estado'], Tom> = { ok: 'verde', atencao: 'ambar', falha: 'vermelho' };
const ROTULO: Record<ItemSaude['estado'], string> = { ok: 'certo', atencao: 'atenção', falha: 'precisa de conserto' };

export default function Saude() {
    const [s, setS] = useState<SaudeT | null>(null), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState('');
    const [at, setAt] = useState<Atualizacao | null>(null), [fraseAt, setFraseAt] = useState('');
    const le = useCallback(() => { setErro(''); pega<SaudeT>('o2/saude/estado').then(setS, (x) => setErro(erroLegivel(x))); pega<Atualizacao>('o2/atualizacao/estado').then(setAt, () => {}); }, []);
    useEffect(le, [le]);
    const faz = async (id: string, fn: () => Promise<{ saude?: SaudeT; feito?: string }>) => {
        setOcupado(id);
        try { const r = await fn(); if (r.saude) setS(r.saude); if (r.feito) avisa(r.feito.replace(/^Saúde: /, '')); if (id === 'reiniciar') window.setTimeout(() => window.location.reload(), 4000); }
        catch (x) { avisa(`Não deu: ${erroLegivel(x)}.`, true); } finally { setOcupado(''); }
    };
    if (erro) return <Falha titulo="Não consegui conferir a saúde do app" sub={erro} tentar={le} />;
    if (!s) return <Esqueleto oQue="a Saúde" />;
    return <div className="space-y-6" data-saude={s.estado}>
        <div className="flex flex-wrap items-center gap-3">
            <TituloTela className="flex-1 min-w-0">{s.frase}</TituloTela>
            <button className="k-btn k-btn-primary" disabled={!!ocupado} onClick={() => void faz('verificar', () => manda('o2/saude/verificar', {}))}>
                {ocupado === 'verificar' ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" />Verificando…</> : 'Verificar de novo'}</button>
        </div>
        <p className="k-meta -mt-3">Conferido {new Date(s.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}{s.completo ? ', com teste do cofre e do motor' : '. "Verificar de novo" também testa o cofre e faz uma pergunta ao motor'}.</p>
        <ul className="k-card divide-y divide-koema-line/[0.07]">
            {s.itens.map((i) => <li key={i.id} data-item={i.id} data-estado={i.estado} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-start gap-x-3 gap-y-2">
                <span className="mt-1.5"><Ponto tom={TOM[i.estado]} title={ROTULO[i.estado]} /></span>
                <div className="min-w-0 flex-1 basis-[240px]">
                    <p className="text-koema-text"><span className="font-semibold">{i.nome}</span><span className="sr-only">: {ROTULO[i.estado]}</span></p>
                    <p className="text-koema-muted break-words">{i.frase}</p>
                    {i.instrucao && <p className="mt-1 text-koema-text break-words"><span className="font-semibold">O que fazer:</span> {i.instrucao}</p>}
                </div>
                {i.conserto && <button className="k-btn" disabled={!!ocupado} onClick={() => void faz(i.conserto!.id, () => manda('o2/saude/consertar', { id: i.conserto!.id }))}>
                    {ocupado === i.conserto.id ? 'Consertando…' : i.conserto.rotulo}</button>}
            </li>)}
        </ul>
        <Secao titulo="Versão e atualização">
            <div className="k-card flex flex-wrap items-center gap-3" data-atualizacao>
                <p className="min-w-0 flex-1 text-koema-text">Koema {at?.versao ? `versão ${at.versao}` : 'sem versão informada'}<span className="block k-meta">{fraseAt || (at?.ligada ? `Canal de atualização: ${at.canal}.` : 'A procura por atualização está desligada nesta instalação.')}</span></p>
                <button className="k-btn" disabled={!!ocupado} onClick={() => { setOcupado('atualizacao'); manda<{ frase: string }>('o2/atualizacao/procurar', {}).then((r) => setFraseAt(r.frase), (x) => setFraseAt(`Não deu: ${erroLegivel(x)}.`)).finally(() => setOcupado('')); }}>Procurar atualização</button>
            </div>
        </Secao>
    </div>;
}
