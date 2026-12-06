// Onda 18f · as telas que faltavam para peças que o servidor já tinha: navegador do agente (C1), isolamento por tarefa (C6), webhook e fila
// de contas das automações (C7), importar sessões e buscar no histórico (C9), permissões da caixa de entrada (C11) e as raízes de projeto
// onde a Koema confia sozinha (P1-2). Toda escrita passa pela confirmação do servidor (428 → diálogo → token do clique).
import { useState, lazy, Suspense } from 'react';
import { useRota, doisTempos, comToken, erroLegivel, ha, plural } from './api';
const NavegadorVivo = lazy(() => import('./Sec12').then((m) => ({ default: m.NavegadorVivo }))); // onda 19c: painel ao vivo, sites, passos gravados
import { Chip, Ponto, Vazio, Esqueleto, Detalhe, avisa, confirma } from './kit';

const falha = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);
const pergunta = (titulo: string, rotulo: string, perigo?: boolean) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo, perigo });
const campo = 'glass-input !py-1.5 text-k-sm w-full min-w-0';
const Bloco = ({ titulo, sub, children, marca }: { titulo: string; sub?: string; children?: React.ReactNode; marca?: string }) =>
    <section className="k-card px-4 py-3 space-y-2" {...(marca ? { [`data-${marca}`]: true } : {})}><div><p className="font-semibold text-koema-text">{titulo}</p>{sub && <p className="k-meta">{sub}</p>}</div>{children}</section>;

// ── C1 · Navegador do agente (Configurações › Navegador do agente)
interface EstadoNavegador { ligada: boolean; ativo_agora: boolean; precisa_reiniciar: boolean; paginas: { em: string; acao: string; url: string | null }[]; politica: string[] }
// Catálogo descritivo dos caminhos de alcance que já existem no app.
// Não consulta provedores nem declara o estado do backend.
const ALCANCE = [
    ['GitHub público', 'Ler dados e README', 'Dono e repositório · texto', 'API pública do GitHub'],
    ['Página pública', 'Encontrar trechos na fonte escolhida', 'Endereço HTTPS e termos · texto', 'Leitor estático'],
    ['Navegador isolado', 'Abrir e ler a página', 'Endereço · texto', 'Chromium isolado'],
] as const;
export function NavegadorAgente() {
    const r = useRota<EstadoNavegador>('o2/navegador'), [ocupado, setOcupado] = useState(false);
    if (!r.dado) return r.erro ? <Vazio erro titulo="Sem resposta do serviço local" sub="Não dá para ver nem mudar o navegador do agente agora." /> : <Esqueleto linhas={3} oQue="o navegador do agente" />;
    const d = r.dado;
    const muda = async (ligada: boolean) => {
        setOcupado(true);
        try { const x = await doisTempos<{ feito: string }>('o2/navegador', { ligada }, pergunta('Ligar o navegador do agente?', 'Ligar')); if (x) { avisa(`${x.feito}.`); r.denovo(); } } catch (e) { falha(e); }
        setOcupado(false);
    };
    return <div className="space-y-4" data-navegador>
        <Bloco titulo="Navegador controlado pelo agente" sub="Deixa a conversa abrir e ler páginas num navegador separado, sem janela.">
            <div className="flex flex-wrap items-center gap-2">
                <Chip tom={d.ligada ? (d.ativo_agora ? 'verde' : 'ambar') : 'neutro'} ponto>{d.ligada ? (d.ativo_agora ? 'Ligado e em uso' : 'Ligado: vale depois de reiniciar o serviço') : 'Desligado'}</Chip>
                <span className="flex-1" />
                <button className={`k-btn k-btn-sm ${d.ligada ? '' : 'k-btn-primary'}`} disabled={ocupado} onClick={() => void muda(!d.ligada)}>{d.ligada ? 'Desligar' : 'Ligar…'}</button>
            </div>
        </Bloco>
        <details className="k-detalhe">
            <summary>Catálogo de alcance</summary>
            <p className="k-meta mt-2">Catálogo descritivo. Esta lista não testa disponibilidade nem executa ações.</p>
            <div className="overflow-x-auto">
                <table aria-label="Canais disponíveis na Koema" className="w-full text-left text-k-sm">
                    <thead><tr>{['Canal', 'Ação', 'Entrada e tipo', 'Backend'].map(t =>
                        <th key={t} scope="col" className="p-2">{t}</th>)}</tr></thead>
                    <tbody>{ALCANCE.map(([canal, acao, entrada, backend]) =>
                        <tr className="k-rowline" key={canal}><th scope="row" className="p-2 font-medium">{canal}</th>
                            <td className="p-2">{acao}</td><td className="p-2">{entrada}</td><td className="p-2">{backend}</td></tr>)}</tbody>
                </table>
            </div>
        </details>
        <Bloco titulo="Como funciona" marca="navegador-politica"><ul className="list-disc pl-5 space-y-1 text-k-sm text-koema-text">{d.politica.map((p) => <li key={p}>{p}</li>)}</ul></Bloco>
        <Bloco titulo="Últimas páginas" sub={d.paginas.length ? 'Só o endereço e a hora; o texto das páginas não é guardado.' : 'Nenhuma página aberta pelo agente ainda.'} marca="navegador-paginas">
            {d.paginas.length > 0 && <ul>{d.paginas.map((p, i) => <li key={i} className="k-rowline py-1.5 text-k-sm flex gap-2"><span className="k-meta whitespace-nowrap">{ha(Date.parse(p.em))}</span><span className="text-koema-muted">{p.acao}</span><span className="min-w-0 truncate text-koema-text" title={p.url || ''}>{p.url || 'página atual'}</span></li>)}</ul>}
        </Bloco>
        {d.ligada && <Suspense fallback={null}><NavegadorVivo /></Suspense>}{/* desligado (o valor de fábrica): nada ao vivo, nenhuma consulta */}
    </div>;
}

// ── P1-2 · raízes de projeto onde a Koema confia sozinha (Configurações › Conversa, abaixo de "Confiar automaticamente")
interface Raizes { ligada: boolean; raizes: { caminho: string; curto: string; existe: boolean }[]; padrao: boolean }
export function RaizesProjeto() {
    const r = useRota<Raizes>('o2/prefs/confiar-pastas'), [nova, setNova] = useState(''), [ocupado, setOcupado] = useState(false);
    if (!r.dado?.raizes) return null;
    const grava = async (lista: string[]) => {
        setOcupado(true);
        try { const x = await doisTempos<{ feito: string }>('o2/prefs/confiar-pastas', { raizes: lista }, pergunta('Mudar as pastas de projeto?', 'Gravar')); if (x) { avisa(`${x.feito}.`); setNova(''); r.denovo(); } } catch (e) { falha(e); }
        setOcupado(false);
    };
    const atuais = r.dado.raizes.map((x) => x.caminho);
    return <div className="k-rowline py-3.5 space-y-2" data-raizes-projeto>
        <p className="text-koema-text">Pastas de projeto onde a confiança automática vale</p>
        <p className="k-meta">Fora delas, o Claude Code pergunta antes, como sempre. A pasta pessoal inteira e pastas sensíveis (chaves, senhas, navegadores, downloads) nunca entram.{r.dado.padrao ? ' Hoje vale o padrão do app.' : ''}</p>
        <ul className="space-y-1">{r.dado.raizes.map((x) => <li key={x.caminho} className="flex items-center gap-2 text-k-sm"><Ponto tom={x.existe ? 'verde' : 'ambar'} /><span className="min-w-0 flex-1 truncate text-koema-text">{x.curto}{x.existe ? '' : ' (não existe)'}</span>
            <button className="k-btn k-btn-sm k-btn-ghost" disabled={ocupado} onClick={() => void grava(atuais.filter((c) => c !== x.caminho))}>Tirar</button></li>)}</ul>
        <p className="k-meta">Nova pasta (dentro da sua pasta pessoal):</p>{/* onda 18i (P3-5): a regra sai do placeholder, que cortava em 390 */}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (nova.trim()) void grava([...atuais, nova.trim()]); }}>
            <input aria-label="Nova pasta de projeto, dentro da sua pasta pessoal" className={campo} placeholder="Endereço da pasta" value={nova} onChange={(e) => setNova(e.target.value)} />
            <button className="k-btn k-btn-sm shrink-0" disabled={ocupado || !nova.trim()}>Acrescentar</button>
        </form>
    </div>;
}

// ── C11 · Permissões da caixa de entrada (Configurações › Permissões da caixa)
interface Politica { padrao: string; contatos: Record<string, string>; canais: Record<string, string>; escrita: boolean }
interface Acesso { id: string; chave: string; chat: string; canal: string; nome: string; motivo: string; situacao: string; criado_em: number }
const NIVEIS: [string, string, string][] = [['ignorar', 'Ignorar', 'a Koema não olha as mensagens'], ['falar', 'Responder com prévia', 'a Koema rascunha e você aprova cada resposta'], ['acao', 'Pode pedir ações', 'um pedido pode virar cartão de aprovação de uma ação']];
const nomeNivel = (n: string) => NIVEIS.find(([id]) => id === n)?.[1] ?? n;
const CANAL: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', email: 'E-mail' };
const semCanal = (chave: string) => chave.replace(/^(whatsapp|telegram|email):/, '').replace(/@s\.whatsapp\.net$/, '');
async function postaInbox(rota: string, corpo: unknown) {
    const r = await comToken(`/api/k/inbox/${rota}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }), d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.erro || `erro ${r.status}`); return d;
}
export function PermissoesInbox() {
    const p = useRota<Politica>('inbox/politica'), a = useRota<{ acessos: Acesso[]; escrita: boolean }>('inbox/acessos?situacao=pendente'), [ocupado, setOcupado] = useState(false);
    if (!p.dado) return p.erro ? <Vazio erro titulo="Sem resposta do serviço local" sub="Não dá para ler as permissões agora." /> : <Esqueleto linhas={3} oQue="as permissões" />;
    const escrita = p.dado.escrita;
    const age = async (rota: string, corpo: Record<string, unknown>, titulo: string, linhas: string[], rotulo: string) => {
        if (!(await confirma({ titulo, linhas, rotulo }))) return;
        setOcupado(true);
        try { await postaInbox(rota, corpo); avisa('Permissão gravada.'); p.denovo(); a.denovo(); } catch (e) { falha(e); }
        setOcupado(false);
    };
    const sel = (valor: string, muda: (v: string) => void, rotulo: string) => <select aria-label={rotulo} className="glass-input !py-1 text-k-sm min-w-0 max-w-[62%]" value={valor} disabled={!escrita || ocupado} onChange={(e) => muda(e.target.value)}>{NIVEIS.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select>;
    const contatos = Object.entries(p.dado.contatos || {});
    return <div className="space-y-4" data-permissoes-inbox>
        {!escrita && <p className="text-k-sm text-koema-warn">Esta instância está em só leitura: dá para ver as permissões, não para mudar.</p>}
        <Bloco titulo="Níveis" sub="O que a Koema pode fazer com as mensagens de cada contato ou canal."><ul className="text-k-sm space-y-0.5">{NIVEIS.map(([id, nome, o]) => <li key={id}><b className="font-medium text-koema-text">{nome}</b>: <span className="text-koema-muted">{o}</span></li>)}</ul></Bloco>
        <Bloco titulo="Pedidos de acesso" sub={a.dado?.acessos.length ? 'Contatos novos que pediram para falar com a Koema.' : 'Nenhum pedido esperando.'} marca="acessos">
            {a.dado?.acessos.map((x) => <div key={x.id} className="k-rowline py-2 flex flex-wrap items-center gap-2 text-k-sm"><span className="min-w-[10rem] flex-1"><b className="font-medium text-koema-text">{x.nome || semCanal(x.chave)}</b> <span className="k-meta">{CANAL[x.canal] || x.canal}{x.motivo ? ` · ${x.motivo}` : ''}</span></span>
                <button className="k-btn k-btn-sm" disabled={!escrita || ocupado} onClick={() => void age('acessos/decidir', { id: x.id, decisao: 'recusado' }, `Recusar ${x.nome || 'este contato'}?`, ['As mensagens dele passam a ser ignoradas.'], 'Recusar')}>Recusar</button>
                <button className="k-btn k-btn-sm k-btn-primary" disabled={!escrita || ocupado} onClick={() => void age('acessos/decidir', { id: x.id, decisao: 'aprovado' }, `Aprovar ${x.nome || 'este contato'}?`, ['Ele entra com o nível "Responder com prévia": cada resposta passa por você.'], 'Aprovar')}>Aprovar</button></div>)}
        </Bloco>
        <Bloco titulo="Por canal" sub={`Vale para quem não tem nível próprio. Padrão geral: ${nomeNivel(p.dado.padrao)}.`} marca="niveis-canal">
            {Object.keys(CANAL).map((c) => <div key={c} className="k-rowline py-1.5 flex items-center gap-2 text-k-sm"><span className="flex-1 min-w-[5rem] whitespace-nowrap text-koema-text">{CANAL[c]}</span>
                {sel(p.dado?.canais?.[c] || p.dado?.padrao || 'ignorar', (n) => void age('politica/canal', { canal: c, nivel: n }, `Mudar o nível do ${CANAL[c]}?`, [`Passa a ser "${nomeNivel(n)}" para quem não tem nível próprio.`], 'Mudar'), `Nível do canal ${CANAL[c]}`)}</div>)}
        </Bloco>
        <Bloco titulo="Por contato" sub={contatos.length ? undefined : 'Nenhum contato com nível próprio ainda.'} marca="niveis-contato">
            {contatos.map(([chave, n]) => { const [canal] = chave.split(':'); return <div key={chave} className="k-rowline py-1.5 flex items-center gap-2 text-k-sm"><span className="min-w-0 flex-1 truncate text-koema-text">{semCanal(chave)} <span className="k-meta">{CANAL[canal] || canal}</span></span>
                {sel(n, (novo) => void age('politica/nivel', { canal, chat: chave.slice(canal.length + 1), nivel: novo }, 'Mudar o nível deste contato?', [`Passa a ser "${nomeNivel(novo)}".`], 'Mudar'), `Nível de ${semCanal(chave)}`)}</div>; })}
        </Bloco>
    </div>;
}

// ── C6 · Isolamento por tarefa (tela Repositório)
interface Wt { id: string; sessao: string; nome: string; estado: string; criado_em: number; arquivos: number }
interface SessaoH { sessao: string; titulo: string; atualizado: number | null }
const ESTADO_WT: Record<string, [string, 'verde' | 'azul' | 'neutro']> = { aberta: ['isolada', 'azul'], aplicada: ['levada para a pasta', 'verde'], descartada: ['descartada', 'neutro'] };
export function IsolamentoTarefas() {
    const l = useRota<{ worktrees: Wt[] }>('h/worktree/listar'), s = useRota<{ sessoes: SessaoH[] }>('h/sessoes');
    const [nome, setNome] = useState(''), [sessao, setSessao] = useState(''), [ocupado, setOcupado] = useState(false);
    if (l.erro && !l.dado) return <section data-isolamento className="k-card px-4 py-3"><p className="font-semibold text-koema-text">Isolamento por tarefa</p><p className="k-meta">Indisponível nesta instância (escrita desligada).</p></section>;
    const age = async (rota: string, corpo: Record<string, unknown>, titulo: string, rotulo: string, perigo = false) => {
        setOcupado(true);
        try { const x = await doisTempos<{ feito: string }>(rota, corpo, pergunta(titulo, rotulo, perigo)); if (x) { avisa(`${x.feito}.`); l.denovo(); if (rota.endsWith('abrir')) setNome(''); } } catch (e) { falha(e); }
        setOcupado(false);
    };
    const titulo = (id: string) => s.dado?.sessoes.find((x) => x.sessao === id)?.titulo || 'conversa sem título';
    const lista = l.dado?.worktrees ?? [];
    return <section data-isolamento className="k-card px-4 py-3 space-y-3">
        <div><p className="font-semibold text-koema-text">Isolamento por tarefa</p><p className="k-meta">A conversa escolhida passa a escrever numa cópia separada da pasta de trabalho. Quando terminar, você leva o que mudou para a pasta ou descarta a cópia. Até 3 ao mesmo tempo.</p></div>
        <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] items-end" onSubmit={(e) => { e.preventDefault(); if (nome.trim() && sessao) void age('h/worktree/abrir', { nome: nome.trim(), sessao }, 'Isolar esta tarefa?', 'Isolar'); }}>
            <label className="text-k-sm text-koema-muted">Nome da tarefa<input aria-label="Nome da tarefa" className={`${campo} mt-1`} maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="ex.: refazer a tela inicial" /></label>
            <label className="text-k-sm text-koema-muted">Conversa<select aria-label="Conversa isolada" className={`${campo} mt-1`} value={sessao} onChange={(e) => setSessao(e.target.value)}><option value="">escolha…</option>{(s.dado?.sessoes ?? []).slice(0, 40).map((x) => <option key={x.sessao} value={x.sessao}>{x.titulo || 'conversa sem título'}</option>)}</select></label>
            <button className="k-btn k-btn-primary" disabled={ocupado || !nome.trim() || !sessao}>Isolar…</button>
        </form>
        {!l.dado ? <Esqueleto linhas={2} oQue="os isolamentos" /> : !lista.length ? <p className="k-meta">Nenhuma tarefa isolada.</p>
            : <ul>{lista.map((w) => <li key={w.id} className="k-rowline py-2 flex flex-wrap items-center gap-2 text-k-sm">
                <span className="min-w-[12rem] flex-1"><b className="font-medium text-koema-text">{w.nome}</b> <span className="k-meta">{titulo(w.sessao)} · {w.arquivos ? plural(w.arquivos, 'arquivo copiado', 'arquivos copiados') : 'a pasta de trabalho estava vazia: nada a copiar'} · {ha(w.criado_em)}</span></span>
                <Chip tom={ESTADO_WT[w.estado]?.[1] ?? 'neutro'}>{ESTADO_WT[w.estado]?.[0] ?? w.estado}</Chip>
                {w.estado === 'aberta' && <><button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void age('h/worktree/aplicar', { id: w.id }, 'Levar as mudanças para a pasta de trabalho?', 'Levar para a pasta')}>Levar para a pasta…</button>
                    <button className="k-btn k-btn-sm k-btn-danger" disabled={ocupado} onClick={() => void age('h/worktree/descartar', { id: w.id }, 'Descartar este isolamento?', 'Descartar', true)}>Descartar…</button></>}
            </li>)}</ul>}
    </section>;
}

// ── C7 · Webhook e fila de contas (tela Automações)
interface EstadoWebhook { ligado: boolean; endereco: string; cabecalho: string; prefixo: string | null; gerado_em: string | null; recebidos: { chave: string; em: string; tipo: string; id: string | null }[] }
interface Fila { contas: { id: string; rotulo: string; familia: string; no_limite: boolean; usada_em: number | null }[]; noLimite: number; ligada?: boolean }
export function WebhookEFila() {
    const w = useRota<EstadoWebhook>('fluxos/webhook'), f = useRota<Fila>('a/pool'), [segredo, setSegredo] = useState<string | null>(null), [ocupado, setOcupado] = useState(false);
    const gera = async () => {
        setOcupado(true);
        try { const x = await doisTempos<{ feito: string; segredo: string }>('fluxos/webhook/gerar', {}, pergunta(w.dado?.ligado ? 'Trocar o segredo do webhook?' : 'Ligar o webhook?', w.dado?.ligado ? 'Trocar o segredo' : 'Ligar')); if (x) { setSegredo(x.segredo); avisa(`${x.feito}.`); w.denovo(); } } catch (e) { falha(e); }
        setOcupado(false);
    };
    const desliga = async () => {
        setOcupado(true);
        try { const x = await doisTempos<{ feito: string }>('fluxos/webhook/desligar', {}, pergunta('Desligar o webhook?', 'Desligar', true)); if (x) { setSegredo(null); avisa(`${x.feito}.`); w.denovo(); } } catch (e) { falha(e); }
        setOcupado(false);
    };
    const copia = (t: string) => navigator.clipboard.writeText(t).then(() => avisa('Copiado.'), () => avisa('Não deu para copiar: selecione e copie.', true));
    return <div className="grid gap-3 lg:grid-cols-2" data-webhook-fila>
        <Bloco titulo="Webhook" sub="Outro programa deste computador avisa a Koema por um endereço local; as automações com o gatilho “chegar um aviso pelo endereço de webhook” rodam." marca="webhook">
            {!w.dado ? <Esqueleto linhas={2} oQue="o webhook" /> : <>
                <p data-webhook-endereco className="text-k-sm text-koema-text break-words">{/* onda 18h (P2-6): o caminho técnico fica só no detalhe */}Endereço local deste computador, pronto para colar no outro programa. <button className="k-btn k-btn-sm k-btn-ghost" onClick={() => void copia(w.dado!.endereco)}>Copiar endereço</button></p>
                <details className="k-detalhe"><summary>Detalhe técnico</summary><p className="k-meta font-mono break-all">{w.dado.endereco}</p></details>
                <p className="text-k-sm text-koema-text">{w.dado.ligado ? <>Ligado · segredo começa com <span className="font-mono">{w.dado.prefixo}</span>{w.dado.gerado_em ? ` · gerado ${ha(Date.parse(w.dado.gerado_em))}` : ''}</> : 'Desligado: sem segredo, o endereço recusa tudo.'}</p>
                {segredo && <div data-segredo-novo className="rounded-k-sm border border-koema-warn/40 bg-koema-warn/10 px-3 py-2 space-y-1"><p className="text-k-sm text-koema-text font-medium">Segredo novo (aparece só agora):</p><p className="font-mono text-k-xs break-all text-koema-text">{segredo}</p>
                    <button className="k-btn k-btn-sm" onClick={() => void copia(segredo)}>Copiar o segredo</button></div>}
                <div className="flex flex-wrap gap-2"><button className="k-btn k-btn-sm k-btn-primary" disabled={ocupado} onClick={() => void gera()}>{w.dado.ligado ? 'Trocar o segredo…' : 'Ligar e gerar segredo…'}</button>{w.dado.ligado && <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void desliga()}>Desligar…</button>}</div>
                <Detalhe rotulo="Como chamar"><p className="k-meta break-words">POST no endereço, com o cabeçalho {w.dado.cabecalho} igual ao segredo e o corpo em JSON com o campo “tipo” (ex.: {'{'}"tipo": "backup_pronto"{'}'}).</p></Detalhe>
                {w.dado.recebidos.length > 0 && <Detalhe rotulo={plural(w.dado.recebidos.length, 'aviso recebido', 'avisos recebidos')}><ul>{w.dado.recebidos.map((x) => <li key={x.chave} className="k-meta">{ha(Date.parse(x.em))} · {x.tipo}{x.id ? ` · ${x.id}` : ''}</li>)}</ul></Detalhe>}
            </>}
        </Bloco>
        <Bloco titulo="Fila de contas dos agentes" sub="Com mais de uma conta do mesmo serviço, a Koema reveza; conta perto do limite ou sem login fica de fora por 15 minutos." marca="fila-contas">
            {!f.dado ? (f.erro ? <p className="k-meta">Indisponível nesta instância.</p> : <Esqueleto linhas={2} oQue="a fila" />) : !f.dado.contas.length
                ? <p className="k-meta">Nenhuma fila configurada: cada serviço usa a conta deste computador. Para revezar contas, cadastre-as no arquivo de contas da Koema (ver Detalhe técnico).</p>
                : <ul>{f.dado.contas.map((c) => <li key={c.id} className="k-rowline py-1.5 flex items-center gap-2 text-k-sm"><Ponto tom={c.no_limite ? 'ambar' : 'verde'} /><span className="flex-1 text-koema-text">{c.rotulo}</span><span className="k-meta">{c.familia}{c.no_limite ? ' · perto do limite' : c.usada_em ? ` · usada ${ha(c.usada_em)}` : ' · ainda não usada'}</span></li>)}</ul>}
            {f.dado && !f.dado.contas.length && <Detalhe rotulo="Detalhe técnico"><p className="k-meta break-words">Arquivo assinaturas_contas.json na pasta de dados do app: lista de {'{'} id, provedor (claude, codex ou gemini), home (pasta de configuração da conta), rotulo {'}'}.</p></Detalhe>}
        </Bloco>
    </div>;
}

// ── C9 · Importar sessões e buscar no histórico (Configurações › Sincronizar e importar › Histórico)
interface Previa { sessoes: { chave: string; programa: string; em: string | number; mensagens: number; titulo: string; ja_importada: boolean }[]; novas: number }
interface Achado { sessao: string; titulo: string; papel: string; trecho: string }
export function ImportarHistorico() {
    const [previa, setPrevia] = useState<Previa | null>(null), [marcadas, setMarcadas] = useState<Set<string>>(new Set()), [ocupado, setOcupado] = useState(false);
    const [q, setQ] = useState(''), [achados, setAchados] = useState<Achado[] | null>(null);
    const verPrevia = async () => {
        setOcupado(true);
        try { const r = await comToken('/api/k/h/importar-historico/previa'), d = await r.json(); if (!r.ok) throw new Error(d.erro || `erro ${r.status}`); setPrevia(d); setMarcadas(new Set(d.sessoes.filter((s: Previa['sessoes'][0]) => !s.ja_importada).map((s: Previa['sessoes'][0]) => s.chave))); }
        catch (e) { falha(e); }
        setOcupado(false);
    };
    const importa = async () => {
        setOcupado(true);
        try { const x = await doisTempos<{ feito: string }>('h/importar-historico', { chaves: [...marcadas] }, pergunta('Importar estas conversas?', 'Importar')); if (x) { avisa(`${x.feito}.`); await verPrevia(); } } catch (e) { falha(e); }
        setOcupado(false);
    };
    const busca = async () => {
        if (q.trim().length < 2) return;
        try { const r = await comToken(`/api/k/h/busca-historico?q=${encodeURIComponent(q.trim())}`), d = await r.json(); if (!r.ok) throw new Error(d.erro || `erro ${r.status}`); setAchados(Array.isArray(d) ? d : d.resultados ?? []); } catch (e) { falha(e); }
    };
    const alterna = (c: string) => setMarcadas((m) => { const n = new Set(m); if (n.has(c)) n.delete(c); else n.add(c); return n; });
    const quando = (v: string | number) => { const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? new Date(t).toLocaleDateString('pt-BR') : 'data desconhecida'; };
    return <div className="space-y-4" data-importar-historico>
        <Bloco titulo="Trazer conversas de outros programas" sub="Lê as conversas do Claude Code e do Codex deste computador (só leitura: os originais não mudam). Você vê a lista e escolhe antes de importar.">
            <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void verPrevia()}>{previa ? 'Ler de novo' : 'Ver o que dá para importar'}</button>
            {previa && (!previa.sessoes.length ? <p className="k-meta">Nenhuma conversa encontrada nos outros programas.</p> : <>
                <p className="text-k-sm text-koema-text" data-previa-importar>{plural(previa.sessoes.length, 'conversa encontrada', 'conversas encontradas')} · {plural(previa.novas, 'nova', 'novas')}</p>
                <ul className="max-h-72 overflow-y-auto">{previa.sessoes.map((s) => <li key={s.chave}><label className="k-rowline py-1.5 flex items-start gap-2 text-k-sm cursor-pointer">
                    <input type="checkbox" className="mt-1" disabled={s.ja_importada} checked={!s.ja_importada && marcadas.has(s.chave)} onChange={() => alterna(s.chave)} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-koema-text">{s.titulo || 'conversa sem texto inicial'}</span><span className="k-meta">{s.programa} · {quando(s.em)} · {plural(s.mensagens, 'mensagem', 'mensagens')}{s.ja_importada ? ' · já importada' : ''}</span></span></label></li>)}</ul>
                <button className="k-btn k-btn-primary k-btn-sm" disabled={ocupado || !marcadas.size} aria-disabled={ocupado || !marcadas.size} data-importar-conversas onClick={() => void importa()}>{marcadas.size ? `Importar ${plural(marcadas.size, 'conversa', 'conversas')}…` : previa.novas ? 'Marque ao menos uma conversa' : 'Nada novo para importar'}</button></>)}
        </Bloco>
        <Bloco titulo="Buscar no histórico" sub="Procura palavras em todas as conversas da Koema, inclusive as importadas.">
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void busca(); }}><input aria-label="Buscar no histórico" className={campo} value={q} onChange={(e) => setQ(e.target.value)} placeholder="ex.: orçamento" /><button className="k-btn k-btn-sm shrink-0" disabled={q.trim().length < 2}>Buscar</button></form>
            {achados && (achados.length ? <ul data-achados-historico>{achados.map((x, i) => <li key={i} className="k-rowline py-1.5 text-k-sm"><a className="text-koema-text hover:underline" href={`#/conversa/${encodeURIComponent(x.sessao)}`}>{x.titulo || 'conversa sem título'}</a> <span className="k-meta">{x.papel === 'voce' ? 'você' : 'Koema'}: {x.trecho}</span></li>)}</ul> : <p className="k-meta">Nada encontrado.</p>)}
        </Bloco>
    </div>;
}

// ── D692 · Fila durável de canal: estado visível (só leitura, sem ação). Lê /api/k/fila-canal/estado.
interface FilaCanalItem { id: string; chave: string; direcao: string; canal: string; criado_em: number; tentativas: number; resumo: string }
interface FilaCanalFalha extends FilaCanalItem { ultimo_erro: string | null; situacao?: string }
interface FilaCanalEstadoD { contagem: { pendente: number; enviando: number; enviado: number; falha: number; incerto?: number; total: number }; pendentes: FilaCanalItem[]; falhas: FilaCanalFalha[] }
export function FilaCanalEstado() {
    const r = useRota<FilaCanalEstadoD>('fila-canal/estado');
    if (!r.dado) return r.erro ? <Vazio erro titulo="Sem resposta da fila de canal" sub="O serviço local não respondeu." /> : <Esqueleto linhas={3} oQue="a fila de canal" />;
    const { contagem, pendentes, falhas } = r.dado;
    return <div className="space-y-4" data-fila-canal>
        <Bloco titulo="Fila de mensagens do canal" sub={`${contagem.total} itens no total · ${contagem.enviado} enviados · ${contagem.pendente + contagem.enviando} aguardando · ${contagem.falha} com falha · ${contagem.incerto ?? 0} incertos`}>
            {!pendentes.length && !falhas.length
                ? <p className="k-meta">Nenhuma mensagem pendente ou com falha agora.</p>
                : <>
                    {pendentes.length > 0 && <div><p className="text-k-sm font-medium text-koema-text mb-1">Aguardando ({pendentes.length})</p>
                        <ul>{pendentes.map((p) => <li key={p.id} className="k-rowline py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-k-sm">
                            <Chip tom={p.direcao === 'saida' ? 'azul' : 'neutro'}>{p.direcao}</Chip>
                            <span className="min-w-0 flex-1 truncate text-koema-text">{p.resumo}</span>
                            <span className="k-meta">{p.canal} · {plural(p.tentativas, 'tentativa', 'tentativas')} · {ha(p.criado_em)}</span>
                        </li>)}</ul></div>}
                    {falhas.length > 0 && <div className="mt-3"><p className="text-k-sm font-medium text-koema-warn mb-1">Com falha ou envio incerto ({falhas.length})</p>
                        <ul>{falhas.map((f) => <li key={f.id} className="k-rowline py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-k-sm">
                            <Chip tom="vermelho">{f.situacao === 'incerto' ? `${f.direcao} · incerto` : f.direcao}</Chip>
                            <span className="min-w-0 flex-1 truncate text-koema-text">{f.resumo}</span>
                            <span className="k-meta">{f.canal} · {plural(f.tentativas, 'tentativa', 'tentativas')} · {f.ultimo_erro || 'sem detalhe'}</span>
                        </li>)}</ul></div>}
                </>}
        </Bloco>
    </div>;
}
