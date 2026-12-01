// r24 · Configurações › Modelos › "Adicionar modelo": traz para a Koema o servidor de modelo que a pessoa JÁ tem (Ollama, LM Studio, llama.cpp,
// vLLM, llama-swap, Jan...), qualquer um que fale a API compatível com OpenAI (/v1/models e /v1/chat/completions). Nada é baixado nem instalado
// aqui e nenhuma chave passa por esta tela. Detecção só neste computador; endereço de OUTRO computador pede o cartão (o servidor devolve o texto).
// Quem guarda é o cadastro de fontes (fontes.json); o modelo adicionado aparece no seletor da conversa como "Local: <nome>".
// O cadastro por chave fica no cartão vizinho em Modelos e contas.
import { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useRota, pega, manda, doisTempos, erroLegivel } from './api';
import { avisa, confirma } from './kit';
import type { FonteL } from './Fontes';

interface Achado { programa: string; base: string; modelos: string[]; total: number; cadastrado: string | null }
interface Teste { ok: boolean; classe: string; explicacao: string }
export const TIPOS = [{ id: 'local_openai', nome: 'Servidor de modelo neste computador', comChave: false }] as const;
const campo = 'w-full h-8 px-2 mt-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';
const pergunta = (resumo: string) => confirma({ titulo: 'Adicionar este modelo de outro computador?', linhas: resumo.split('\n'), rotulo: 'Adicionar', perigo: true });

export function AdicionarModelo() {
    const lista = useRota<{ fontes: FonteL[] }>('fontes/lista');
    const [achados, setAchados] = useState<Achado[] | null>(null), [procurando, setProcurando] = useState(false);
    const [base, setBase] = useState(''), [modelo, setModelo] = useState(''), [nome, setNome] = useState('');
    const [ocupado, setOcupado] = useState(''), [erro, setErro] = useState(''), [testes, setTestes] = useState<Record<string, Teste>>({});
    const locais = (lista.dado?.fontes ?? []).filter((f) => f.tipo === 'local');

    const procurar = async () => {
        setProcurando(true); setErro('');
        try { setAchados((await pega<{ achados: Achado[] }>('fontes/local/detectar')).achados); } catch (e) { setErro(erroLegivel(e)); }
        setProcurando(false);
    };
    const testar = async (id: string, m?: string) => {
        setOcupado(id);
        try { const d = await manda<{ teste: Teste }>('fontes/local/testar', { id, ...(m ? { modelo: m } : {}) }); setTestes((t) => ({ ...t, [id]: d.teste })); return d.teste.ok; }
        catch (e) { setTestes((t) => ({ ...t, [id]: { ok: false, classe: 'outro', explicacao: erroLegivel(e) } })); return false; }
        finally { setOcupado(''); }
    };
    // Adiciona (o servidor pede o cartão se o endereço não for deste computador), lê a lista de modelos, testa uma resposta curta e só então liga.
    const adiciona = async (b: string, n: string, m?: string) => {
        setErro(''); setOcupado('novo');
        try {
            const d = await doisTempos<{ fonte: FonteL }>('fontes/adicionar', { nome: n, tipo: 'local', base: b, ...(m ? { modelo: m } : {}) }, pergunta);
            if (!d) { setOcupado(''); return; }
            const id = d.fonte.id;
            await manda('fontes/modelos', { id }).catch(() => null); // servidor que não lista modelos: vale o nome digitado
            const ok = await testar(id, m);
            if (ok) { await manda('fontes/ligar', { id, ligada: true }); avisa(`Pronto: “Local: ${n}” já aparece na escolha de modelo da conversa.`); }
            else avisa('Adicionado, mas ainda desligado: veja o resultado do teste abaixo.', true);
            setBase(''); setModelo(''); setNome(''); lista.denovo(); void procurar();
        } catch (e) { setErro(erroLegivel(e)); }
        setOcupado('');
    };
    const age = async (f: FonteL, rota: string, corpo: Record<string, unknown>, aviso: string) => { setOcupado(f.id); try { await manda(`fontes/${rota}`, { id: f.id, ...corpo }); avisa(aviso); } catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); } setOcupado(''); lista.denovo(); };
    const remove = async (f: FonteL) => {
        setOcupado(f.id);
        try { const d = await doisTempos<{ feito: string }>('fontes/remover', { id: f.id }, (r) => confirma({ titulo: `Remover ${f.nome}?`, linhas: r.split('\n'), rotulo: 'Remover', perigo: true })); if (d) avisa(`${d.feito}.`); }
        catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); }
        setOcupado(''); lista.denovo();
    };

    return <section aria-label="Adicionar modelo" data-secao="adicionar-modelo" className="k-card px-4 py-3 space-y-3">
        <div>
            <h3 className="!text-k-md !font-semibold !tracking-normal text-koema-text">Adicionar modelo local</h3>
            <p className="k-meta mt-0.5">Já tem um servidor de modelo (Ollama, LM Studio, llama.cpp, vLLM, llama-swap, Jan…)? A Koema pode conversar por ele. Serve qualquer um que fale o formato da OpenAI. Nada é baixado aqui e nenhuma chave passa por esta tela.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
            <button className="k-btn k-btn-sm flex items-center gap-1.5" disabled={procurando || !!ocupado} onClick={() => void procurar()}><Search size={14} aria-hidden />{procurando ? 'Procurando…' : 'Procurar neste computador'}</button>
            <span className="k-meta">Só olha neste computador, nas portas de sempre. Não varre a rede.</span>
        </div>
        {achados && (achados.length === 0
            ? <p role="status" data-nada-achado className="text-k-sm text-koema-muted">Não achei nenhum servidor de modelo aberto neste computador. Abra o seu programa de modelos e procure de novo, ou digite o endereço abaixo.</p>
            : <ul data-achados className="space-y-1">{achados.map((a) => <li key={a.base} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-1.5 text-k-sm">
                <span className="min-w-0 flex-1 basis-[220px]"><span className="text-koema-text font-medium">{a.programa}</span><span className="k-meta block break-words">{a.base} · {a.total === 1 ? '1 modelo' : `${a.total} modelos`}{a.modelos.length ? `: ${a.modelos.slice(0, 3).join(', ')}${a.total > 3 ? '…' : ''}` : ''}</span></span>
                {a.cadastrado ? <span className="k-meta">já adicionado</span>
                    : <button className="k-btn k-btn-sm flex items-center gap-1.5" disabled={!!ocupado} onClick={() => void adiciona(a.base, a.programa, a.modelos[0])}><Plus size={14} aria-hidden />Adicionar</button>}
            </li>)}</ul>)}
        <form className="space-y-2 pt-2 border-t border-koema-line/[0.07]" onSubmit={(e) => { e.preventDefault(); void adiciona(base.trim(), nome.trim() || 'Meu modelo', modelo.trim() || undefined); }}>
            <p className="k-label">Digitar o endereço</p>
            <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="text-k-sm text-koema-muted">Endereço<input aria-label="Endereço do servidor de modelo" className={campo} maxLength={300} placeholder="http://127.0.0.1:11434/v1" value={base} onChange={(e) => setBase(e.target.value)} /></label>
                <label className="text-k-sm text-koema-muted">Nome do modelo (opcional)<input aria-label="Nome do modelo" className={campo} maxLength={120} placeholder="ex.: llama3.2:3b" value={modelo} onChange={(e) => setModelo(e.target.value)} /></label>
                <label className="text-k-sm text-koema-muted">Como chamar na lista<input aria-label="Nome na lista" className={campo} maxLength={60} placeholder="Meu modelo" value={nome} onChange={(e) => setNome(e.target.value)} /></label>
            </div>
            <p className="k-meta">Em geral o endereço termina em /v1. Endereço de outro computador pede a sua confirmação, porque o que você conversar vai para lá; conversa confidencial nunca usa esse modelo.</p>
            <button type="submit" className="k-btn k-btn-primary" disabled={!!ocupado || !base.trim()}>{ocupado === 'novo' ? 'Adicionando e testando…' : 'Adicionar e testar'}</button>
        </form>
        {erro && <p role="alert" className="text-k-sm text-koema-danger break-words">Não deu: {erro}.</p>}
        {locais.length > 0 && <ul data-meus-modelos className="pt-2 border-t border-koema-line/[0.07] space-y-1">{locais.map((f) => <li key={f.id} data-fonte-local={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-1.5 text-k-sm">
            <span className="min-w-0 flex-1 basis-[220px]"><span className="text-koema-text font-medium">Local: {f.nome}</span><span className={`k-meta block break-words ${f.local ? '' : 'text-koema-warn'}`}>{f.base} · {f.local ? 'neste computador' : 'OUTRO computador: o que você conversar vai para lá'} · {f.ligada ? 'ligado' : 'desligado'}</span></span>
            <button className="k-btn k-btn-sm" disabled={!!ocupado} onClick={() => void testar(f.id, f.modelos[0]?.id)}>{ocupado === f.id ? 'Testando…' : 'Testar'}</button>
            <button className="k-btn k-btn-sm" disabled={!!ocupado} onClick={() => void age(f, 'ligar', { ligada: !f.ligada }, f.ligada ? 'Desligado: some do seletor da conversa.' : 'Ligado: aparece no seletor da conversa.')}>{f.ligada ? 'Desligar' : 'Ligar'}</button>
            <button className="k-btn k-btn-sm" disabled={!!ocupado} onClick={() => void remove(f)}>Remover</button>
            {testes[f.id] && <p role="status" data-teste-modelo className={`basis-full break-words ${testes[f.id].ok ? 'text-koema-muted' : 'text-koema-warn'}`}>{testes[f.id].explicacao}</p>}
        </li>)}</ul>}
    </section>;
}
