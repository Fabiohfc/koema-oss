// Seções de sistema das Configurações (rodada 5, onda 1): serviços, agendamentos, dependências e registros; repositórios;
// conexões MCP; catálogo de habilidades; sobre; e o aviso no WhatsApp do próprio dono (D486). Tudo leitura, menos o interruptor do aviso.
// Padrão: uma frase em destaque, o técnico dobrado. Fonte ausente diz "sem resposta", nunca lista vazia.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { pega, manda, useRota, agoraMs, ha, hora, num, bytes, plural, casa, semAcento, quem, doisTempos, erroLegivel, nomeModelo } from './api';
import { useSentidos, ligaSentido, desligaSentido, ICONE_SENTIDO, ORDEM_SENTIDOS } from './Sentidos';
import { Vazio, Chip, Detalhe, Ponto, Md, Campo, avisa, confirma } from './kit';
import type { Tom } from './kit';
import { Linha, Chave } from './Config';
import McpLaco from './McpLaco';
import { NOME, useWaCaixa, estadoWaCaixa } from './nomes';
import { FRASE } from './Atividade';

/** M6: uma régua só para "serviço rodando", usada em Serviços e registros e em Plugins (antes: 15 "no ar" × 13 "rodando"). */
const daKoema = (us: Unidade[]) => us.filter((u) => /^koema/.test(u.nome) && u.nome.endsWith('.service'));
const rodando = (u: Unidade) => u.estado === 'active' && u.detalhe === 'running';
const fraseRodando = (us: Unidade[]) => { const r = us.filter(rodando).length, t = us.filter((u) => u.estado === 'active' && !rodando(u)).length;
    return `${r} de ${us.length} rodando agora${t ? ` · ${plural(t, 'rodou e terminou bem', 'rodaram e terminaram bem')}` : ''}`; };

const quando = (t?: number | null) => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const Bloco = ({ titulo, frase, tom, children }: { titulo: string; frase: ReactNode; tom?: Tom; children?: ReactNode }) => (
    <section className="k-rowline py-3.5">
        <p className="k-meta">{titulo}</p>
        <p className="mt-0.5 flex items-center gap-2 text-koema-text">{tom && <Ponto tom={tom} />}<span className="min-w-0">{frase}</span></p>
        {children}
    </section>
);
const Carrega = ({ r, oQue }: { r: { carregando: boolean; erro: boolean; denovo: () => void }; oQue: string }) =>
    r.carregando ? <p role="status" className="py-3.5 text-k-sm text-koema-muted">Lendo {oQue}…</p>
        : <div className="k-card mt-2"><Vazio erro titulo={`Sem resposta: ${oQue}`} sub="O serviço local não respondeu a esta consulta." acao={<button className="k-btn" onClick={r.denovo}>Tentar de novo</button>} /></div>;

// ── Serviços, agendamentos, dependências, registros
interface Unidade { nome: string; descricao?: string; estado: string; detalhe?: string; ligada_no_boot?: string; desde?: number | null; reinicios?: number; memoria_bytes?: number | null; cpu_seg?: number | null; pid?: number | null }
interface Timer { nome: string; dispara: string; proximo: number | null; ultimo: number | null; da_koema: boolean }
interface Sonda { nome: string; para: string; existe: boolean }
interface LinhaLog { ts: number; nivel: string; pid?: number; texto: string }
interface Logs { servico: string; lidas: number; achadas: number; linhas: LinhaLog[] }
// Registro de serviço de mensagens pode trazer texto de terceiros: a ponte recusa; a tela nem oferece.
const FORA_DOS_LOGS = /whatsapp|telegram|gateway|baileys/i;
const curtoSvc = (n: string) => n.replace(/\.service$/, '');
const fraseUnidade = (u: Unidade): [Tom, string] => (u.estado === 'failed' ? ['vermelho', 'Parou com falha']
    : u.estado === 'active' ? ['verde', u.detalhe === 'running' ? `No ar${u.desde ? ` desde ${quando(u.desde)}` : ''}` : u.detalhe === 'exited' ? 'Rodou e terminou bem' : `Ativo (${u.detalhe || 'sem detalhe'})`]
        : u.estado === 'activating' ? ['azul', 'Subindo'] : ['neutro', 'Parado']);

function Registros({ servicos }: { servicos: string[] }) {
    const [servico, setServico] = useState(servicos[0] || ''), [nivel, setNivel] = useState('tudo'), [busca, setBusca] = useState('');
    const [e, setE] = useState<{ d?: Logs; erro?: string; lendo?: boolean }>({});
    const le = () => { setE({ lendo: true }); pega<Logs>(`logs?servico=${encodeURIComponent(servico)}&nivel=${nivel}&linhas=200&busca=${encodeURIComponent(busca.trim())}`).then((d) => setE({ d }), (x: Error) => setE({ erro: x.message })); };
    const campo = 'h-8 px-2 rounded-k-md bg-koema-line/[0.06] text-k-sm text-koema-text outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-koema-accent';
    return <div>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(ev) => { ev.preventDefault(); le(); }}>
            <select aria-label="Serviço" value={servico} onChange={(ev) => setServico(ev.target.value)} className={`${campo} min-w-0 max-w-full`}>{servicos.map((s) => <option key={s} value={s}>{curtoSvc(s)}</option>)}</select>
            <select aria-label="Nível" value={nivel} onChange={(ev) => setNivel(ev.target.value)} className={campo}>{[['tudo', 'Tudo'], ['erro', 'Só erros'], ['aviso', 'Avisos e erros'], ['info', 'Informação']].map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
            <input type="search" aria-label="Buscar no registro" placeholder="Buscar texto" maxLength={100} value={busca} onChange={(ev) => setBusca(ev.target.value)} className={`${campo} min-w-0 flex-1 basis-[120px] placeholder:text-koema-faint`} />
            <button className="k-btn k-btn-sm" disabled={!servico || e.lendo}>{e.lendo ? 'Lendo…' : 'Ver registro'}</button>
        </form>
        {e.erro && <p role="alert" className="mt-2 text-k-sm text-koema-danger">Não deu para ler o registro: {e.erro}</p>}
        {e.d && (e.d.linhas.length === 0 ? <p className="mt-2 text-k-sm text-koema-muted">{busca.trim() ? `Nenhuma linha com “${busca.trim()}” neste nível, nas últimas ${num(e.d.lidas)} lidas.` : e.d.lidas ? `Nenhuma linha neste nível, nas últimas ${num(e.d.lidas)} lidas.` : 'Este serviço não escreveu nada no registro (ou o registro dele já foi limpo).'}</p> : <>
            <p className="k-meta mt-2">{plural(e.d.linhas.length, 'linha', 'linhas')} de {curtoSvc(e.d.servico)}, da mais antiga para a mais nova. Segredos conhecidos saem mascarados.</p>
            <pre tabIndex={0} aria-label={`Registro de ${curtoSvc(e.d.servico)}`} className="k-term mt-1 px-3 py-2 max-h-80 overflow-y-auto whitespace-pre-wrap break-words">{e.d.linhas.map((l, i) =>
                <span key={i} className={l.nivel === 'erro' ? 'text-koema-danger' : l.nivel === 'aviso' ? 'text-koema-warn' : undefined}>{new Date(l.ts).toLocaleTimeString('pt-BR')} {l.texto}{'\n'}</span>)}</pre></>)}
        <p className="k-meta mt-2">Os registros do WhatsApp e do Telegram não aparecem aqui: podem conter mensagens de outras pessoas.</p>
    </div>;
}

export function Servicos() {
    const sv = useRota<{ unidades: Unidade[] | null; erro?: string }>('servicos', 15000), tm = useRota<{ timers: Timer[] | null }>('timers', 60000), so = useRota<{ sondas: Sonda[] }>('sondas');
    const us = sv.dado?.unidades ? daKoema(sv.dado.unidades) : null;
    const falhas = us?.filter((u) => u.estado === 'failed') ?? [];
    const timers = tm.dado?.timers?.filter((t) => t.da_koema) ?? null, prox = timers?.filter((t) => t.proximo).sort((a, b) => a.proximo! - b.proximo!)[0];
    const sondas = so.dado?.sondas, faltam = sondas?.filter((s) => !s.existe) ?? [];
    return <div>
        {!sv.dado ? <Carrega r={sv} oQue="os serviços" /> : us == null ? <Bloco titulo="Serviços da Koema" tom="vermelho" frase="O gerenciador de serviços deste computador não respondeu." />
            : <Bloco titulo="Serviços da Koema" tom={falhas.length ? 'vermelho' : 'verde'} frase={falhas.length ? `${plural(falhas.length, 'serviço parou', 'serviços pararam')} com falha: ${falhas.map((u) => curtoSvc(u.nome)).join(', ')}` : `${fraseRodando(us)}, nenhum com falha`}>
                <Detalhe rotulo={`Ver os ${us.length} serviços`}>
                    <ul>{[...us].sort((a, b) => Number(b.estado === 'failed') - Number(a.estado === 'failed') || a.nome.localeCompare(b.nome)).map((u) => { const [tom, frase] = fraseUnidade(u); return <li key={u.nome} className="k-rowline py-2">
                        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5"><Ponto tom={tom} /><span className="font-medium text-koema-text break-all">{curtoSvc(u.nome)}</span><span className="text-k-sm text-koema-muted">{frase}</span></p>
                        <p className="k-meta pl-[18px]">{[u.descricao, u.reinicios ? plural(u.reinicios, 'reinício', 'reinícios') : null, u.memoria_bytes ? `memória ${bytes(u.memoria_bytes)}` : null, u.ligada_no_boot === 'enabled' ? 'liga sozinho ao iniciar' : null, u.pid ? `processo ${u.pid}` : null].filter(Boolean).join(' · ')}</p>
                    </li>; })}</ul>
                </Detalhe>
            </Bloco>}
        {!tm.dado ? <Carrega r={tm} oQue="os agendamentos" /> : timers == null ? <Bloco titulo="Agendamentos" tom="vermelho" frase="Sem resposta do gerenciador de serviços." />
            : <Bloco titulo="Agendamentos" frase={prox ? `Próximo: ${prox.nome.replace(/\.timer$/, '')}, em ${quando(prox.proximo)}` : timers.length ? 'Nenhum com próxima execução marcada' : 'Nenhum agendamento da Koema'}>
                {timers.length > 0 && <Detalhe rotulo={timers.length === 1 ? 'Ver o agendamento' : `Ver os ${timers.length} agendamentos`}><ul>{timers.map((t) => <li key={t.nome} className="k-rowline py-2 text-k-sm">
                    <span className="font-medium text-koema-text">{t.nome.replace(/\.timer$/, '')}</span> <span className="text-koema-muted">roda {curtoSvc(t.dispara)} · próxima {quando(t.proximo)} · última {t.ultimo ? ha(t.ultimo) : 'nunca'}</span></li>)}</ul></Detalhe>}
            </Bloco>}
        {!sondas ? <Carrega r={so} oQue="o que está instalado" />
            : <Bloco titulo="O que está instalado" tom={faltam.length ? 'ambar' : 'verde'} frase={`${sondas.length - faltam.length} de ${sondas.length} peças presentes${faltam.length ? `; falta: ${faltam.map((s) => s.nome).join(', ')}` : ''}`}>
                <Detalhe rotulo="Ver a lista"><ul>{sondas.map((s) => <li key={s.nome} className="k-rowline py-1.5 flex items-center gap-2.5 text-k-sm"><Ponto tom={s.existe ? 'verde' : 'ambar'} /><span className="font-medium text-koema-text">{s.nome}</span><span className="text-koema-muted">{s.existe ? '' : 'não encontrado · '}serve para {s.para}</span></li>)}</ul></Detalhe>
            </Bloco>}
        {us && <Bloco titulo="Registros" frase="O que cada serviço escreveu, com busca e nível.">
            <Detalhe rotulo="Abrir os registros"><Registros servicos={us.map((u) => u.nome).filter((n) => !FORA_DOS_LOGS.test(n))} /></Detalhe>
        </Bloco>}
    </div>;
}

// ── Repositórios (Onda 17M, item 3): adicionar repositório (pasta local ou URL git; clonar só com confirmação),
// remover da lista sem apagar disco. Estado real vem do servidor; sem dado = carregando, nunca inventado.
interface Repo { nome: string; existe: boolean; erro?: string; caminho?: string; url?: string; ramo?: string; sem_commit?: number; atras?: number; a_frente?: number; de_terceiros?: number; commits?: { hash: string; autor: string; em: number; assunto: string; terceiro: boolean }[] }
export function Repositorios() {
    const r = useRota<{ repos: Repo[]; alerta: number; tom?: Tom; frase?: string }>('repos');
    const [adicionando, setAdicionando] = useState(false);
    const [modo, setModo] = useState<'local' | 'url'>('local');
    const [valor, setValor] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const falha = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);
    const campo = 'w-full min-h-[32px] px-2 py-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';

    const adicionar = async () => {
        if (!valor.trim()) return;
        setOcupado(true);
        try {
            const corpo = modo === 'local' ? { caminho: valor.trim() } : { url: valor.trim() };
            const d = await doisTempos<{ feito: string }>('repos/adicionar', corpo, (resumo) => confirma({
                titulo: modo === 'local' ? 'Adicionar este repositório?' : 'Clonar este repositório?',
                linhas: resumo.split('\n'), rotulo: modo === 'local' ? 'Adicionar' : 'Clonar e adicionar'
            }));
            if (d) { avisa(`${d.feito}.`); setAdicionando(false); setValor(''); r.denovo(); }
        } catch (e) { falha(e); }
        setOcupado(false);
    };
    const remover = (nome: string) => doisTempos<{ feito: string }>('repos/remover', { nome }, (resumo) => confirma({
        titulo: `Remover ${nome} da lista?`, linhas: [...resumo.split('\n'), 'O repositório NÃO será apagado do disco.'], rotulo: 'Remover da lista'
    })).then((d) => { if (d) { avisa(`${d.feito}.`); r.denovo(); } }, falha);

    if (!r.dado) return <Carrega r={r} oQue="os repositórios" />;
    const { repos, alerta } = r.dado;
    return <div>
        {/* onda 18c (P1-5): tom e frase vêm do servidor (pasta não encontrada = amarelo com a contagem; nunca verde com dado falso) */}
        <Bloco titulo="Código da Koema neste computador" tom={r.dado.tom ?? (alerta || repos.some((x) => !x.existe) ? 'ambar' : 'neutro')} frase={r.dado.frase ?? `${plural(repos.length, 'repositório', 'repositórios')}`} />

        {/* Adicionar repositório */}
        {!adicionando ? <button className="k-btn k-btn-primary w-full flex items-center justify-center gap-2 py-3 mb-4" onClick={() => setAdicionando(true)}>
            <Plus size={16} />Adicionar repositório
        </button> : <div className="k-card px-4 py-3 mb-4 space-y-3">
            <div className="flex items-center justify-between">
                <p className="font-semibold text-koema-text">Adicionar repositório</p>
                <button className="k-btn k-btn-sm k-btn-ghost" onClick={() => { setAdicionando(false); setValor(''); }}>Cancelar</button>
            </div>
            <div role="radiogroup" className="inline-flex w-fit p-0.5 rounded-k-md bg-koema-line/[0.07]">
                {([['local', 'Pasta local'], ['url', 'URL git']] as const).map(([id, label]) =>
                    <button type="button" key={id} role="radio" aria-checked={modo === id} onClick={() => { setModo(id); setValor(''); }}
                        className={`min-h-[30px] px-3 text-k-sm rounded-k-sm ${modo === id ? 'bg-koema-surface text-koema-text font-medium shadow-k1' : 'text-koema-muted hover:text-koema-text'}`}>
                        {label}
                    </button>)}
            </div>
            <Campo rotulo={modo === 'local' ? 'Caminho da pasta' : 'URL do repositório'} dica={modo === 'local' ? 'Caminho completo para uma pasta git neste computador.' : 'Endereço HTTPS ou SSH. O clone será feito na pasta padrão de trabalho.'}>
                <input maxLength={500} spellCheck={false} className={`${campo} mt-1`} value={valor} onChange={(e) => setValor(e.target.value)}
                    placeholder={modo === 'local' ? 'Cole aqui o caminho da pasta do projeto' : 'https://github.com/org/repo.git'} />
            </Campo>
            <div className="flex justify-end">
                <button className="k-btn k-btn-sm k-btn-primary" disabled={!valor.trim() || ocupado} onClick={() => void adicionar()}>
                    {ocupado ? 'Processando…' : modo === 'local' ? 'Adicionar' : 'Clonar e adicionar'}
                </button>
            </div>
        </div>}

        {/* Lista de repositórios */}
        {repos.map((x) => <section key={x.nome} className="k-rowline py-3">
            <div className="flex flex-wrap items-start gap-x-2.5 gap-y-1.5">
                <span className="min-w-0 flex-1 basis-[240px]">
                    <p className="flex flex-wrap items-center gap-x-2"><span className="font-medium text-koema-text">{x.nome}</span>
                        {!x.existe ? <Chip tom="ambar" ponto>pasta não encontrada</Chip> : x.erro ? <Chip tom="ambar" ponto>não deu para ler</Chip> : <span className="text-k-sm text-koema-muted">{[`ramo ${x.ramo || 'desconhecido'}`, x.sem_commit ? plural(x.sem_commit, 'arquivo mexido e não guardado', 'arquivos mexidos e não guardados') : 'nada por guardar', x.a_frente ? `${x.a_frente} à frente` : null, x.atras ? `${x.atras} atrás` : null].filter(Boolean).join(' · ')}</span>}</p>
                    {x.erro && <p className="text-k-sm text-koema-warn break-words" data-repo-erro>{x.erro}</p>}
                    {/* onda 18d (P2-7): caminho cru só atrás de "Ver detalhe" */}
                    {(x.caminho || x.url) && <Detalhe><p className="k-meta break-all">{x.caminho ? casa(x.caminho) : x.url}</p></Detalhe>}
                </span>
                <button className="k-btn k-btn-sm k-btn-ghost flex items-center gap-1" onClick={() => void remover(x.nome)}>
                    Remover
                </button>
            </div>
            {!!x.commits?.length && <Detalhe rotulo={x.commits.length === 1 ? 'Ver a última mudança' : `Ver as últimas ${x.commits.length} mudanças`}><ul>{x.commits.map((c) => <li key={c.hash} className="py-1 text-k-sm break-words">
                <span className="text-koema-text">{c.assunto}</span> <span className="k-meta">{c.autor} · {ha(c.em)} · <span className="font-mono">{c.hash}</span></span>{c.terceiro && <> <Chip tom="ambar">de outra pessoa</Chip></>}</li>)}</ul></Detalhe>}
        </section>)}
        <p className="k-meta mt-3">Leitura do que está no disco, sem consultar a internet: "atrás" vale para a última vez em que o repositório foi atualizado. Remover tira da lista mas não apaga nada do disco.</p>
    </div>;
}

// ── Conexões MCP
interface Servidor { nome: string; origem: string; tipo: string; programa: string | null; host: string | null }
const ORIGEM: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', opencode: 'opencode' };
const campoForm = 'w-full min-h-[32px] px-2 py-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';
const perguntaExata = (titulo: string, rotulo: string, perigo?: boolean) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo, perigo });

/** Adicionar uma conexão MCP ao Claude Code (rodada 10). O servidor valida, mostra o texto exato do que vai gravar, guarda uma cópia do
 *  arquivo antes e devolve o caminho de volta ("Desfazer"). Segredo não entra: variável de ambiente vai só pelo nome. */
function AdicionarMcp({ feito }: { feito: () => void }) {
    const est = useRota<{ escrita: boolean; simulado: boolean; desligadas?: { nome: string; linha: string; em: number | null }[] }>('o2/mcp/estado');
    const [aberto, setAberto] = useState(false), [f, setF] = useState({ nome: '', tipo: 'local', comando: '', args: '', variaveis: '', url: '' }), [volta, setVolta] = useState<{ nome: string; corpo: Record<string, unknown> } | null>(null);
    const [teste, setTeste] = useState<{ ok: boolean; frase: string } | null>(null);
    const muda = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setTeste(null); };
    const lista = (t: string, sep: RegExp) => t.split(sep).map((x) => x.trim()).filter(Boolean);
    const corpo = () => (f.tipo === 'remoto' ? { nome: f.nome.trim(), tipo: 'remoto', url: f.url.trim() } : { nome: f.nome.trim(), tipo: 'local', comando: f.comando.trim(), args: lista(f.args, /\n/), variaveis: lista(f.variaveis, /[\s,]+/) });
    const falha = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);
    // Esp. 1: testar (o servidor sonda sem executar nada) → resumo exato → confirmar → a conexão ENTRA DESLIGADA (só no app); ligar é outro clique
    const testa = () => manda<{ ok: boolean; frase: string }>('o2/mcp/testar', corpo()).then((d) => setTeste({ ok: d.ok, frase: d.frase }), falha);
    const adiciona = () => doisTempos<{ nome: string }>('o2/mcp/guardar', corpo(), perguntaExata('Guardar esta conexão desligada?', 'Guardar desligada'))
        .then((d) => { if (!d) return; avisa(`Conexão ${d.nome} guardada DESLIGADA. Nada mudou no Claude Code; para valer, clique em Ligar.`); setAberto(false); setTeste(null); setF({ ...f, nome: '', comando: '', args: '', variaveis: '', url: '' }); est.denovo(); }, falha);
    const liga = (nome: string) => doisTempos<{ nome: string; desfazer: { corpo: Record<string, unknown> } }>('o2/mcp/ligar', { nome }, perguntaExata('Adicionar esta conexão ao Claude Code?', 'Adicionar'))
        .then((d) => { if (!d) return; avisa(`Conexão ${d.nome} ligada: entrou na configuração do Claude Code e vale nas próximas sessões dele.`); setVolta({ nome: d.nome, corpo: d.desfazer.corpo }); est.denovo(); feito(); }, falha);
    const remove = (nome: string) => manda('o2/mcp/remover', { nome }).then(() => { avisa(`Conexão desligada ${nome} removida do app.`); est.denovo(); }, falha);
    const desfaz = () => doisTempos('o2/mcp/desfazer', volta!.corpo, perguntaExata('Desfazer a conexão adicionada?', 'Desfazer', true)).then((d) => { if (!d) return; avisa(`Desfeito: ${volta!.nome} saiu da configuração do Claude Code.`); setVolta(null); feito(); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    if (est.dado && !est.dado.escrita) return <p className="k-meta mt-3">Esta instância é só de verificação: adicionar conexão fica desligado aqui.</p>;
    return <section aria-label="Adicionar conexão" data-mcp-novo className="k-rowline py-3.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="min-w-0 flex-1 basis-[240px] text-k-sm text-koema-muted">Conexão nova entra desligada: fica guardada só neste app até você clicar em Ligar. Ligar grava na configuração do Claude Code, depois de mostrar o texto exato e guardar uma cópia do arquivo.</p>
            {volta && <button className="k-btn k-btn-sm" onClick={() => void desfaz()}>Desfazer “{volta.nome}”</button>}
            <button className={`k-btn k-btn-sm ${aberto ? '' : 'k-btn-primary'}`} aria-expanded={aberto} onClick={() => setAberto(!aberto)}>Adicionar conexão</button>
        </div>
        {aberto && <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void adiciona(); }}>
            <Campo rotulo="Nome"><input aria-label="Nome da conexão" required maxLength={80} className={`${campoForm} mt-1`} value={f.nome} placeholder="ex.: notas-locais" onChange={muda('nome')} /></Campo>
            <Campo rotulo="Onde roda"><select aria-label="Onde roda" className={`${campoForm} mt-1`} value={f.tipo} onChange={muda('tipo')}><option value="local">Neste computador (programa)</option><option value="remoto">Na internet (endereço)</option></select></Campo>
            {f.tipo === 'remoto' ? <div className="sm:col-span-2"><Campo rotulo="Endereço" dica="Só https. Endereço com chave ou senha embutida é recusado."><input aria-label="Endereço da conexão" required maxLength={300} className={`${campoForm} mt-1`} value={f.url} placeholder="https://…" onChange={muda('url')} /></Campo></div> : <>
                <Campo rotulo="Programa" dica="Um nome ou caminho, sem espaço."><input aria-label="Programa da conexão" required maxLength={200} className={`${campoForm} mt-1`} value={f.comando} placeholder="ex.: /usr/bin/node" onChange={muda('comando')} /></Campo>
                <Campo rotulo="Variáveis de ambiente (só os nomes)" dica="O valor não passa pelo app: fica a referência ${NOME}, lida do ambiente de quem abre o Claude Code."><input aria-label="Variáveis de ambiente, só os nomes" maxLength={400} className={`${campoForm} mt-1`} value={f.variaveis} placeholder="ex.: NOTAS_DIR" onChange={muda('variaveis')} /></Campo>
                <div className="sm:col-span-2"><Campo rotulo="Argumentos (um por linha)" dica="Vão como dado, sem shell. Chave ou token aqui é recusado."><textarea aria-label="Argumentos, um por linha" rows={3} maxLength={4000} className={`${campoForm} mt-1`} value={f.args} onChange={muda('args')} /></Campo></div></>}
            {teste && <p role="status" data-teste={teste.ok ? 'ok' : 'falhou'} className={`sm:col-span-2 text-k-sm ${teste.ok ? 'text-koema-text' : 'text-koema-warn'}`}>Teste: {teste.frase}</p>}
            <div className="sm:col-span-2 flex flex-wrap justify-end gap-2"><button type="button" className="k-btn k-btn-sm" onClick={() => setAberto(false)}>Cancelar</button><button type="button" className="k-btn k-btn-sm" onClick={() => void testa()}>Testar</button><button type="submit" className="k-btn k-btn-sm k-btn-primary">Conferir e adicionar</button></div>
        </form>}
        {!!est.dado?.desligadas?.length && <ul aria-label="Conexões desligadas" data-mcp-desligadas className="mt-3">{est.dado.desligadas.map((d) => <li key={d.nome} className="k-rowline py-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-k-sm">
            <span className="min-w-0 flex-1 basis-[220px]"><span className="text-koema-text break-all">{d.nome}</span> <Chip>desligada</Chip><span className="block k-meta break-words">{d.linha}</span></span>
            <button className="k-btn k-btn-sm" onClick={() => void liga(d.nome)}>Ligar “{d.nome}”</button><button className="k-btn k-btn-sm k-btn-danger" onClick={() => void remove(d.nome)}>Remover</button>
        </li>)}</ul>}
    </section>;
}

/** Conexões por agente (Claude Code, Codex, opencode): só leitura, nunca args/env/endereço inteiro (onda1/mcp.mjs). `onTrazer`, quando
 *  passado (onda30e, item 5 da auditoria onda29d), abre "Adicionar conexão (MCP)" em Personalizar já apontado para o arquivo daquele
 *  agente — a prévia dali faz a varredura e o cartão de veredito de verdade (servidor/conexoes/verificacao.mjs), ANTES de qualquer
 *  gravação; nada entra ligado. */
export function Mcp({ onTrazer }: { onTrazer?: (origem: string, caminho: string) => void } = {}) {
    const r = useRota<{ servidores: Servidor[]; por_origem: Record<string, number>; fontes?: Record<string, string> }>('mcp');
    if (!r.dado) return <Carrega r={r} oQue="as conexões" />;
    const { servidores, por_origem, fontes } = r.dado;
    return <div>
        <Bloco titulo="Conexões configuradas nos agentes" frase={`${plural(servidores.length, 'conexão configurada', 'conexões configuradas')}${Object.keys(por_origem).length ? `: ${Object.entries(por_origem).map(([o, n]) => `${n} no ${ORIGEM[o] || o}`).join(', ')}` : ''}`} />
        <McpLaco />
        <AdicionarMcp feito={r.denovo} />
        {Object.keys(por_origem).map((o) => <section key={o} className="k-rowline py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><p className="font-medium text-koema-text flex-1 min-w-0">{ORIGEM[o] || o}</p>
                {onTrazer && fontes?.[o] && <button className="k-btn k-btn-sm" data-trazer-origem={o} onClick={() => onTrazer(o, fontes[o])}>Trazer para a Koema</button>}</div>
            <ul className="mt-1">{servidores.filter((s) => s.origem === o).map((s) => <li key={s.nome} className="py-1 flex flex-wrap items-baseline gap-x-2.5 text-k-sm"><span className="text-koema-text break-all">{s.nome}</span>
                <span className="k-meta break-all">{s.tipo === 'remoto' ? `na internet${s.host ? ` · ${s.host}` : ''}` : `neste computador${s.programa ? ` · ${s.programa}` : ''}`}</span></li>)}</ul>
        </section>)}
        <p className="k-meta mt-3">A lista é a leitura dos arquivos de configuração (o app só escreve no do Claude Code, ao adicionar). Se cada conexão está respondendo agora não é medido aqui. "Trazer para a Koema" nunca copia valor de chave: variável de ambiente entra só pelo nome; se a conexão precisar de uma, cadastre o valor dela no Cofre antes de Ligar.</p>
    </div>;
}

// ── Habilidades (catálogo)
interface Item { tipo: string; nome: string; escopo?: string; categoria?: string; desc?: string; caminho?: string }
interface Catalogo { total?: number; por_tipo?: Record<string, number>; achados?: number; itens?: Item[] | null; indice_de?: number; sem_indice?: string } // tudo opcional: ponte antiga ou instância sem índice manda menos campos
interface Codeps { encontrada: boolean; declaradas?: string[]; curadas?: string[]; tematicas?: string[] }
const TIPO: Record<string, string> = { skill: 'habilidade', agent: 'agente', command: 'comando', plugin: 'plugin', rule: 'regra', mcp: 'conexão', workflow: 'fluxo', context: 'contexto', hook: 'gancho' };
const PLURAL: Record<string, string> = { conexão: 'conexões' };
/** "Adicionar habilidade" (rodada 10): instalar é baixar e instalar, e isso é decisão do dono. A tela monta o PEDIDO (nome, origem, por quê);
 *  confirmado o texto exato do servidor, ele vira uma decisão no painel. O pedido também pode ser copiado. Nada é baixado nem instalado aqui. */
function PedirHabilidade() {
    const [aberto, setAberto] = useState(false), [f, setF] = useState({ nome: '', origem: '', porque: '' }), [fim, setFim] = useState('');
    const muda = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
    const pedido = `Pedido de instalação de habilidade\nNome: ${f.nome.trim()}\nOrigem: ${f.origem.trim()}\nPor quê: ${f.porque.trim()}`, pronto = [f.nome, f.origem, f.porque].every((x) => x.trim().length >= 3);
    const registra = () => doisTempos<{ simulado: boolean; decisao: string | null }>('o2/habilidade/pedir', { nome: f.nome.trim(), origem: f.origem.trim(), porque: f.porque.trim() }, perguntaExata('Registrar o pedido como decisão?', 'Registrar no painel'))
        .then((d) => { if (!d) return; setFim(d.simulado ? 'Pedido anotado (SIMULADO: esta instância de ensaio não cria decisão de verdade).' : `Pedido registrado${d.decisao ? ` como ${d.decisao}` : ''}: ele espera você em “Precisa de você”. Nada foi baixado nem instalado.`); setAberto(false); setF({ nome: '', origem: '', porque: '' }); window.dispatchEvent(new Event('koema-vivo')); },
            (e) => avisa(`Não deu para registrar: ${erroLegivel(e)}. O pedido continua na tela: dá para copiar.`, true));
    const copia = () => navigator.clipboard.writeText(pedido).then(() => avisa('Pedido copiado.'), () => avisa('Não deu para copiar: selecione o texto do pedido e copie à mão.', true));
    return <section aria-label="Adicionar habilidade" data-habilidade-nova className="k-rowline pb-3.5 mb-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="min-w-0 flex-1 basis-[240px] text-k-sm text-koema-muted">Instalar habilidade é baixar e instalar: o app monta o pedido e ele vira decisão sua no painel. Nada é instalado por aqui.</p>
            <button className={`k-btn k-btn-sm ${aberto ? '' : 'k-btn-primary'}`} aria-expanded={aberto} onClick={() => { setAberto(!aberto); setFim(''); }}>Adicionar habilidade</button>
        </div>
        {fim && <p role="status" data-pedido-feito className="mt-2 text-k-sm text-koema-text">{fim}</p>}
        {aberto && <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void registra(); }}>
            <Campo rotulo="Nome da habilidade"><input aria-label="Nome da habilidade" required minLength={3} maxLength={80} className={`${campoForm} mt-1`} value={f.nome} onChange={muda('nome')} /></Campo>
            <Campo rotulo="Origem" dica="Onde ela está: endereço, repositório ou pasta."><input aria-label="Origem da habilidade" required minLength={3} maxLength={300} className={`${campoForm} mt-1`} value={f.origem} onChange={muda('origem')} /></Campo>
            <div className="sm:col-span-2"><Campo rotulo="Por quê"><input aria-label="Por que instalar" required minLength={3} maxLength={600} className={`${campoForm} mt-1`} value={f.porque} onChange={muda('porque')} /></Campo></div>
            {pronto && <pre data-pedido className="sm:col-span-2 k-term px-3 py-2 whitespace-pre-wrap break-words">{pedido}</pre>}
            <div className="sm:col-span-2 flex flex-wrap justify-end gap-2"><button type="button" className="k-btn k-btn-sm" onClick={() => setAberto(false)}>Cancelar</button>
                <button type="button" className="k-btn k-btn-sm" disabled={!pronto} onClick={() => void copia()}>Copiar o pedido</button><button type="submit" className="k-btn k-btn-sm k-btn-primary" disabled={!pronto}>Registrar como decisão</button></div>
        </form>}
    </section>;
}

// ── Oficina de habilidades (onda modelos, item 9): as habilidades CARREGADAS neste app, com a versão em vigor, o uso medido (quantas vezes a
// conversa abriu cada uma) e "Voltar à anterior" quando uma atualização guardou a versão de antes. Ligar, desligar e voltar pedem o texto do servidor.
interface Oficina { dias: number; habilidades: { nome: string; ligada: boolean; descricao: string | null; versao: { sha256: string; em: string | null }; anterior: { sha256: string; em: string | null } | null; uso: { total: number; no_periodo: number; ultima: number | null } }[] }
function OficinaHabilidades() {
    const r = useRota<Oficina>('pz/habilidades/uso'), itens = [...(r.dado?.habilidades ?? [])].sort((a, b) => (b.versao.em ?? '').localeCompare(a.versao.em ?? '')); // D1032: a mais recente primeiro
    if (!itens.length) return null; // sem habilidade carregada no app não há o que mostrar (o catálogo abaixo continua igual)
    const age = async (rota: string, nome: string, titulo: string, rotulo: string) => {
        try { const d = await doisTempos<{ feito: string }>(`pz/habilidades/${rota}`, { nome }, (resumo) => confirma({ titulo, linhas: resumo.split('\n'), rotulo })); if (d) { avisa(`${d.feito}.`); r.denovo(); } }
        catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); }
    };
    const dia = (em: string | null) => (em ? new Date(em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : 'data não registrada');
    return <section aria-label="Habilidades carregadas neste app" data-oficina className="k-card mb-4 px-4 py-3">
        <p className="text-k-sm font-semibold text-koema-text">Carregadas neste app</p>
        <p className="k-meta mt-0.5">Uso medido: quantas vezes a conversa abriu cada habilidade nos últimos {r.dado!.dias} dias. Ligada = a conversa pode ler, sempre como conteúdo de fora.</p>
        <ul className="mt-1">{itens.map((h) => <li key={h.nome} data-habilidade={h.nome} className="k-rowline py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="min-w-0 flex-1 basis-[240px]">
                <span className="flex flex-wrap items-center gap-x-2"><span className="font-medium text-koema-text break-all">{h.nome}</span><Chip tom={h.ligada ? 'verde' : 'neutro'}>{h.ligada ? 'ligada' : 'desligada'}</Chip></span>
                {h.descricao && <span className="block text-k-sm text-koema-muted k-clamp2">{h.descricao}</span>}
                <span data-uso className="k-meta block">{h.uso.no_periodo ? `aberta pela conversa ${plural(h.uso.no_periodo, 'vez', 'vezes')} em ${r.dado!.dias} dias · última ${ha(h.uso.ultima!)}` : `nenhuma leitura pela conversa em ${r.dado!.dias} dias`}{h.uso.total > h.uso.no_periodo ? ` · ${num(h.uso.total)} no total` : ''}</span>
                <span data-versao className="k-meta block">versão <span className="font-mono">{h.versao.sha256.slice(0, 8)}</span> de {dia(h.versao.em)}{h.anterior ? <> · anterior guardada: <span className="font-mono">{h.anterior.sha256.slice(0, 8)}</span> de {dia(h.anterior.em)}</> : ' · sem versão anterior guardada'}</span>
            </span>
            {h.anterior && <button className="k-btn k-btn-sm" onClick={() => void age('voltar', h.nome, `Voltar ${h.nome} à versão anterior?`, 'Voltar à anterior')}>Voltar à anterior</button>}
            <button className="k-btn k-btn-sm k-btn-ghost" onClick={() => void age(h.ligada ? 'desligar' : 'ligar', h.nome, h.ligada ? `Desligar ${h.nome}?` : `Ligar ${h.nome}?`, h.ligada ? 'Desligar' : 'Ligar')}>{h.ligada ? 'Desligar' : 'Ligar'}</button>
        </li>)}</ul>
    </section>;
}

export function Skills() {
    const [q, setQ] = useState(''), [mais, setMais] = useState(40);
    const termo = q.trim().length >= 2 ? q.trim() : '';
    const r = useRota<Catalogo>(`skills?limite=${mais}&q=${encodeURIComponent(termo)}`);
    const [aberta, setAberta] = useState<{ nome: string; d?: Codeps } | null>(null);
    const abre = (nome: string) => { if (aberta?.nome === nome) return setAberta(null); setAberta({ nome }); pega<Codeps>(`skills/codeps?nome=${encodeURIComponent(nome)}`).then((d) => setAberta((a) => (a?.nome === nome ? { nome, d } : a)), () => setAberta((a) => (a?.nome === nome ? { nome, d: { encontrada: false } } : a))); };
    const d = r.dado;
    return <div>
        <PedirHabilidade />
        <OficinaHabilidades />
        {d?.itens && !d.sem_indice && <label className="flex items-center gap-2 h-9 px-3 rounded-k-md bg-koema-line/[0.06] focus-within:outline focus-within:outline-2 focus-within:outline-koema-accent">
            <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setMais(40); }} placeholder="Buscar por nome ou descrição (muitas estão em inglês)" aria-label="Buscar no catálogo de habilidades" className="min-w-0 flex-1 bg-transparent outline-none text-koema-text placeholder:text-koema-faint" /></label>}
        {q.trim().length === 1 && <p className="k-meta mt-2">Digite pelo menos 2 letras para buscar.</p>}
        {!d ? <Carrega r={r} oQue="o catálogo" /> : !d.itens || d.sem_indice ? <Vazio erro acao={<button className="k-btn" onClick={r.denovo}>Tentar novamente</button>} titulo="Catálogo de habilidades indisponível" sub={`${d.sem_indice || 'o serviço local não mandou a lista de habilidades'}. As habilidades continuam funcionando onde já estão; só a lista não aparece aqui.`} /> : <>
            <p className="k-meta mt-2" role="status">{termo ? `${num(d.achados)} com “${termo}”, de ${num(d.total)} no catálogo` : `${num(d.total)} itens no catálogo: ${Object.entries(d.por_tipo || {}).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${num(n)} ${n === 1 ? TIPO[t] || t : PLURAL[TIPO[t]] || `${(TIPO[t] || t).replace(/s$/, '')}s`}`).join(', ')}`}{d.indice_de ? ` · índice de ${quando(d.indice_de)}` : ''}</p>
            {d.itens.length === 0 ? <Vazio titulo="Nada encontrado" sub="Tente outra palavra." /> : <ul className="mt-1">{d.itens.map((x, i) => <li key={`${x.tipo}${x.nome}${i}`} className="k-rowline">
                <button aria-expanded={aberta?.nome === x.nome} onClick={() => abre(x.nome)} className="w-full text-left py-2.5 hover:bg-koema-line/[0.04]">
                    <span className="flex flex-wrap items-baseline gap-x-2.5"><span className="font-medium text-koema-text break-all">{x.nome}</span><span className="k-meta">{[TIPO[x.tipo] || x.tipo, x.categoria, x.escopo].filter(Boolean).join(' · ')}</span></span>
                    {x.desc && <span className="block text-k-sm text-koema-muted k-clamp2">{x.desc}</span>}
                </button>
                {aberta?.nome === x.nome && <div className="pb-3 text-k-sm text-koema-muted">
                    {x.caminho && <p className="k-meta font-mono break-all">{casa(x.caminho)}</p>}
                    {!aberta.d ? <p>Lendo as ligações…</p> : !aberta.d.encontrada ? <p>Sem ligações registradas com outras habilidades.</p>
                        : ([['Encadeia com', aberta.d.declaradas], ['Mesma família', aberta.d.curadas], ['Tema próximo (não conferido)', aberta.d.tematicas]] as [string, string[] | undefined][]).filter(([, l]) => l?.length).map(([r2, l]) => <p key={r2} className="mt-1"><span className="text-koema-text">{r2}:</span> {l!.slice(0, 24).join(', ')}{l!.length > 24 ? ` e mais ${l!.length - 24}` : ''}</p>)}
                </div>}
            </li>)}</ul>}
            {d.itens.length < (d.achados ?? 0) && mais < 200 && <button className="k-btn mt-3" onClick={() => setMais((m) => Math.min(200, m + 80))}>Mostrar mais</button>}
            {d.itens.length < (d.achados ?? 0) && mais >= 200 && <p className="k-meta mt-3">Mostrando os 200 primeiros; refine a busca para ver os demais.</p>}
        </>}
        <p className="k-meta mt-3">O catálogo é só leitura. Instalar passa por “Adicionar habilidade”, que registra o pedido como decisão sua; o app não baixa nem instala.</p>
    </div>;
}

// ── Sobre
export function Sobre() {
    const r = useRota<{ nome: string; versao: string; node: string; sistema: string; arquitetura: string }>('sobre'), pv = useRota<{ texto: string | null; modificado?: number }>('proveniencia');
    const s = r.dado;
    return <div>
        <p className="text-k-sm text-koema-muted"><b className="font-semibold text-koema-text">Koema</b> · interface deste computador. {s && /^0\.0\.0$/.test(s.versao) ? 'Ainda não há número de versão: o que identifica o que está rodando é a data do build, mais abaixo.' : s ? `Versão ${s.versao}.` : ''}</p>
        {!s ? <Carrega r={r} oQue="os dados do app" /> : <dl className="mt-2">{([['Roda em', `${s.sistema} · ${s.arquitetura}`], ['Motor da interface', `Node ${s.node.replace(/^v/, '')}`]] as const).map(([k, v]) =>
            <div key={k} className="k-rowline flex flex-wrap justify-between gap-x-6 py-2.5"><dt className="text-koema-muted">{k}</dt><dd className="text-koema-text text-right">{v}</dd></div>)}</dl>}
        {pv.dado?.texto && <Detalhe rotulo="De onde veio o código (documento técnico, como está no repositório)" className="mt-2"><Md className="text-k-sm max-w-[72ch]">{pv.dado.texto}</Md></Detalhe>}
    </div>;
}

// ── Aviso no WhatsApp do próprio dono (D486). Nasce desligado; só liga com o número próprio informado pelo WhatsApp.
interface Avisos { ligado: boolean; hoje: number; teto_dia: number; espera_min: number; numero_proprio: boolean; escrita: boolean }
export function AvisoWhatsApp() {
    const r = useRota<Avisos>('inbox/avisos'), mods = useRota<{ mods: string[] }>('mods');
    const [mudando, setMudando] = useState(false);
    const a = r.dado, travada = !a || !a.escrita || (!a.numero_proprio && !a.ligado);
    const porque = !a ? (r.carregando ? 'Verificando…' : 'Sem resposta do serviço local: não dá para saber o estado do aviso.')
        : !a.escrita ? 'Esta instância é só de leitura: o aviso não pode ser ligado aqui.'
            : !a.numero_proprio ? 'Ainda não dá para ligar: o WhatsApp da Caixa de entrada não informou qual é o seu número. Sem isso o aviso não teria para onde ir.'
                : `Só para o seu número. No máximo 1 aviso por contato a cada ${a.espera_min} min e ${a.teto_dia} por dia. O aviso não cita a mensagem.`;
    const muda = async (ligado: boolean) => {
        if (ligado && !(await confirma({ titulo: 'Ligar o aviso no seu WhatsApp?', linhas: ['A Koema passa a mandar uma mensagem para o seu próprio número quando alguém escrever pedindo resposta.', `No máximo ${a?.teto_dia} por dia. O aviso diz quem escreveu, não o que escreveu.`], rotulo: 'Ligar o aviso' }))) return;
        setMudando(true);
        try { await manda('inbox/avisos', { ligado }); avisa(ligado ? 'Aviso ligado.' : 'Aviso desligado.'); r.denovo(); } catch (e) { avisa(`Não deu para mudar: ${(e as Error).message}`, true); }
        setMudando(false);
    };
    const guarda = mods.dado?.mods?.some((m) => semAcento(m).includes('guarda-saida'));
    return <div>
        <Linha titulo="Avisar no meu WhatsApp quando alguém pedir resposta" sub={porque}>
            {a?.ligado && <span className="k-meta whitespace-nowrap">{a.hoje} de {a.teto_dia} hoje</span>}
            <Chave rotulo="Avisar no meu WhatsApp quando alguém pedir resposta" ligada={!!a?.ligado} travada={travada || mudando} muda={muda} />
        </Linha>
        <Linha titulo="Resposta a contatos" sub="A Koema nunca responde sozinha: cada resposta é escrita ou aceita por você na Caixa de entrada e sai só depois de confirmar o texto e o destinatário.">
            <span className="text-k-sm text-koema-muted">{mods.dado ? (guarda ? 'Trava de saída instalada' : 'Trava de saída não encontrada') : ''}</span>
        </Linha>
    </div>;
}

// ── Rodada 10 · item 4: Reconectar o WhatsApp (F58a), Sentidos e voz (S15, F44, F45, F46), Perfil (S02) e Plugins (S17, F54)

// Reconectar = reiniciar o programa do WhatsApp deste computador (o que a Caixa de entrada usa). Com pareamento pendente não há botão:
// falta ler o código pelo celular, e isso é da pessoa.
// M1: nome e rótulo de estado vêm de `nomes.ts`, os mesmos da barra de estado.
export function ReconectarWhatsApp() {
    const r = useWaCaixa(), [indo, setIndo] = useState(false);
    const d = r.dado, [tom, rotulo] = estadoWaCaixa(r);
    const reconecta = async () => {
        setIndo(true);
        try { if (await doisTempos('o2/whatsapp/reconectar', {}, (resumo) => confirma({ titulo: 'Reconectar o WhatsApp?', linhas: [...resumo.split(/(?<=\.) /), 'Leva cerca de 40 segundos até voltar a “Pronto”. Não dá para desfazer um reinício.'], rotulo: 'Reconectar' }))) avisa('Reinício pedido. O estado se atualiza aqui sozinho.'); }
        catch (e) { avisa(`Não deu para reconectar: ${erroLegivel(e)}`, true); }
        setIndo(false); r.denovo();
    };
    const sub = !d ? (r.carregando ? 'Verificando…' : 'Sem resposta do serviço local: o estado da conexão é desconhecido.')
        : d.precisa_pareamento ? `Falta parear pelo celular: abra ${casa(d.qr_pagina)} neste computador e leia o código com o WhatsApp. Reconectar não resolve isso.`
            : !d.escrita ? 'Esta instância é só de leitura: reconectar fica desligado aqui.'
                : `É o programa que a Caixa de entrada usa para ler e enviar${d.desde ? `; neste estado desde ${quando(d.desde)}` : ''}. Reconectar reinicia só ele e reaproveita a sessão salva.`;
    return <Linha titulo={NOME.waCaixa} sub={sub}>
        <span role="status" data-estado-wa={d?.estado}><Chip tom={tom} ponto>{rotulo}</Chip></span>
        <button className="k-btn" disabled={!d || !d.escrita || d.precisa_pareamento || indo} onClick={reconecta}>Reconectar</button>
    </Linha>;
}

// Sentidos e voz. Uma linha por sentido: o que ligar faz (frase do servidor), o estado de agora e a chave. Ligar pede a confirmação do servidor.
export function SecaoSentidos() {
    const r = useSentidos(), sv = useRota<{ unidades: Unidade[] | null }>('servicos', 30000);
    if (!r.dado) return <Carrega r={r} oQue="os sentidos" />;
    const { sentidos, escrita } = r.dado, ligados = ORDEM_SENTIDOS.filter((id) => sentidos[id].ligado), fora = ORDEM_SENTIDOS.filter((id) => !sentidos[id].ligado && sentidos[id].indicador);
    const voz = sv.dado?.unidades?.find((u) => u.nome === 'koema-telegram-voz.service');
    return <div>
        <Bloco titulo="Agora" tom={ligados.length ? 'vermelho' : fora.length ? 'ambar' : 'neutro'}
            frase={ligados.length ? `Ligado por este app: ${ligados.map((id) => sentidos[id].nome).join(', ')}` : fora.length ? `Nada ligado por este app. Em uso por outro programa: ${fora.map((id) => sentidos[id].nome).join(', ')}` : 'Tudo desligado'} />
        {ORDEM_SENTIDOS.map((id) => { const s = sentidos[id], o = s.observado, Icone = ICONE_SENTIDO[id];
            const estado = `Estado: ${s.ligado ? `ligado desde ${hora(s.desde!)}` : s.indicador ? `desligado neste app, mas ${s.indicador}` : 'desligado'}.`;
            const captura = id === 'tela' && o?.ultima_captura?.em ? ` Última captura de tela por um agente: ${ha(o.ultima_captura.em)}, pela ferramenta ${o.ultima_captura.ferramenta}.` : '';
            return <div key={id} data-sentido={id} className="k-rowline flex flex-wrap items-center gap-x-6 gap-y-2 py-3.5">
                <Icone size={18} aria-hidden className="shrink-0 text-koema-muted" />
                <div className="min-w-0 flex-1 basis-[220px]"><p className="text-koema-text">{s.nome}</p>
                    <p className="k-meta">{id === 'camera' ? 'Ligar inicia o serviço da câmera após confirmação.' : 'Este interruptor só registra consentimento e mostra o aviso; não inicia escuta nem captura.'}</p>
                    <details className="k-detalhe"><summary>Detalhes técnicos</summary><p className="k-meta">{s.efeito}</p></details>
                    <p className={`text-k-sm ${s.ligado ? 'text-koema-danger' : s.indicador ? 'text-koema-warn' : 'text-koema-muted'}`}>{estado}{captura}</p></div>
                <Chave rotulo={`${s.nome}: ${s.ligado ? 'desligar' : 'ligar'}`} ligada={s.ligado} travada={!escrita} muda={(v) => (v ? ligaSentido(id, s.nome) : desligaSentido(id, s.nome))} />
            </div>; })}
        <Linha titulo="Voz: notas de voz do Telegram" sub="Transcreve as notas de voz que chegam pelo Telegram. Não usa o microfone deste computador e não é ligado nem desligado por aqui.">
            <span className="text-k-sm text-koema-muted">{!sv.dado ? '' : !voz ? 'serviço não encontrado' : voz.estado === 'active' ? 'no ar' : 'parado'}</span>
        </Linha>
        <p className="k-meta mt-4">{escrita ? 'O que você ligar aqui continua ligado quando o app abre de novo; desligar tira. O app nunca liga um sentido que você não ligou: só com o seu clique e a confirmação. Enquanto um estiver ligado, o aviso fica na faixa do topo de todas as telas; clicar nele desliga.' : 'Esta instância é só de leitura: os sentidos não podem ser ligados aqui.'}</p>
        <p className="k-meta mt-1">Estas permissões não iniciam ditado nem leitura em voz alta. Use os controles de voz acima ou o botão de ditado na Conversa. A câmera é o único destes interruptores que inicia um serviço.</p>
    </div>;
}

// Perfil de atividade: mapa de 52 semanas, sequências e as ações mais usadas, sobre o registro de eventos. Diz quantos dias o arquivo cobre.
interface PerfilD { dias: { dia: string; n: number }[] | null; total?: number; falhas?: number; dias_ativos?: number; sequencia_atual?: number; maior_sequencia?: number;
    top_acoes?: { nome: string; vezes: number }[]; por_superficie?: { nome: string; vezes: number }[]; desde?: number | null; fonte?: string | null }
const NIVEL = ['bg-koema-line/[0.07]', 'bg-koema-accent/30', 'bg-koema-accent/55', 'bg-koema-accent/80', 'bg-koema-accent'];
// ── Estatísticas (Onda 17M, item 4): dados reais de consumo e cotas. Tokens/custo por conta (Claude Code via logs
// em ~/.claude/projects, Codex via sessões em ~/.codex*), uso do motor local (tokens, GPU), disco. Cada número com
// fonte e data; sem fonte = "sem dado", nunca inventado. Atividade registrada continua acima.
interface ContaCC { conta: string; fonte: string; tokens_entrada: number; tokens_saida: number; cache_leitura: number; cache_escrita: number; respostas: number; custo_usd: number | null; custo_motivo: string | null; modelos: Record<string, number>; data: string | null; arquivos: number }
interface ConsumoDetalhado {
    calculando?: boolean; lido_em?: string; dias?: number;
    claude_code: { contas: ContaCC[]; regua?: string; tokens_entrada?: number | null; tokens_saida?: number | null; custo_usd?: number | null; dias: number; fonte?: string | null; data?: string | null; calculando?: boolean } | null;
    codex: { contas: { conta: string; fonte: string; sessoes: number; tokens: number | null; data: string | null }[]; sessoes?: number | null; tokens?: number | null; regua?: string; fonte?: string | null; data?: string | null; calculando?: boolean } | null;
    local: { modelos: { id: string; tokens_gerados: number | null; tokens_lidos: number | null }[]; gpu_pct: number | null; fonte: string | null; data: string | null } | null;
    disco: { usado_gb: number | null; total_gb: number | null; livre_gb?: number | null; dados_app_gb?: number | null; fonte: string | null; data: string | null } | null;
    cotas?: { motivo: string };
}
const quandoIso = (d?: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null);
// onda 18d (P2-7): pasta de configuração vira nome de gente ("~/.claude-8" → "conta 8"); o caminho fica atrás de "Ver detalhe"
const nomeConta = (c: string) => { const m = c.match(/^~\/\.(?:claude|codex)(?:-(.+))?$/); return m ? (m[1] ? `Conta ${m[1]}` : 'Conta principal') : c; };
// fonte técnica (pasta, endereço do motor) só atrás de "Ver detalhe"; à vista, só a data
const NumFonte = ({ v, un, fonte, data, sem = 'sem dado' }: { v: string | number | null; un?: string; fonte?: string | null; data?: string | null; sem?: string }) => (
    <div>
        {v == null ? <p className="text-k-sm text-koema-faint">{sem}</p> : <p className="text-koema-text"><span className="font-semibold">{typeof v === 'number' ? num(v) : v}</span>{un && <span className="text-k-xs font-medium text-koema-faint ml-1">{un}</span>}</p>}
        {data && <p className="k-meta text-k-xs">em {quandoIso(data) ?? data}</p>}
        {fonte && <Detalhe><p className="k-meta text-k-xs break-all">Fonte: {casa(fonte)}</p></Detalhe>}
    </div>
);
export function Perfil() {
    const r = useRota<PerfilD>('perfil');
    const c = useRota<ConsumoDetalhado>('consumo/detalhado', 4000); // relê sozinha enquanto a soma das transcrições roda em segundo plano
    if (!r.dado) return <Carrega r={r} oQue="o perfil" />;
    const p = r.dado;
    const cd = c.dado;
    // onda 18c (P1-4): consumo e cotas não dependem do registro de eventos: aparecem mesmo sem ele
    const consumo = <>
        {/* Consumo e cotas (item 4) */}
        <section aria-label="Consumo e cotas" className="mb-6 space-y-4">
            <h3 className="!text-k-md !font-semibold !tracking-normal text-koema-text">Consumo e cotas</h3>
            {cd?.calculando && <p role="status" className="text-k-sm text-koema-muted">Somando as conversas guardadas neste computador… os números abaixo crescem até terminar.</p>}
            {!cd ? <p role="status" className="text-k-sm text-koema-muted">{c.erro ? 'Sem resposta do serviço local: consumo indisponível agora.' : 'Lendo dados de consumo…'}</p> : <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Claude Code: uma linha por conta (pasta de configuração) */}
                <div className="k-card px-4 py-3 sm:col-span-2" data-consumo="claude">
                    <p className="k-label">Claude Code · últimos {cd.claude_code?.dias ?? cd.dias ?? 30} dias</p>
                    {!cd.claude_code ? <p className="text-k-sm text-koema-faint">sem dado: nenhuma pasta do Claude Code neste computador</p> : !cd.claude_code.contas.length ? <p className="text-k-sm text-koema-muted">Somando…</p>
                        : <ul className="mt-1">{cd.claude_code.contas.map((x) => <li key={x.conta} data-conta-consumo={x.conta} className="k-rowline py-2 flex flex-wrap items-baseline gap-x-5 gap-y-1">
                            <span className="min-w-[120px] font-medium text-koema-text">{nomeConta(x.conta)}</span>
                            <span className="text-k-sm"><b className="font-semibold text-koema-text">{num(x.tokens_saida)}</b> <span className="text-koema-muted">tokens escritos (saída)</span></span>
                            <span className="text-k-sm"><b className="font-semibold text-koema-text">{num(x.tokens_entrada + x.cache_leitura + x.cache_escrita)}</b> <span className="text-koema-muted">tokens lidos (entrada + cache)</span></span>
                            <span className="text-k-sm text-koema-muted">{plural(x.respostas, 'resposta', 'respostas')}</span>
                            <span className="text-k-sm">{x.custo_usd != null ? <><b className="font-semibold text-koema-text">US$ {num(x.custo_usd, 2)}</b> <span className="text-koema-muted">custo registrado</span></> : <span className="text-koema-faint">custo: sem dado</span>}</span>
                            <Detalhe rotulo="Ver detalhe" className="basis-full"><p className="k-meta break-words">Fonte: {casa(x.fonte)} · contado {cd.claude_code?.regua ?? 'por dia de cada resposta'} ({plural(x.arquivos, 'arquivo', 'arquivos')} mexidos no período) · última resposta: {quandoIso(x.data) ?? 'nenhuma'} · lidos = entrada {num(x.tokens_entrada)} + cache lido {num(x.cache_leitura)} + cache gravado {num(x.cache_escrita)}{x.custo_motivo ? ` · custo: ${x.custo_motivo}` : ''}</p>
                                {Object.keys(x.modelos).length > 0 && <p className="k-meta break-words">Por modelo (tokens escritos): {Object.entries(x.modelos).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${num(n)}`).join(' · ')}</p>}</Detalhe>
                        </li>)}</ul>}
                    {cd.cotas?.motivo && <p className="k-meta mt-1">Cota da assinatura: sem dado ({cd.cotas.motivo}).</p>}
                </div>
                {/* Codex */}
                <div className="k-card px-4 py-3" data-consumo="codex">
                    <p className="k-label">Codex · últimos {cd.dias ?? 30} dias</p>
                    {!cd.codex ? <p className="text-k-sm text-koema-faint">sem dado: nenhuma pasta de sessões do Codex neste computador</p> : <div className="space-y-1.5 mt-1">
                        {cd.codex.contas.map((x) => <div key={x.conta}><p className="text-k-sm font-medium text-koema-text">{nomeConta(x.conta)}</p>
                            <NumFonte v={x.sessoes} un={x.sessoes === 1 ? 'sessão' : 'sessões'} />
                            <NumFonte v={x.tokens} un="tokens no total (entrada + cache + saída)" sem="tokens: sem dado nas sessões" fonte={x.fonte} data={x.data} /></div>)}
                        {/* onda 18e (P2-8): unidade de cada linha dita na tela; o Codex não separa escritos de lidos, então não soma com o Claude Code */}
                        <p className="k-meta" data-unidade-codex>Unidade diferente da do Claude Code: aqui é o total de tokens de cada sessão, com cache, sem separar escritos de lidos. Não some com a linha de cima.</p>
                        {cd.codex.regua && <p className="k-meta" data-regua-codex>Contado {cd.codex.regua}.</p>}
                    </div>}
                </div>
                {/* Motor local */}
                <div className="k-card px-4 py-3">
                    <p className="k-label">Motor local</p>
                    {!cd.local ? <p className="text-k-sm text-koema-faint">sem dado</p> : <div className="space-y-1.5 mt-1">
                        {!cd.local.modelos.length ? <p className="text-k-sm text-koema-muted">Nenhum modelo carregado respondeu.</p>
                            : cd.local.modelos.map((m) => <p key={m.id} className="text-k-sm text-koema-text break-words"><span className="font-medium">{nomeModelo(m.id)}</span> · escreveu {num(m.tokens_gerados) ?? '—'} · leu {num(m.tokens_lidos) ?? '—'}</p>)}
                        <NumFonte v={null} sem="desde a última carga de cada modelo" fonte={cd.local.fonte} data={cd.local.data} />
                    </div>}
                </div>
                {/* Disco: largura inteira (sozinho em meia largura sobrava um buraco ao lado — onda 18d, P2-9) */}
                <div className="k-card px-4 py-3 sm:col-span-2">
                    <p className="k-label">Disco</p>
                    {!cd.disco ? <p className="text-k-sm text-koema-faint">sem dado</p> : <div className="space-y-1.5 mt-1">
                        <NumFonte v={cd.disco.usado_gb != null ? `${num(cd.disco.usado_gb, 1)} de ${num(cd.disco.total_gb, 1)} GB` : null} un="usados" />
                        <NumFonte v={cd.disco.dados_app_gb != null ? `${num(cd.disco.dados_app_gb, 2)} GB` : null} un="nos dados do app" sem="dados do app: sem dado" fonte={cd.disco.fonte} data={cd.disco.data} />
                    </div>}
                </div>
            </div>}
            <p className="k-meta">Cada número vem com fonte e data. "Sem dado" significa que a fonte não respondeu ou não existe; nunca é inventado.</p>
        </section>
    </>;
    if (!p.dias) return <div>{consumo}<div className="k-card"><Vazio titulo="Sem registro de atividade" sub="O arquivo de eventos da Koema não foi encontrado neste computador." /></div></div>;
    const teto = Math.max(1, ...p.dias.map((d) => d.n)), nivel = (n: number) => (n === 0 ? 0 : Math.min(4, 1 + Math.floor((4 * n) / (teto + 1))));
    const cobre = p.desde ? Math.max(1, Math.ceil((agoraMs() - p.desde) / 86400e3)) : 0, topo = p.top_acoes ?? [], maior = Math.max(1, ...topo.map((t) => t.vezes));
    const data = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
    return <div>
        {consumo}

        {/* Atividade registrada (existente) */}
        <Bloco titulo="Atividade registrada" frase={<><b className="font-semibold">{num(p.total ?? 0)}</b> ações em <b className="font-semibold">{plural(p.dias_ativos ?? 0, 'dia ativo', 'dias ativos')}</b>{p.falhas ? `, ${num(p.falhas)} com falha` : ''}</>}>
            <p className="k-meta" data-cobre={cobre}>O arquivo cobre {plural(cobre, 'dia', 'dias')}{p.desde ? ` (desde ${quando(p.desde)})` : ''}: o mapa tem 52 semanas, e o que vem antes disso aparece vazio porque não há registro, não porque não houve trabalho.</p>
        </Bloco>
        <Bloco titulo="Sequências" frase={<>Sequência atual: <b className="font-semibold">{plural(p.sequencia_atual ?? 0, 'dia', 'dias')}</b> seguidos · maior: <b className="font-semibold">{plural(p.maior_sequencia ?? 0, 'dia', 'dias')}</b></>} />
        <section className="k-rowline py-3.5">
            <p className="k-meta">Últimas 52 semanas, um quadrado por dia</p>
            <div role="img" aria-label={`Mapa de 52 semanas: ${p.dias_ativos ?? 0} dias com atividade, o mais cheio com ${num(teto)} ações`} data-mapa className="mt-2 grid grid-flow-col grid-rows-7 gap-[2px] max-w-[760px]" style={{ gridTemplateColumns: 'repeat(52, minmax(0, 1fr))' }}>
                {p.dias.map((d) => <span key={d.dia} data-n={d.n} title={`${data(d.dia)}: ${d.n ? plural(d.n, 'ação', 'ações') : 'sem registro'}`} className={`aspect-square rounded-[2px] ${NIVEL[nivel(d.n)]}`} />)}
            </div>
            <p className="k-meta mt-2 flex items-center gap-1.5 max-w-[760px]">{data(p.dias[0].dia)}/{p.dias[0].dia.slice(0, 4)} a {data(p.dias.at(-1)!.dia)}/{p.dias.at(-1)!.dia.slice(0, 4)}<span className="flex-1" />menos{NIVEL.map((c2) => <span key={c2} className={`w-2.5 h-2.5 rounded-[2px] ${c2}`} />)}mais</p>
        </section>
        <section className="k-rowline py-3.5">
            <p className="k-meta">Ferramentas mais usadas</p>
            {topo.length === 0 ? <p className="mt-1 text-k-sm text-koema-muted">Nenhuma ação registrada.</p> : <ol className="mt-1" data-topo>{topo.map((t) => <li key={t.nome} className="py-1 text-k-sm">
                <span className="flex items-baseline gap-3">
                <span className="min-w-0 flex-1 truncate text-koema-text" title={t.nome}>{FRASE[t.nome] || 'Outra ação'}</span><span className="shrink-0 text-koema-muted">{num(t.vezes)}</span></span>
                <span className="block h-1 mt-1 rounded-full bg-koema-line/[0.07]"><span className="block h-1 rounded-full bg-koema-accent/70" style={{ width: `${Math.max(2, (100 * t.vezes) / maior)}%` }} /></span></li>)}</ol>}
            {topo.length > 0 && <Detalhe rotulo="Detalhe técnico (nome de cada ação no registro)"><ul data-topo-tecnico>{topo.map((t) => <li key={t.nome} className="py-0.5 k-meta font-mono break-all">{t.nome} · {num(t.vezes)}</li>)}</ul></Detalhe>}
            {!!p.por_superficie?.length && <Detalhe rotulo="De onde vieram as ações"><ul>{p.por_superficie.map((s) => <li key={s.nome} className="py-0.5 text-k-sm"><span className="text-koema-text">{quem(s.nome)}</span> <span className="text-koema-muted">{num(s.vezes)}</span></li>)}</ul></Detalhe>}
        </section>
        <p className="k-meta mt-3">Contado sobre o registro de eventos deste computador. A consulta automática de decisões, de minuto em minuto, não entra na conta.</p>
        {p.fonte && <Detalhe><p className="k-meta font-mono break-all">{casa(p.fonte)}</p></Detalhe>}
    </div>;
}

// Plugins: as integrações que o gateway sonda (nome, tipo, porta, versão, no ar ou fora) e os serviços da Koema vivos agora.
interface Plugin { name: string; kind: string; port: number | null; up: boolean; version: string | null }
export function Plugins() {
    const r = useRota<{ plugins?: Plugin[]; error?: string }>('/api/plugins', 20000), sv = useRota<{ unidades: Unidade[] | null }>('servicos', 20000);
    const pl = r.dado?.plugins, noAr = pl?.filter((p) => p.up).length ?? 0;
    const todos = sv.dado?.unidades ? daKoema(sv.dado.unidades) : null, vivos = todos?.filter(rodando) ?? null;
    return <div>
        {!r.dado ? <Carrega r={r} oQue="as integrações" /> : !pl ? <Bloco titulo={`Integrações sondadas pelo ${NOME.central.toLowerCase()}`} tom="vermelho" frase={`O ${NOME.central.toLowerCase()} respondeu sem a lista${r.dado.error ? `: ${r.dado.error}` : '.'}`} />
            : <Bloco titulo={`Integrações sondadas pelo ${NOME.central.toLowerCase()}`} tom={noAr === pl.length ? 'verde' : noAr ? 'ambar' : 'neutro'} frase={pl.length ? `${noAr} de ${pl.length} no ar` : `Nenhuma integração informada pelo ${NOME.central.toLowerCase()}`}>
                {/* duas linhas fixas por integração (nome e estado; tipo e porta): o arranjo não muda com a largura */}
                <ul className="mt-1" data-plugins>{pl.map((p) => <li key={p.name} className="k-rowline py-2">
                    <p className="flex items-center gap-x-2.5"><Ponto tom={p.up ? 'verde' : 'neutro'} /><span className="min-w-0 font-medium text-koema-text break-words">{p.name}</span>{p.version && <span className="k-meta font-mono">{p.version}</span>}
                        <span className={`ml-auto shrink-0 text-k-sm ${p.up ? 'text-koema-ok' : 'text-koema-muted'}`}>{p.up ? 'no ar' : 'fora do ar'}</span></p>
                    <p className="pl-[18px] text-k-sm text-koema-muted">{[p.kind, p.port ? `porta ${p.port}` : null].filter(Boolean).join(' · ')}</p></li>)}</ul>
            </Bloco>}
        {!sv.dado ? <Carrega r={sv} oQue="os serviços" /> : vivos == null ? <Bloco titulo="Serviços da Koema rodando agora" tom="vermelho" frase="O gerenciador de serviços deste computador não respondeu." />
            : <Bloco titulo="Serviços da Koema rodando agora" frase={fraseRodando(todos!)}>
                {vivos.length > 0 && <Detalhe rotulo="Ver a lista"><ul data-vivos>{vivos.map((u) => <li key={u.nome} className="py-1 text-k-sm"><span className="font-medium text-koema-text break-all">{curtoSvc(u.nome)}</span> <span className="text-koema-muted">{[u.descricao, u.desde ? `desde ${quando(u.desde)}` : null].filter(Boolean).join(' · ')}</span></li>)}</ul></Detalhe>}
            </Bloco>}
        <p className="k-meta mt-3 flex flex-wrap items-center gap-x-3 gap-y-1"><span>Só leitura; confere sozinho a cada 20 s. O registro de cada serviço fica em Serviços e registros.</span>
            <button className="k-btn k-btn-sm" onClick={() => { r.denovo(); sv.denovo(); }}>Consultar agora</button></p>
    </div>;
}
