// Configurações › Modelos e contas (Onda 17M, item 1): tela unificada que funde o antigo Contas + partes de Modelos/Motor.
// Duas seções claras: LOCAL (motor local, modelos instalados, adicionar modelo) e ASSINATURAS E APIs (contas por login,
// fontes por chave, cofre). Tudo real: estado vem do servidor; sem dado = "sem dado", nunca inventado.
// Botão Adicionar em cada seção: assinatura → abre Terminal para login; API → cofre de chaves; modelo local → catálogo.
// "Não suportada" fica recolhida num details no fim da seção de assinaturas.
import { lazy, Suspense, useState } from 'react';
import { Plus, KeyRound, Cpu } from 'lucide-react';
import { useRota, plural, doisTempos, manda, erroLegivel } from './api';
import { Vazio, Esqueleto, Chip, avisa, confirma } from './kit';
import { conectar } from './Modelo';
const Motor = lazy(() => import('./Motor'));
import { Fontes } from './Fontes';
import { PainelEnxame } from './Enxame';
import { AdicionarModelo } from './AdicionarModelo';

interface CatalogoA {
    assinaturas: { id: string; nome: string; estado: 'conectado' | 'precisa_entrar' | 'desconhecido'; motivo?: string; bloqueada: boolean; bloqueio?: string; nuvem: boolean }[];
    nao_suportadas: { id: string; nome: string; motivo: string }[];
    esquecidas?: { id: string; nome: string }[];
}
// onda 18e (P2-6): o estado do cofre vem em `fontes/lista` (a rota `fontes/cofre` nunca existiu e a tela ficava presa em "Lendo…")
interface CofreEstado { nome: string; simulado: boolean }

const SELO_A: Record<string, string> = { conectado: 'conectado', precisa_entrar: 'precisa entrar', desconhecido: 'não sei ainda' };

/** Seção LOCAL (onda 18c): o conteúdo inteiro do antigo Motor local mora aqui (carregado agora, máquina, filas de teste, consumo, série,
 *  modelos instalados com escolher e baixar). O endereço antigo #/motor e #/config/motor caem nesta tela. */
function SecaoLocal() {
    return <section aria-label="Motor local e modelos instalados" data-secao="local" className="space-y-4">
        <div className="flex items-center gap-3">
            <Cpu size={20} className="shrink-0 text-koema-accent" aria-hidden />
            <div className="min-w-0 flex-1">
                <h3 className="!text-k-md !font-semibold !tracking-normal text-koema-text">LOCAL</h3>
                <p className="k-meta">Motor local e modelos neste computador</p>
            </div>
        </div>
        <Suspense fallback={<Esqueleto linhas={2} oQue="o motor local" />}><Motor /></Suspense>
    </section>;
}

/** Seção ASSINATURAS E APIs: contas por login (Claude Code, Codex, Gemini), fontes por chave, cofre. */
function SecaoAssinaturas() {
    const cat = useRota<CatalogoA>('a/catalogo');
    const [testando, setTestando] = useState('');
    const [testes, setTestes] = useState<Record<string, { ok: boolean; explicacao: string }>>({});
    const testar = async (id: string) => {
        setTestando(id);
        try { const r = await manda<{ teste: { ok: boolean; explicacao: string } }>('a/testar', { id }); setTestes((t) => ({ ...t, [id]: r.teste })); cat.denovo(); }
        catch (e) { setTestes((t) => ({ ...t, [id]: { ok: false, explicacao: erroLegivel(e) } })); }
        finally { setTestando(''); }
    };

    if (!cat.dado) return cat.erro ? <Vazio erro titulo="Sem dados das contas" sub="O serviço local não respondeu." acao={<button className="k-btn" onClick={cat.denovo}>Tentar de novo</button>} /> : <Esqueleto linhas={3} oQue="as contas" />;

    const assinaturas = cat.dado.assinaturas;
    const naoSuportadas = cat.dado.nao_suportadas;

    return <section aria-label="Assinaturas e APIs" data-secao="assinaturas" className="space-y-4">
        <div className="flex items-center gap-3">
            <KeyRound size={20} className="shrink-0 text-koema-accent" aria-hidden />
            <div className="min-w-0 flex-1">
                <h3 className="!text-k-md !font-semibold !tracking-normal text-koema-text">ASSINATURAS E APIs</h3>
                <p className="k-meta">Contas por login e chaves de API</p>
            </div>
        </div>

        {/* Assinaturas (login via Terminal) */}
        <div className="k-card px-4 py-3">
            <div className="flex items-center gap-3 mb-2">
                <p className="k-label flex-1">Assinaturas</p>
                <button className="k-btn k-btn-sm" onClick={cat.denovo}>Atualizar contas</button>{/* paridade com o Contas antigo (K) */}
                <button className="k-btn k-btn-sm flex items-center gap-1.5" onClick={() => {
                    const pendente = assinaturas.find((a) => a.estado === 'precisa_entrar' && !a.bloqueada);
                    if (pendente) void conectar(pendente.id, pendente.nome);
                    else avisa('Todas as assinaturas conhecidas já estão conectadas ou não precisam de login.');
                }}><Plus size={14} aria-hidden />Adicionar</button>
            </div>
            <p className="k-meta mb-2">O app não faz login nem pede senha: "Entrar" abre o Terminal com o programa daquela conta.</p>
            {assinaturas.length === 0 ? <p className="text-k-sm text-koema-muted">Nenhuma assinatura encontrada neste computador.</p>
                : <ul className="space-y-1">{assinaturas.map((a) => <li key={a.id} data-conta={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 text-k-sm">
                    <span className="min-w-0 flex-1 basis-[200px]">
                        <span className="text-koema-text font-medium">{a.nome}</span>
                        <span className="k-meta ml-2">{a.nuvem ? 'nuvem' : 'local'}</span>
                        {a.estado !== 'conectado' && a.motivo && !a.bloqueada && <span className="block k-meta break-words">{a.motivo}</span>}
                        {a.bloqueada && a.bloqueio && <span className="block k-meta break-words text-koema-warn">{a.bloqueio}</span>}
                    </span>
                    <Chip tom={a.estado === 'conectado' ? 'verde' : 'neutro'}>{SELO_A[a.estado] || a.estado}</Chip>
                    {a.estado === 'conectado' && <button className="k-btn k-btn-sm" disabled={!!testando} onClick={() => void testar(a.id)}>{testando === a.id ? 'Conferindo…' : 'Testar conexão'}</button>}
                    {testes[a.id] && <p role="status" data-teste-programa className={`basis-full break-words ${testes[a.id].ok ? 'text-koema-muted' : 'text-koema-warn'}`}>{testes[a.id].explicacao}</p>}
                    {(a.estado === 'precisa_entrar' || (a.estado === 'desconhecido' && a.nuvem)) && !a.bloqueada &&
                        <button className="k-btn k-btn-sm" onClick={() => void conectar(a.id, a.nome)}>Entrar</button>}
                    {/* 19d: só esquece a conta no app; o texto do servidor explica que sair de verdade é no próprio programa */}
                    <button className="k-btn k-btn-sm" data-desconectar={a.id} onClick={() => void doisTempos<{ feito: string }>('a/esquecer', { id: a.id }, (resumo) => confirma({ titulo: `Desconectar ${a.nome} do app?`, linhas: resumo.split('\n'), rotulo: 'Desconectar do app' }))
                        .then((d) => { if (d) { avisa(`${d.feito}.`); cat.denovo(); } }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true))}>Desconectar</button>
                </li>)}</ul>}
            {!!cat.dado.esquecidas?.length && <ul data-esquecidas className="mt-2 pt-2 border-t border-koema-line/[0.07]">{cat.dado.esquecidas.map((a) => <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-1.5 text-k-sm">
                <span className="min-w-0 flex-1 basis-[200px]"><span className="text-koema-text">{a.nome}</span><span className="k-meta block break-words">Desconectada do app. O login no programa não foi tocado: para sair de verdade, use o comando de sair do próprio programa.</span></span>
                <button className="k-btn k-btn-sm" onClick={() => void manda<{ feito: string }>('a/lembrar', { id: a.id }).then((d) => { avisa(`${d.feito}.`); cat.denovo(); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true))}>Conectar de novo</button></li>)}</ul>}
        </div>

        <PainelEnxame />

        {/* Não suportadas (recolhido) */}
        {naoSuportadas.length > 0 && <details className="k-detalhe">
            <summary>{plural(naoSuportadas.length, 'programa não suportado', 'programas não suportados')}</summary>
            <ul className="pb-1">{naoSuportadas.map((x) => <li key={x.id} className="py-1 text-k-sm">
                <span className="text-koema-text font-medium">{x.nome}</span>
                <span className="k-meta block break-words">{x.motivo}</span>
            </li>)}</ul>
        </details>}
    </section>;
}

function ChavesApi() {
    const cofre = useRota<{ cofre: CofreEstado }>('fontes/lista');
    const [cofreAberto, setCofreAberto] = useState(false);
    const c = cofre.dado?.cofre;
    return (
        <div className="k-card px-4 py-3">
            <div className="flex items-center gap-3 mb-2">
                <p className="k-label flex-1">Chaves de API</p>
                <button className="k-btn k-btn-sm flex items-center gap-1.5" aria-expanded={cofreAberto} onClick={() => setCofreAberto(!cofreAberto)}>
                    <Plus size={14} aria-hidden />{cofreAberto ? 'Fechar formulário' : 'Adicionar chave de API'}
                </button>
            </div>
            {!c ? (cofre.erro ? <p data-cofre-erro className="text-k-sm text-koema-warn">Não deu para ler o cofre de chaves. <button className="text-koema-accent underline" onClick={cofre.denovo}>Tentar de novo</button></p>
                    : <p className="text-k-sm text-koema-muted">Lendo estado do cofre…</p>)
                : <div data-cofre className="space-y-1">
                    <p className="k-meta">As chaves ficam no cofre <b className="font-semibold text-koema-text">{c.nome}</b> e nunca voltam para a tela.</p>
                    {c.simulado && <Chip tom="ambar">cofre de teste nesta instância: some ao reiniciar</Chip>}
                </div>}
            {/* onda 18c: as fontes já cadastradas ficam sempre à vista; "Adicionar" só abre o formulário */}
            <div className="mt-3 pt-3 border-t border-koema-line/[0.07]"><Fontes formulario={cofreAberto} somenteApi /></div>
        </div>
    );
}

export default function Contas() {
    return <div className="space-y-8">
        <p className="text-k-sm text-koema-muted">Modelos e contas num só lugar: o motor local e os modelos instalados, as assinaturas por login e as chaves de API. Você pode usar a conta Claude já conectada sem adicionar uma chave.</p>
        <SecaoLocal />
        <SecaoAssinaturas />
        <AdicionarModelo />
        <ChavesApi />
    </div>;
}
