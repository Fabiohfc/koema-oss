import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Network, Cpu, RefreshCw, Loader2 } from 'lucide-react';
import type { SkillMeta } from '../../hooks/useKoemaSocket';

function authHeaders(): Record<string, string> {
    const t = window.localStorage.getItem('koema_gateway_token');
    return t ? { 'x-koema-token': t } : {};
}

/**
 * Semantic Neural Map — com DADO REAL.
 *
 * A versão anterior era decoração: um anel girando com 5 bolinhas cinzas fixas e
 * o rótulo "LIVE SYNC" mentindo (não lia nada). O Fábio flagrou: "parece que não
 * tem nada lá que deveria ter".
 *
 * Fonte: `/api/memory/recent` — de onde vêm as memórias (canal/origem) e o
 * volume de cada uma. Nó = origem real, tamanho = volume, número no centro = o
 * total verdadeiro. Sem memória, diz isso em vez de girar bonito.
 * Mostra origem e contagem, nunca o conteúdo das mensagens.
 */
const R = 38;   // raio dos nós, em % do container

export const MemoryGraph = ({ registry }: { registry: SkillMeta[] }) => {
    const [nos, setNos] = useState<{ nome: string; qtd: number }[]>([]);
    const [total, setTotal] = useState(0);
    const [carregando, setCarregando] = useState(true);
    const [erro, setErro] = useState('');

    const carregar = useCallback(async () => {
        setCarregando(true);
        try {
            const r = await fetch('/api/memory/recent?limit=200', { headers: authHeaders() });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const d = await r.json();
            if (d.error) throw new Error(d.error);
            const msgs = ((d.brain ?? d).messages || []) as { role: string; content: string }[];
            setTotal(msgs.length);
            // Origem real vem no prefixo: "[WA/eu] ...", "[GATEWAY/canvas] ..."
            const conta = new Map<string, number>();
            for (const m of msgs) {
                const marca = /^\[([^\]]+)\]/.exec(m.content || '');
                const origem = marca
                    ? marca[1].split(':')[0]
                    : (m.role === 'assistant' ? 'koema' : 'direto');
                conta.set(origem, (conta.get(origem) || 0) + 1);
            }
            setNos([...conta.entries()]
                .map(([nome, qtd]) => ({ nome, qtd }))
                .sort((a, b) => b.qtd - a.qtd)
                .slice(0, 8));
            setErro('');
        } catch (e) { setNos([]); setTotal(0); setErro(String(e)); }
        finally { setCarregando(false); }
    }, []);

    useEffect(() => {
        carregar();
        // 30s: memória não muda a cada segundo, e polling curto aqui é só ruído
        const id = window.setInterval(carregar, 30000);
        return () => window.clearInterval(id);
    }, [carregar]);

    const maior = Math.max(1, ...nos.map((n) => n.qtd));

    return (
        <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.4, duration: 0.6 }}
            className="glass-panel p-6 h-96 flex flex-col relative overflow-hidden mt-6"
        >
            <div className="flex items-center justify-between mb-4 z-10">
                <h3 className="text-lg font-medium text-koema-text flex items-center gap-2">
                    <Network size={18} className="text-koema-accent" />
                    Memórias por origem
                </h3>
                <div className="flex items-center gap-2">
                    <span className="k-label">
                        {erro
                            ? 'sem dado'
                            : `${total} memórias · ${nos.length} origens · ${registry.length} skills`}
                    </span>
                    <button onClick={carregar} className="text-koema-muted hover:text-koema-text">
                        {carregando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    </button>
                </div>
            </div>

            <div className="flex-1 w-full bg-koema-bg/50 rounded-xl relative border border-koema-line/5 shadow-inner overflow-hidden">
                <div className="absolute inset-0 opacity-20 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-koema-accent via-transparent to-transparent" />

                {nos.length === 0 ? (
                    <div className="absolute inset-0 flex items-center justify-center">
                        <p className="text-sm text-koema-muted text-center px-6">
                            {erro
                                ? `não consegui ler a memória: ${erro}`
                                : carregando
                                    ? 'lendo a memória…'
                                    : 'nenhuma memória recente — nada a mapear ainda'}
                        </p>
                    </div>
                ) : (
                    <>
                        {/* arestas primeiro, para ficarem atrás dos nós */}
                        <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                            {nos.map((n, i) => {
                                const ang = (i / nos.length) * Math.PI * 2 - Math.PI / 2;
                                const peso = n.qtd / maior;
                                return (
                                    <line key={n.nome} x1="50" y1="50"
                                        x2={50 + R * Math.cos(ang)} y2={50 + R * Math.sin(ang)}
                                        stroke="rgb(var(--k-accent))"
                                        strokeOpacity={0.15 + 0.5 * peso}
                                        strokeWidth={0.3 + 0.9 * peso}
                                        vectorEffect="non-scaling-stroke" />
                                );
                            })}
                        </svg>

                        {/* centro: a Koema, com o total REAL */}
                        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-20 h-20 rounded-full bg-koema-surface/80 backdrop-blur border border-koema-accent/30 shadow-[0_0_30px_rgba(138,156,255,0.35)] flex flex-col items-center justify-center">
                            <Cpu size={18} className="text-koema-accent" />
                            <span className="text-[10px] font-mono text-koema-text mt-0.5">{total}</span>
                        </div>

                        {nos.map((n, i) => {
                            const ang = (i / nos.length) * Math.PI * 2 - Math.PI / 2;
                            const peso = n.qtd / maior;
                            const lado = 26 + 22 * peso;   // nó maior = mais memória dessa origem
                            return (
                                <div key={n.nome}
                                    title={`${n.nome}: ${n.qtd} memórias recentes`}
                                    className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border flex items-center justify-center"
                                    style={{
                                        top: `${50 + R * Math.sin(ang)}%`,
                                        left: `${50 + R * Math.cos(ang)}%`,
                                        width: lado,
                                        height: lado,
                                        background: `rgb(var(--k-accent) / ${0.10 + 0.25 * peso})`,
                                        borderColor: `rgb(var(--k-accent) / ${0.25 + 0.45 * peso})`,
                                    }}>
                                    <span className="text-[9px] font-mono text-koema-text">{n.qtd}</span>
                                </div>
                            );
                        })}

                        {/* legenda: nome da origem sem depender de hover */}
                        <div className="absolute bottom-2 left-2 right-2 flex flex-wrap gap-1.5 justify-center">
                            {nos.map((n) => (
                                <span key={n.nome} className="k-label bg-koema-surface/70 px-1.5 py-0.5 rounded">
                                    {n.nome} {n.qtd}
                                </span>
                            ))}
                        </div>
                    </>
                )}
            </div>
        </motion.div>
    );
};

export default MemoryGraph;
