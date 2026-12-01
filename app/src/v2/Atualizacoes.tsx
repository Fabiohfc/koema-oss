// Atualizações: o código que o gateway carregou ao iniciar é o mesmo que está no disco? E qual build da interface esta janela mostra.
// Só leitura (GET /api/runtime do gateway e /api/k/versao da ponte). Não consulta versão remota nem instala nada.
import { useRota, ha } from './api';
import { usePortatil } from './sala/construcao';
import { BUILD, buildCurto } from './Ambiente';
import { Secao, Vazio, Esqueleto, Fonte, Chip, Detalhe } from './kit';
import type { Tom } from './kit';

interface Runtime {
    checked_at: string; repository_revision: string | null;
    gateway: { boot: { revision: string | null; started_at: string } | null; source_changed: boolean | null; restart_required: boolean | null };
}
interface Versao { build_em: number | null; no_ar_desde: number; so_leitura: boolean; porta: number; gateway: string }

const quando = (t?: string | number | null) => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null);
const Linha = ({ rotulo, valor, sub, mono }: { rotulo: string; valor: string | null; sub?: string; mono?: boolean }) => (
    <div className="k-rowline grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3">
        <dt className="min-w-0"><span className="block text-k-sm text-koema-text">{rotulo}</span>{sub && <span className="block k-meta">{sub}</span>}</dt>
        <dd className={`text-right ${mono ? 'font-mono text-k-sm' : 'font-semibold'} ${valor ? 'text-koema-text' : '!font-normal text-koema-faint'}`}>{valor || 'não informado'}</dd>
    </div>
);

export default function Atualizacoes() {
    const rt = useRota<Runtime>('/api/runtime'), v = useRota<Versao>('versao');
    // retomada 18/11: o serviço central (gateway) só existe no computador do dono; na versão do time o bloco dizia "não respondeu"
    const portatil = usePortatil();
    if (rt.carregando && v.carregando) return <Esqueleto linhas={3} oQue="a tela de atualizações" />;
    const g = rt.dado?.gateway;
    // Veredito do gateway: reiniciar (âmbar), igual (verde), não deu para comparar (neutro).
    // M1 (rodada 10): esta consulta é ao serviço central (gateway), não ao WhatsApp da Caixa de entrada; o rótulo diz de quem é o veredito.
    const [tom, rotulo, frase]: [Tom, string, string] = !g ? ['vermelho', 'Sem resposta', 'O serviço central não respondeu à consulta de versão.']
        : g.restart_required ? ['ambar', 'Precisa reiniciar', 'O serviço central foi recompilado depois de iniciar. O que está rodando é o código antigo até ele ser reiniciado.']
            : g.source_changed ? ['ambar', 'Código mudou', 'O código do serviço central mudou no disco desde que ele iniciou. Falta compilar e reiniciar para a mudança valer.']
                : g.restart_required === null || g.source_changed === null ? ['neutro', 'Não comparado', 'O serviço central não conseguiu comparar o código em uso com o do disco.']
                    : ['verde', 'Igual ao disco', 'O serviço central está rodando o mesmo código que está no disco.'];
    return (
        <div className="grid gap-4 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] items-start">
            <div className="space-y-4 min-w-0">
                {portatil !== true && <article className="k-hero p-5 sm:p-6" role={g ? undefined : 'alert'}>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <span className="k-label !text-koema-accent" title="gateway (porta 3000)">Código do serviço central</span><Chip tom={tom} ponto>{rotulo}</Chip>
                        {rt.dado && <span className="k-meta">conferido {ha(Date.parse(rt.dado.checked_at))}</span>}
                    </div>
                    <h3 className="mt-3 !text-k-xl text-koema-text max-w-[34ch]">{frase}</h3>
                    <div className="mt-5"><button className="k-btn" onClick={() => { rt.denovo(); v.denovo(); }}>Conferir de novo</button></div>
                </article>}
                {portatil !== true && rt.dado && g && <Secao titulo="Serviço central">
                    <dl className="k-card">
                        <Linha rotulo="No ar desde" valor={quando(g.boot?.started_at)} sub={g.boot ? ha(Date.parse(g.boot.started_at)) : undefined} />
                    </dl>
                    <Detalhe className="px-1 mt-1" rotulo="Ver detalhe técnico (revisões)">
                        <dl className="k-card">
                            <Linha rotulo="Revisão no disco" valor={rt.dado.repository_revision} mono />
                            <Linha rotulo="Revisão em uso" valor={g.boot?.revision ?? null} mono />
                        </dl>
                        <Fonte partes={['gateway (porta 3000), consulta de versão']} />
                    </Detalhe>
                </Secao>}
            </div>
            <div className="space-y-4 min-w-0">
                <Secao titulo="Esta interface">
                    {v.dado ? <dl className="k-card">
                        <Linha rotulo="Build desta tela" valor={buildCurto()} sub={BUILD || 'sem data gravada no build'} />
                        <Linha rotulo="Interface gerada em" valor={quando(v.dado.build_em)} sub={v.dado.build_em ? ha(v.dado.build_em) : 'arquivo da interface não encontrado'} />
                        <Linha rotulo="Serviço da interface no ar desde" valor={quando(v.dado.no_ar_desde)} sub={ha(v.dado.no_ar_desde)} />
                        <Linha rotulo="Modo" valor={v.dado.so_leitura ? 'Só leitura' : 'Leitura e decisões'} sub={v.dado.so_leitura ? 'instância de verificação: não aprova nem recusa' : 'aprovar, recusar e comentar ligados'} />
                    </dl> : <div className="k-card"><Vazio erro titulo="Sem dados da interface" sub="O serviço local que alimenta esta tela não respondeu." /></div>}
                    <Detalhe className="px-1 mt-1" rotulo="Ver detalhe técnico"><p className="k-meta font-mono">porta {v.dado?.porta ?? '—'} · gateway {v.dado?.gateway ?? '—'}</p><Fonte partes={['ponte da interface', '/api/k/versao']} /></Detalhe>
                </Secao>
                <p className="k-meta px-1">Esta tela compara só o que está neste computador. Não procura versão nova na internet e não instala nem reinicia nada.</p>
            </div>
        </div>
    );
}
