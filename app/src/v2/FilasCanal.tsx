// Filas duráveis de entrada e saída no canal (onda 18): estado visível — pendentes, falhas, reenviar.
// Dados vêm de /api/k/fila-canal/estado; escrita (reenviar) passa por /api/k/fila-canal/reenviar.
// Nada aqui envia mensagem: só mostra o que a fila em disco guarda e permite reenviar manual.
import { useCallback, useEffect, useState } from 'react';
import { pega, manda, ha, plural } from './api';
import { Vazio, Chip, Ponto, Detalhe, avisa } from './kit';

interface ItemFila { id: string; chave: string; direcao: string; canal: string; criado_em: number; tentativas: number; proximo_em: number | null; resumo: string; ultimo_erro?: string }
interface Estado { contagem: { pendente: number; enviando: number; enviado: number; falha: number; total: number }; pendentes: ItemFila[]; falhas: ItemFila[]; agora: number; escrita: boolean }

export default function FilasCanal() {
    const [e, setE] = useState<{ d?: Estado; erro?: string; lendo: boolean }>({ lendo: true });
    const le = useCallback(() => {
        setE((a) => ({ ...a, erro: undefined, lendo: true }));
        pega<Estado>('fila-canal/estado').then((d) => setE({ d, lendo: false }), (x: Error) => setE((a) => ({ d: a.d, erro: x.message, lendo: false })));
    }, []);
    useEffect(() => { le(); const t = setInterval(le, 10_000); return () => clearInterval(t); }, [le]);
    const reenvia = async (chave: string) => {
        try { await manda('fila-canal/reenviar', { chave }); avisa('Item recolocado na fila.'); le(); }
        catch (x) { avisa((x as Error).message, true); }
    };
    const d = e.d;
    if (!d && e.lendo) return <div className="k-card"><p className="px-4 py-3 text-k-sm text-koema-muted">Lendo estado da fila…</p></div>;
    if (!d && e.erro) return <div className="k-card"><Vazio erro titulo="Fila indisponível" sub={e.erro} acao={<button className="k-btn" onClick={le}>Tentar de novo</button>} /></div>;
    if (!d) return null;
    const tomPend = d.contagem.pendente + d.contagem.enviando > 0 ? 'ambar' : 'verde';
    const tomFalha = d.contagem.falha > 0 ? 'vermelho' : 'verde';
    return (
        <section aria-label="Filas duráveis de canal" className="min-w-0 space-y-4">
            <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {/* onda 18e (P3-17): o título "Filas de canal" já vem da seção das Configurações; aqui só os números */}
                <Chip tom={tomPend} ponto>{plural(d.contagem.pendente + d.contagem.enviando, 'pendente', 'pendentes')}</Chip>
                <Chip tom={tomFalha} ponto>{plural(d.contagem.falha, 'falha', 'falhas')}</Chip>
                <span className="k-meta ml-auto">{plural(d.contagem.total, 'item', 'itens')} no total · atualiza a cada 10 s</span>
            </header>
            {d.pendentes.length === 0 && d.falhas.length === 0 && <div className="k-card"><Vazio titulo="Nada na fila" sub="Sem mensagens pendentes ou com falha. Quando um canal enfileirar, aparece aqui." /></div>}
            {d.pendentes.length > 0 && <div className="space-y-2">
                <h3 className="k-meta px-1">Pendentes e enviando</h3>
                {d.pendentes.map((i) => <article key={i.id} className="k-card px-4 py-3 flex flex-wrap items-start gap-3">
                    <Ponto tom={i.tentativas > 0 ? 'ambar' : 'verde'} />
                    <div className="min-w-0 flex-1">
                        <p className="text-koema-text font-medium truncate">{i.resumo}</p>
                        <p className="k-meta">{i.direcao === 'entrada' ? 'Entrada' : 'Saída'} · {i.canal} · {ha(i.criado_em)}{i.tentativas > 0 ? ` · ${plural(i.tentativas, 'tentativa', 'tentativas')}` : ''}</p>
                    </div>
                </article>)}
            </div>}
            {d.falhas.length > 0 && <div className="space-y-2">
                <h3 className="k-meta px-1">Falhas{d.escrita ? ' · clique para reenviar' : ''}</h3>
                {d.falhas.map((i) => <article key={i.id} className="k-card px-4 py-3 flex flex-wrap items-start gap-3">
                    <Ponto tom="vermelho" />
                    <div className="min-w-0 flex-1">
                        <p className="text-koema-text font-medium truncate">{i.resumo}</p>
                        <p className="k-meta">{i.direcao === 'entrada' ? 'Entrada' : 'Saída'} · {i.canal} · {ha(i.criado_em)} · {plural(i.tentativas, 'tentativa', 'tentativas')}</p>
                        {i.ultimo_erro && <p className="text-k-xs text-koema-danger mt-1 truncate" title={i.ultimo_erro}>{i.ultimo_erro}</p>}
                    </div>
                    {d.escrita && <button className="k-btn k-btn-sm k-btn-ghost shrink-0" onClick={() => reenvia(i.chave)}>Reenviar</button>}
                </article>)}
            </div>}
            <p className="k-meta px-1">As mensagens ficam guardadas neste computador. Se o app cair, o envio recomeça sozinho, com intervalo crescente entre as tentativas, e nenhuma mensagem sai duas vezes.</p>
            <Detalhe rotulo="Ver detalhe" className="px-1"><p className="k-meta">Registro só de acréscimo em disco, com índice; reentrega com espera exponencial (backoff); idempotência pela chave de cada mensagem.</p></Detalhe>
        </section>
    );
}