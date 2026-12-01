// Onda 19d (seção 10) · MCP e conectores, numa coluna só. Direção: para o dono ver o que está ligado a quê e o que sai desta máquina.
// De cima para baixo: (1) as conexões MCP que a conversa do app usa (o bloco de McpLaco: saúde, recursos, prompts, por endereço);
// (2) o registro de chamadas; (3) o servidor MCP do próprio app (capacidades, todas desligadas de fábrica); (4) os conectores e canais,
// com o estado e a permissão que cada um exige. A tela só lê e pede; consentimento, trava de nuvem e confirmação são do servidor.
import { useState } from 'react';
import McpLaco from './McpLaco';
import { ConectarServico, ConectarApi, HistoricoVerificacao, ImportarMcp, CasosNaNuvem } from './ConexoesFluxo';
import { useRota, doisTempos, manda, pega, erroLegivel, ha, plural } from './api';
import { Chip, avisa, confirma } from './kit';
import { Chave } from './Config'; // a mesma chave liga/desliga das outras seções (esta tela é carregada sob demanda pela Config)

const falha = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);
const Titulo = ({ children, sub }: { children: string; sub: string }) => <header className="mb-2"><h3 className="!text-k-md !font-semibold !tracking-normal text-koema-text">{children}</h3><p className="k-meta mt-0.5">{sub}</p></header>;
const vazio = 'rounded-k-lg border border-dashed border-koema-line/25 px-4 py-8 text-center text-k-sm text-koema-muted';

interface Chamada { em: string; servidor: string; ferramenta: string; via: string; onde: string; ok: boolean; ms: number; campos: string[]; erro?: string }
function Registro() {
    const [so, setSo] = useState(''), r = useRota<{ ligado: boolean; total: number; chamadas: Chamada[]; nota: string }>(`mcpc/chamadas?limite=50${so ? `&servidor=${encodeURIComponent(so)}` : ''}`, 8000);
    if (!r.dado) return null;
    const nomes = [...new Set(r.dado.chamadas.map((c) => c.servidor))];
    return <section aria-label="Registro de chamadas" data-mcp-registro>
        <Titulo sub={r.dado.nota}>Registro de chamadas</Titulo>
        {r.dado.chamadas.length === 0 ? <p className={vazio}>{so ? `Nenhuma chamada registrada para ${so}.` : 'Nenhuma chamada ainda. Cada vez que a conversa usar uma ferramenta de conexão, uma linha aparece aqui.'}</p> : <>
            {(nomes.length > 1 || so) && <div role="group" aria-label="Filtrar por conexão" className="mb-1.5 flex flex-wrap gap-1 text-k-xs">{['', ...new Set([...nomes, ...(so ? [so] : [])])].map((n) => <button key={n} aria-pressed={so === n} onClick={() => setSo(n)} className={`h-7 px-2.5 rounded-k-sm ${so === n ? 'bg-koema-line/10 text-koema-text font-medium' : 'text-koema-muted hover:bg-koema-line/[0.06]'}`}>{n || 'Todas'}</button>)}</div>}
            <ul className="k-card px-4">{r.dado.chamadas.map((c, i) => <li key={`${c.em}${i}`} data-chamada={c.ok ? 'ok' : 'erro'} className="k-rowline py-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-k-sm">
                <span className="min-w-0 flex-1 basis-[200px] break-all"><span className="text-koema-text">{c.servidor}</span><span className="text-koema-faint"> › </span><span className="font-mono text-koema-text">{c.ferramenta}</span></span>
                <Chip tom={c.ok ? 'verde' : 'vermelho'}>{c.ok ? 'ok' : `erro: ${c.erro || 'falhou'}`}</Chip>
                <span className="basis-full k-meta break-words">{ha(Date.parse(c.em))} · {c.ms} ms · {c.via === 'so_leitura' ? 'sem cartão (só leitura)' : 'com cartão'}{c.onde === 'fora' ? ' · fora desta máquina' : ''}{c.campos.length ? ` · argumentos: ${c.campos.join(', ')}` : ''}</span></li>)}</ul>
            <p className="k-meta mt-1">{r.dado.total > r.dado.chamadas.length ? `As ${r.dado.chamadas.length} mais novas de ${r.dado.total}.` : plural(r.dado.total, 'chamada registrada', 'chamadas registradas') + '.'}</p></>}
    </section>;
}

interface Cap { nome: string; titulo: string; descricao: string; so_leitura: boolean; ligada: boolean; chamadas: number; falhas: number; ultima: number | null }
function ServidorDoApp() {
    const r = useRota<{ capacidades: Cap[]; escutando: boolean; erro: string | null; conexoes: number; programa: { comando: string; args: string[] }; nota: string }>('mcpc/servidor/estado', 8000);
    if (!r.dado) return null; // instância só de verificação: o servidor não existe
    const muda = (c: Cap) => (c.ligada ? manda<{ feito: string }>('mcpc/servidor/alternar', { nome: c.nome, ligada: false })
        : doisTempos<{ feito: string }>('mcpc/servidor/alternar', { nome: c.nome, ligada: true }, (resumo) => confirma({ titulo: `Ligar “${c.titulo}” para outros programas?`, linhas: resumo.split('\n'), rotulo: 'Ligar', perigo: true })))
        .then((d) => { if (d) avisa(`${d.feito}.`); r.denovo(); }, falha);
    const { capacidades, escutando, erro, conexoes, programa } = r.dado, ligadas = capacidades.filter((c) => c.ligada).length;
    return <section aria-label="O app para outros programas" data-mcp-servidor>
        <Titulo sub="O app oferece algumas capacidades a outros programas deste computador (Claude Code, Codex, um editor). Só leitura, e todas desligadas até você ligar.">O app para outros programas</Titulo>
        <p className="mb-1.5 flex flex-wrap items-center gap-2 text-k-sm" data-servidor-estado={escutando ? 'escutando' : 'parado'}>
            <Chip tom={escutando ? 'verde' : 'neutro'} ponto>{escutando ? 'escutando' : 'parado'}</Chip>
            <span className="text-koema-muted">{erro ? erro : escutando ? `${plural(ligadas, 'capacidade ligada', 'capacidades ligadas')} · ${plural(conexoes, 'programa conectado', 'programas conectados')}` : 'Com tudo desligado, nenhum programa consegue conectar.'}</span></p>
        <ul className="k-card px-4">{capacidades.map((c) => <li key={c.nome} data-capacidade={c.nome} className="k-rowline py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="min-w-0 flex-1 basis-[220px]"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium text-koema-text">{c.titulo}</span><Chip>só leitura</Chip></span>
                <span className="k-meta block break-words">{c.descricao}</span>
                {c.chamadas > 0 && <span className="k-meta block">{plural(c.chamadas, 'chamada', 'chamadas')} desde que o app abriu{c.ultima ? `, a última ${ha(c.ultima)}` : ''}</span>}</span>
            <Chave rotulo={c.titulo} ligada={c.ligada} muda={() => void muda(c)} /></li>)}</ul>
        <details className="k-detalhe mt-2"><summary>Como conectar outro programa</summary>
            <p className="mt-1 text-k-sm text-koema-text">No outro programa, cadastre uma conexão do tipo “programa” (stdio) com este comando:</p>
            <pre data-servidor-comando className="mt-1 p-2.5 rounded-k-sm bg-koema-line/[0.07] text-k-xs text-koema-text whitespace-pre-wrap break-all">{[programa.comando, ...programa.args].join(' ')}</pre>
            <p className="k-meta mt-1">Ele só responde com o app aberto e com alguma capacidade ligada. Qualquer programa que rode como você neste computador consegue conectar; não há acesso pela rede.</p></details>
    </section>;
}

interface Conector { id: string; nome: string; descricao: string; ligado: boolean; soLeitura: boolean; ultimo_uso?: string }
interface Canal { id: string; nome: string; ligado: boolean; tem_token: boolean; motivo: string | null; permissao: string }
function Conectores() {
    const l = useRota<Conector[]>('conectores/lista'), c = useRota<{ canais: Canal[]; depende_do_ti: { id: string; nome: string; estado: string; motivo: string; falta: string }[] }>('conectores/canais');
    const [tokens, setTokens] = useState<Record<string, string>>({}); // D683: campo de token por canal, só enquanto falta um no cofre
    const age = (acao: string, id: string) => doisTempos<{ feito: string }>(`conectores/${acao}`, { id }, (resumo) => confirma({ titulo: 'Conferir conector', linhas: resumo.split('\n'), rotulo: 'Confirmar', perigo: true })).then((r) => { if (r) avisa(r.feito); l.denovo(); }, falha);
    // D683: "Ligar" manda o token junto quando o motivo diz que falta (o servidor decide se precisa dele; a tela só mostra o campo).
    const ligarCanal = (x: Canal) => {
        const corpo: { id: string; token?: string } = { id: x.id };
        if (!x.tem_token) corpo.token = (tokens[x.id] || '').trim();
        doisTempos<{ feito: string }>('conectores/canais/ligar', corpo, (resumo) => confirma({ titulo: `Ligar o canal ${x.nome}?`, linhas: resumo.split('\n'), rotulo: 'Ligar' }))
            .then((r) => { if (r) { avisa(`${r.feito}.`); setTokens((t) => ({ ...t, [x.id]: '' })); c.denovo(); } }, falha);
    };
    const desligarCanal = (x: Canal) => doisTempos<{ feito: string }>('conectores/canais/desligar', { id: x.id }, (resumo) => confirma({ titulo: `Desligar o canal ${x.nome}?`, linhas: resumo.split('\n'), rotulo: 'Desligar' }))
        .then((r) => { if (r) { avisa(`${r.feito}.`); c.denovo(); } }, falha);
    const testar = async (x: Conector) => { try {
        if (x.id === 'arquivos') { avisa('Escolha uma pasta e um arquivo em Conectores de trabalho para testar uma leitura real.'); return; }
        const r = x.id === 'email' ? await manda<{ ok: boolean; motivo?: string; erro?: string }>('conectores/email/testar-leitura', {}) : await pega<{ caldav?: { ok: boolean; motivo?: string }; ics?: { ok: boolean } }>('conectores/agenda/ler');
        if ('ok' in r) avisa(r.ok ? 'Leitura real concluída.' : `${r.motivo || r.erro || 'A leitura falhou'}. Configure o endereço e a credencial para tentar novamente.`);
        else avisa(r.caldav?.ok || r.ics?.ok ? 'Leitura real da agenda concluída.' : 'A agenda não respondeu. Configure um endereço CalDAV e a credencial ou selecione um arquivo ICS válido; depois teste novamente.', true);
        l.denovo();
    } catch (e) { falha(e); } };
    if (!l.dado && !c.dado) return null;
    return <section aria-label="Conectores e canais" data-conectores>
        <Titulo sub="De onde a Koema lê trabalho de fora da conversa. Tudo nasce desligado; ligado, começa em só leitura.">Conectores e canais</Titulo>
        <ul className="k-card px-4">
            {(l.dado || []).map((x) => <li key={x.id} data-conector={x.id} className="k-rowline py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="min-w-0 flex-1 basis-[220px]"><span className="font-medium text-koema-text">{x.nome}</span><span className="k-meta block break-words">{x.descricao}</span></span>
                <Chip tom={x.ligado ? 'verde' : 'neutro'}>{x.ligado ? (x.soLeitura ? 'ligado · só leitura' : 'ligado · lê e escreve') : 'desligado'}</Chip>
                <p className="basis-full k-meta">Permissão: {x.soLeitura ? 'leitura' : 'leitura e escrita com cartão'} · {x.ultimo_uso ? `último uso ${ha(Date.parse(x.ultimo_uso))}` : 'ainda sem uso'}</p>
                <div className="flex flex-wrap gap-2"><button className="k-btn k-btn-sm" onClick={() => void age(x.ligado ? 'desligar' : 'ligar', x.id)}>{x.ligado ? 'Desligar…' : 'Ligar leitura…'}</button>{x.ligado && <button className="k-btn k-btn-sm" onClick={() => void testar(x)}>Testar</button>}<button className="k-btn k-btn-sm k-btn-danger" onClick={() => void age('remover', x.id)}>Remover configuração…</button></div></li>)}
            {(c.dado?.canais || []).map((x) => {
                const faltaToken = !x.tem_token;
                return <li key={x.id} data-canal={x.id} className="k-rowline py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className="min-w-0 flex-1 basis-[220px]"><span className="font-medium text-koema-text">{x.nome}</span>
                        <span className="k-meta block break-words">Permissão que exige: {x.permissao}</span>
                        {!x.ligado && x.motivo && <span className="k-meta block break-words">{x.motivo}</span>}</span>
                    <Chip tom={x.ligado ? 'verde' : 'neutro'}>{x.ligado ? 'ligado' : 'desligado'}</Chip>
                    {faltaToken && <input type="password" autoComplete="off" spellCheck={false} placeholder="Colar o token do bot" aria-label={`Token do bot de ${x.nome}`}
                        value={tokens[x.id] || ''} onChange={(e) => setTokens((t) => ({ ...t, [x.id]: e.target.value }))}
                        className="h-8 px-2 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent basis-[220px]" />}
                    <button className="k-btn k-btn-sm" disabled={faltaToken && !(tokens[x.id] || '').trim()} onClick={() => void (x.ligado ? desligarCanal(x) : ligarCanal(x))}>{x.ligado ? 'Desligar…' : 'Ligar…'}</button>
                </li>;
            })}
            {(c.dado?.depende_do_ti || []).map((x) => <li key={x.id} data-canal={x.id} className="k-rowline py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="min-w-0 flex-1 basis-[220px]"><span className="font-medium text-koema-text">{x.nome}</span>
                    <span className="k-meta block break-words">{x.motivo}</span><span className="k-meta block break-words">O que falta: {x.falta}</span></span>
                <Chip tom="ambar">{x.estado}</Chip></li>)}
        </ul>
        <p className="k-meta mt-1.5">Slack e Discord nascem desligados. Ligar aqui guarda o token no cofre do sistema (nunca em arquivo) e não precisa reiniciar o app.</p>
    </section>;
}

export default function McpConectores() {
    return <div data-mcp-conectores className="space-y-8">
        <p className="text-k-sm text-koema-muted">O que a Koema usa de fora da conversa e o que o app oferece a outros programas. Nada aqui liga sozinho, e o que sai desta máquina vem escrito na linha.</p>
        <ConectarServico />
        <CasosNaNuvem />
        <ImportarMcp />
        <section aria-label="Conexões guardadas"><Titulo sub="Conexões com outros serviços guardadas no app. Para guardar uma nova, use Personalizar › Conexões.">Conexões guardadas</Titulo><McpLaco /></section>
        <ConectarApi />
        <HistoricoVerificacao />
        <Registro />
        <ServidorDoApp />
        <Conectores />
    </div>;
}
