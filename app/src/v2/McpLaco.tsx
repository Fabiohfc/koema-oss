// Onda ação e extensões (item 7) · Conexões MCP "no laço": as que a conversa DO APP pode usar. Direção: para o dono; a única ação é ligar ou
// desligar sabendo o que roda; o destaque é o estado (conectada / caída). Nenhuma liga sozinha; cada ferramenta pede cartão na conversa até o
// dono marcar "só leitura" (com o texto do servidor). Nome e descrição de ferramenta vêm da conexão: só como texto.
// Onda 19d (seção 10): saúde por conexão (com sonda), recursos e prompts que ela anuncia, e as conexões por ENDEREÇO: cada uma pede
// consentimento próprio, com o aviso "dado sai da máquina", e a credencial (token ou login OAuth) vai para o cofre, nunca para a tela.
import { useRef, useState } from 'react';
import { manda, useRota, doisTempos, erroLegivel, ha, plural } from './api';
import { Chip, Detalhe, Campo, avisa, confirma } from './kit';

interface Ferramenta { nome: string; descricao: string; so_leitura: boolean; classe?: string; desligada?: string | null }
interface Saude { estado: 'saudável' | 'instável' | 'caída'; chamadas: number; falhas: number; ultima_ok: number | null; ultima_falha: number | null; ms: number | null }
interface Conexao { nome: string; estado: 'conectado' | 'caido'; motivo: string | null; desde: number; programa: string; ferramentas: Ferramenta[]; remota?: boolean; fora?: boolean; saude?: Saude;
    recursos?: { uri: string; nome: string; descricao: string; tipo: string }[]; prompts?: { nome: string; descricao: string; argumentos: string[] }[] }
interface Estado { conexoes: Conexao[]; disponiveis: { nome: string; programa: string }[]; remotas: string[]; nota: string }
interface Remota { nome: string; endereco: string | null; host?: string; local?: boolean; rotulo?: string; consentida?: boolean; credencial?: 'nenhuma' | 'token' | 'oauth'; login_em_curso?: boolean; invalida?: string; ligada: boolean }
const falha = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);
const pergunta = (titulo: string, rotulo: string, perigo?: boolean) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo, perigo });
const TOM_SAUDE = { 'saudável': 'verde', 'instável': 'ambar', 'caída': 'vermelho' } as const;
const campo = 'w-full h-8 px-2 mt-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';

/** Uma conexão por endereço: consentimento, credencial (cofre) e ligar. O token digitado é lido do campo no envio e o campo é esvaziado. */
function LinhaRemota({ x, liga, denovo }: { x: Remota; liga: (nome: string) => void; denovo: () => void }) {
    const token = useRef<HTMLInputElement>(null), cliente = useRef<HTMLInputElement>(null), [login, setLogin] = useState('');
    const age = (p: Promise<{ feito: string } | null>) => p.then((d) => { if (d) avisa(`${d.feito}.`); denovo(); }, (e) => { falha(e); denovo(); });
    const consente = (consentida: boolean) => age(doisTempos<{ feito: string }>('mcpc/remota/consentir', { nome: x.nome, consentida }, pergunta(`Consentir o uso de ${x.nome}?`, x.local ? 'Consentir' : 'Consentir: o dado sai da máquina', !x.local)));
    const guarda = () => age(manda<{ feito: string }>('mcpc/remota/token', { nome: x.nome, token: token.current?.value || '' }).then((d) => { if (token.current) token.current.value = ''; return d; }));
    const remove = () => age(doisTempos<{ feito: string }>('mcpc/remover', { nome: x.nome }, pergunta('Remover conexão?', 'Remover', true)));
    const entra = () => doisTempos<{ feito: string; url: string }>('mcpc/remota/oauth', { nome: x.nome, ...(cliente.current?.value.trim() ? { client_id: cliente.current.value.trim() } : {}) }, pergunta('Entrar com OAuth?', 'Entrar', true)).then((d) => { if (d) { setLogin(d.url); avisa(`${d.feito}.`); } denovo(); }, falha);
    if (x.invalida) return <li data-remota={x.nome} className="k-rowline py-2.5 text-k-sm"><span className="font-medium text-koema-text break-all">{x.nome}</span><span className="k-meta block break-words text-koema-warn">{x.invalida}</span></li>;
    return <li data-remota={x.nome} data-consentida={x.consentida ? 'sim' : 'nao'} className="k-rowline py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="min-w-0 flex-1 basis-[220px]"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium text-koema-text break-all">{x.nome}</span>
                <Chip tom={x.local ? 'neutro' : 'vermelho'}>{x.local ? 'nesta máquina' : 'dado sai da máquina'}</Chip>
                <Chip tom={x.ligada ? 'verde' : 'neutro'}>{x.ligada ? 'ligada' : x.consentida ? 'consentida, desligada' : 'sem consentimento'}</Chip></span>
                <span className="k-meta block break-all">{x.endereco} · credencial: {x.credencial === 'oauth' ? 'login OAuth, no cofre' : x.credencial === 'token' ? 'token, no cofre' : 'nenhuma'}</span></span>
            {!x.consentida ? <button className="k-btn k-btn-sm k-btn-primary" onClick={() => void consente(true)}>Consentir…</button>
                : <>{!x.ligada && <button className="k-btn k-btn-sm k-btn-primary" onClick={() => liga(x.nome)}>Ligar na conversa…</button>}<button className="k-btn k-btn-sm" onClick={() => void consente(false)}>Retirar consentimento</button></>}
        </div>
        <button type="button" className="k-btn k-btn-sm k-btn-danger mt-2" onClick={() => void remove()}>Remover conexão…</button>
        {x.consentida && <Detalhe rotulo="Credencial" className="mt-1">
            <form className="flex flex-wrap items-end gap-2.5" onSubmit={(e) => { e.preventDefault(); void guarda(); }}>
                <div className="min-w-0 flex-1 basis-[220px]"><Campo rotulo="Token de acesso" dica="Vai direto para o cofre e não volta para a tela."><input ref={token} type="password" autoComplete="off" spellCheck={false} aria-label={`Token de acesso de ${x.nome}`} maxLength={400} className={campo} /></Campo></div>
                <button type="submit" className="k-btn k-btn-sm">Guardar token</button>
                {x.credencial !== 'nenhuma' && <button type="button" className="k-btn k-btn-sm k-btn-danger" onClick={() => void age(manda<{ feito: string }>('mcpc/remota/token', { nome: x.nome, token: null }))}>Apagar credencial</button>}
            </form>
            <div className="flex flex-wrap items-end gap-2.5">
                <div className="min-w-0 flex-1 basis-[220px]"><Campo rotulo="Identificador de cliente (só se o serviço pedir)"><input ref={cliente} autoComplete="off" spellCheck={false} aria-label={`Identificador de cliente de ${x.nome}`} maxLength={200} className={campo} /></Campo></div>
                <button type="button" className="k-btn k-btn-sm" onClick={() => void entra()}>Entrar com OAuth…</button>
            </div>
            {login && <p role="status" data-login-oauth className="text-k-sm text-koema-text break-words">Login iniciado: <a className="text-koema-accent underline" href={login} target="_blank" rel="noreferrer">abrir a página de login do serviço</a>. Depois de entrar lá, o acesso vai sozinho para o cofre.</p>}
        </Detalhe>}
    </li>;
}

export default function McpLaco() {
    const r = useRota<Estado>('mcpc/estado', 5000), rem = useRota<{ atendidas: boolean; remotas: Remota[] }>('mcpc/remotas');
    if (!r.dado) return null; // instância só de verificação (sem a rota) ou ponte antiga: a seção fica como era
    const denovo = () => { r.denovo(); rem.denovo(); };
    const liga = (nome: string, porEndereco = false, rede = 'sem_rede') => doisTempos<{ feito: string }>('mcpc/ligar', { nome, ...(!porEndereco ? { rede } : {}) }, pergunta(`Ligar ${nome} para a conversa do app?`, porEndereco ? 'Ligar a conexão' : 'Ligar e rodar o programa', true)).then((d) => { if (d) avisa(`${d.feito}.`); denovo(); }, (e) => { falha(e); denovo(); });
    const desliga = (nome: string) => manda<{ feito: string }>('mcpc/desligar', { nome }).then((d) => { avisa(`${d.feito}.`); denovo(); }, falha);
    const remove = (nome: string) => doisTempos<{ feito: string }>('mcpc/remover', { nome }, pergunta('Remover conexão?', 'Remover', true)).then((d) => { if (d) avisa(d.feito); denovo(); }, falha);
    const sonda = (nome: string) => manda<{ feito: string }>('mcpc/testar', { nome }).then((d) => { avisa(`${d.feito}.`); r.denovo(); }, falha);
    const marca = (nome: string, f: Ferramenta) => doisTempos<{ feito: string }>('mcpc/so-leitura', { nome, ferramenta: f.nome, so_leitura: !f.so_leitura }, pergunta(`Marcar ${f.nome} como só leitura?`, 'Marcar como só leitura', true)).then((d) => { if (d) avisa(`${d.feito}.`); r.denovo(); }, falha);
    const habilita = (nome: string, f: Ferramenta) => doisTempos<{ feito: string }>('mcpc/ferramenta/habilitar', { nome, ferramenta: f.nome, habilitada: Boolean(f.desligada) }, pergunta(`Rever ${f.nome}?`, 'Habilitar com cartão', true)).then((d) => { if (d) avisa(d.feito); r.denovo(); }, falha);
    const { conexoes, disponiveis, remotas } = r.dado, porEndereco = rem.dado?.atendidas ? rem.dado.remotas : null;
    return <section aria-label="Conexões que a conversa do app pode usar" data-mcp-laco className="k-card px-4 py-3 mb-4">
        <p className="text-k-sm font-semibold text-koema-text">Na conversa do app</p>
        <p className="k-meta mt-0.5">Conexão ligada aqui oferece as ferramentas dela à conversa. Nenhuma liga sozinha (ao reiniciar o app, todas voltam desligadas). Cada ferramenta pede cartão; o que ela devolve entra como conteúdo de fora.</p>
        {!conexoes.length && !disponiveis.length && !porEndereco?.length && <div data-mcp-vazio className="mt-3 rounded-k-lg border border-dashed border-koema-line/25 px-4 py-8 text-center">
            <p className="text-k-md font-medium text-koema-text">Nenhuma conexão guardada no app</p>
            <p className="mt-1 text-k-sm text-koema-muted">Guarde uma em Personalizar: ela entra desligada e só liga com o seu sim.</p>
            <a href="#/config/personalizar?aba=conexoes&sub=seus" className="k-btn k-btn-primary mt-4 inline-flex">Adicionar conexão</a></div>}
        <ul className="mt-1">
            {conexoes.map((c) => <li key={c.nome} data-conexao={c.nome} data-estado={c.estado} className="k-rowline py-2.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className="min-w-0 flex-1 basis-[220px]"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium text-koema-text break-all">{c.nome}</span><Chip tom={c.estado === 'conectado' ? 'verde' : 'vermelho'} ponto>{c.estado === 'conectado' ? 'conectada' : 'caída'}</Chip>
                        {c.saude && c.estado === 'conectado' && <span data-saude={c.saude.estado}><Chip tom={TOM_SAUDE[c.saude.estado]}>{c.saude.estado}</Chip></span>}
                        {c.fora && <Chip tom="vermelho">dado sai da máquina</Chip>}</span>
                        <span className="k-meta block break-all">{c.estado === 'conectado' ? `${c.remota ? 'endereço' : 'programa'} ${c.programa} · ligada ${ha(c.desde)} · ${plural(c.ferramentas.length, 'ferramenta', 'ferramentas')}` : `caiu: ${c.motivo}`}</span>
                        {c.saude && c.estado === 'conectado' && <span className="k-meta block break-words">{c.saude.chamadas ? `${plural(c.saude.chamadas, 'chamada', 'chamadas')}, ${plural(c.saude.falhas, 'falha', 'falhas')}` : 'nenhuma chamada ainda'}{c.saude.ms != null ? ` · última resposta em ${c.saude.ms} ms` : ''}{c.saude.ultima_falha ? ` · última falha ${ha(c.saude.ultima_falha)}` : ''}</span>}</span>
                    {c.estado === 'conectado' && <button className="k-btn k-btn-sm" onClick={() => void sonda(c.nome)}>Testar agora</button>}
                    {c.estado === 'caido' && <button className="k-btn k-btn-sm" onClick={() => void liga(c.nome, !!c.remota)}>Ligar de novo…</button>}
                    <button className="k-btn k-btn-sm" onClick={() => void desliga(c.nome)}>{c.estado === 'conectado' ? 'Desligar' : 'Tirar da lista'}</button>
                </div>
                {c.estado === 'conectado' && c.ferramentas.length > 0 && <Detalhe rotulo={`Ferramentas (${c.ferramentas.filter((f) => f.so_leitura).length} sem cartão)`} className="mt-1"><ul>{c.ferramentas.map((f) => <li key={f.nome} data-ferramenta={f.nome} className="py-1 flex flex-wrap items-baseline gap-x-2.5 text-k-sm">
                    <span className="font-mono text-koema-text break-all">{f.nome}</span><Chip tom={f.so_leitura ? 'ambar' : 'neutro'}>{f.so_leitura ? 'só leitura: sem cartão' : 'pede cartão'}</Chip>
                    {f.classe ? <><Chip>{f.desligada ? 'desligada' : f.classe}</Chip>{(f.desligada || f.classe === 'escrita') && <button className="k-btn k-btn-sm" onClick={() => void habilita(c.nome, f)}>{f.desligada ? 'Rever e habilitar…' : 'Desabilitar'}</button>}{f.desligada && <span className="basis-full k-meta">{f.desligada}</span>}</> : <button className="text-k-xs text-koema-accent underline" onClick={() => void marca(c.nome, f)}>{f.so_leitura ? 'Voltar a pedir cartão' : 'Marcar só leitura…'}</button>}
                    {f.descricao && <span className="basis-full k-meta break-words">descrição dada pela conexão: {f.descricao}</span>}</li>)}</ul></Detalhe>}
                {c.estado === 'conectado' && !!c.recursos?.length && <Detalhe rotulo={`Recursos (${c.recursos.length})`} className="mt-1"><ul data-recursos>{c.recursos.map((x) => <li key={x.uri} className="py-1 text-k-sm">
                    <span className="text-koema-text break-words">{x.nome || x.uri}</span>{x.tipo && <span className="k-meta ml-2">{x.tipo}</span>}<span className="k-meta block break-all">{x.uri}{x.descricao ? ` · ${x.descricao}` : ''}</span></li>)}</ul>
                    <p className="k-meta">Lista anunciada pela conexão (texto de fora). O app mostra o que existe; não lê o conteúdo dos recursos.</p></Detalhe>}
                {c.estado === 'conectado' && !!c.prompts?.length && <Detalhe rotulo={`Prompts (${c.prompts.length})`} className="mt-1"><ul data-prompts>{c.prompts.map((x) => <li key={x.nome} className="py-1 text-k-sm">
                    <span className="font-mono text-koema-text break-all">{x.nome}</span>{x.argumentos.length > 0 && <span className="k-meta ml-2">argumentos: {x.argumentos.join(', ')}</span>}{x.descricao && <span className="k-meta block break-words">{x.descricao}</span>}</li>)}</ul>
                    <p className="k-meta">Lista anunciada pela conexão (texto de fora). O app mostra o que existe; não envia prompt de conexão ao modelo.</p></Detalhe>}
            </li>)}
            {disponiveis.map((d) => <li key={d.nome} data-conexao={d.nome} data-estado="desligada" className="k-rowline py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="min-w-0 flex-1 basis-[220px]"><span className="flex flex-wrap items-center gap-x-2"><span className="font-medium text-koema-text break-all">{d.nome}</span><Chip>desligada</Chip></span><span className="k-meta block break-all">programa {d.programa}</span></span>
                <button className="k-btn k-btn-sm" onClick={() => void liga(d.nome)}>Ligar na conversa…</button><button className="k-btn k-btn-sm k-btn-danger" onClick={() => void remove(d.nome)}>Remover…</button>
                <details className="basis-full k-detalhe"><summary>Rede do programa</summary><p>Por padrão, sem internet na proteção Linux. Sem essa proteção, o aviso aparece antes de ligar. Não há permissão por site para programas locais.</p><button className="k-btn k-btn-danger" onClick={() => void liga(d.nome, false, 'livre')}>Ligar com rede liberada, após conferir o risco…</button></details></li>)}
        </ul>
        {porEndereco && porEndereco.length > 0 && <div data-mcp-remotas className="mt-2 pt-2 border-t border-koema-line/[0.07]">
            <p className="k-label">Por endereço</p>
            <p className="k-meta mt-0.5">Conexão que fica em outro computador recebe os argumentos de cada chamada: o dado sai desta máquina. Nasce sem consentimento, e conversa confidencial nunca a usa.</p>
            <ul className="mt-1">{porEndereco.map((x) => <LinhaRemota key={x.nome} x={x} liga={(n) => void liga(n, true)} denovo={denovo} />)}</ul>
        </div>}
        {!porEndereco && remotas.length > 0 && <p className="k-meta mt-1">Conexão por endereço não é atendida pela conversa do app: {remotas.join(', ')}.</p>}
    </section>;
}
