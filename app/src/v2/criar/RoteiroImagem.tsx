import { useEffect, useState } from 'react';
import { ArrowLeft, ImageIcon, Plus, Save, Trash2 } from 'lucide-react';
import { comToken, saida } from '../api';
import { cliente } from './cliente';
import { endereco, mensagemErro } from './modelo';

const api = cliente(comToken);
const ETAPAS = ['ideia', 'composicao', 'entrega'] as const;
type Etapa = typeof ETAPAS[number];
type No = { id: string; tipo: Etapa; texto: string };
type Ligacao = { de: string; para: string };
type Roteiro = { nos: No[]; ligacoes: Ligacao[] };
type Salvo = { id: string; nome: string; revisao: string };
type Previa = { revisao: string; composicao: string; largura: number; altura: number; png: string };
const grupos: Record<Etapa, { titulo: string; nota: string; entrada?: Etapa }> = {
    ideia: { titulo: 'Ideia', nota: 'O que a imagem precisa comunicar.' },
    composicao: { titulo: 'Composição', nota: 'O quadro, a cor e o que chama o olhar.', entrada: 'ideia' },
    entrega: { titulo: 'Entrega', nota: 'Onde a imagem vai aparecer e quem a revisa.', entrada: 'composicao' },
};

export default function RoteiroImagem({ id: inicial }: { id: string | null }) {
    const [id, idMuda] = useState(inicial), [rev, revisao] = useState<string | null>(null);
    const [nome, renomeia] = useState(''), [r, recebe] = useState<Roteiro>({ nos: [], ligacoes: [] });
    const [carregando, carrega] = useState(!!inicial), [bloqueado, bloqueia] = useState(false);
    const [ocupada, ocupa] = useState(false), [sujo, muda] = useState(false), [erro, falha] = useState('');
    const [escolhida, escolhe] = useState(''), [imagem, mostraImagem] = useState<Previa | null>(null);
    const [lendoImagem, leImagem] = useState(!!inicial), [gerando, gera] = useState(false), [erroImagem, falhaImagem] = useState('');

    useEffect(() => {
        if (!inicial) return;
        let saiu = false;
        api.ler<Salvo & { tipo: string; dados: Roteiro }>('d/criar/projeto?id=' + encodeURIComponent(inicial))
            .then(x => {
                if (saiu) return;
                if (x.tipo !== 'roteiro') throw new Error('Este projeto não é um roteiro.');
                renomeia(x.nome); recebe(x.dados); revisao(x.revisao);
            })
            .catch(e => { if (!saiu) { falha(mensagemErro(e)); bloqueia(true); } })
            .finally(() => { if (!saiu) carrega(false); });
        return () => { saiu = true; };
    }, [inicial]);

    useEffect(() => {
        if (!inicial) return;
        let saiu = false;
        api.ler<{ imagem: Previa | null }>('d/criar/roteiro/imagem?id=' + encodeURIComponent(inicial))
            .then(({ imagem }) => { if (!saiu) mostraImagem(imagem); })
            .catch(e => { if (!saiu) falhaImagem(mensagemErro(e)); })
            .finally(() => { if (!saiu) leImagem(false); });
        return () => { saiu = true; };
    }, [inicial]);

    useEffect(() => {
        if (!sujo) return;
        const pede = (destino: string) => {
            if (window.confirm('Descartar as alterações não salvas do roteiro?')) {
                muda(false);
                if (saida.pede === pede) saida.pede = null;
                window.location.hash = destino;
            }
        };
        saida.de = window.location.hash; saida.pede = pede;
        const antes = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
        window.addEventListener('beforeunload', antes);
        return () => { if (saida.pede === pede) saida.pede = null; window.removeEventListener('beforeunload', antes); };
    }, [sujo]);

    const altera = (f: (g: Roteiro) => Roteiro) => { recebe(f); muda(true); falha(''); };
    const novo = (tipo: Etapa) => {
        const no = { id: 'n_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16), tipo, texto: '' };
        altera(g => g.nos.length >= 24 ? g : { ...g, nos: [...g.nos, no] });
    };
    const retira = (idNo: string) => altera(g => ({ nos: g.nos.filter(n => n.id !== idNo), ligacoes: g.ligacoes.filter(l => l.de !== idNo && l.para !== idNo) }));
    const liga = (para: string, de: string) => altera(g => ({
        ...g, ligacoes: [...g.ligacoes.filter(l => l.para !== para), ...(de ? [{ de, para }] : [])],
    }));
    async function salvar() {
        ocupa(true); falha('');
        try {
            const salvo = await api.enviar<Salvo>('d/criar/salvar', { tipo: 'roteiro', nome, dados: r, ...(id ? { id, revisao: rev } : {}) });
            idMuda(salvo.id); revisao(salvo.revisao); renomeia(salvo.nome); muda(false);
            if (!id) window.history.replaceState(null, '', endereco('roteiro', salvo.id));
        } catch (e) { falha(mensagemErro(e)); }
        finally { ocupa(false); }
    }

    const nomes = new Map(ETAPAS.flatMap(t => r.nos.filter(n => n.tipo === t).map((n, i) => [n.id, grupos[t].titulo + ' ' + (i + 1)] as const)));
    const escolhas = r.nos.flatMap(c => {
        if (c.tipo !== 'composicao') return [];
        const fonte = r.ligacoes.find(l => l.para === c.id)?.de;
        const ideia = r.nos.find(n => n.id === fonte && n.tipo === 'ideia');
        return ideia && (ideia.texto.trim() || c.texto.trim()) ? [{ c, ideia }] : [];
    });
    const selecao = escolhas.find(({ c }) => c.id === escolhida);
    const motivoImagem = !id || !rev || sujo ? 'Salve o roteiro para gerar uma imagem da versão salva.'
        : !escolhas.length ? 'Ligue uma Ideia à Composição e escreva uma anotação.'
        : !selecao ? 'Escolha a composição que quer gerar.' : '';
    const pronta = !motivoImagem && !lendoImagem && !gerando && !ocupada && !carregando && !bloqueado;
    async function gerarImagem() {
        if (!pronta || !selecao) return;
        gera(true); falhaImagem('');
        try {
            const { imagem } = await api.enviar<{ imagem: Previa }>('d/criar/roteiro/gerar', { id, revisao: rev, composicao: selecao.c.id });
            mostraImagem(imagem);
        } catch (e) { falhaImagem(mensagemErro(e)); }
        finally { gera(false); }
    }
    return <section className="criar criar-modulo" aria-label="Roteiro de imagens">
        <header className="cm-topo">
            <a href="#/criar" className="k-icone" aria-label="Voltar ao Criar"><ArrowLeft size={18} /></a>
            <div className="min-w-0 flex-1">
                <span className="criar-sobretitulo">Roteiro de imagens · <span role="status">{carregando ? 'Abrindo…' : bloqueado ? 'Indisponível' : ocupada ? 'Salvando…' : sujo || !rev ? 'Não salvo' : 'Salvo'}</span></span>
                <label className="sr-only" htmlFor="roteiro-nome">Nome do roteiro</label>
                <input className="cm-titulo-campo" id="roteiro-nome" value={nome} maxLength={120} placeholder="Nome do roteiro"
                    disabled={ocupada || gerando || carregando || bloqueado} onChange={e => { renomeia(e.target.value); muda(true); falha(''); }} />
            </div>
            <button type="button" className="k-btn k-btn-primary" disabled={ocupada || gerando || carregando || bloqueado || !sujo || !nome.trim()} onClick={() => void salvar()}>
                <Save size={15} aria-hidden="true" />Salvar roteiro
            </button>
        </header>
        <p className="k-meta px-4 py-2">Planeje a imagem e salve o roteiro. A geração local é uma ação separada.</p>
        {erro && <p role="alert" className="criar-erro cm-faixa">{erro}</p>}
        <fieldset disabled={ocupada || gerando || carregando || bloqueado} className="min-w-0 flex-1 overflow-y-auto px-4 pb-4">
            <legend className="sr-only">Etapas do roteiro</legend>
            <div className="grid gap-3 md:grid-cols-3">
                {ETAPAS.map(tipo => {
                    const g = grupos[tipo], nos = r.nos.filter(n => n.tipo === tipo), fontes = r.nos.filter(n => n.tipo === g.entrada);
                    return <section className="min-w-0 rounded-k border border-koema-line/20 py-2" key={tipo} aria-label={g.titulo}>
                        <header className="flex flex-wrap items-center justify-between gap-1 border-b border-koema-line/20 px-3 pb-2">
                            <h3 className="font-semibold">{g.titulo}</h3>
                            <button type="button" className="k-btn k-btn-sm" disabled={r.nos.length >= 24} onClick={() => novo(tipo)}>
                                <Plus size={14} aria-hidden="true" />Adicionar {g.titulo.toLowerCase()}
                            </button>
                        </header>
                        <p className="k-meta px-3 py-2">{g.nota}</p>
                        <ul className="space-y-2 px-2">
                            {nos.map(n => {
                                const rótulo = nomes.get(n.id)!;
                                return <li aria-label={rótulo} key={n.id} className="k-card min-w-0 p-3">
                                    <div className="mb-2 flex items-center justify-between gap-2">
                                        <span className="k-label">{rótulo}</span>
                                        <button type="button" className="k-icone" aria-label={'Retirar ' + rótulo} onClick={() => retira(n.id)}><Trash2 size={14} aria-hidden="true" /></button>
                                    </div>
                                    <label className="cm-campo">Anotação de {rótulo}
                                        <textarea rows={3} maxLength={600} value={n.texto}
                                            onChange={e => { const v = e.target.value; altera(grafo => ({ ...grafo, nos: grafo.nos.map(x => x.id === n.id ? { ...x, texto: v } : x) })); }} />
                                    </label>
                                    {g.entrada && <label className="cm-campo mt-2">Fonte de {rótulo}
                                        <select value={r.ligacoes.find(l => l.para === n.id)?.de || ''} onChange={e => liga(n.id, e.target.value)}>
                                            <option value="">Sem ligação</option>
                                            {fontes.map(x => <option key={x.id} value={x.id}>{nomes.get(x.id)}</option>)}
                                        </select>
                                    </label>}
                                </li>;
                            })}
                        </ul>
                        {!nos.length && <p className="k-meta px-3 pb-2">Nenhum cartão.</p>}
                    </section>;
                })}
            </div>
            <section aria-labelledby="roteiro-geracao-titulo" className="k-card mt-4 grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0 space-y-2">
                    <h3 id="roteiro-geracao-titulo" className="font-semibold">Prévia local</h3>
                    <p className="k-meta">ComfyUI · Stable Diffusion 1.5 · 256 × 256</p>
                    <label className="cm-campo">Composição para gerar
                        <select value={selecao?.c.id || ''} disabled={!escolhas.length} onChange={e => escolhe(e.target.value)}>
                            <option value="">Escolher composição</option>
                            {escolhas.map(({ c, ideia }) => <option key={c.id} value={c.id}>{nomes.get(c.id)} · {nomes.get(ideia.id)}</option>)}
                        </select>
                    </label>
                    <p className="k-meta">{motivoImagem || 'As anotações dos dois cartões irão só ao ComfyUI neste computador.'}</p>
                    <button type="button" className="k-btn k-btn-primary" disabled={!pronta} onClick={() => void gerarImagem()}>
                        <ImageIcon size={15} aria-hidden="true" />Gerar imagem local
                    </button>
                    {gerando && <p role="status" className="k-meta">Gerando no ComfyUI local…</p>}
                    {erroImagem && <p role="alert" className="criar-erro">{erroImagem}</p>}
                </div>
                {imagem && <figure className="min-w-0 space-y-2">
                    <img src={'data:image/png;base64,' + imagem.png} alt="Prévia gerada pelo ComfyUI local" width={imagem.largura} height={imagem.altura} className="h-auto max-w-full rounded-k" />
                    <figcaption className="k-meta">
                        {imagem.revisao !== rev ? 'Prévia de uma versão anterior do roteiro.' : 'Prévia salva neste roteiro.'}
                    </figcaption>
                </figure>}
            </section>
        </fieldset>
    </section>;
}
