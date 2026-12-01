import { useEffect, useRef, useState } from 'react';
import { manda, pega, doisTempos, useRota, erroLegivel, ha } from './api';
import { avisa, confirma, Campo, Chip } from './kit';
import { consumirMcpDePacote, lerMcpDePacote } from './passagensDePacote';

const campo = 'w-full min-w-0 rounded-k-sm bg-koema-line/[0.07] px-3 py-2 text-k-sm text-koema-text';
const pergunta = (resumo: string) => confirma({ titulo: 'Conferir a conexão', linhas: resumo.split('\n'), rotulo: 'Confirmar', perigo: true });
const falha = (e: unknown) => avisa(erroLegivel(e), true);
export interface CartaoConexao { o_que_e: string; pode_ler: string; pode_mudar: string; para_onde: string; quarentena?: string; riscos: string[]; desfecho: string; o_que_mudaria?: string | null }
export function CartaoVerificacao({ cartao }: { cartao: CartaoConexao }) {
    return <div className="k-card p-4 space-y-2 text-k-sm break-words" data-verificacao>
        <p className="font-semibold text-koema-text">{cartao.desfecho}</p>
        <p><strong>O que é:</strong> {cartao.o_que_e}</p><p><strong>Lê:</strong> {cartao.pode_ler}</p>
        <p><strong>Pode mudar:</strong> {cartao.pode_mudar}</p><p><strong>Para onde vai:</strong> {cartao.para_onde}</p>
        {cartao.quarentena && <p className="k-meta">{cartao.quarentena}</p>}
        {cartao.riscos.length > 0 && <ul className="list-disc pl-5">{cartao.riscos.map((r, i) => <li key={i}>{r}</li>)}</ul>}
        {cartao.o_que_mudaria && <p>{cartao.o_que_mudaria}</p>}
    </div>;
}

interface Proposta { achou: boolean; preset_api?: string; proximo_passo: string; proposta?: { nome: string; o_que_faz: string; precisa: string[]; estado: string; definicao?: { nome: string; tipo: string; url?: string; comando?: string; args?: string[] }; bloco?: { mcpServers: Record<string, unknown> } } }
export function ConectarServico() {
    const [servico, setServico] = useState(''), [proposta, setProposta] = useState<Proposta | null>(null), [ocupado, setOcupado] = useState(false);
    const guardar = async () => {
        const p = proposta?.proposta, d = p?.definicao;
        const bloco = p?.bloco ?? (d ? { mcpServers: { [d.nome]: d.tipo === 'remoto' ? { url: d.url } : { command: d.comando, args: d.args } } } : null);
        if (!bloco) return;
        setOcupado(true);
        try { const r = await doisTempos<{ feito: string }>('pz/mcp/carregar', { bloco: JSON.stringify(bloco), escolhidos: Object.keys(bloco.mcpServers) }, pergunta); if (r) avisa(`${r.feito}. Agora consinta, entre e ligue na lista abaixo; depois teste.`); } catch (e) { falha(e); } finally { setOcupado(false); }
    };
    return <section className="space-y-3" aria-label="Conectar um serviço">
        <h3 className="text-k-md font-semibold">Conectar um serviço</h3>
        <form className="flex flex-wrap gap-2 items-end" onSubmit={(e) => { e.preventDefault(); setOcupado(true); void pega<Proposta>(`mcpc/conectar?servico=${encodeURIComponent(servico)}`).then(setProposta, falha).finally(() => setOcupado(false)); }}>
            <div className="flex-1 min-w-0 basis-48"><Campo rotulo="Qual serviço você quer usar?"><input className={campo} value={servico} onChange={(e) => setServico(e.target.value)} placeholder="Nome do serviço" maxLength={100} required /></Campo></div>
            <button className="k-btn k-btn-primary" disabled={ocupado}>Buscar conexão</button>
        </form>
        {proposta && <div className="k-card p-4 space-y-2 text-k-sm" role="status">
            {proposta.proposta && <><p className="font-semibold">{proposta.proposta.nome} · {proposta.proposta.estado}</p><p>{proposta.proposta.o_que_faz}</p><p>Precisa de: {proposta.proposta.precisa.join('; ')}.</p></>}
            <p>{proposta.proximo_passo}</p>
            {(proposta.proposta?.definicao || proposta.proposta?.bloco) && <button className="k-btn" disabled={ocupado} onClick={() => void guardar()}>Guardar proposta…</button>}
            {(!proposta.achou || proposta.preset_api) && <a href="#conectar-api" className="k-btn inline-flex">Conectar uma API</a>}
        </div>}
    </section>;
}

interface OAuthConfig { preset?: string; fluxo?: string; client_id?: string; escopos?: string[]; authorization_endpoint?: string; token_endpoint?: string; device_authorization_endpoint?: string }
interface Entrada { nome: string; base: string; documento: unknown; auth: { tipo: string; em?: string; nome?: string; oauth?: OAuthConfig } }
interface ApiConexao { nome: string; titulo?: string; auth: string; ultimo_uso?: string; ultimo_teste?: { ok: boolean }; operacoes: { id: string; metodo: string; caminho: string; classe: string; desligada?: string | null }[]; verificacao?: { cartao: CartaoConexao; decisao: string } }
export function ConectarApi() {
    const lista = useRota<{ conectores: ApiConexao[] }>('mcpc/api/lista', 8000), presets = useRota<{ presets: Record<string, Entrada> }>('mcpc/api/presets');
    const [nome, setNome] = useState(''), [base, setBase] = useState(''), [doc, setDoc] = useState(''), [tipo, setTipo] = useState('nenhuma'), [chave, setChave] = useState('X-API-Key'), [em, setEm] = useState('header');
    const [cfg, setCfg] = useState<OAuthConfig>({ fluxo: 'authorization_code' }), segredo = useRef<HTMLInputElement>(null), segredoCliente = useRef<HTMLInputElement>(null);
    const [previa, setPrevia] = useState<{ verificacao: CartaoConexao; veredito: string; anulavel?: boolean } | null>(null), [urlDoc, setUrlDoc] = useState(''), [login, setLogin] = useState<{ url?: string; codigo?: string } | null>(null), [ocupado, setOcupado] = useState(false);
    const [resultado, setResultado] = useState('');
    const entrada = (): Entrada => ({ nome, base, documento: doc, auth: { tipo, ...(tipo === 'chave' ? { nome: chave, em } : {}), ...(tipo === 'oauth2' ? { oauth: cfg } : {}) } });
    const age = async (fn: () => Promise<{ feito?: string; url?: string; codigo?: string } | null>) => {
        setOcupado(true); try { const r = await fn(); if (r) { setResultado(r.feito || 'Concluído.'); if (r.url) setLogin(r); lista.denovo(); } } catch (e) { setResultado(erroLegivel(e)); } finally { setOcupado(false); }
    };
    const usarPreset = (id: string) => { const p = presets.dado?.presets[id]; if (p) { setNome(p.nome); setBase(p.base); setDoc(JSON.stringify(p.documento, null, 2)); setTipo(p.auth.tipo); setCfg(p.auth.oauth ?? {}); setPrevia(null); } };
    return <section id="conectar-api" aria-label="Conectar uma API" className="space-y-3 min-w-0">
        <h3 className="text-k-md font-semibold">Conectar uma API</h3>
        <p className="k-meta">Use o documento da API ou um exemplo da resposta. O app confere as operações antes de criar. O que escreve nasce desligado.</p>
        <div className="flex flex-wrap gap-2">{Object.keys(presets.dado?.presets ?? {}).map((id) => <button key={id} className="k-btn k-btn-sm" onClick={() => usarPreset(id)}>{id === 'microsoft' ? 'Microsoft Graph' : 'Google APIs'}</button>)}</div>
        <details className="k-detalhe"><summary>Nova API</summary><form className="space-y-3 mt-3" onChange={() => setPrevia(null)} onSubmit={(e) => { e.preventDefault(); void age(async () => { const r = await manda<{ verificacao: CartaoConexao; veredito: string }>('mcpc/api/previa', entrada()); setPrevia(r); return { feito: r.veredito === 'nao_ligo' ? 'Não ligo esta API. O motivo está no cartão.' : 'Confira o cartão. Criar exige seu clique.' }; }); }}>
            <Campo rotulo="Nome da conexão"><input className={campo} value={nome} onChange={(e) => setNome(e.target.value)} pattern="[a-z0-9][a-z0-9-]{1,39}" placeholder="sistema-de-pedidos" required /></Campo>
            <Campo rotulo="Endereço-base"><input className={campo} value={base} onChange={(e) => setBase(e.target.value)} placeholder="Endereço da API" required /></Campo>
            <Campo rotulo="Buscar documento de um endereço"><div className="flex flex-wrap gap-2"><input aria-label="Endereço do documento" className={`${campo} flex-1 basis-40`} value={urlDoc} onChange={(e) => setUrlDoc(e.target.value)} /><button type="button" className="k-btn" disabled={ocupado || !urlDoc} onClick={() => void age(async () => { const r = await doisTempos<{ documento: string; feito: string }>('mcpc/api/documento', { url: urlDoc }, pergunta); if (r) setDoc(r.documento); return r; })}>Buscar documento…</button></div></Campo>
            <Campo rotulo="Documento OpenAPI, Swagger ou exemplos (JSON)"><textarea className={`${campo} min-h-40 font-mono`} value={doc} onChange={(e) => setDoc(e.target.value)} required placeholder={'{"exemplos":[{"metodo":"GET","caminho":"/pedidos"}]}'} /></Campo>
            <input aria-label="Enviar documento da API" className="max-w-full text-k-sm" type="file" accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f && f.size <= 2_000_000) void f.text().then(setDoc); else setResultado('Envie um arquivo JSON de até 2 MB.'); }} />
            <Campo rotulo="Autenticação"><select className={campo} value={tipo} onChange={(e) => setTipo(e.target.value)}>{[['nenhuma', 'Nenhuma'], ['chave', 'Chave de API'], ['bearer', 'Token Bearer'], ['basic', 'Usuário e senha (Basic)'], ['oauth2', 'Entrar com OAuth2 / OIDC']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Campo>
            {tipo === 'chave' && <div className="flex flex-wrap gap-2"><input aria-label="Nome da chave de API" className={`${campo} flex-1 basis-40`} value={chave} onChange={(e) => setChave(e.target.value)} /><select className={campo} value={em} onChange={(e) => setEm(e.target.value)}><option value="header">No cabeçalho</option><option value="query">Na query (pode aparecer nos logs do serviço)</option></select></div>}
            {!['nenhuma', 'oauth2'].includes(tipo) && <Campo rotulo={tipo === 'basic' ? 'Credencial (usuário:senha)' : 'Chave ou token'}><input ref={segredo} className={campo} type="password" autoComplete="off" /></Campo>}
            {tipo === 'oauth2' && <div className="space-y-2">
                <Campo rotulo="Fluxo de login"><select className={campo} value={cfg.fluxo ?? 'authorization_code'} onChange={(e) => setCfg({ ...cfg, fluxo: e.target.value })}><option value="authorization_code">Código de autorização + PKCE</option><option value="device_code">Código de dispositivo</option><option value="client_credentials">Credenciais de aplicativo</option></select></Campo>
                {(['client_id', 'authorization_endpoint', 'token_endpoint', 'device_authorization_endpoint'] as const).map((k) => <Campo key={k} rotulo={{ client_id: 'Identificador do cliente', authorization_endpoint: 'Endereço de autorização', token_endpoint: 'Endereço de tokens', device_authorization_endpoint: 'Endereço de código de dispositivo' }[k]}><input className={campo} value={cfg[k] ?? ''} onChange={(e) => setCfg({ ...cfg, [k]: e.target.value })} /></Campo>)}
                <Campo rotulo="Escopos (separados por espaço)"><input className={campo} value={cfg.escopos?.join(' ') ?? ''} onChange={(e) => setCfg({ ...cfg, escopos: e.target.value.split(/\s+/).filter(Boolean) })} /></Campo>
            </div>}
            <button className="k-btn" disabled={ocupado}>Inspecionar e verificar</button>
        </form></details>
        {previa && <><CartaoVerificacao cartao={previa.verificacao} />{previa.veredito !== 'nao_ligo' && <button disabled={ocupado} className="k-btn k-btn-primary" onClick={() => void age(async () => { try { return await doisTempos<{ feito: string }>('mcpc/api/criar', { ...entrada(), segredo: segredo.current?.value }, pergunta); } finally { if (segredo.current) segredo.current.value = ''; } })}>Criar conexão…</button>}</>}
        {previa?.veredito === 'nao_ligo' && previa.anulavel && <button className="k-btn k-btn-danger" disabled={ocupado} onClick={() => void age(async () => { try { return await doisTempos('mcpc/api/criar', { ...entrada(), segredo: segredo.current?.value, aceito_risco: true }, pergunta); } finally { if (segredo.current) segredo.current.value = ''; } })}>Rever riscos e confirmar novamente…</button>}
        {tipo === 'oauth2' && <Campo rotulo="Credencial do cliente, só se o serviço exigir"><input ref={segredoCliente} className={campo} type="password" autoComplete="off" /></Campo>}
        {resultado && <p role="status" className="text-k-sm break-words">{resultado}</p>}
        {login?.url && <p className="text-k-sm break-words"><a href={login.url} target="_blank" rel="noreferrer" className="underline text-koema-accent">Abrir página de login</a>{login.codigo && ` · código: ${login.codigo}`}. Volte e clique em Conferir login.</p>}
        {!lista.dado?.conectores.length && <p className="rounded-k-lg border border-dashed border-koema-line/25 p-6 text-center k-meta">Nenhuma API conectada. Escolha um preset ou envie o documento do serviço.</p>}
        {lista.dado?.conectores.map((a) => <article key={a.nome} className="k-card p-4 space-y-2 min-w-0">
            <p className="font-semibold break-all">{a.titulo || a.nome} <Chip>{a.ultimo_teste?.ok ? 'testada' : 'aguarda teste'}</Chip></p><p className="k-meta">{a.auth} · {a.ultimo_uso ? `último uso ${ha(Date.parse(a.ultimo_uso))}` : 'ainda sem uso'}</p>
            <div className="flex flex-wrap gap-2">
                {a.auth === 'oauth2' && <><button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void age(async () => { try { return await doisTempos('mcpc/api/login', { nome: a.nome, client_secret: segredoCliente.current?.value }, pergunta); } finally { if (segredoCliente.current) segredoCliente.current.value = ''; } })}>Entrar…</button><button className="k-btn k-btn-sm" onClick={() => void age(() => manda('mcpc/api/login/conferir', { nome: a.nome }))}>Conferir login</button></>}
                <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void age(() => manda('mcpc/api/testar', { nome: a.nome }))}>Testar leitura real</button>
                <button className="k-btn k-btn-sm k-btn-danger" disabled={ocupado} onClick={() => void age(() => doisTempos('mcpc/api/remover', { nome: a.nome }, pergunta))}>Remover…</button>
            </div>
            {a.verificacao && <details className="k-detalhe"><summary>Por que está ligada assim</summary><p className="k-meta">{a.verificacao.decisao}</p><CartaoVerificacao cartao={a.verificacao.cartao} /></details>}
            <details className="k-detalhe"><summary>Operações e permissões</summary><ul>{a.operacoes.map((o) => <li key={o.id} className="py-2 text-k-sm break-all"><span>{o.metodo} {o.caminho} · {o.classe}</span>{o.desligada && <p className="k-meta">{o.desligada}</p>}{o.classe === 'escrita' && <button className="k-btn k-btn-sm mt-1" onClick={() => void age(() => doisTempos('mcpc/api/habilitar', { nome: a.nome, operacao: o.id, habilitada: Boolean(o.desligada) }, pergunta))}>{o.desligada ? 'Habilitar com cartão…' : 'Desabilitar'}</button>}</li>)}</ul></details>
        </article>)}
    </section>;
}

export function HistoricoVerificacao() {
    const r = useRota<{ verificacoes: { nome: string; decisao: string; em: string; cartao: CartaoConexao; evidencia?: unknown; anulavel?: boolean; veredito: string }[] }>('mcpc/verificacoes', 5000);
    return !r.dado?.verificacoes.length ? null : <section aria-label="Verificações de conexões"><h3 className="text-k-md font-semibold">Verificações e decisões</h3>{r.dado.verificacoes.map((v) => <details key={v.nome} className="k-detalhe py-2"><summary className="break-all">{v.nome} · {v.decisao}</summary><p className="k-meta">{ha(Date.parse(v.em))}</p><CartaoVerificacao cartao={v.cartao} />
        <details className="k-detalhe mt-2"><summary>Inspeção técnica: origem, versão e operações</summary><pre className="text-k-xs whitespace-pre-wrap break-all">{JSON.stringify(v.evidencia, null, 2)}</pre></details>
        {v.veredito === 'nao_ligo' && v.anulavel && !v.nome.startsWith('api:') && !v.nome.startsWith('nativo:') && <button className="k-btn k-btn-danger mt-2" onClick={() => void doisTempos<{ feito: string }>('mcpc/ligar', { nome: v.nome, aceito_risco: true }, pergunta).then((d) => { if (d) avisa(d.feito); r.denovo(); }, falha)}>Rever risco alto e confirmar novamente…</button>}</details>)}</section>;
}

export function ImportarMcp() {
    const [entrada] = useState(lerMcpDePacote);
    useEffect(() => { consumirMcpDePacote(); }, []);
    const [bloco, setBloco] = useState(entrada ?? ''), [itens, setItens] = useState<{ nome: string; estado: string; motivo?: string; linha?: string; avisos: string[] }[]>([]), [ocupado, setOcupado] = useState(false);
    const previa = async () => { setOcupado(true); try { const r = await manda<{ itens: typeof itens }>('pz/mcp/previa', { bloco }); setItens(r.itens); } catch (e) { falha(e); } finally { setOcupado(false); } };
    return <section aria-label="Importar configurações MCP"><details className="k-detalhe" open={entrada ? true : undefined}><summary>Importar de Claude Code, Codex, opencode, Cursor ou VS Code</summary>
        <p className="k-meta mt-2">Escolha o arquivo de configuração ou cole o bloco. A prévia mostra o que será guardado; valores de credenciais são descartados. Tudo entra desligado.</p>
        <input className="max-w-full my-2 text-k-sm" aria-label="Arquivo de configuração MCP" type="file" accept=".json,.toml" onChange={(e) => { const f = e.target.files?.[0]; setItens([]); if (f && f.size <= 400_000) void f.text().then(setBloco); else avisa('Escolha um arquivo JSON ou TOML de até 400 KB.', true); }} />
        <textarea className={`${campo} min-h-28`} aria-label="Configuração MCP" value={bloco} onChange={(e) => { setBloco(e.target.value); setItens([]); }} />
        <button className="k-btn mt-2" disabled={ocupado || !bloco} onClick={() => void previa()}>Ver prévia da importação</button>
        {itens.length > 0 && <ul className="my-3 space-y-2">{itens.map((i) => <li key={i.nome} className="text-k-sm break-words"><strong>{i.nome}</strong> · {i.estado}<p className="k-meta">{i.motivo || i.linha}</p>{i.avisos.map((a) => <p key={a} className="k-meta">{a}</p>)}</li>)}</ul>}
        {itens.some((i) => i.estado === 'nova') && <button className="k-btn" disabled={ocupado} onClick={() => { setOcupado(true); void doisTempos<{ feito: string }>('pz/mcp/carregar', { bloco, escolhidos: itens.filter((i) => i.estado === 'nova').map((i) => i.nome) }, pergunta).then((r) => { if (r) { avisa(r.feito); setItens([]); setBloco(''); } }, falha).finally(() => setOcupado(false)); }}>Importar novas, desligadas…</button>}
    </details></section>;
}

export function CasosNaNuvem() {
    const r = useRota<{ casos: { id: string; titulo: string; confidencial: boolean; aberta: boolean }[] }>('mcpc/nuvem', 8000);
    const [selecionado, setSelecionado] = useState(''); const caso = r.dado?.casos.find((c) => c.id === selecionado);
    return <section aria-label="Acesso por caso" className="space-y-2"><h3 className="text-k-md font-semibold">Acesso por caso</h3>
        <p className="k-meta">Consentir um serviço não abre suas conversas. Para usar uma conexão remota na conversa, abra este acesso para o caso escolhido. Casos confidenciais continuam locais.</p>
        {!r.dado?.casos.length ? <p className="k-meta">Abra uma conversa no app para escolher o caso aqui.</p> : <>
            <select className={campo} value={selecionado} aria-label="Caso para acesso remoto" onChange={(e) => setSelecionado(e.target.value)}><option value="">Escolha o caso</option>{r.dado.casos.map((c) => <option key={c.id} value={c.id}>{c.titulo} · {c.confidencial ? 'confidencial' : c.aberta ? 'aberto' : 'fechado'}</option>)}</select>
            {caso && <button className="k-btn" disabled={caso.confidencial} onClick={() => void doisTempos<{ feito: string }>('mcpc/nuvem/permitir', { sessao: caso.id, aberta: !caso.aberta }, pergunta).then((d) => { if (d) avisa(d.feito); r.denovo(); }, falha)}>{caso.confidencial ? 'Confidencial: use conexão local' : caso.aberta ? 'Fechar acesso remoto' : 'Abrir este caso para conexões remotas…'}</button>}
        </>}
    </section>;
}
