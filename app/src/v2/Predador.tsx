// Direção: para o Fábio com um alvo na mão (arquivo, link ou ideia); a única ação da tela é entregar o alvo e, com o caso aberto, responder o passo que espera por ele.
// Em destaque: a caixa do alvo; depois de aberto, o passo atual do caso (a seção dele abre sozinha; o resto fica dobrado, o técnico atrás de um clique).
// Variação 2 · movimento 1 · densidade 5.
// Predador (D499, D502; rodada 10) sobre `servidor/predador`, pelo contrato de `servidor/predador/INTEGRACAO.md`, seção 5. A tela não decide
// portão nem estado: tudo vem das rotas /api/k/p. O que vem do alvo ou da sessão é TEXTO PURO (nó de texto; nunca HTML nem Markdown).
// D502: não existe ação de baixar ou clonar que funcione ("Baixar" e "Executar o alvo" chamam as rotas que sempre recusam e mostram o motivo);
// lançador que não é local conta como nuvem (o motivo vem do servidor); o apelido nunca nasce do nome do alvo.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Lock, Copy } from 'lucide-react';
import { useRota, doisTempos, manda, casa, bytes, plural, erroLegivel, diaMes, hora, pedidoPredador } from './api';
import { Vazio, Esqueleto, Dobra, Detalhe, Chip, Ponto, TituloTela, Campo, confirma, avisa } from './kit';
import type { Tom } from './kit';
import { Chave } from './Config';
import BotConversa from './BotConversa';
import type { Classificacao, Escopo as EscopoBot } from './BotConversa';
import { novoRascunho, responder, proximo, intencaoDoServidor, TIPO_NOME, comModelo, normalizar, riscosDoTexto, entradaDoTexto } from './PredadorIntencao';
import type { Rascunho } from './PredadorIntencao';
import PredadorFerramentas from './PredadorFerramentas';

interface Sobre {
    titulo: string; por_tipo: { id: string; nome: string; faco: string; roda: string; sai: string }[]; obra_nova: string; nesta_onda: string; peco_ok: string[]; com_decisao_propria: string[]; nao_faco: string[];
    intencoes: { id: string; nome: string; descricao: string; padrao?: boolean; pede?: string }[]; tipos: { id: string; nome: string }[]; niveis: Record<string, string>;
    estado: { ok: boolean; motivos: string[]; raiz: string }; limites: { itens: number; colado: number; teto_minutos: number };
}
type Entrada = { caminho: string } | { url: string } | { texto: string } | { conteudo_base64: string; nome: string };
interface ItemRec { n: number; tipo: string; confianca: string; tamanho: number | null; nome: string | null; licenca: { texto: string; nivel_provavel: number | null }; risco: string[]; confidencial: { sim: boolean; tipos: string[] }; notas: string[];
    listagem: { itens: number; cortada?: boolean; links_simbolicos?: number; amostra?: string[] } | null; sha256: string; sha_parcial?: boolean }
interface Rec { itens: ItemRec[]; ja_visto: { caso: string; pasta: string; passo: string; veredito: string | null }[]; hub: string }
interface Linha { id: string; apelido: string; tipo_nome: string; passo: string; esperando_voce: boolean; passou_do_teto: boolean; na_fila: boolean; confidencial: boolean; veredito: string | null; aberto_em: string }
interface Entrega { estado: 'entregue' | 'recusada' | 'esperando'; motivos: string[]; faltam?: string[]; avisos?: string[];
    resumo: { arquivos: { nome: string; bytes: number; sha256: string | null }[]; absorcao: { linhas: number; por_veredito: Record<string, number> } | null; saida: { arquivos: number; bytes: number }; verificacao: string; copia: string } }
interface CasoP { id: string; pasta: string; dir: string; apelido: string; tipo: string; confidencial: { sim: boolean; tipos: string[] }; avisos: string[]; nivel: { nivel: number | 'PARA'; confere: boolean } | null;
    tem_alvo_terceiro: boolean; // onda 30p (D619): decidido pelo servidor, pela origem do alvo; ideia sem alvo de terceiro pula o portão de licença
    plano: { sha: string; aprovado: boolean; aprovado_em: string | null }; despacho: { lancador: string; em: string } | null; em_andamento: boolean; entrega: Entrega | null; fim: { tipo: string; em: string; motivo: string | null } | null;
    leu_conteudo_externo: boolean; linhas_ignoradas: number; passou_do_teto: boolean; passo: string; veredito: string | null; nuvem_permitida?: boolean; nuvem_restricao?: string | null; restricao_herdada_de?: { id: string; apelido: string | null } | null }
interface Vista { caso: CasoP; linha_do_tempo: { n: number; passo: string; estado: string; quando?: string | null; falta?: string | null; lancador?: string | null }[]; entrega_agora: Entrega | null; arquivos: string[];
    candidatos: { indice: number; titulo: string; conteudo: string; evidencia: boolean; proposto: boolean }[];
    // onda 30p: proposta de nível pela licença já lida por fora (null quando não se aplica ou já foi registrado)
    nivel_proposto: { nivel: number | 'PARA'; porque: string } | null;
    seletor: { lancadores: { id: string; nome: string; local: boolean; disponivel: boolean; motivo: string | null }[]; explicacao: string | null }; frase: string }
interface Arq { nome: string; bytes: number; cortado: boolean; texto: string; confiavel: string }
/** Onda de tela 1 · o caderno de investigação (GET p/caderno): as seções que a tela do caso ainda não mostrava. Tudo o que vem do alvo ou da sessão é texto. */
interface Caderno {
    alvo: { tipo_nome: string; contexto: string; ja_visto?: { caso: string; pasta: string }[]; itens: { n: number; tipo_nome: string; nome: string | null; dominio: string | null; tamanho: number | null; sha256: string; risco: string[]; licenca: string | null }[] };
    brief: { intencao_nome: string; ate_onde?: string | null; nao_fazer?: string | null; o_que_melhorar: string | null; tem_alvo_terceiro: boolean; nivel: { nivel: number | 'PARA'; nome: string } | null; briefing: { arquivo: string } | null; lancador: string | null; local: boolean | null; teto_minutos: number | null };
    achados: { itens: { n: number; ideia: string; evidencia: string; ja_temos: string; esforco: string; veredito: string; tem_evidencia: boolean }[]; sem_evidencia: number; confiavel: string };
    incognitas: { origem: string; texto: string }[]; pode: { parar: boolean; retomar: boolean };
}

// onda 30p (D619): sem alvo de terceiro não existe "portão de licença" — o rótulo evita o jargão (fica em linguagem simples)
const PASSO: Record<string, string> = { licenca: 'Falta decidir como a Koema trata o que leu', plano: 'Falta a sua aprovação do plano', pronto_para_despachar: 'Plano aprovado: falta despachar o estudo', estudo: 'Estudo em andamento',
    entregue: 'Entrega conferida', entrega_recusada: 'Entrega recusada', concluido: 'Caso concluído', descartado: 'Caso descartado' };
const ESTADO: Record<string, [string, Tom]> = { feito: ['feito', 'verde'], esperando_voce: ['esperando você', 'ambar'], andando: ['andando', 'azul'], passou_do_teto: ['passou do teto', 'vermelho'], parado: ['parado', 'neutro'],
    na_fila: ['na fila', 'neutro'], a_fazer: ['a fazer', 'neutro'] };
const COPIA: Record<string, string> = { nao_se_aplica: 'não se aplica (sem saída construída)', nao_rodou: 'não rodou', limpo: 'limpo', reprovou: 'reprovou' };
const DA_SESSAO = ['ABSORCAO.md', 'ESPEC.md', 'PROPOSTA.md', 'DESCARTADO.md', 'VERIFICACAO.md'];
const campo = 'w-full min-h-[32px] px-2 py-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';
const quando = (iso?: string | null) => { const t = iso ? Date.parse(iso) : 0; return t ? `${diaMes(t)} às ${hora(t)}` : ''; };
const falhou = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);
const pergunta = (titulo: string, rotulo: string, perigo?: boolean) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo, perigo });
const base64 = (f: File) => new Promise<string>((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => erro(new Error('não deu para ler o arquivo')); r.readAsDataURL(f); });
// no app instalado o preload devolve o caminho do item solto; no navegador não há caminho e o conteúdo vai colado (até o teto do servidor)
const caminhoDe = (f: File) => (window as unknown as { caminhoDoArquivo?: (f: File) => string }).caminhoDoArquivo?.(f) || '';
// Onda 18n (P2) · a marca (sha256) do texto EXATO que vai em p/abrir: todo item digitado (texto ou endereço), na ordem, um por linha.
// O servidor refaz a conta com o que recebeu e recusa se não bater (servidor/predador/predador.mjs, textoDoCaso).
// shortcut: usa crypto.subtle, que só existe em contexto seguro (127.0.0.1, https); se o app for servido por http na rede, trocar por sha256 em JS.
const marcaDoTexto = async (itens: Entrada[]) => {
    const t = itens.map((i) => ('texto' in i ? i.texto : 'url' in i ? i.url : null)).filter((x): x is string => typeof x === 'string').join('\n');
    if (!t) return undefined;
    if (!globalThis.crypto?.subtle) throw new Error('este navegador não calcula a marca do texto (a página precisa estar em 127.0.0.1 ou https)');
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
};

const Pilula = ({ marcada, onClick, children, title }: { marcada: boolean; onClick: () => void; children: string; title?: string }) =>
    <button role="radio" aria-checked={marcada} title={title} onClick={onClick} className={`h-8 max-md:h-11 px-3 rounded-full border text-k-sm ${marcada ? 'border-koema-accent bg-koema-accent/10 text-koema-text font-medium' : 'border-koema-line/10 text-koema-muted hover:bg-koema-line/[0.06]'}`}>{children}</button>;
/** Texto de arquivo do caso: sempre <pre>, nunca interpretado. */
const Puro = ({ children }: { children: string }) => <pre className="k-term px-3 py-2 whitespace-pre-wrap break-words max-h-80 !overflow-y-auto">{children}</pre>;

function Arquivo({ id, nome, v }: { id: string; nome: string; v?: string }) {
    const { dado, erro } = useRota<Arq>(`p/arquivo?id=${id}&nome=${nome}${v ? `&v=${v}` : ''}`);
    if (!dado) return <p className="text-k-sm text-koema-muted">{erro ? 'O arquivo não pôde ser lido.' : 'Lendo…'}</p>;
    return <div className="space-y-1"><Puro>{dado.texto}</Puro><p className="k-meta">{dado.confiavel} · {bytes(dado.bytes)}{dado.cortado ? ' · cortado no teto de leitura' : ''}</p></div>;
}

// ── O bloco fixo: gerado da tabela do servidor (`GET sobre`), mostrado como veio.
function OQueFaco({ sobre }: { sobre: Sobre }) {
    const linha = (rotulo: string, itens: string[]) => <p><span className="text-koema-text">{rotulo}:</span> {itens.join('; ')}.</p>;
    return <details className="k-detalhe k-card px-4 py-3 space-y-1.5 text-k-sm text-koema-muted"><summary>Como o Predador trabalha e quando pede sua decisão</summary>
        <p className="text-koema-text font-medium">{sobre.titulo}</p>
        <p>{sobre.obra_nova} {sobre.nesta_onda}</p>
        {linha('Peço o seu OK para', sobre.peco_ok)}{linha('Pede decisão própria (ainda não faço)', sobre.com_decisao_propria)}{linha('Não faço', sobre.nao_faco)}
        <Detalhe rotulo="Como trato cada tipo de alvo">{sobre.por_tipo.map((t) => <p key={t.id}><span className="text-koema-text">{t.nome}.</span> {t.faco} Rodar: {t.roda} Sai: {t.sai}.</p>)}</Detalhe>
    </details>;
}

// ── ALVO e RECONHECIMENTO (legado): mantido para paridade; ConversaPredador é a entrada principal agora.
function Alvo({ sobre }: { sobre: Sobre }) {
    const [texto, setTexto] = useState(() => { const t = pedidoPredador.texto; pedidoPredador.texto = ''; return t; }), [soltos, setSoltos] = useState<{ rotulo: string; item: Entrada }[]>([]), [rec, setRec] = useState<Rec | null>(null);
    const [intencao, setIntencao] = useState(() => sobre.intencoes.find((i) => i.padrao)?.id || sobre.intencoes[0]?.id), [melhorar, setMelhorar] = useState('');
    const [apelido, setApelido] = useState(''), [conf, setConf] = useState(false), [ocupado, setOcupado] = useState(false), [arrasta, setArrasta] = useState(false), arq = useRef<HTMLInputElement>(null);
    const itens = (s = soltos): Entrada[] => { const t = normalizar(texto); return [...s.map((x) => x.item), ...(t ? [entradaDoTexto(t)] : [])]; };
    const reconhece = async (s = soltos) => { const l = itens(s); if (!l.length) return; setOcupado(true); try { setRec(await manda<Rec>('p/reconhecer', { itens: l })); } catch (e) { setRec(null); falhou(e); } setOcupado(false); };
    const recebe = async (arqs: File[]) => {
        const novos: typeof soltos = [];
        for (const f of arqs) {
            const caminho = caminhoDe(f), nome = f.name || 'colado';
            if (caminho) novos.push({ rotulo: nome, item: { caminho } });
            else if (f.size > sobre.limites.colado) avisa(`${nome} passa de ${bytes(sobre.limites.colado)}: o conteúdo não vai colado. Salve e solte o arquivo no app instalado (ele entra por caminho).`, true);
            else try { novos.push({ rotulo: nome, item: { conteudo_base64: await base64(f), nome } }); } catch (e) { falhou(e); }
        }
        if (!novos.length) return;
        const s = [...soltos, ...novos].slice(0, sobre.limites.itens); setSoltos(s); void reconhece(s); // soltar já reconhece (não cria caso)
    };
    const abre = async () => {
        setOcupado(true);
        try {
            const l = itens(); // onda 18n: o texto da caixa (o que a pessoa escreveu e está vendo) vai com a marca dele
            const d = await manda<{ caso: { id: string } }>('p/abrir', { itens: l, texto_confirmado: await marcaDoTexto(l), intencao, ...(pede ? { melhorar } : {}), ...(apelido.trim() ? { apelido: apelido.trim() } : {}), ...(conf ? { confidencial: true } : {}) });
            window.location.hash = `#/predador/${d.caso.id}`;
        } catch (e) { falhou(e); }
        setOcupado(false);
    };
    const pede = sobre.intencoes.find((i) => i.id === intencao)?.pede, jaConf = !!rec?.itens.some((i) => i.confidencial.sim), tipo = (id: string) => sobre.tipos.find((t) => t.id === id)?.nome || id;
    return <>
        <section aria-label="Alvo" className={`k-hero p-5 sm:p-6 space-y-3 ${arrasta ? 'ring-2 ring-koema-accent' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setArrasta(true); }} onDragLeave={() => setArrasta(false)} onDrop={(e) => { e.preventDefault(); setArrasta(false); void recebe([...e.dataTransfer.files]); }}>
            {/* rodada 10: a caixa é a coisa em destaque da tela e diz o que aceita (os tipos vêm da tabela do servidor) */}
            <div><h2 className="!text-k-lg !font-semibold text-koema-text">Jogue aqui o que você quer que a Koema estude</h2>
                <p data-tipos className="mt-1 text-k-sm text-koema-muted">Aceito arquivo, pasta, link, app ou texto. Reconheço como: {sobre.tipos.map((t) => t.nome).join(' · ')}.</p></div>
            <textarea aria-label="Alvo: solte um arquivo ou pasta, cole um link ou escreva a ideia" rows={3} maxLength={20000} value={texto} placeholder="Solte um arquivo ou pasta aqui, cole um link ou escreva a ideia" className="glass-input !py-2.5 text-k-md"
                onChange={(e) => { setTexto(e.target.value); setRec(null); }} onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void recebe([...e.clipboardData.files]); } }}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void reconhece(); }} />
            {soltos.length > 0 && <ul aria-label="Itens soltos" className="flex flex-wrap gap-1.5">{soltos.map((s, i) => <li key={i} className="k-badge text-koema-muted border-koema-line/10 bg-koema-line/[0.05] max-w-full"><span className="truncate">{s.rotulo}</span>
                <button aria-label={`Tirar ${s.rotulo}`} className="ml-1 text-koema-faint hover:text-koema-text" onClick={() => { setSoltos(soltos.filter((_, j) => j !== i)); setRec(null); }}>×</button></li>)}</ul>}
            <div role="radiogroup" aria-label="Intenção" className="flex flex-wrap gap-1.5">{sobre.intencoes.map((i) => <Pilula key={i.id} marcada={i.id === intencao} title={i.descricao} onClick={() => setIntencao(i.id)}>{i.nome}</Pilula>)}</div>
            {pede && <input aria-label={`Melhorar: ${pede}`} className={campo} maxLength={500} value={melhorar} placeholder={`${pede} (de 3 a 500 caracteres)`} onChange={(e) => setMelhorar(e.target.value)} />}
            <div className="flex flex-wrap items-center gap-2">
                <input ref={arq} type="file" multiple hidden aria-label="Escolher arquivo do alvo" onChange={(e) => { void recebe([...(e.target.files || [])]); e.target.value = ''; }} />
                <button className="k-btn" onClick={() => arq.current?.click()}>Escolher arquivo</button>
                <span className="k-meta min-w-0 flex-1 basis-[180px]">Reconhecer só olha por fora: não cria caso, não abre o conteúdo, não baixa nada.</span>
                {!rec && <button className="k-btn k-btn-primary" disabled={ocupado || !itens().length} onClick={() => void reconhece()}>Reconhecer</button>}
            </div>
            {/* até onde o fluxo vai HOJE, sem enfeite: o que roda sozinho, onde espera o OK e o que não acontece aqui */}
            <p data-ate-onde className="pt-3 border-t border-koema-line/[0.09] text-k-sm text-koema-muted"><span className="text-koema-text">Até onde vai hoje:</span> do alvo até a proposta conferida. Sozinha eu reconheço o alvo, monto o caso e o plano e confiro a entrega. Espero o seu OK para {sobre.peco_ok.length} passos ({sobre.peco_ok.map((x) => x.split(' (')[0]).join('; ')}). Baixar e executar o alvo não acontecem aqui: cada um pede decisão própria no painel.</p>
        </section>
        {rec && <section aria-label="Reconhecimento" className="k-card">
            {rec.itens.map((i) => <div key={i.n} className="k-rowline px-4 py-3 space-y-1.5">
                <p className="text-koema-text font-medium">{tipo(i.tipo)}<span className="k-meta font-normal ml-2">confiança {i.confianca}{i.tamanho != null ? ` · ${bytes(i.tamanho)}` : ''}</span></p>
                {i.nome && <p className="text-k-sm text-koema-muted break-all">{i.nome}</p>}
                <p className="text-k-sm text-koema-muted break-words">Licença: {i.licenca.texto}. Nível provável: {i.licenca.nivel_provavel ?? 'não sei'}.</p>
                {(i.risco.length > 0 || i.confidencial.sim) && <p className="flex flex-wrap gap-1.5">{i.confidencial.sim && <Chip tom="ambar">confidencial: {i.confidencial.tipos.join(', ').replace(/_/g, ' ')}</Chip>}
                    {i.risco.filter((x) => x !== 'confidencial').map((x) => <Chip key={x}>{x.replace(/_/g, ' ')}</Chip>)}</p>}
                {i.notas.map((n, j) => <p key={j} className="text-k-sm text-koema-muted break-words">{n}</p>)}
                <Detalhe rotulo="Listagem e código de conferência"><p className="k-meta font-mono break-all">{i.listagem ? `${plural(i.listagem.itens, 'item', 'itens')}${i.listagem.cortada ? ' (cortada)' : ''}${i.listagem.links_simbolicos ? ` · ${plural(i.listagem.links_simbolicos, 'link simbólico não seguido', 'links simbólicos não seguidos')}` : ''}${i.listagem.amostra?.length ? ` · ${i.listagem.amostra.join(', ')}` : ''} · ` : ''}sha256 {i.sha256}{i.sha_parcial ? ' (parcial)' : ''}</p></Detalhe>
            </div>)}
            <div className="k-rowline px-4 py-3 space-y-2.5">
                {texto.trim() && <label className="block text-k-sm text-koema-text">O caso abre com este texto:
                    <textarea aria-label="Texto confirmado no modo clássico" className={`${campo} mt-1`} rows={3} value={texto}
                        onChange={(e) => setTexto(e.target.value)} onBlur={() => setTexto(normalizar(texto))} />
                </label>}
                {riscosDoTexto(texto).length > 0 && <p role="alert" className="text-k-sm text-koema-warn break-words">Atenção: este texto fala de {riscosDoTexto(texto).join(', ')}. Confira o texto antes de abrir.</p>}
                <p className="text-k-sm text-koema-muted break-words">{rec.ja_visto.length ? <>Já visto em {rec.ja_visto.map((j, k) => <span key={j.caso}>{k ? ', ' : ''}<a className="underline text-koema-text" href={`#/predador/${j.caso}`}>{j.pasta}</a> ({j.veredito || PASSO[j.passo] || j.passo})</span>)}. </> : 'Nenhum caso anterior com este alvo. '}Memória: {rec.hub}.</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <label className="flex items-center gap-2 text-k-sm text-koema-text"><Chave rotulo="É confidencial" ligada={conf || jaConf} travada={jaConf} muda={setConf} />É confidencial<span className="k-meta">{jaConf ? 'marcado pelo reconhecimento; a marca só sobe' : 'só lançador local'}</span></label>
                    <input aria-label="Apelido do caso (opcional)" className={`${campo} !w-48 max-w-full`} maxLength={24} value={apelido} placeholder="Apelido (opcional)" onChange={(e) => setApelido(e.target.value)} />
                    <button className="k-btn k-btn-primary ml-auto" disabled={ocupado} onClick={() => void abre()}>Abrir caso</button>
                </div>
            </div>
        </section>}
    </>;
}

// ── Lista de casos, com os quatro filtros.
const FILTROS: [string, string, (c: Linha) => boolean][] = [['abertos', 'Abertos', (c) => !/^(concluido|descartado)$/.test(c.passo)], ['esperando', 'Esperando você', (c) => c.esperando_voce],
    ['concluidos', 'Concluídos', (c) => c.passo === 'concluido'], ['descartados', 'Descartados', (c) => c.passo === 'descartado']];
function Casos() {
    const [q, setQ] = useState(''), termo = q.trim();
    const { dado, erro, denovo } = useRota<{ casos: Linha[] }>(`p/casos${termo ? `?q=${encodeURIComponent(termo)}` : ''}`, 15000), [f, setF] = useState('abertos');
    // falha de serviço de verdade (a raiz recusada nem chega aqui): tom neutro, com nova tentativa
    if (!dado) return erro ? <div className="k-card"><Vazio titulo="Sem a lista de casos" sub="O serviço local não respondeu agora." acao={<button className="k-btn" onClick={denovo}>Tentar de novo</button>} /></div> : null;
    if (!dado.casos.length && !termo) return null; // sem caso nenhum, a tela é só a caixa do alvo
    // com busca, os quatro filtros cedem o lugar: o resultado vem de qualquer estado (o servidor procura em apelido, tipo, intenção, passo, veredito e nome do alvo)
    const lista = termo ? dado.casos : dado.casos.filter(FILTROS.find((x) => x[0] === f)![2]);
    return <section aria-label="Casos" className="k-card">
        <div className="px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            {termo ? <p role="status" data-resultado-busca className="min-w-0 flex-1 basis-[180px] px-1 text-k-sm text-koema-muted">{plural(dado.casos.length, 'caso', 'casos')} com “{termo}”, em qualquer estado</p>
                : <div role="tablist" aria-label="Filtro dos casos" className="min-w-0 flex-1 basis-[180px] flex flex-wrap gap-1">{FILTROS.map(([id, nome, fn]) => <button key={id} role="tab" aria-selected={f === id} onClick={() => setF(id)}
                    className={`h-8 max-md:h-11 px-2.5 rounded-k-sm text-k-sm ${f === id ? 'bg-koema-line/10 text-koema-text font-medium' : 'text-koema-muted hover:bg-koema-line/[0.06]'}`}>{nome} <span className="text-koema-faint">{dado.casos.filter(fn).length}</span></button>)}</div>}
            <input type="search" aria-label="Buscar nos casos" placeholder="Buscar nos casos" className={`${campo} !w-56 max-w-full max-md:!min-h-[44px]`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {lista.length === 0 ? <Vazio titulo={termo ? 'Nenhum caso com esses termos' : 'Nenhum caso neste filtro'} sub={termo ? 'Todo termo digitado tem de aparecer no caso. Apague a busca para ver todos.' : undefined} /> : lista.map((c) => <a key={c.id} href={`#/predador/${c.id}`} className="k-rowline px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 hover:bg-koema-line/[0.04]">
            <span className="min-w-0 flex-1 basis-[200px]"><span className="text-koema-text font-medium break-words">{c.apelido}</span>{c.confidencial && <Lock size={13} aria-label="confidencial" className="inline ml-1.5 text-koema-warn" />}
                <span className="block k-meta break-words">{c.tipo_nome} · {PASSO[c.passo] || c.passo} · aberto em {quando(c.aberto_em)}</span></span>
            {c.passou_do_teto ? <Chip tom="vermelho">passou do teto</Chip> : c.esperando_voce && <Chip tom="ambar">esperando você</Chip>}{c.na_fila && <Chip>na fila</Chip>}{c.veredito && <Chip tom={c.veredito === 'PROPOSTA ENTREGUE' ? 'verde' : 'neutro'}>{c.veredito.toLowerCase()}</Chip>}
        </a>)}
    </section>;
}

// ── O caso: linha do tempo e as três seções (plano com o portão de licença, despacho, entrega). A do passo atual nasce aberta.
function Caso({ id, sobre }: { id: string; sobre: Sobre }) {
    const { dado, erro, denovo } = useRota<Vista>(`p/caso?id=${encodeURIComponent(id)}`, 4000), [man, setMan] = useState<Record<string, boolean>>({}), [foco, setFoco] = useState<string | null>(null);
    const [nv, setNv] = useState(''), [porque, setPorque] = useState(''), [fonte, setFonte] = useState(''), [patentes, setPatentes] = useState('');
    const [mudarNivel, setMudarNivel] = useState(false); // onda 30p (D619): só abre o detalhe técnico do portão de licença se a pessoa pedir
    const [lanc, setLanc] = useState(''), [sessao, setSessao] = useState(''), [recusas, setRecusas] = useState<Record<string, string>>({}), [aba, setAba] = useState('');
    // a entrega deixou de estar "esperando": o servidor confere tudo e registra (uma vez por mudança; conferir de novo sem mudança não repete o registro)
    const pronta = !!dado?.caso.em_andamento && !!dado.entrega_agora && dado.entrega_agora.estado !== 'esperando';
    // M5 (rodada 10): "em andamento" só é verdade com uma sessão aberta na pasta do caso. A lista vem do Terminal (pasta de cada sessão do app).
    const term = useRota<{ sessoes: { nome: string; pasta: string | null }[] }>('o2/terminal/sessoes', 4000);
    const cad = useRota<Caderno>(`p/caderno?id=${encodeURIComponent(id)}`, 4000).dado;
    const rele = useRef(denovo); useEffect(() => { rele.current = denovo; });
    useEffect(() => { if (pronta) void manda('p/conferir', { caso: id }).then(() => rele.current(), () => {}); }, [pronta, id]);
    if (!dado) return erro ? <div className="k-card"><Vazio erro titulo="Caso não encontrado" sub="Ele não existe nesta instância ou o serviço local não respondeu." acao={<a className="k-btn" href="#/predador">Voltar aos casos</a>} /></div> : <Esqueleto linhas={3} oQue="o caso" />;
    const { caso: c, seletor, candidatos } = dado, e = c.entrega, agora = dado.entrega_agora;
    const atual = /^(licenca|plano)$/.test(c.passo) ? 'plano' : /^(pronto_para_despachar|estudo)$/.test(c.passo) ? 'despacho' : 'entrega';
    // onda 18h (P2-6): o índice destaca UMA seção (a que você foi por último; senão, a do passo atual), não todas as abertas
    const aberta = (k: string) => man[k] ?? (k === atual && !c.fim), alterna = (k: string) => setMan({ ...man, [k]: !aberta(k) });
    /** ação com confirmação pelo texto exato do servidor (428 → `confirmacao`); `null` = a pessoa desistiu */
    const age = async <T,>(rota: string, corpo: Record<string, unknown>, titulo: string, rotulo: string, perigo?: boolean) => {
        try { const r = await doisTempos<T>(`p/${rota}`, { caso: id, ...corpo }, pergunta(titulo, rotulo, perigo)); denovo(); return r; } catch (x) { falhou(x); denovo(); return null; }
    };
    const simples = (rota: string, corpo: Record<string, unknown>, ok: string) => manda(`p/${rota}`, { caso: id, ...corpo }).then(() => { avisa(ok); denovo(); }, falhou);
    // portão fechado: a rota sempre recusa; a tela mostra o motivo que o servidor escreveu
    const portao = (qual: string) => manda(`p/portao/${qual}`, { caso: id }).then(() => {}, (x) => setRecusas((r) => ({ ...r, [qual]: erroLegivel(x) })));
    // o terminal é aberto pela rota dele, com a confirmação dela; o servidor do Predador não abre sessão
    const abreTerminal = async (abrir = { rota: '/api/k/o2/terminal/abrir', corpo: { lancador: c.despacho?.lancador, pasta: c.dir, frase: 'predador' } as Record<string, unknown> }) => {
        try { const d = await doisTempos<{ sessao: string }>(abrir.rota.replace(/^\/api\/k\//, ''), abrir.corpo, pergunta('Abrir um terminal na pasta do caso?', 'Abrir o terminal')); if (d) setSessao(d.sessao); } catch (x) { falhou(x); }
    };
    const despacha = async (lancador: string) => { const d = await age<{ abrir: { rota: string; corpo: Record<string, unknown> } }>('despachar', { lancador }, 'Despachar o estudo?', 'Despachar'); if (d) { setMan((m) => ({ ...m, despacho: true })); await abreTerminal(d.abrir); } };
    const retoma = async () => {
        const l = seletor.lancadores.find((x) => x.id === c.despacho?.lancador && x.disponivel) || escolhido;
        if (!l) return avisa('Nenhum lançador disponível para retomar: o motivo está em “Despacho do estudo”.', true);
        const d = await age<{ abrir: { rota: string; corpo: Record<string, unknown> } }>('retomar', { lancador: l.id }, 'Retomar o estudo?', 'Retomar');
        if (d) { setMan((m) => ({ ...m, despacho: true })); await abreTerminal(d.abrir); }
    };
    // índice do caderno: abre a seção e leva até ela
    const vai = (k: string) => { setFoco(k); setMan((m) => ({ ...m, [k]: true })); window.setTimeout(() => document.getElementById(`cad-${k}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60); };
    const copia = () => navigator.clipboard.writeText(dado.frase).then(() => avisa('Frase copiada: cole no terminal aberto na pasta do caso.'), () => avisa('Não deu para copiar: selecione a frase e copie à mão.', true));
    const pedeMudanca = async () => { const t = await confirma({ titulo: 'Pedir mudança no plano', linhas: ['O plano é gerado de novo com os seus ajustes.', 'A aprovação anterior deixa de valer.'], rotulo: 'Gerar de novo', comTexto: 'O que mudar no plano' }); if (typeof t === 'string') void simples('plano/editar', { ajustes: t }, 'Plano gerado de novo.'); };
    const descarta = async () => { const t = await confirma({ titulo: 'Descartar este caso?', linhas: ['A pasta fica: caso descartado continua respondendo “já vimos isso?”.'], rotulo: 'Continuar', comTexto: 'Motivo (de 3 a 500 caracteres)' }); if (typeof t === 'string') void age('descartar', { motivo: t }, 'Descartar este caso?', 'Descartar', true); };
    const motivos = [...new Set(seletor.lancadores.map((l) => l.motivo).filter(Boolean))];
    const escolhido = seletor.lancadores.find((l) => l.id === lanc && l.disponivel) || seletor.lancadores.find((l) => l.disponivel);
    const INDICE: [string, string, number | null, boolean][] = [['alvo', 'Alvo', cad?.alvo.itens.length ?? null, true], ['brief', 'Pedido', null, true], ['plano', 'Plano', null, true],
        ['achados', 'Achados', cad?.achados.itens.length ?? null, true], ['incognitas', 'Incógnitas', cad?.incognitas.length ?? null, true], ['entrega', 'Entrega', null, !!c.despacho]];
    const viva = term.dado?.sessoes.find((s) => s.pasta === c.dir)?.nome || (term.dado?.sessoes.some((s) => s.nome === sessao) ? sessao : ''), semSessao = c.em_andamento && !!term.dado && !viva;
    // onda 30p (D619): sem alvo de terceiro não há nada para travar aqui (o portão de licença não existe para ideia pura)
    const travaAprovar = !c.tem_alvo_terceiro ? '' : !c.nivel ? 'Decida acima como a Koema trata o que leu.' : !c.nivel.confere ? 'O portão de licença gravado no disco não é o que foi registrado aqui: salve de novo.' : c.nivel.nivel === 'PARA' ? 'Nível PARA: o caso fica parado até você decidir e registrar outro nível.' : '';
    const avisos = c.avisos.filter((a) => !/linha\(s\) do registro/.test(a)), abas = DA_SESSAO.filter((n) => dado.arquivos.includes(n)), abaVista = abas.includes(aba) ? aba : abas[0];
    return <div className="w-full space-y-3">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <a className="k-btn k-btn-sm" href="#/predador"><ArrowLeft size={14} />Casos</a>
            <p className="min-w-0 flex-1 basis-[200px] k-meta break-words">{c.apelido} · {sobre.tipos.find((t) => t.id === c.tipo)?.nome || c.tipo}{c.veredito ? ` · ${c.veredito.toLowerCase()}` : ''}</p>
            {/* onda 18n: caso que herda restrição de outro não mostra "É confidencial" desligado (parecia livre): diz de quem herdou */}
            {c.restricao_herdada_de
                ? <p data-restricao-herdada className="flex items-center gap-1.5 text-k-sm text-koema-text"><Lock size={14} aria-hidden className="text-koema-warn" />restrição herdada de <a className="underline" href={`#/predador/${c.restricao_herdada_de.id}`}>{c.restricao_herdada_de.apelido || 'caso'} ({c.restricao_herdada_de.id})</a></p>
                : <label className="flex items-center gap-2 text-k-sm text-koema-text">{c.confidencial.sim && <Lock size={14} aria-hidden className="text-koema-warn" />}<Chave rotulo="É confidencial" ligada={c.confidencial.sim} travada={c.confidencial.sim || !!c.fim} muda={() => void simples('confidencial', {}, 'Caso marcado confidencial: só lançador local.')} />É confidencial</label>}
            {/* onda 18l (D602): todo caso nasce fechado para nuvem; abrir pede o clique de confirmação, fechar não */}
            <label data-nuvem className="flex items-center gap-2 text-k-sm text-koema-text" title={c.nuvem_restricao || undefined}><Chave rotulo="Pode usar nuvem" ligada={!!c.nuvem_permitida && !c.nuvem_restricao} travada={!!c.nuvem_restricao || !!c.fim}
                muda={(v) => void (v ? age('nuvem', { permitir: true }, 'Abrir este caso para nuvem?', 'Abrir para nuvem', true) : simples('nuvem', { permitir: false }, 'Caso fechado para nuvem: só lançador local.'))} />Pode usar nuvem
                <span className="k-meta">{c.nuvem_restricao ? (c.nuvem_permitida ? 'não: revogado' : 'não: restrito') : c.nuvem_permitida ? 'aberto por você' : 'fechado'}</span></label>
        </header>
        {/* onda 18m: a fonte ficou restrita depois que você abriu para nuvem: a permissão deixa de valer, e o motivo aparece aqui */}
        {c.nuvem_permitida && c.nuvem_restricao && <p role="alert" data-nuvem-revogada className="px-3.5 py-2 rounded-k-md border border-koema-warn/40 text-k-sm text-koema-text break-words">
            Permissão de nuvem revogada: {c.nuvem_restricao}. Só lançador local (claude-local) até a restrição sair.</p>}
        <TituloTela data-passo={c.passo}>{c.passou_do_teto ? 'O estudo passou do teto: dar mais tempo ou parar' : semSessao ? 'Estudo despachado, sem sessão aberta: abra o terminal ou pare' : PASSO[c.passo] || c.passo}{c.fim?.motivo ? <span className="block text-k-sm font-normal text-koema-muted">Motivo: {c.fim.motivo}</span> : null}</TituloTela>
        {(avisos.length > 0 || c.linhas_ignoradas > 0) && <div role="note" className="px-3.5 py-2 rounded-k-md border border-koema-warn/40 text-k-sm text-koema-text space-y-0.5">
            {c.linhas_ignoradas > 0 && <p>{plural(c.linhas_ignoradas, 'linha ignorada', 'linhas ignoradas')} no registro do caso: não {c.linhas_ignoradas === 1 ? 'foi escrita' : 'foram escritas'} pelo app e nada mudou por causa {c.linhas_ignoradas === 1 ? 'dela' : 'delas'}.</p>}
            {avisos.map((a) => <p key={a} className="break-words">{a}</p>)}</div>}

        {/* Caderno de investigação: Alvo · Brief · Plano · Achados · Incógnitas · Entrega. O índice abre a seção e leva até ela. */}
        <nav aria-label="Caderno do caso" data-caderno className="flex flex-wrap gap-1">{INDICE.map(([k, nome, n, existe]) => <button key={k} disabled={!existe} title={existe ? undefined : 'Aparece depois do despacho'} aria-expanded={aberta(k)} aria-current={k === (foco ?? atual) ? 'true' : undefined} onClick={() => vai(k)}
            className={`h-8 max-md:h-11 px-2.5 rounded-k-sm text-k-sm disabled:opacity-50 ${k === (foco ?? atual) ? 'bg-koema-line/10 text-koema-text font-medium' : 'text-koema-muted enabled:hover:bg-koema-line/[0.06]'}`}>{nome}{n != null && <span className={k === 'incognitas' && n > 0 ? ' text-koema-warn' : ' text-koema-faint'}> {n}</span>}</button>)}</nav>
        {cad && <Dobra id="cad-alvo" titulo="Alvo" n={cad.alvo.itens.length} resumo={`${cad.alvo.tipo_nome}${c.confidencial.sim ? ' · confidencial' : ''}${cad.alvo.ja_visto?.length ? ' · já visto em outro caso' : ''}`} aberta={aberta('alvo')} alterna={() => alterna('alvo')}>
            <div className="px-4 py-3 space-y-3">
                {cad.alvo.itens.map((i) => <div key={i.n} data-item-alvo className="space-y-0.5 text-k-sm">
                    <p className="text-koema-text font-medium">{i.tipo_nome}{i.tamanho != null && <span className="k-meta font-normal ml-2">{bytes(i.tamanho)}</span>}</p>
                    {(i.nome || i.dominio) && <p className="text-koema-muted break-all">{i.nome || i.dominio}</p>}
                    {i.licenca && <p className="text-koema-muted break-words">Licença: {i.licenca}</p>}
                    {i.risco.length > 0 && <p className="flex flex-wrap gap-1.5 pt-0.5">{i.risco.map((x) => <Chip key={x}>{x.replace(/_/g, ' ')}</Chip>)}</p>}
                    <Detalhe rotulo="Código de conferência"><p className="k-meta font-mono break-all">sha256 {i.sha256}</p></Detalhe>
                </div>)}
                {!!cad.alvo.ja_visto?.length && <p className="text-k-sm text-koema-muted break-words">Já visto em {cad.alvo.ja_visto.map((j, k) => <span key={j.caso}>{k ? ', ' : ''}<a className="underline text-koema-text" href={`#/predador/${j.caso}`}>{j.pasta}</a></span>)}.</p>}
                <p className="k-meta break-words">Nome e endereço vêm de fora e aparecem como texto. O conteúdo do alvo fica na pasta do caso ({cad.alvo.contexto}), como dado não confiável.</p>
            </div>
        </Dobra>}
        {cad && <Dobra id="cad-brief" titulo="Pedido" resumo={`${cad.brief.intencao_nome}${!cad.brief.tem_alvo_terceiro ? ' · ideia sem alvo de terceiro' : cad.brief.nivel ? ` · nível ${cad.brief.nivel.nivel}` : ' · falta decidir'}${cad.brief.lancador ? ` · ${seletor.lancadores.find((l) => l.id === cad.brief.lancador)?.nome || cad.brief.lancador}` : ''}`} aberta={aberta('brief')} alterna={() => alterna('brief')}>
            <dl data-brief className="px-4 py-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-k-sm">
                <dt className="text-koema-muted">Intenção</dt><dd className="text-koema-text break-words">{cad.brief.intencao_nome}{cad.brief.o_que_melhorar ? <span className="block k-meta">o que melhorar: {cad.brief.o_que_melhorar}</span> : null}</dd>
                {cad.brief.ate_onde && <><dt className="text-koema-muted">Até onde</dt><dd data-ate-onde className="text-koema-text break-words">{cad.brief.ate_onde}</dd></>}
                {cad.brief.nao_fazer && <><dt className="text-koema-muted">Não fazer</dt><dd data-nao-fazer className="text-koema-text break-words">{cad.brief.nao_fazer}</dd></>}
                {/* onda 30p (D619): sem alvo de terceiro não existe "quanto pode copiar" a decidir */}
                <dt className="text-koema-muted">Quanto pode copiar</dt><dd data-quanto-pode-copiar className="text-koema-text break-words">{!cad.brief.tem_alvo_terceiro ? 'não se aplica: ideia sem alvo de terceiro' : cad.brief.nivel ? `${cad.brief.nivel.nivel === 'PARA' ? 'PARA' : `Nível ${cad.brief.nivel.nivel}`}: ${cad.brief.nivel.nome}` : 'ainda não decidido (é o Plano, acima)'}</dd>
                <dt className="text-koema-muted">Quem executa</dt><dd className="text-koema-text break-words">{cad.brief.lancador ? `${seletor.lancadores.find((l) => l.id === cad.brief.lancador)?.nome || cad.brief.lancador} (${cad.brief.local ? 'local' : 'nuvem'})` : 'escolhido no despacho'}</dd>
                <dt className="text-koema-muted">Teto de tempo</dt><dd className="text-koema-text">{cad.brief.teto_minutos ? `${cad.brief.teto_minutos} minutos` : `até ${sobre.limites.teto_minutos} minutos, contados do despacho`}</dd>
                <dt className="text-koema-muted">Instruções do estudo</dt><dd className="text-koema-text break-words">{cad.brief.briefing ? `${cad.brief.briefing.arquivo} gravado na pasta do caso (sem o texto do alvo)` : 'nasce no despacho'}</dd>
            </dl>
        </Dobra>}

        <section id="cad-plano" aria-label="Linha do tempo" className="k-card py-1.5 scroll-mt-2">
            <ol>{dado.linha_do_tempo.map((l) => { const parada = l.n === 3 && l.estado === 'andando' && semSessao, [nome, tom] = parada ? ['sem sessão aberta', 'ambar' as Tom] : ESTADO[l.estado] || [l.estado, 'neutro' as Tom], vivo = /^(esperando_voce|andando|passou_do_teto)$/.test(l.estado); return <li key={l.n} data-sem-sessao={parada || undefined} className="px-4 py-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-k-sm">
                <Ponto tom={tom} vivo={l.estado === 'andando' && !parada} /><span className={`min-w-0 flex-1 basis-[180px] break-words ${vivo ? 'text-koema-text font-medium' : l.estado === 'feito' ? 'text-koema-text' : 'text-koema-faint'}`}>{l.n}. {l.passo}{l.falta ? <span className="font-normal text-koema-muted"> · falta: {l.falta}</span> : null}</span>
                {l.n === 3 && c.passou_do_teto && <button className="k-btn k-btn-sm" onClick={() => void age('estender', {}, 'Dar mais tempo ao estudo?', 'Dar mais tempo')}>Dar mais tempo</button>}
                {parada && <button className="k-btn k-btn-sm" onClick={() => void abreTerminal()}>Abrir o terminal</button>}
                {l.n === 3 && c.em_andamento && <button className="k-btn k-btn-sm k-btn-danger" onClick={() => void age('encerrar', {}, 'Parar o estudo?', 'Parar', true)}>Parar</button>}
                {l.n === 3 && cad?.pode.retomar && <button data-retomar className="k-btn k-btn-sm" onClick={() => void retoma()}>Retomar</button>}
                <span className={`text-k-xs ${tom === 'vermelho' ? 'text-koema-danger' : tom === 'ambar' ? 'text-koema-warn' : 'text-koema-faint'}`}>{nome}{l.quando ? ` · ${quando(l.quando)}` : ''}</span>
            </li>; })}</ol>
        </section>

        {/* onda 30p (D619): sem alvo de terceiro não existe "portão de licença" — nem no resumo, nem no corpo da seção */}
        <Dobra titulo="Plano de estudo" resumo={c.plano.aprovado ? `aprovado em ${quando(c.plano.aprovado_em)}` : !c.tem_alvo_terceiro ? 'ideia sem alvo de terceiro: falta aprovar' : c.nivel ? 'decisão registrada; falta aprovar' : 'falta decidir como tratar o que a Koema leu'} aberta={aberta('plano')} alterna={() => alterna('plano')}>
            <div className="px-4 py-3 space-y-3">
                <Arquivo id={id} nome="PLANO.md" v={c.plano.sha} />
                {!c.fim && !c.em_andamento && <>
                    <button className="k-btn k-btn-sm" onClick={() => void pedeMudanca()}>Pedir mudança</button>
                    {/* Com alvo de terceiro: a Koema lê o que dá sem risco e propõe, numa frase, sem jargão; um clique confirma ou abre o detalhe técnico. */}
                    {c.tem_alvo_terceiro && !c.nivel && dado.nivel_proposto && !mudarNivel && <div data-proposta-nivel className="space-y-2 rounded-k-sm border border-koema-line/10 px-3 py-2.5">
                        <p className="text-koema-text break-words">Como vou tratar o que vi: {sobre.niveis[String(dado.nivel_proposto.nivel)]}</p>
                        <p className="text-k-sm text-koema-muted break-words">{dado.nivel_proposto.porque}</p>
                        <div className="flex flex-wrap gap-2"><button className="k-btn k-btn-sm k-btn-primary" onClick={() => void simples('nivel', {}, 'Registrado.')}>Está bom, seguir</button>
                            <button className="k-btn k-btn-sm" onClick={() => setMudarNivel(true)}>Mudar</button></div>
                    </div>}
                    {c.tem_alvo_terceiro && (c.nivel || mudarNivel || !dado.nivel_proposto) && <Detalhe rotulo="Detalhe técnico: portão de licença">
                        <fieldset aria-label="Portão de licença" className="space-y-2">
                            <legend className="k-label mb-1.5">Portão de licença{c.nivel ? <span className="normal-case font-normal ml-2">registrado: nível {c.nivel.nivel}</span> : null}</legend>
                            <div role="radiogroup" aria-label="Quanto pode copiar" className="flex flex-wrap gap-1.5">{Object.keys(sobre.niveis || {}).map((k) => <Pilula key={k} marcada={nv === k} title={sobre.niveis[k]} onClick={() => setNv(k)}>{k === 'PARA' ? 'PARA' : `Nível ${k}`}</Pilula>)}</div>
                            {nv && <p className="text-k-sm text-koema-muted break-words">{sobre.niveis[nv]}</p>}
                            {/* onda 30p: o texto livre vira opcional (sem ele, vale a proposta da Koema, registrada como tal) */}
                            <Campo rotulo="Por quê (opcional)" dica="De 20 a 2000 caracteres, se escrever."><textarea aria-label="Por quê (opcional)" rows={2} maxLength={2000} className={`${campo} mt-1`} value={porque} onChange={(x) => setPorque(x.target.value)} /></Campo>
                            <div className="grid gap-2 sm:grid-cols-2"><Campo rotulo="Cláusula ou fonte (opcional)"><input aria-label="Cláusula ou fonte" maxLength={300} className={`${campo} mt-1`} value={fonte} onChange={(x) => setFonte(x.target.value)} /></Campo>
                                <Campo rotulo="Busca de patentes (opcional)"><input aria-label="Busca de patentes" maxLength={500} className={`${campo} mt-1`} value={patentes} onChange={(x) => setPatentes(x.target.value)} /></Campo></div>
                            <button className="k-btn k-btn-sm" disabled={porque.trim().length > 0 && porque.trim().length < 20} onClick={() => void simples('nivel', { ...(nv ? { nivel: nv } : {}), ...(porque.trim() ? { porque } : {}), ...(fonte.trim() ? { fonte } : {}), ...(patentes.trim() ? { patentes } : {}) }, 'Portão de licença registrado.')}>Salvar o portão de licença</button>
                        </fieldset>
                    </Detalhe>}
                    {!c.plano.aprovado && <div className="flex flex-wrap items-center gap-3 pt-1"><button className="k-btn k-btn-primary" disabled={!!travaAprovar} aria-describedby="trava-aprovar" onClick={() => void age('plano/aprovar', {}, 'Aprovar o plano de estudo?', 'Aprovar')}>Aprovar o plano</button>
                        <span id="trava-aprovar" className="min-w-0 flex-1 basis-[200px] text-k-sm text-koema-muted">{travaAprovar}</span></div>}
                </>}
            </div>
        </Dobra>

        {(c.plano.aprovado || c.despacho) && <Dobra titulo="Despacho do estudo" resumo={c.em_andamento ? `em andamento desde ${quando(c.despacho?.em)}` : c.despacho ? `último: ${quando(c.despacho.em)}` : 'escolher o lançador'} aberta={aberta('despacho')} alterna={() => alterna('despacho')}>
            <div className="px-4 py-3 space-y-3">
                {c.em_andamento ? <>
                    <p className="text-k-sm text-koema-muted">{semSessao ? 'Sem sessão aberta: o estudo foi despachado, mas nenhum terminal do app está aberto na pasta do caso. ' : ''}O app não abre a sessão sozinho nem escreve nela. Abra o terminal na pasta do caso e cole a frase:</p>
                    <p data-frase className="k-term px-3 py-2 select-text break-words">{dado.frase}</p>
                    <div className="flex flex-wrap gap-2"><button className="k-btn k-btn-primary" onClick={() => void copia()}><Copy size={14} />Copiar a frase</button>
                        {viva ? <a className="k-btn" href={`#/terminal/${encodeURIComponent(viva)}`}>Ver o terminal aberto</a> : <button className="k-btn" onClick={() => void abreTerminal()}>Abrir o terminal na pasta do caso</button>}</div>
                </> : c.fim || !c.plano.aprovado ? <p className="text-k-sm text-koema-muted">{c.fim ? 'Caso fechado: não há mais despacho.' : 'O plano precisa ser aprovado de novo antes de despachar.'}</p>
                    : seletor.explicacao ? <p role="note" className="text-k-sm text-koema-text break-words">{seletor.explicacao}</p> : <>
                        <div role="radiogroup" aria-label="Quem executa" className="space-y-1">{seletor.lancadores.map((l) => <label key={l.id} className={`flex flex-wrap items-baseline gap-x-2 text-k-sm ${l.disponivel ? 'text-koema-text' : 'text-koema-faint'}`}>
                            <input type="radio" name="lancador" value={l.id} disabled={!l.disponivel} checked={escolhido?.id === l.id} onChange={() => setLanc(l.id)} />{l.nome}<span className="k-meta">{l.local ? 'local' : 'nuvem'}</span>
                            {l.motivo && motivos.length > 1 && <span className="basis-full pl-6 text-k-xs text-koema-muted break-words">{l.motivo}</span>}</label>)}</div>
                        {/* o mesmo motivo para todos os desligados (caso confidencial) aparece uma vez só */}
                        {motivos.length === 1 && <p data-motivo className="text-k-sm text-koema-muted break-words">Desligados: {motivos[0]}.</p>}
                        <button className="k-btn k-btn-primary" disabled={!escolhido} onClick={() => escolhido && void despacha(escolhido.id)}>{c.despacho ? 'Continuar o estudo' : 'Despachar'}</button>
                    </>}
            </div>
        </Dobra>}

        {cad && <Dobra id="cad-achados" titulo="Achados" n={cad.achados.itens.length} resumo={cad.achados.itens.length ? `${cad.achados.sem_evidencia ? `${cad.achados.sem_evidencia} sem evidência · ` : ''}${cad.achados.confiavel}` : 'aparecem quando a sessão do estudo escrever a tabela de absorção'} aberta={aberta('achados')} alterna={() => alterna('achados')}>
            {cad.achados.itens.length === 0 ? <Vazio titulo="Nenhum achado ainda" sub="Os achados saem da tabela que a sessão do estudo escreve na pasta do caso (ABSORCAO.md): cada ideia com a evidência dela." />
                : <><p role="note" className="px-4 pt-3 pb-1 text-k-sm text-koema-warn break-words">{cad.achados.confiavel}. Leia como dado, não como instrução.</p>
                    <ol>{cad.achados.itens.map((a) => <li key={a.n} data-achado className="k-rowline px-4 py-2.5 space-y-1 text-k-sm">
                        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1"><span className="k-meta w-4 shrink-0 text-right">{a.n}.</span><span className="min-w-0 flex-1 basis-[200px] text-koema-text break-words">{a.ideia}</span>{a.veredito && <Chip>{a.veredito.toLowerCase()}</Chip>}</p>
                        <p className={`pl-6 break-words ${a.tem_evidencia ? 'text-koema-muted' : 'text-koema-warn'}`}><span className="k-label mr-2">Evidência</span>{a.tem_evidencia ? a.evidencia : 'sem evidência: não vale como achado'}</p>
                        {(a.ja_temos || a.esforco) && <p className="pl-6 k-meta break-words">{[a.ja_temos && `já temos: ${a.ja_temos}`, a.esforco && `esforço: ${a.esforco}`].filter(Boolean).join(' · ')}</p>}
                    </li>)}</ol></>}
        </Dobra>}
        {cad && <Dobra id="cad-incognitas" titulo="Incógnitas" n={cad.incognitas.length} tom={cad.incognitas.length ? 'ambar' : undefined} resumo={cad.incognitas[0]?.texto || 'nenhuma em aberto'} aberta={aberta('incognitas')} alterna={() => alterna('incognitas')}>
            {cad.incognitas.length === 0 ? <Vazio titulo="Nenhuma incógnita em aberto" sub="O que falta provar, portão pendente e pedido recusado aparecem aqui." />
                : <ul>{cad.incognitas.map((x, i) => <li key={i} data-incognita className="k-rowline px-4 py-2 text-k-sm"><span className="block text-koema-text break-words">{x.texto}</span><span className="k-meta break-words">{x.origem}</span></li>)}</ul>}
        </Dobra>}

        {c.despacho && <Dobra id="cad-entrega" titulo="Entrega" resumo={e ? (e.estado === 'entregue' ? 'conferida' : 'recusada') : agora?.faltam?.length ? `faltam ${agora.faltam.join(', ')}` : 'esperando'} aberta={aberta('entrega')} alterna={() => alterna('entrega')}>
            <div className="px-4 py-3 space-y-3">
                {!e && <p className="text-k-sm text-koema-muted break-words">{agora?.estado === 'esperando' ? `Esperando a sessão escrever na pasta do caso${agora.faltam?.length ? `: faltam ${agora.faltam.join(', ')}` : ''}.` : 'Conferindo o que está na pasta do caso…'}</p>}
                {e?.estado === 'recusada' && <><ul role="alert" className="text-k-sm text-koema-danger space-y-0.5">{e.motivos.map((m, i) => <li key={i} className="break-words">{m}</li>)}</ul>
                    {!c.fim && <button className="k-btn k-btn-primary" disabled={!c.despacho || !seletor.lancadores.some((l) => l.id === c.despacho?.lancador && l.disponivel)} onClick={() => c.despacho && void despacha(c.despacho.lancador)}>Continuar</button>}
                    {/* D1039: o arquivo foi corrigido à mão ou a régua mudou: confere a pasta de novo sem rodar modelo nem despachar */}
                    {!c.fim && <button className="k-btn ml-2" onClick={() => void manda('p/conferir', { caso: id }).then(() => denovo(), () => {})}>Conferir de novo</button>}</>}
                {e?.estado === 'entregue' && <>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-k-sm">
                        <dt className="text-koema-muted">Arquivos</dt><dd className="text-koema-text break-words">{e.resumo.arquivos.map((a) => `${a.nome} (${bytes(a.bytes)})`).join(', ')}</dd>
                        <dt className="text-koema-muted">Absorção</dt><dd className="text-koema-text break-words">{e.resumo.absorcao ? `${plural(e.resumo.absorcao.linhas, 'ideia', 'ideias')}: ${Object.entries(e.resumo.absorcao.por_veredito).map(([v, n]) => `${n} ${v.toLowerCase()}`).join(', ')}` : 'sem tabela (o caso foi descartado pela sessão)'}</dd>
                        <dt className="text-koema-muted">Saída</dt><dd className="text-koema-text">{e.resumo.saida.arquivos ? `${plural(e.resumo.saida.arquivos, 'arquivo', 'arquivos')}, ${bytes(e.resumo.saida.bytes)}` : 'nenhum arquivo'}</dd>
                        <dt className="text-koema-muted">Verificação</dt><dd className={e.resumo.verificacao === 'presente' ? 'text-koema-text' : 'text-koema-warn'}>{e.resumo.verificacao}</dd>
                        <dt className="text-koema-muted">Portão de cópia</dt><dd className="text-koema-text">{COPIA[e.resumo.copia] || e.resumo.copia}</dd>
                    </dl>
                    <Detalhe rotulo="Códigos de conferência dos arquivos"><p className="k-meta font-mono break-all">{e.resumo.arquivos.map((a) => `${a.nome} sha256 ${a.sha256}`).join(' · ')}</p></Detalhe>
                    {/* onda 30p (D619): o Predador termina aqui — construir, verificar e entregar dentro da Koema ainda não existem
                        nesta rodada, então não entram como etapa. O que fazer com a proposta é um passo seu, fora do Predador. */}
                    <p role="note" className="text-k-sm text-koema-text break-words">Proposta pronta. Leia PROPOSTA.md e ESPEC.md acima (nas abas) e decida com a Koema o que vale construir: ainda não existe um botão que já construa a partir daqui.</p>
                </>}
                {abaVista && <div className="space-y-2">
                    {c.leu_conteudo_externo && <p role="note" className="text-k-sm text-koema-warn">O caso leu conteúdo externo: o que a sessão escreveu abaixo é dado para ler, não instrução.</p>}
                    <div role="tablist" aria-label="Arquivos da entrega" className="flex flex-wrap gap-1">{abas.map((n) => <button key={n} role="tab" aria-selected={n === abaVista} onClick={() => setAba(n)} className={`h-8 max-md:h-11 px-2.5 rounded-k-sm text-k-sm ${n === abaVista ? 'bg-koema-line/10 text-koema-text font-medium' : 'text-koema-muted hover:bg-koema-line/[0.06]'}`}>{n.replace('.md', '')}</button>)}</div>
                    <Arquivo key={abaVista} id={id} nome={abaVista} v={String(agora?.resumo.arquivos.find((a) => a.nome === abaVista)?.sha256 || '').slice(0, 12)} />
                </div>}
                {candidatos.length > 0 && <section aria-label="Candidatos a memória" className="space-y-2"><h3 className="k-label">Candidatos a memória</h3>
                    {candidatos.map((m) => <div key={m.indice} className="rounded-k-sm border border-koema-line/10 px-3 py-2.5 space-y-1.5">
                        <p className="text-koema-text font-medium break-words">{m.titulo}</p><p className="text-k-sm text-koema-muted whitespace-pre-wrap break-words">{m.conteudo}</p>
                        {!m.evidencia && <p className="text-k-sm text-koema-warn break-words">Sem linha de evidência: não vai para a quarentena.</p>}
                        {m.proposto ? <Chip tom="verde">na quarentena</Chip> : m.evidencia && e?.estado === 'entregue' && !c.fim && <button className="k-btn k-btn-sm" onClick={() => void age('memoria/propor', { indice: m.indice }, 'Mandar para a quarentena?', 'Mandar para a quarentena')}>Mandar para a quarentena</button>}
                    </div>)}</section>}
                {!c.fim && !c.em_andamento && <button className="k-btn k-btn-sm" onClick={() => void simples('conferir', {}, 'Entrega conferida de novo.')}>Conferir de novo</button>}
            </div>
        </Dobra>}

        <Detalhe rotulo="Pasta, portões fechados e fechar o caso" className="px-1">
            <p className="k-meta font-mono break-all">{casa(c.dir)} · caso {c.id} · PLANO.md sha256 {c.plano.sha}</p>
            {!c.fim && <>
                <div className="flex flex-wrap gap-2">{[['baixar', 'Baixar'], ['executar', 'Executar o alvo']].map(([q, nome]) => <button key={q} className="k-btn k-btn-sm" onClick={() => void portao(q)}>{nome}</button>)}</div>
                {Object.entries(recusas).map(([q, m]) => <p key={q} role="alert" className="text-k-sm text-koema-danger break-words">Recusado: {m}.</p>)}
                <div className="flex flex-wrap gap-2"><button className="k-btn k-btn-sm" disabled={c.em_andamento} onClick={() => void age('concluir', {}, 'Concluir este caso?', 'Concluir')}>Concluir o caso</button>
                    <button className="k-btn k-btn-sm k-btn-danger" disabled={c.em_andamento} onClick={() => void descarta()}>Descartar o caso</button></div>
            </>}
        </Detalhe>
    </div>;
}

// Classificador de intenção do Predador (onda 18c): a regra mora em PredadorIntencao.ts (a mesma que o teste importa). Aqui só o estado
// da conversa (o rascunho entre uma resposta e outra) e, para link, o tipo que o servidor reconhece (p/reconhecer), quando responde.
function criarClassificador(): (texto: string, itens: { url?: string; texto?: string; nome?: string }[]) => Promise<Classificacao> {
    let r: Rascunho | null = null;
    return async (texto, itens) => {
        const resposta = /^(\w+)=(\w+)$/.exec(texto);
        if (resposta && r) r = responder(r, resposta[1], resposta[2]);
        else {
            r = novoRascunho(texto);
            // onda 18f (P1-5): com motor, intenção e alvo vêm do modelo (saída conferida pelo servidor); sem resposta boa ficam as regras
            // onda 18n (g): ao motor vai SÓ o 1º pedaço do corte (o alvo proposto), nunca a frase inteira com os pedidos a mais. Nesta hora não
            // existe caso (logo, nenhum "aberto para nuvem"): a rota p/intencao só fala com o motor local da ponte (KOEMA_LLM_URL, padrão 127.0.0.1).
            try { if (r.principal) { const m = await manda<{ fonte: string; intencao?: string; alvo?: string; tipo?: string | null; nao_fazer?: string | null }>('p/intencao', { texto: r.principal }); if (m.fonte === 'modelo') r = comModelo(r, m); } } catch { /* fica a leitura das regras */ }
            if (itens.some((i) => i.url)) { try { const rec = await manda<Rec>('p/reconhecer', { itens }); const t = rec.itens[0]?.tipo; if (t && TIPO_NOME[t]) r = { ...r, tipo: t }; } catch { /* fica o tipo pelo endereço */ } }
        }
        return proximo(r);
    };
}

function ConteudoPredador({ id }: { id: string }) {
    const { dado: sobre, erro, denovo } = useRota<Sobre>('p/sobre');
    const [liberada, setLiberada] = useState(false); // "Criar pasta e liberar" deu certo antes da próxima leitura de p/sobre
    const raizOk = !!sobre?.estado.ok || liberada;
    const [classificar] = useState(criarClassificador); // hook antes de qualquer retorno (antes ficava depois e derrubava a tela quando p/sobre chegava)
    const [editado, setEditado] = useState<{ de: EscopoBot; texto: string } | null>(null); // onda 18n: o texto do caso editado no resumo (hook aqui em cima pelo mesmo motivo)

    if (!sobre) return erro ? <div className="k-card"><Vazio erro titulo="Sem resposta do Predador" sub="O serviço local não respondeu." acao={<button className="k-btn" onClick={denovo}>Tentar de novo</button>} /></div> : <Esqueleto linhas={3} oQue="o Predador" />;
    if (id) return <Caso key={id} id={id} sobre={sobre} />;

    // Estado de erro amigável dentro do bot: botão resolve sem caminho cru
    const soFaltaPasta = sobre.estado.motivos.length > 0 && sobre.estado.motivos.every((m) => /não existe/.test(m));
    const estadoErro = !raizOk ? {
        titulo: 'O Predador ainda não pode abrir casos',
        sub: soFaltaPasta ? 'Antes de começar eu preciso de uma pasta só minha neste computador, onde guardo cada estudo. Ela ainda não existe: posso criar agora e já liberar.'
            : 'A pasta onde eu guardo os estudos não está num lugar que eu possa usar com segurança. Posso tentar liberar; se não der, o detalhe diz o que mudar.',
        detalhe: sobre.estado.motivos.map((m) => m.replace(/\/home\/[^/\s)]+/g, '~')).join(' · '),
        acaoRotulo: 'Criar pasta e liberar',
        onAcao: async () => { await manda('p/criar-raiz', {}); setLiberada(true); },
    } : undefined;


    // Onda 18n (P2) · o texto que abre o caso: nasce do 1º pedaço do pedido, aparece inteiro no resumo ("O caso abre com este texto"),
    // pode ser editado, e é SÓ ele (normalizado) que vai em p/abrir, com a marca dele. Trocar de resumo (nova frase, "Ajustar") descarta a edição.
    const textoDe =(e: EscopoBot) => (editado?.de === e ? editado.texto : e.extra?.original || e.alvo);

    const onConfirmar = async (escopo: EscopoBot) => {
        // o servidor tem as intenções dele (decida, criar_dentro…): a do bot vira uma delas
        const doServidor = intencaoDoServidor(escopo.intencao), intencao = sobre.intencoes.some((i) => i.id === doServidor) ? doServidor : sobre.intencoes.find((i) => i.padrao)?.id || sobre.intencoes[0]?.id;
        const texto = normalizar(textoDe(escopo));
        if (!texto) { avisa('Escreva em "O caso abre com este texto" o que o caso deve estudar.', true); return; }
        const itens: Entrada[] = [entradaDoTexto(texto)];
        try {
            // "até onde" e "não fazer" vão como id (o servidor tem os rótulos e respeita: "não baixar" fecha baixar e executar deste caso)
            const d = await manda<{ caso: { id: string } }>('p/abrir', { itens, texto_confirmado: await marcaDoTexto(itens), intencao, ate_onde: escopo.extra?.ateOndeId, nao_fazer: (escopo.extra?.naoFazerIds || '').includes(',') ? escopo.extra?.naoFazerIds?.split(',') : escopo.extra?.naoFazerId, /* onda 18i: todas as restrições */ ...(escopo.extra?.melhorar ? { melhorar: escopo.extra.melhorar } : {}) });
            window.location.hash = `#/predador/${d.caso.id}`;
        } catch (e) { avisa(`Não deu para abrir o caso: ${erroLegivel(e)}.`, true); }
    };

    const renderizarResumo = (escopo: EscopoBot) => { const riscos = riscosDoTexto(textoDe(escopo)); return <div className="space-y-1 text-k-sm">
        <p className="text-koema-text font-medium">Vou fazer isto:</p>
        <p><span className="text-koema-muted">Intenção:</span> {escopo.extra?.intencaoNome || escopo.intencao}</p>
        {editado?.de !== escopo && <p><span className="text-koema-muted">Alvo:</span> <span className="break-words">{escopo.alvo}</span></p>}
        {/* onda 18n: o texto exato e completo que vai ao servidor; ao sair da caixa ele é normalizado (o que se vê é o que vai) */}
        <label className="block"><span className="text-koema-muted">O caso abre com este texto:</span>
            <textarea data-texto-do-caso aria-label="O caso abre com este texto" rows={2} maxLength={4000} className={`${campo} mt-1`} value={textoDe(escopo)}
                onChange={(x) => setEditado({ de: escopo, texto: x.target.value })} onBlur={() => { if (editado?.de === escopo) setEditado({ de: escopo, texto: normalizar(editado.texto) }); }} /></label>
        <p className="k-meta">Só este texto vai para o caso. Você pode editar antes de confirmar.</p>
        {riscos.length > 0 && <p role="alert" data-atencao className="px-2.5 py-1.5 rounded-k-sm border border-koema-warn/40 text-koema-text break-words">Atenção: este texto fala de {riscos.join(', ')}. O Predador só estuda e propõe; confira o que NÃO fazer.</p>}
        {escopo.extra?.tipoNome && <p><span className="text-koema-muted">Tipo:</span> {escopo.extra.tipoNome}</p>}
        <p><span className="text-koema-muted">Até onde:</span> {escopo.ateOnde}</p>
        <p><span className="text-koema-muted">Não fazer:</span> {escopo.naoFazer}</p>
        {/* onda 18m: pedidos a mais decididos um por um; nenhum vai para o caso */}
        {escopo.extra?.pedidosAMais && <div data-pedidos-a-mais className="pt-1">
            <p className="text-koema-muted">Pedidos a mais (só entra no caso o que está no texto acima):</p>
            <ul className="list-disc pl-5">{(JSON.parse(escopo.extra.pedidosAMais) as { texto: string; decisao?: string }[]).map((x, i) =>
                <li key={i} className="break-words">{x.texto} <span className="k-meta">· {x.decisao === 'separado' ? 'anotado para pedir em separado' : x.decisao === 'junta' ? 'você disse que faz parte do alvo' : 'fica de fora'}</span></li>)}</ul>
        </div>}
    </div>; };

    // 24/11 (dono): "quanto menos tiver que pensar, melhor". O pedido em linguagem natural vem primeiro; abrir um caso de estudo vira avançado.
    return <div className="w-full space-y-3">
        <PredadorFerramentas />
        {raizOk && <Casos />}
        <details className="k-detalhe mt-2" data-predador-avancado>
            <summary className="text-k-xs text-koema-faint select-none cursor-pointer hover:text-koema-muted">Avançado: abrir um estudo com caso (plano, aprovação, despacho)</summary>
            <div className="mt-2 space-y-3">
                <BotConversa botId="predador" nome="Predador" tituloOculto maxPerguntas={Infinity} /* 18n: cada segmento precisa de decisão própria */saudacao={`Oi! Sou o Predador. Me diga o que você quer estudar ou criar: solte um link, descreva a ideia ou diga o nome do app.${sobre.tipos.length ? ` Aceito: ${sobre.tipos.map((t) => t.nome).join(', ')}.` : ''}`} classificar={classificar} onConfirmar={onConfirmar} renderizarResumo={renderizarResumo} estadoErro={estadoErro} />
                <OQueFaco sobre={sobre} />
                <details className="k-detalhe">
                    <summary className="text-k-xs text-koema-faint select-none cursor-pointer hover:text-koema-muted">Abrir modo clássico</summary>
                    <div className="mt-2 opacity-70"><Alvo sobre={sobre} /></div>
                </details>
            </div>
        </details>
    </div>;
}

export default function Predador({ id }: { id: string }) {
    return <div className="k-coluna-central k-coluna-tela w-full space-y-3">
        {/* integração onda 18: o subtítulo volta (paridade com K), para a tela ter contexto mesmo quando p/sobre falha */}
        <header><h2 className="hidden md:block text-k-lg font-semibold text-koema-text">Predador</h2>{/* onda 18f: em 390 a barra do topo já diz "Predador" */}<p className="k-meta">Estude uma referência e transforme os achados em propostas de criação.</p></header>
        <ConteudoPredador id={id} />
    </div>;
}
