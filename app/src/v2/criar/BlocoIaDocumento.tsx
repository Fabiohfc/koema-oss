// N2 · bloco de IA dentro de uma página de Documentos (Notion: resumo, pontos principais ou saída livre num bloco com contexto).
// Gerar não grava: o texto vem do servidor (POST /api/k/docs/ia, só o modelo local) e entra no bloco; a página fica "com alterações" e
// o Salvar de sempre cria a revisão. A IA lê a versão SALVA da página, por isso gerar pede a página salva.
import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { comToken, pega } from '../api';

export type IaCfg = { pedido: 'resumo' | 'pontos' | 'livre'; instrucao: string; contexto: 'pagina' | 'reuniao'; reuniao: string | null; geradoEm: number | null };
export type BlocoIa = { blockId: string; tipo: 'ia'; texto: string; ia: IaCfg };
export const novoBlocoIa = (blockId: string): BlocoIa => ({ blockId, tipo: 'ia', texto: '', ia: { pedido: 'resumo', instrucao: '', contexto: 'pagina', reuniao: null, geradoEm: null } });
export const iaExibivel = (b: Record<string, unknown>) => b.tipo === 'ia' && !!b.ia && typeof b.ia === 'object' && ['resumo', 'pontos', 'livre'].includes((b.ia as IaCfg).pedido);
const PEDIDOS: [IaCfg['pedido'], string][] = [['resumo', 'Resumo'], ['pontos', 'Pontos principais'], ['livre', 'Pedido livre']];
const ERROS: Record<string, string> = { ia_indisponivel: 'Nenhum modelo local pronto para gerar agora. Nada foi alterado.', contexto_vazio: 'O contexto está vazio: escreva e salve a página, ou escolha uma reunião com transcrição.', nao_encontrado: 'Reunião não encontrada.' };

export default function BlocoIaDocumento({ b, indice, docId, rev, sujo, editavel, mudar }: { b: BlocoIa; indice: number; docId: string; rev: number; sujo: boolean; editavel: boolean; mudar: (novo: BlocoIa) => void }) {
    const [reunioes, setReunioes] = useState<{ pasta: string; titulo?: string | null }[] | null>(null);
    const [gerando, setGerando] = useState(false); const [erro, setErro] = useState('');
    useEffect(() => { if (b.ia.contexto === 'reuniao' && !reunioes) pega<{ pasta: string; titulo?: string | null }[]>('reunioes/lista').then(setReunioes, () => setReunioes([])); }, [b.ia.contexto, reunioes]);
    const cfg = (p: Partial<IaCfg>) => mudar({ ...b, ia: { ...b.ia, ...p } });
    async function gerar() {
        setGerando(true); setErro('');
        try {
            const res = await comToken('/api/k/docs/ia', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ docId, rev, blockId: b.blockId, ...b.ia }) });
            const d = await res.json().catch(() => ({}));
            if (!res.ok || typeof d.texto !== 'string') { setErro(ERROS[d.erro] || 'Não deu para gerar agora. Nada foi alterado.'); return; }
            mudar({ ...b, texto: d.texto, ia: { ...b.ia, geradoEm: Date.now() } });
        } catch { setErro('Não deu para gerar agora. Nada foi alterado.'); } finally { setGerando(false); }
    }
    const podeGerar = editavel && !sujo && !gerando && (b.ia.pedido !== 'livre' || !!b.ia.instrucao.trim()) && (b.ia.contexto === 'pagina' || !!b.ia.reuniao);
    return <div className="docs-ia" data-docs-ia role="group" aria-label={'Bloco de IA ' + indice}>
        <div className="docs-ia-opcoes">
            <Sparkles size={15} aria-hidden="true" />
            <label>Pedido <select value={b.ia.pedido} disabled={!editavel} onChange={(e) => cfg({ pedido: e.target.value as IaCfg['pedido'] })}>{PEDIDOS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
            {b.ia.pedido === 'livre' && <input type="text" aria-label={'Instrução do bloco de IA ' + indice} maxLength={500} placeholder="O que gerar a partir do contexto…" value={b.ia.instrucao} readOnly={!editavel} onChange={(e) => cfg({ instrucao: e.target.value })} />}
            <label>Contexto <select value={b.ia.contexto === 'pagina' ? '' : b.ia.reuniao ?? ''} disabled={!editavel} aria-label={'Contexto do bloco de IA ' + indice}
                onChange={(e) => cfg(e.target.value ? { contexto: 'reuniao', reuniao: e.target.value } : { contexto: 'pagina', reuniao: null })}
                onFocus={() => { if (!reunioes) pega<{ pasta: string; titulo?: string | null }[]>('reunioes/lista').then(setReunioes, () => setReunioes([])); }}>
                <option value="">Esta página</option>{(reunioes ?? []).map((r) => <option key={r.pasta} value={r.pasta}>Reunião: {r.titulo || r.pasta}</option>)}
                {b.ia.contexto === 'reuniao' && b.ia.reuniao && !(reunioes ?? []).some((r) => r.pasta === b.ia.reuniao) && <option value={b.ia.reuniao}>Reunião: {b.ia.reuniao}</option>}</select></label>
            <button type="button" className="k-btn" disabled={!podeGerar} onClick={() => void gerar()}>{gerando ? 'Gerando…' : b.texto ? 'Gerar de novo' : 'Gerar'}</button>
        </div>
        {editavel && sujo && <p className="k-meta">Salve a página antes de gerar: a IA lê a versão salva.</p>}
        {erro && <p role="alert" className="k-meta docs-ia-erro">{erro}</p>}
        <div className="docs-ia-saida" data-docs-ia-saida aria-live="polite">{b.texto ? b.texto.split('\n').map((l, i) => <p key={i}>{l}</p>) : <p className="k-meta">Ainda não gerado.</p>}</div>
        {b.ia.geradoEm && <p className="k-meta">Gerado por IA · {PEDIDOS.find(([v]) => v === b.ia.pedido)?.[1]} · {new Date(b.ia.geradoEm).toLocaleString('pt-BR')}</p>}
    </div>;
}
