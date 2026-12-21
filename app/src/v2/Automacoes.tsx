// Automações (D493, rodada 7): rotinas que só LEEM a casa, pedem um resumo à Koema local e avisam dentro do app.
// Direção: para o Fábio decidindo o que roda sozinho; a única ação da lista é ligar ou desligar uma automação. Em destaque: a lista com o
// estado de cada uma. O editor mostra os passos em ordem, um por linha, com um painel de quatro abas para o passo escolhido; o técnico
// (código de conferência, estrutura do dado) fica nas abas Entrada e Saída. Variação 2 · movimento 0 · densidade 5.
// Nada aqui decide resultado nem valida definição: estado, erros e resumos de confirmação vêm de `servidor/fluxos`.
// Rodada 9 (editor): para quem está montando uma automação pela metade; a única ação é Salvar. Em destaque: o campo que falta, marcado
// no próprio campo com a mensagem ao lado (o foco vai para o primeiro). Rascunho incompleto salva e não liga; sair com mudança pergunta.
// Variação 2 · movimento 0 · densidade 5. Nenhuma cor nem componente novo: vermelho de erro, Chip e o diálogo que o app já tem.
import { WebhookEFila, FilaCanalEstado } from './Telas18f';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Presenca from './koema/Presenca';
import './Automacoes.css';
import { useLeituraViva } from './agentes/useLeituraViva';
import { ArrowLeft, ArrowUp, ArrowDown, X, Plus } from 'lucide-react';
import { useRota, doisTempos, manda, pega, comToken, hora, diaMes, plural, erroLegivel, saida } from './api';
import { Vazio, Esqueleto, Dobra, Chip, Ponto, useAbertos, confirma, avisa } from './kit';
import type { Tom } from './kit';
import { Chave } from './Config';
import { GrafoEditor, GrafoExecucao } from './GrafoFluxo';

interface Gatilho { id: string; tipo: 'horario' | 'intervalo' | 'manual' | 'evento'; hora?: string; dia_util?: boolean; dias?: number[]; dias_mes?: number[]; minutos?: number; evento?: string; pasta?: string; fluxo?: string; max_por_hora?: number }
// Onda ação (item 4): "quando X, faça Y". Os quatro eventos que o servidor conhece, com a frase da tela.
const EVENTOS: [string, string][] = [['pendencia_nova', 'entrar pendência nova no quadro'], ['decisao_nova', 'chegar decisão nova'], ['arquivo_novo', 'aparecer arquivo novo numa pasta'], ['automacao_terminou', 'outra automação terminar'], ['webhook', 'chegar um aviso pelo endereço de webhook']];
const SEM_EVENTO = { evento: undefined, pasta: undefined, fluxo: undefined, max_por_hora: undefined };
interface Passo { id: string; tipo: string; nome?: string; proximo?: string; params: Record<string, unknown>; ajustes?: { prazo_ms?: number; nota?: string } }
interface Def { id: string; nome: string; descricao?: string; gatilhos: Gatilho[]; passos: Passo[]; ajustes?: { atraso?: 'uma' | 'nenhuma'; max_por_dia?: number; validade_atraso_ms?: number; feriados?: string[]; prazo_ms?: number } }
interface Dado { estrutura: unknown; bytes: number; sha: string; previa: string }
interface PassoExec { id: string; tipo: string; estado: 'certo' | 'falhou' | 'fixado' | 'pulado' | 'adiado'; ok: boolean; ramo?: 'segue' | 'verdadeiro' | 'falso'; inicio?: number; fim?: number; erro?: string; entrada?: Dado; saida?: Dado }
interface Exec { exec: string; modo: string; versao: number; gatilho: { tipo: string; nominal_local?: string }; inicio: number; fim?: number; resultado: string; motivo?: string; quantas?: number; atrasada_de?: string; contaminada?: boolean; sessoes_harness?: string[]; passos?: PassoExec[]; conteudo?: { passos: Record<string, { entrada?: unknown; saida?: unknown }> } | null }
interface Fluxo { id: string; nome: string; estado: 'rascunho' | 'ativo' | 'pausado' | 'arquivado'; pausado: { motivo: string } | null; versao_ativa: number | null; ultima_versao: number; tem_rascunho: boolean; incompleto?: boolean; gatilho: string; usa_modelo: boolean; passos: number; proxima: number | null; hoje: { execucoes: number; teto: number }; ultima: { resultado: string; quando?: number; fim?: number } | null }
interface Lista { fluxos: Fluxo[]; motor: { ligado: boolean; roda: boolean; motivos: string[] } }
interface Tipos { tipos: Record<string, { params: string[]; aceita_referencia: string[]; saida: string[] | null; prazo_max_ms: number; frase: string; modelo: boolean }>; fontes: Record<string, { args: string[]; externo: boolean; descricao: string; ligada: boolean }>; operadores: string[]; gatilhos: string[] }
interface Detalhe { id: string; estado: string; ativa: { versao: number } | null; versao: number; sha: string; definicao: Def; erros?: string[]; e_a_ativa?: boolean }

const visaoGuardada = (): 'lista' | 'grafo' => { try { return window.localStorage.getItem('koema_fluxo_visao') === 'grafo' && window.innerWidth >= 700 ? 'grafo' : 'lista'; } catch { return 'lista'; } };
const guardaVisao = (v: string) => { try { window.localStorage.setItem('koema_fluxo_visao', v); } catch { /* sem armazenamento: vale só agora */ } };
const GATILHO_GRAFO: Record<string, string> = { manual: 'Quando eu mandar', horario: 'Em um horário', intervalo: 'A cada intervalo', evento: 'Quando acontece um evento' };
/** Os rótulos que o grafo usa: os mesmos nomes da lista. */
const ROTULO_GRAFO = (tipos: Tipos | null) => ({ tipo: (t: string) => NOME_TIPO[t] || t, gatilho: (t: string) => GATILHO_GRAFO[t] || t, frase: (t: string) => tipos?.tipos[t]?.frase ?? '' });
const NOME_TIPO: Record<string, string> = { ler_fonte: 'Ler uma fonte', pedir_koema: 'Pedir à Koema', condicao: 'Condição', aviso_app: 'Avisar no app', esperar_ate: 'Esperar até' }; // esperar_ate: onda 18f (C7)
// onda 18f (C7): "esperar até" no editor: data e hora locais ↔ ISO com o fuso deste computador (o que o servidor aceita)
const isoLocal = (v: string) => { const d = new Date(v); if (!v || Number.isNaN(d.getTime())) return ''; const o = -d.getTimezoneOffset(), z = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0'); return `${v.length === 16 ? `${v}:00` : v}${o >= 0 ? '+' : '-'}${z(o / 60)}:${z(o % 60)}`; };
// onda 18g (P3-9): data e hora no formato brasileiro, 24 h, sem AM/PM (o datetime-local seguia o idioma do sistema). Padrão: próximo dia
// útil às 09:00. O servidor continua recebendo ISO com fuso.
const z2 = (n: number) => String(n).padStart(2, '0');
const isoDe = (d: Date) => isoLocal(`${d.getFullYear()}-${z2(d.getMonth() + 1)}-${z2(d.getDate())}T${z2(d.getHours())}:${z2(d.getMinutes())}`);
const proximoDiaUtil9h = (agora = new Date()) => { const d = new Date(agora); d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d; };
function CampoDataHora({ iso, muda, classe }: { iso: unknown; muda: (iso: string) => void; classe: string }) {
    const d = typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso) ? iso : '';
    const [data, setData] = useState(d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : ''), [h, setH] = useState(d ? d.slice(11, 16) : '');
    const md = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data), mh = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(h);
    const alvo = md && mh ? new Date(+md[3], +md[2] - 1, +md[1], +mh[1], +mh[2]) : null, valida = !!alvo && alvo.getDate() === +md![1] && alvo.getMonth() === +md![2] - 1;
    const erro = !data && !h ? null : !md ? 'Data no formato dd/mm/aaaa.' : !mh ? 'Hora no formato hh:mm (24 h).' : !valida ? 'Essa data não existe.' : alvo!.getTime() <= Date.now() ? 'Essa data e hora já passaram.' : null;
    const troca = (nd: string, nh: string) => { setData(nd); setH(nh); const a = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(nd), b = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(nh); if (a && b) muda(isoLocal(`${a[3]}-${a[2]}-${a[1]}T${b[1]}:${b[2]}`)); };
    return <span data-esperar-ate className="flex flex-wrap items-center gap-2 mt-1">
        <input aria-label="Data (dd/mm/aaaa)" inputMode="numeric" placeholder="dd/mm/aaaa" maxLength={10} className={`${classe} !mt-0 w-32`} value={data} onChange={(e) => troca(e.target.value, h)} />
        <input aria-label="Hora (hh:mm, 24 h)" inputMode="numeric" placeholder="hh:mm" maxLength={5} className={`${classe} !mt-0 w-20`} value={h} onChange={(e) => troca(data, e.target.value)} />
        {erro && <span role="alert" className="text-k-xs text-koema-danger">{erro}</span>}
    </span>;
}
// Onda 18i (P3-8): o catálogo mostrava o id técnico da fonte ("decisoes", "recall", "timers do systemd"): nome e frase em português claro
const FONTE: Record<string, [string, string]> = {
    quadro: ['Quadro de frentes', 'Frentes e pendências do seu quadro'], decisoes: ['Decisões pendentes', 'Decisões que esperam você'],
    servicos: ['Serviços da Koema', 'Quais serviços da Koema estão rodando'], timers: ['Agendamentos', 'Tarefas agendadas no computador e a próxima hora de cada uma'],
    motor: ['Motor local', 'Modelos do motor local e qual está carregado'], recall: ['Busca na memória', 'Procura um assunto nas notas da memória'],
    arquivo: ['Arquivo de texto', 'Lê um arquivo de texto numa pasta liberada'], logs: ['Registro de um serviço', 'As últimas linhas do registro de um serviço da Koema'],
};
const nomeFonte = (f: string) => FONTE[f]?.[0] ?? f, fraseFonte = (f: string, d: string) => FONTE[f]?.[1] ?? d;
const NOME_ARG: Record<string, string> = { q: 'O que buscar', limite: 'Quantos resultados', raiz: 'Pasta liberada', caminho: 'Caminho do arquivo', servico: 'Serviço', linhas: 'Quantas linhas' };
// onda 18j (P3c): o catálogo mostra o que cada passo devolve em português; o id técnico fica só no "Detalhe técnico"
const NOME_SAIDA: Record<string, string> = { texto: 'texto', tokens: 'tokens usados', sessao: 'sessão da Koema', resultado: 'resultado', aviso: 'aviso', gravado: 'se foi gravado', titulo: 'título', ate: 'data e hora', esperou_ms: 'quanto tempo esperou' };
const NOME_PARAM: Record<string, string> = { ate: 'Esperar até (data e hora)', args: 'Parâmetros da fonte', fonte: 'Fonte', pedido: 'Pedido à Koema', esquerda: 'Compara isto', operador: 'Como compara', direita: 'Com isto', se_falso: 'Se não for verdade', pular_ate: 'Pula até o passo', titulo: 'Título do aviso', texto: 'Texto do aviso' };
const NOME_OPER: Record<string, string> = { igual: 'é igual a', diferente: 'é diferente de', contem: 'contém', maior: 'é maior que', menor: 'é menor que', vazio: 'está vazio', nao_vazio: 'não está vazio' };
const RESULTADO: Record<string, [string, Tom]> = { cancelada: ['cancelada por você', 'neutro'], certo: ['deu certo', 'verde'], encerrada: ['encerrada pela condição', 'neutro'], falhou: ['falhou', 'vermelho'], adiada: ['adiada', 'neutro'], pulada: ['pulada', 'neutro'], perdida: ['perdida', 'neutro'], pausado: ['pausada', 'vermelho'], rodando: ['rodando', 'azul'], interrompida: ['interrompida', 'neutro'], recusada: ['recusada', 'vermelho'] };
const ESTADO_PASSO: Record<string, [string, Tom]> = { cancelado: ['cancelado', 'neutro'], certo: ['certo', 'verde'], falhou: ['falhou', 'vermelho'], fixado: ['fixado', 'ambar'], pulado: ['pulado', 'neutro'], adiado: ['adiado', 'neutro'] };
const quando = (t?: number | null) => (t ? `${diaMes(t)} às ${hora(t)}` : 'sem previsão');
const campo = 'w-full min-h-[32px] px-2 py-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';
const sel = 'h-8 max-w-full px-2 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text';
const perguntaServidor = (titulo: string, rotulo: string, perigo?: boolean) => (resumo: string) => confirma({ titulo, linhas: resumo.split(/(?<=\.) /), rotulo, perigo });
// o servidor aponta o campo pelo nome interno ("passo 3.params.esquerda"); a tela diz o nome que o campo tem aqui
const falhou = (e: unknown) => avisa(`Não deu: ${erroLegivel(e).replace(/passo (\d+)\.params\.(\w+)/g, (_, n: string, k: string) => `passo ${n}, campo “${NOME_PARAM[k] || k}”`)}.`, true);
const VISTO = 'koema_avisos_fluxos_visto';
const NOVA: Def = { id: '', nome: '', gatilhos: [{ id: 'manual', tipo: 'manual' }], passos: [] };
// Erro do servidor → campo da tela. A chave é o que vem antes de ": " ("passo 2.params.titulo"); o que não tem campo aqui fica no resumo do topo.
const CAMPO = /^(fluxo\.(nome|id|passos|ajustes\.max_por_dia)|gatilho \d+\.(hora|minutos|dias|dias_mes|evento|pasta|fluxo|max_por_hora)|passo \d+\.(nome|params\.\w+(\.\w+)?|ajustes\.(prazo_ms|nota)))$/;
const valorEm = (d: Def, k: string): unknown => { const m = /^(fluxo|passo|gatilho)(?: (\d+))?\.(.+)$/.exec(k)!, n = Number(m[2]) - 1;
    return m[3].split('.').reduce<unknown>((v, c) => (v as Record<string, unknown> | undefined)?.[c], m[1] === 'fluxo' ? d : m[1] === 'passo' ? d.passos[n] : d.gatilhos[n]); };
const dizErro = (k: string, m: string) => (k === 'fluxo.id' ? 'Dê um nome à automação, com letras ou números: é com ele que o rascunho é guardado.' : k === 'fluxo.passos' ? 'Acrescente pelo menos um passo.'
    : /\.pular_ate$/.test(k) ? 'Escolha um passo que venha depois deste.' : /\.hora$/.test(k) ? 'Escolha um horário.' : /\.direita$/.test(k) ? 'Preencha com o que comparar.' : /\.dias_mes$/.test(k) ? 'Escreva dias do mês de 1 a 31, separados por vírgula.' : /\.dias$/.test(k) ? 'Escolha os dias em que roda.'
        : /prazo_ms$/.test(k) ? m.replace(/^inteiro entre (\d+) e (\d+)$/, (_, a: string, b: string) => `número inteiro de ${Number(a) / 1000} a ${Number(b) / 1000}, em segundos`).replace(/^./, (c) => c.toUpperCase()) + '.'
        : m.replace(/^texto obrigatório de até (\d+) caracteres$/, 'Preencha este campo (até $1 caracteres)').replace(/^inteiro (de|entre) /, 'número inteiro $1 ').replace(/^./, (c) => c.toUpperCase()) + '.');
let focarAoAbrir = ''; // automação nova salva incompleta: a tela reabre no endereço dela e o foco vai para o primeiro campo que falta

// ── Lista: uma linha por automação, com a chave liga/desliga; no fim, o que o sistema agenda por fora do app (só mostra).
function ListaFluxos() {
    const { dado, erro, denovo } = useLeituraViva<Lista>('f/fluxos', 6000), avisos = useRota<{ avisos: { id: string; em: number; fluxo: string; titulo: string; texto: string }[] }>('f/avisos?limite=20', 30000);
    const fora = useRota<{ timers: { nome: string; dispara: string; proximo: number | null; ultimo: number | null; da_koema: boolean }[] | null }>('f/fora');
    const { aberto, alterna } = useAbertos(), [visto, setVisto] = useState(() => Number(window.localStorage.getItem(VISTO)) || 0);
    if (!dado) return erro ? <div className="k-card"><Vazio erro titulo="Sem dados das automações" sub="O serviço local não respondeu." acao={<button className="k-btn" onClick={denovo}>Tentar de novo</button>} /></div> : <Esqueleto linhas={3} oQue="as automações" />;
    const novos = (avisos.dado?.avisos || []).filter((a) => a.em > visto), vivos = dado.fluxos.filter((f) => f.estado !== 'arquivado'), arquivadas = dado.fluxos.filter((f) => f.estado === 'arquivado');
    // Ligar = ativar a última versão salva, pelo código de conferência dela; o servidor devolve o texto exato do que passa a rodar sozinho.
    const liga = async (f: Fluxo, ligar: boolean) => {
        try {
            if (!ligar) { if (await doisTempos('f/desativar', { id: f.id }, perguntaServidor('Desligar esta automação?', 'Desligar'))) { avisa('Automação desligada.'); denovo(); } return; }
            const d = await pega<Detalhe>(`f/fluxo?id=${f.id}`);
            if (await doisTempos('f/ativar', { id: f.id, versao: d.versao, sha: d.sha }, perguntaServidor('Ligar esta automação?', 'Ligar'))) { avisa('Automação ligada: passa a rodar sozinha.'); denovo(); }
        } catch (e) { falhou(e); denovo(); }
    };
    const roda = (f: Fluxo) => manda<{ resultado: string; motivo?: string }>('f/rodar', { id: f.id }).then((r) => { avisa(`Rodou agora: ${RESULTADO[r.resultado]?.[0] || r.resultado}${r.motivo ? ` (${r.motivo})` : ''}.`, r.resultado === 'falhou'); denovo(); avisos.denovo(); }, falhou);
    return <div className="k-coluna-central w-full max-w-[860px] space-y-3">
        <div className="flex flex-wrap items-center gap-3"><p className="min-w-0 flex-1 basis-[260px] text-k-sm text-koema-muted">Uma automação lê a casa (quadro, decisões, serviços), pode pedir um resumo à Koema local e deixa um aviso aqui dentro. Não grava arquivo, não manda mensagem e não sai deste computador.</p>
            <a className="k-btn k-btn-primary" href="#/automacoes/nova"><Plus size={15} />Nova automação</a></div>
        {!dado.motor.roda && <p role="alert" className="px-3.5 py-2 rounded-k-md border border-koema-warn/40 text-k-sm text-koema-text">As automações não rodam nesta instância: {dado.motor.motivos.map((m) => (/só leitura/.test(m) ? 'ela é só de verificação' : m)).join('; ')}.</p>}
        {novos.length > 0 && <section aria-label="Avisos das automações" className="k-card">
            <p className="px-4 pt-3 pb-1.5 flex items-center gap-3"><span className="k-label">{plural(novos.length, 'aviso novo', 'avisos novos')}</span><button className="k-btn k-btn-sm ml-auto" onClick={() => { const t = Date.now(); window.localStorage.setItem(VISTO, String(t)); setVisto(t); }}>Marcar como vistos</button></p>
            {novos.map((a) => <div key={a.id} className="k-rowline px-4 py-2.5"><p className="text-koema-text font-medium break-words">{a.titulo}<span className="k-meta font-normal ml-2">{quando(a.em)}</span></p><p className="text-k-sm text-koema-muted whitespace-pre-wrap break-words">{a.texto}</p></div>)}
        </section>}
        {vivos.length === 0 ? <div className="k-card"><Vazio titulo="Nenhuma automação ainda" sub="Crie a primeira em Nova automação. Ela nasce como rascunho: só roda sozinha depois de ligada." /></div>
            : <section aria-label="Automações" className="k-card">{vivos.map((f) => { const r = f.ultima && RESULTADO[f.ultima.resultado]; return <div key={f.id} className="k-rowline px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                {!erro && f.ultima?.resultado === 'rodando' && <Presenca estado="trabalhando" legenda />}
                <Chave rotulo={`${f.estado === 'ativo' ? 'Desligar' : 'Ligar'} a automação ${f.nome}`} ligada={f.estado === 'ativo'} muda={(v) => void liga(f, v)} travada={(!dado.motor.roda || !!f.incompleto) && f.estado !== 'ativo'} />
                <div className="min-w-0 flex-1 basis-[240px]">
                    <a className="text-koema-text font-medium hover:underline break-words" href={`#/automacoes/${f.id}`}>{f.nome}</a>
                    <p className="k-meta break-words">{f.gatilho} · {f.estado === 'ativo' ? 'ligada' : f.estado === 'pausado' ? 'pausada' : f.incompleto ? 'rascunho incompleto: abra e complete para poder ligar' : 'rascunho: não roda sozinha'} · hoje {f.hoje.execucoes} de {f.hoje.teto}{f.usa_modelo ? ' · usa o modelo local' : ''}</p>
                    <p className="text-k-sm text-koema-muted">Próxima execução: {f.proxima ? quando(f.proxima) : f.estado === 'ativo' ? 'sem horário previsto; depende do gatilho' : 'não agendada'}</p>
                    {erro && <p role="status" className="text-k-sm text-koema-warn">Sem atualização: execução atual não confirmada.</p>}
                    {f.pausado && <p className="text-k-sm text-koema-danger break-words">Pausada: {f.pausado.motivo}. Para voltar, ligue de novo.</p>}
                    {f.tem_rascunho && f.versao_ativa != null && <p className="k-meta">há edição não ligada (versão {f.ultima_versao}{f.incompleto ? ', incompleta' : ''}); a que roda é a {f.versao_ativa}</p>}
                </div>
                <span className={`text-k-sm ${r?.[1] === 'vermelho' ? 'text-koema-danger' : 'text-koema-muted'}`}>{f.ultima ? `Última execução: ${f.ultima.quando || f.ultima.fim ? quando(f.ultima.quando || f.ultima.fim) : 'horário não informado'} · Resultado: ${erro && f.ultima.resultado === 'rodando' ? 'execução não confirmada' : r?.[0] || f.ultima.resultado}` : 'Última execução: nunca rodou · Resultado: ainda sem resultado'}</span>
                {f.estado === 'ativo' && dado.motor.roda && <button className="k-btn k-btn-sm" onClick={() => void roda(f)}>Rodar agora</button>}
            </div>; })}</section>}
        {arquivadas.length > 0 && <Dobra titulo="Arquivadas" n={arquivadas.length} resumo="não rodam; abrir e salvar traz de volta" aberta={aberto('arq')} alterna={() => alterna('arq')}>
            {arquivadas.map((f) => <div key={f.id} className="k-rowline px-4 py-2.5"><a className="text-koema-text hover:underline break-words" href={`#/automacoes/${f.id}`}>{f.nome}</a><p className="k-meta break-words">{f.gatilho} · {plural(f.passos, 'passo', 'passos')}</p><p className="k-meta">Última execução: {f.ultima ? quando(f.ultima.quando || f.ultima.fim) : 'nunca rodou'} · Resultado: {f.ultima ? RESULTADO[f.ultima.resultado]?.[0] || f.ultima.resultado : 'ainda sem resultado'} · Próxima execução: não agendada</p></div>)}
        </Dobra>}
        <Dobra titulo="Agendado fora do app" n={fora.dado?.timers?.length} resumo="o que o sistema já roda por conta própria; aqui só aparece" aberta={aberto('fora')} alterna={() => alterna('fora')}>
            {!fora.dado ? <p className="px-4 py-2.5 text-k-sm text-koema-muted">{fora.erro ? 'O serviço local não respondeu.' : 'Lendo…'}</p> : !fora.dado.timers ? <p className="px-4 py-2.5 text-k-sm text-koema-muted">O agendador do sistema não respondeu.</p>
                : fora.dado.timers.map((t) => <div key={t.nome} className="k-rowline px-4 py-2.5"><p className="text-koema-text break-all">{t.nome.replace(/\.timer$/, '')}{t.da_koema && <span className="k-meta ml-2">da Koema</span>}</p>
                    <p className="k-meta break-words">dispara {t.dispara.replace(/\.service$/, '')} · próximo: {quando(t.proximo)} · último: {quando(t.ultimo)}</p></div>)}
            <p className="k-rowline px-4 py-2.5 k-meta">Estes agendamentos são do próprio sistema do computador, não do app. O app não liga, desliga nem cria nenhum deles.</p>
        </Dobra>
    </div>;
}

/** Dado de um passo (entrada ou saída): prévia como pessoa lê; estrutura, tamanho e código de conferência dobrados; em teste, o valor inteiro. */
function VerDado({ d, inteiro }: { d?: Dado; inteiro?: unknown }) {
    if (!d) return <p className="text-k-sm text-koema-muted">Ainda não há dado: teste a automação (ou espere a próxima execução).</p>;
    return <div className="space-y-2">
        <p className="text-k-sm text-koema-text break-words">{d.previa || '(vazio)'}</p>
        {inteiro !== undefined && <details className="k-detalhe"><summary>Valor inteiro (guardado por 7 dias, só em teste)</summary><pre className="k-term mt-1 px-3 py-2 whitespace-pre-wrap break-words max-h-64 overflow-y-auto">{typeof inteiro === 'string' ? inteiro : JSON.stringify(inteiro, null, 2)}</pre></details>}
        <details className="k-detalhe"><summary>Estrutura, tamanho e código de conferência</summary><pre className="k-term mt-1 px-3 py-2 whitespace-pre-wrap break-all">{`${JSON.stringify(d.estrutura, null, 2)}\n${d.bytes} bytes · sha256 ${d.sha}`}</pre></details>
    </div>;
}

// A conversa e o modo avançado compartilham `def`: não há cópia de rascunho nem ativação por IA.
function ConversaMontagem({ def, tipos, ocupado, aoOcupar, aoPropor }: { def: Def; tipos: Tipos; ocupado: boolean; aoOcupar: (v: boolean) => void; aoPropor: (d: Def) => void }) {
    const [pedido, setPedido] = useState(''), [falas, setFalas] = useState<{ papel: 'voce' | 'koema'; texto: string }[]>([]), [erro, setErro] = useState('');
    const [enviando, setEnviando] = useState(false);
    const fim = useRef<HTMLDivElement>(null), vivo = useRef(true), texto = useRef<HTMLTextAreaElement>(null);
    useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
    useEffect(() => { if (falas.length) fim.current?.scrollIntoView({ block: 'nearest' }); }, [falas]);
    const enviar = async () => {
        if (!pedido.trim() || ocupado) return;
        const mensagem = pedido.trim(), conversa = falas.slice(-12);
        setFalas((f) => [...f, { papel: 'voce', texto: mensagem }]); setPedido(''); setErro(''); aoOcupar(true); setEnviando(true);
        try {
            const r = await manda<{ ok: boolean; definicao?: Def; duvidas?: string[]; erros?: string[] }>('f/pedir', { pedido: mensagem, conversa, ...(def.passos.length || def.nome ? { definicao: def } : {}) });
            if (!vivo.current) return;
            // Só a definição aprovada pelo servidor chega ao editor. A rejeitada fica fora do grafo editável.
            if (r.ok && r.definicao) aoPropor(r.definicao);
            const nPassos = r.definicao?.passos.length ?? 0;
            const resposta = [r.ok && r.definicao ? `Rascunho atualizado com ${nPassos} ${nPassos === 1 ? 'passo' : 'passos'}. Confira o grafo e clique num passo para editar. Nada foi salvo ou ligado.` : 'Ainda não montei um rascunho válido. O que já estava no editor foi mantido.', ...(r.duvidas || []), ...(!r.ok ? r.erros || [] : [])].join('\n');
            setFalas((f) => [...f, { papel: 'koema', texto: resposta.slice(0, 2000) }]);
        } catch (e) {
            if (vivo.current) setErro(`Não consegui consultar o agente: ${erroLegivel(e)}. O rascunho continua aqui; tente de novo ou use o modo avançado.`);
        } finally { if (vivo.current) { aoOcupar(false); setEnviando(false); texto.current?.focus(); } }
    };
    return <section className="automacoes-conversa k-card" aria-label="Conversa da automação">
        <div className="automacoes-dialogo" role="log" aria-live="polite"><div className="automacoes-fala"><strong>Koema</strong><p>Me conte o que deve acontecer, quando e com quais dados.</p><p className="k-meta">Vamos montar e revisar os passos juntos.</p></div>{falas.map((f, i) => <div key={i} className={`automacoes-fala ${f.papel}`}><strong>{f.papel === 'voce' ? 'Você' : 'Koema'}</strong><p>{f.texto}</p></div>)}{enviando && <p role="status" className="k-meta">Consultando o agente. O grafo muda quando a proposta passar pela validação…</p>}<div ref={fim} /></div>
        {falas.length === 0 && <div className="automacoes-sugestoes">{['Resuma as pendências todo dia às 8h', 'Avise no app quando houver decisões pendentes'].map((p) => <button className="k-btn k-btn-sm" key={p} onClick={() => { setPedido(p); texto.current?.focus(); }}>{p}</button>)}</div>}
        {erro && <p role="alert" className="text-k-sm text-koema-danger break-words">{erro}</p>}
        <form onSubmit={(e) => { e.preventDefault(); void enviar(); }}><label htmlFor="automacao-pedido" className="sr-only">Descreva sua automação</label><textarea id="automacao-pedido" name="pedido-automacao" ref={texto} className={campo} placeholder="Descreva o que deve acontecer, quando e com quais dados…" rows={4} maxLength={2000} value={pedido} disabled={ocupado} onChange={(e) => setPedido(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void enviar(); } }} /><div className="automacoes-compositor-barra"><span className="k-meta">Só roda sozinha depois de ligar.</span><button className="k-btn k-btn-primary" type="submit" disabled={ocupado || !pedido.trim()}>Enviar<ArrowUp size={15} aria-hidden="true" /></button></div></form>
        <p className="k-meta">{(() => { const n = Object.values(tipos.fontes).filter((f) => f.ligada).length; return `${n} ${n === 1 ? 'fonte disponível' : 'fontes disponíveis'}`; })()} · veja o catálogo abaixo.</p>
    </section>;
}

// ── Editor: nome, quando roda, os passos em ordem e o painel do passo escolhido (Parâmetros · Entrada · Saída · Ajustes).
function Editor({ id }: { id: string }) {
    const [modo, setModo] = useState<'conversa' | 'avancado'>('conversa');
    const [arquivoFluxo, setArquivoFluxo] = useState<File | null>(null), [nomeImportado, setNomeImportado] = useState('');
    const portavelCtrl = useRef<AbortController | null>(null);
    useEffect(() => () => portavelCtrl.current?.abort(), [id]);
    const nova = id === 'nova', catalogo = useRota<Tipos>('f/tipos'), tipos = catalogo.dado, det = useRota<Detalhe>(nova ? null : `f/fluxo?id=${id}`);
    const [def, setDef] = useState<Def | null>(nova ? NOVA : null), [i, setI] = useState(0), [aba, setAba] = useState<'parametros' | 'entrada' | 'saida' | 'ajustes'>('parametros');
    const [teste, setTeste] = useState<Exec | null>(null), [fixados, setFixados] = useState<Record<string, string>>({}), [ocupado, setOcupado] = useState(false);
    // onda ação (item 5): lista (a de sempre, e a que abre) ou grafo; a escolha fica guardada neste computador
    const [visao, setVisao] = useState<'lista' | 'grafo'>(visaoGuardada);
    const trocaVisao = (v: 'lista' | 'grafo') => { setVisao(v); guardaVisao(v); };
    // erros do servidor, com a definição a que se referem: a marca de um campo some quando o valor dele muda
    const [erros, setErros] = useState<{ lista: string[]; de: Def | null }>({ lista: [], de: null }), [foca, setFoca] = useState(0), raiz = useRef<HTMLFieldSetElement>(null);
    const salva = det.dado?.definicao, faltas = det.dado?.erros;
    const baseDaEdicao = useRef<{ versao: number; sha: string } | null>(null);
    const [conflito, setConflito] = useState(false), [rascunhoAnterior, setRascunhoAnterior] = useState<Def | null>(null);

    const aponta = (lista: string[], de: Def, focar = true) => { setErros({ lista, de }); const n = /^passo (\d+)\.(ajustes)?/.exec(lista.find((e) => e.startsWith('passo ')) || ''); if (n) { setI(Number(n[1]) - 1); setAba(n[2] ? 'ajustes' : 'parametros'); } if (focar) { setModo('avancado'); setFoca((x) => x + 1); } };
    useEffect(() => { if (salva && det.dado) { baseDaEdicao.current = { versao: det.dado.versao, sha: det.dado.sha }; setDef(salva); if (faltas?.length) aponta(faltas, salva, focarAoAbrir === salva.id); else setErros({ lista: [], de: null }); focarAoAbrir = ''; } }, [salva, faltas]);
    useEffect(() => { if (foca) raiz.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [foca]);
    // Sair com mudança não salva: o roteador (App) devolve o endereço e chama `pede`; recarregar ou fechar a aba pergunta pelo navegador.
    // shortcut: no Electron o `beforeunload` segura a janela sem mostrar pergunta; lá fechar a janela não avisa, até haver diálogo próprio do app.
    const sairRef = useRef<(destino: string) => void>(() => {});
    const mudou = !!def && JSON.stringify(def) !== JSON.stringify(nova ? NOVA : salva);
    useEffect(() => {
        if (!mudou) return;
        saida.de = window.location.hash; saida.pede = (d) => sairRef.current(d);
        const antes = (e: BeforeUnloadEvent) => e.preventDefault(), web = !/Electron/.test(navigator.userAgent);
        if (web) window.addEventListener('beforeunload', antes);
        return () => { saida.pede = null; window.removeEventListener('beforeunload', antes); };
    }, [mudou]);
    // Entrada e Saída sem teste nesta tela: as da última execução guardada
    const ultima = useRota<{ execucoes: Exec[] }>(nova ? null : `f/historico?id=${id}&limite=1`).dado?.execucoes[0];
    if (!nova && det.erro) return <div className="k-card"><Vazio erro titulo="Automação não encontrada" sub="Ela não existe mais ou o serviço local não respondeu." acao={<a className="k-btn" href="#/automacoes">Voltar às automações</a>} /></div>;
    if (!tipos && catalogo.erro) return <div className="k-card"><Vazio erro titulo="Catálogo indisponível" sub="O servidor não respondeu. Nenhuma automação foi alterada." acao={<button className="k-btn" onClick={catalogo.denovo}>Tentar de novo</button>} /></div>;
    if (!def || !tipos) return <Esqueleto linhas={4} oQue="a automação" />;
    const sujo = nova || mudou, p = def.passos[i] as Passo | undefined, tp = p && tipos.tipos[p.tipo], exec = teste || ultima;
    const mudaPasso = (m: Partial<Passo>) => setDef({ ...def, passos: def.passos.map((x, j) => (j === i ? { ...x, ...m } : x)) });
    // ajuste esvaziado some da definição: desfazer a mudança volta ao que estava salvo (sem "mudança não salva" fantasma)
    const mudaAjuste = (m: NonNullable<Passo['ajustes']>) => { const a = { ...p!.ajustes, ...m }; mudaPasso({ ajustes: Object.values(a).some((v) => v !== undefined) ? a : undefined }); };
    const mudaParam = (k: string, v: unknown) => mudaPasso({ params: { ...p!.params, [k]: v } });
    // erros vivos: [chave, mensagem]; os de campo só enquanto o valor do campo é o mesmo de quando o servidor reclamou
    const vivos = erros.lista.map((e) => { const c = e.indexOf(': '); return [c < 0 ? '' : e.slice(0, c), c < 0 ? e : e.slice(c + 2)] as const; })
        .filter(([k]) => !CAMPO.test(k) || !erros.de || JSON.stringify(valorEm(def, k)) === JSON.stringify(valorEm(erros.de, k)));
    const porCampo = new Map(vivos.filter(([k]) => CAMPO.test(k)).reverse().map(([k, m]) => [k === 'fluxo.id' ? 'fluxo.nome' : k, dizErro(k, m)])), soltos = vivos.filter(([k]) => !CAMPO.test(k));
    const idErro = (k: string) => `erro-${k.replace(/[^a-z0-9]+/gi, '-')}`;
    /** classe e atributos de um campo: com erro, contorno vermelho, `aria-invalid` e a ligação com a mensagem ao lado */
    const marca = (k: string, cls: string) => (porCampo.has(k) ? { className: `${cls} ring-1 ring-koema-danger`, 'aria-invalid': true, 'aria-describedby': idErro(k) } : { className: cls });
    const falta = (k: string) => porCampo.has(k) && <span id={idErro(k)} className="block mt-1 text-k-xs font-normal text-koema-danger">{porCampo.get(k)}</span>;
    const semErros = () => setErros({ lista: [], de: null }); // mexer na ordem dos passos muda o número deles: as marcas antigas deixam de valer
    const tiraPasso = (k: number) => { setDef({ ...def, passos: def.passos.filter((_, j) => j !== k) }); setI(Math.max(0, Math.min(i, def.passos.length - 2))); semErros(); }; // o mesmo gesto do X da lista
    const move = (de: number, para: number) => { const l = [...def.passos]; l.splice(para, 0, l.splice(de, 1)[0]); setDef({ ...def, passos: l }); setI(para); semErros(); };
    const acrescenta = (tipo: string) => { let n = 1; const base = tipo.split('_')[0]; while (def.passos.some((x) => x.id === `${base}-${n}`)) n++; setDef({ ...def, passos: [...def.passos, { id: `${base}-${n}`, tipo, params: tipo === 'ler_fonte' ? { fonte: 'quadro' } : tipo === 'condicao' ? { esquerda: '', operador: 'nao_vazio' } : tipo === 'pedir_koema' ? { pedido: '' } : tipo === 'esperar_ate' ? { ate: isoDe(proximoDiaUtil9h()) } : { titulo: '', texto: '' } }] }); setI(def.passos.length); setAba('parametros'); };
    const gat = (j: number, m: Partial<Gatilho>) => setDef({ ...def, gatilhos: def.gatilhos.map((g, k) => (k === j ? { ...g, ...m } : g)) });
    const aj = (m: Partial<NonNullable<Def['ajustes']>>) => setDef({ ...def, ajustes: { ...def.ajustes, ...m } });
    // referências: só de passos ANTERIORES; os campos vêm do registro do servidor (ou, em leitura de fonte, das chaves da última saída)
    const refs = def.passos.slice(0, i).flatMap((x) => { const s = tipos.tipos[x.tipo]?.saida, e = exec?.passos?.find((y) => y.id === x.id)?.saida?.estrutura;
        return (s || (e && typeof e === 'object' ? Object.keys(e) : [])).map((c) => `{{passos.${x.id}.saida.${c}}}`).concat(s ? [] : [`{{passos.${x.id}.saida}}`]); });
    // Salvar guarda o rascunho mesmo com campo obrigatório vazio (`incompleto`): o servidor diz o que falta, a tela marca, e ele não liga
    // nem testa até ser completado. Erro de outro tipo (422) não salva. `saindo`: a pergunta de saída já foi a confirmação.
    const guarda = async (saindo = false): Promise<boolean> => {
        setOcupado(true); let ok = false;
        try { const r = await doisTempos<{ id: string; versao: number; sha: string; faltas?: string[] }>('f/salvar', { definicao: def, incompleto: true, nova, ...(nova ? {} : { base: baseDaEdicao.current }) }, saindo ? async () => true : perguntaServidor('Salvar esta automação?', 'Salvar o rascunho'));
            if (r) { ok = true; setConflito(false); baseDaEdicao.current = { versao: r.versao, sha: r.sha }; const n = r.faltas?.length;
                avisa(n ? `Rascunho salvo incompleto: ${plural(n, 'campo a completar', 'campos a completar')}. Não liga nem testa até lá.` : 'Rascunho salvo. Ele só roda sozinho depois de ligado.');
                if (r.faltas) aponta(r.faltas, def, !saindo); else semErros();
                if (!saindo) { if (nova) { if (n) focarAoAbrir = r.id; saida.pede = null; window.location.hash = `#/automacoes/${r.id}`; } else det.denovo(); } } }
        catch (e) {
            if (!nova && e instanceof Error && e.cause === 409 && e.message.startsWith('A revisão da automação mudou.')) {
                setConflito(true);
            } else {
                const l = (e as { erros?: string[] }).erros; if (l?.length) { aponta(l, def); const n = new Set(l.map((x) => x.split(': ')[0].replace(/^fluxo\.id$/, 'fluxo.nome'))).size; avisa(`Não salvou: ${plural(n, 'campo a corrigir, marcado na tela', 'campos a corrigir, marcados na tela')}.`, true); } else falhou(e);
            }
        }
        setOcupado(false); return ok;
    };
    const carregarRevisao = async () => {
        const rotaAtual = window.location.hash;
        setOcupado(true);
        try {
            const t = await pega<Detalhe>('f/fluxo?' + new URLSearchParams({ id }));
            if (t.id !== id || window.location.hash !== rotaAtual) return;
            setRascunhoAnterior(def);
            baseDaEdicao.current = { versao: t.versao, sha: t.sha };
            setDef(t.definicao); setI(0); setConflito(false);
            if (t.erros?.length) aponta(t.erros, t.definicao); else semErros();
            det.atualiza(t);
            avisa('Revisão atual carregada. Reaplique o que quiser do rascunho anterior e salve.');
        } catch (e) { falhou(e); }
        finally { setOcupado(false); }
    };
    sairRef.current = async (destino) => {
        const r = await confirma({ titulo: 'Sair sem salvar?', linhas: ['Esta automação tem mudança não salva.', 'Salvar rascunho guarda como está, mesmo incompleta: ela não liga até ser completada. Descartar perde a mudança.'], rotulo: 'Salvar rascunho', outra: 'Descartar', cancelar: 'Ficar' });
        if (r === null || (r === true && !(await guarda(true)))) return; // ficou, ou não deu para salvar (os campos ficam marcados)
        saida.pede = null; window.location.hash = destino;
    };
    const testa = async () => {
        if (sujo || !det.dado) return avisa('Salve antes de testar: o teste roda a versão salva.', true);
        setOcupado(true);
        try {
            const fx = Object.fromEntries(Object.entries(fixados).map(([k, v]) => [k, JSON.parse(v)]));
            const r = await manda<Exec>('f/testar', { id, versao: det.dado.versao, sha: det.dado.sha, fixados: fx });
            setTeste({ ...r, ...(await pega<Exec>(`f/execucao?id=${id}&exec=${r.exec}`).catch(() => ({}))) });
            avisa(`Teste: ${RESULTADO[r.resultado]?.[0] || r.resultado}${r.motivo ? ` (${r.motivo})` : ''}.`, r.resultado === 'falhou');
        } catch (e) { if (e instanceof SyntaxError) avisa('Uma saída fixada não é um dado válido: confira o texto dela na aba Saída.', true); else falhou(e); }
        setOcupado(false);
    };
    const ativa = () => (sujo || !det.dado ? avisa('Salve antes de ligar: liga-se a versão salva.', true) : doisTempos('f/ativar', { id, versao: det.dado.versao, sha: det.dado.sha }, perguntaServidor('Ligar esta automação?', 'Ligar')).then((r) => { if (r) { avisa('Automação ligada: passa a rodar sozinha.'); det.denovo(); } }, falhou));
    const arquiva = () => doisTempos('f/arquivar', { id }, perguntaServidor('Arquivar esta automação?', 'Arquivar', true)).then((r) => { if (r) { avisa('Automação arquivada. Ela fica em “Arquivadas”, no fim da lista; abrir e salvar traz de volta.'); saida.pede = null; window.location.hash = '#/automacoes'; } }, falhou);
    const pe = p && exec?.passos?.find((x) => x.id === p.id), ct = p && exec?.conteudo?.passos[p.id], leitura = p && (p.tipo === 'ler_fonte' || p.tipo === 'pedir_koema');
    const portavel = async (formato?: 'json' | 'svg') => {
        if (portavelCtrl.current || (formato ? !det.dado || sujo : !nova || mudou || !arquivoFluxo)) return;
        const ctrl = new AbortController(), rota = location.hash;
        const aqui = () => !ctrl.signal.aborted && location.hash === rota;
        portavelCtrl.current = ctrl; setOcupado(true);
        try {
            if (formato) {
                const q = new URLSearchParams({ id, versao: String(det.dado!.versao), sha: det.dado!.sha, formato });
                const r = await comToken('/api/k/f/exportar?' + q, { signal: ctrl.signal, redirect: 'error' });
                const corpo = await r.json();
                if (!r.ok || corpo.formato !== formato || typeof corpo.conteudo !== 'string') throw Error(corpo.erro || 'Arquivo indisponível');
                if (!aqui()) return;
                const url = URL.createObjectURL(new Blob([corpo.conteudo], { type: formato === 'svg' ? 'image/svg+xml' : 'application/json' }));
                try { Object.assign(document.createElement('a'), { href: url, download: 'fluxo.' + formato }).click(); }
                finally { setTimeout(() => URL.revokeObjectURL(url), 2000); }
                return;
            }
            if (arquivoFluxo!.size > 65536) throw Error('O pacote passa de 64 KiB.');
            const arquivo = new TextDecoder('utf-8', { fatal: true }).decode(await arquivoFluxo!.arrayBuffer());
            if (!aqui()) return;
            const r = await comToken('/api/k/f/portavel/previa', {
                method: 'POST', signal: ctrl.signal, redirect: 'error', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ arquivo, nome: nomeImportado }),
            });
            const corpo = await r.json();
            if (!r.ok || !corpo.definicao) throw Error(corpo.erro || 'Pacote inválido');
            if (!aqui()) return;
            setDef(corpo.definicao as Def); setI(0); setArquivoFluxo(null); setNomeImportado(''); semErros();
            avisa('Prévia pronta. Confira os passos e confirme Salvar para guardar como rascunho desligado.');
        } catch (err) {
            if (aqui()) falhou(err);
        } finally {
            if (portavelCtrl.current === ctrl) { portavelCtrl.current = null; if (aqui()) setOcupado(false); }
        }
    };
    const estado = det.dado?.estado, ligada = estado === 'ativo' && det.dado?.ativa?.versao === det.dado?.versao, incompleta = !!faltas?.length;
    return <fieldset disabled={ocupado} aria-busy={ocupado} ref={raiz} className="automacoes-editor mx-auto w-full max-w-[1120px] space-y-3 min-w-0">
        <div className="automacoes-modos"><div><h2>{nova ? 'O que você quer automatizar?' : 'Vamos ajustar sua automação'}</h2><p className="k-meta">Monte por conversa, confira cada passo e ligue quando estiver pronta.</p></div><div role="group" aria-label="Modo de edição"><button className="k-btn k-btn-sm" aria-pressed={modo === 'conversa'} onClick={() => setModo('conversa')}>Conversa</button><button className="k-btn k-btn-sm" aria-pressed={modo === 'avancado'} onClick={() => setModo('avancado')}>Modo avançado</button></div></div>
        {nova && !mudou ? <section className="flex flex-wrap gap-2 items-center" aria-label="Importar fluxo portátil">
            <label className="k-meta">Arquivo de fluxo JSON<input type="file" className="block" accept=".json,application/json"
                onChange={e => setArquivoFluxo(e.currentTarget.files?.[0] || null)} /></label>
            <label className="k-meta">Nome do novo rascunho<input type="text" className={campo} maxLength={80}
                value={nomeImportado} onChange={e => setNomeImportado(e.target.value)} /></label>
            <button type="button" className="k-btn k-btn-sm" disabled={!arquivoFluxo || !nomeImportado.trim()}
                onClick={() => void portavel()}>Importar fluxo para prévia</button>
        </section> : !nova && <section className="flex flex-wrap gap-2 items-center" aria-label="Exportar fluxo portátil">
            <button type="button" className="k-btn k-btn-sm" disabled={sujo || !det.dado} onClick={() => void portavel('json')}>Exportar fluxo JSON</button>
            <button type="button" className="k-btn k-btn-sm" disabled={sujo || !det.dado} onClick={() => void portavel('svg')}>Exportar fluxo SVG</button>
        </section>}
        <div className="flex flex-wrap items-center gap-2">
            <a className="k-icone" href="#/automacoes" aria-label="Voltar às automações" title="Voltar às automações"><ArrowLeft size={16} /></a>
            <span className="flex-1 basis-[220px]"><input aria-label="Nome da automação" placeholder="Nome da automação" {...marca('fluxo.nome', `${campo} font-medium`)} value={def.nome} onChange={(e) => setDef({ ...def, nome: e.target.value, ...(nova ? { id: e.target.value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) } : {}) })} />{falta('fluxo.nome')}</span>
            <span className="k-meta">{nova ? 'nova, ainda não salva: Testar e Ligar ficam disponíveis depois de salvar' : `${ligada ? 'ligada' : estado === 'ativo' ? `ligada na versão ${det.dado?.ativa?.versao}; esta é a ${det.dado?.versao}, ainda não ligada` : estado === 'pausado' ? 'pausada' : estado === 'arquivado' ? 'arquivada: não roda e fica fora da lista; Salvar traz de volta como rascunho' : incompleta ? 'rascunho incompleto: não liga nem testa até ser completado' : sujo ? 'rascunho' : 'rascunho salvo, desligado: dá para testar e ligar'}${sujo ? ' · há mudança não salva: Testar e Ligar voltam depois de salvar' : ''}`}</span>
            <span className="flex flex-wrap gap-2 ml-auto">
                {/* onda 18d (P3-19): Testar e Ligar só com tudo salvo (rodam a versão salva); com mudança pendente ficam desligados, com o motivo */}
                <button className="k-btn k-btn-sm" disabled={ocupado || nova || sujo || incompleta} title={nova || sujo ? 'Salve primeiro: o teste roda a versão salva' : incompleta ? 'Complete os campos marcados e salve: rascunho incompleto não testa' : 'Roda uma vez agora, sem ligar'} onClick={() => void testa()}>Testar</button>
                <button className="k-btn k-btn-sm" disabled={ocupado || nova || sujo || ligada || incompleta} title={nova || sujo ? 'Salve primeiro: liga-se a versão salva' : incompleta ? 'Complete os campos marcados e salve: rascunho incompleto não liga' : ligada ? 'Esta versão já está ligada' : 'Mostra antes o que passa a rodar sozinho e pede confirmação'} onClick={() => void ativa()}>Ligar</button>
                {!nova && <a className="k-btn k-btn-sm" href={`#/automacoes/${id}/historico`}>Histórico</a>}
                <button className="k-btn k-btn-sm k-btn-primary" disabled={ocupado || !(sujo || estado === 'arquivado')} onClick={() => void guarda()}>Salvar</button>
            </span>
        </div>
        {conflito && <div role="alert" className="k-card p-2">
            <p>Outra janela salvou antes. Sua edição continua aqui e não foi gravada.</p>
            <button type="button" className="k-btn k-btn-sm" onClick={() => void carregarRevisao()}>Carregar revisão atual</button>
        </div>}
        {rascunhoAnterior && <details className="k-detalhe">
            <summary>Rascunho anterior, só para consultar</summary>
            <p className="k-meta">Copie o que quiser reaplicar na edição atual. Nada é mesclado automaticamente.</p>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap">{JSON.stringify(rascunhoAnterior, null, 2)}</pre>
        </details>}
        {vivos.length > 0 && <div role="alert" className="px-3.5 py-2 rounded-k-md border border-koema-danger/40 text-k-sm text-koema-text">
            {porCampo.size > 0 && <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="font-medium">{plural(porCampo.size, 'campo a completar ou corrigir, marcado abaixo', 'campos a completar ou corrigir, marcados abaixo')}.</span>
                <button className="underline" onClick={() => aponta(vivos.map(([k, m]) => `${k}: ${m}`), erros.de || def)}>Ir para o primeiro</button></p>}
        {soltos.length > 0 && <ul className="mt-1 list-disc pl-5">{soltos.map(([k, m]) => <li key={k + m} className="break-words">{`${k ? `${k}: ` : ''}${m}`.replace(/passo (\d+)\.params\.(\w+)/g, (_, n: string, c: string) => `passo ${n}, campo “${NOME_PARAM[c] || c}”`)}</li>)}</ul>}
        </div>}
        {teste && <p role="status" className="text-k-sm text-koema-text">Último teste: <b className="font-semibold">{RESULTADO[teste.resultado]?.[0] || teste.resultado}</b>{teste.motivo ? ` (${teste.motivo})` : ''}. Teste não deixa aviso, não conta no limite do dia e nunca vale como execução de verdade.</p>}
        <div hidden={modo !== 'avancado'}><section aria-label="Quando roda" className="k-card px-4 py-3 space-y-2">
            <p className="k-label">Quando roda</p>
            {def.gatilhos.map((g, j) => <div key={j} className="flex flex-wrap items-center gap-2 text-k-sm text-koema-muted">
                <select aria-label={`Tipo do gatilho ${j + 1}`} className={sel} value={g.tipo} onChange={(e) => gat(j, e.target.value === 'horario' ? { tipo: 'horario', hora: g.hora || '08:00', dia_util: true, minutos: undefined, dias_mes: undefined, ...SEM_EVENTO } : e.target.value === 'intervalo' ? { tipo: 'intervalo', minutos: g.minutos || 60, hora: undefined, dia_util: undefined, dias_mes: undefined, ...SEM_EVENTO }
                    : e.target.value === 'evento' ? { tipo: 'evento', evento: g.evento || 'pendencia_nova', max_por_hora: g.max_por_hora ?? 4, hora: undefined, dia_util: undefined, dias: undefined, dias_mes: undefined, minutos: undefined } : { tipo: 'manual', hora: undefined, dia_util: undefined, dias_mes: undefined, minutos: undefined, ...SEM_EVENTO })}>
                    <option value="manual">só quando eu mandar</option><option value="horario">em um horário</option><option value="intervalo">a cada tantos minutos</option><option value="evento">quando acontecer um evento</option></select>
                {g.tipo === 'horario' && <><label className="flex items-center gap-1.5">às<input type="time" aria-label="Horário" {...marca(`gatilho ${j + 1}.hora`, sel)} value={g.hora || ''} onChange={(e) => gat(j, { hora: e.target.value })} /></label>
                    {/* desmarcado = todos os dias (o servidor exige a lista de dias quando não é "só dia útil") */}
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!g.dia_util} disabled={!!g.dias_mes} onChange={(e) => gat(j, e.target.checked ? { dia_util: true, dias: undefined } : { dia_util: undefined, dias: [0, 1, 2, 3, 4, 5, 6] })} />só em dia útil</label>
                    {/* onda uso diário: dia do mês no lugar do dia da semana (vazio volta ao "só em dia útil"); o servidor confere 1 a 31 */}
                    <label className="flex items-center gap-1.5">ou nos dias do mês<input key={`dm${j}${(g.dias_mes || []).join(',')}`} type="text" inputMode="numeric" aria-label="Dias do mês" placeholder="ex.: 1, 15" defaultValue={(g.dias_mes || []).join(', ')}
                        {...marca(`gatilho ${j + 1}.dias_mes`, `${sel} w-28`)} onBlur={(e) => { const n = e.target.value.split(/[,;\s]+/).filter(Boolean).map(Number); gat(j, n.length ? { dias_mes: n, dia_util: undefined, dias: undefined } : { dias_mes: undefined, dia_util: true, dias: undefined }); }} /></label></>}
                {g.tipo === 'intervalo' && <label className="flex items-center gap-1.5">a cada<input type="number" min={5} aria-label="Minutos" {...marca(`gatilho ${j + 1}.minutos`, `${sel} w-20`)} value={g.minutos ?? ''} onChange={(e) => gat(j, { minutos: Number(e.target.value) })} />minutos</label>}
                {g.tipo === 'evento' && <><label className="flex items-center gap-1.5">quando<select aria-label="Evento" {...marca(`gatilho ${j + 1}.evento`, sel)} value={g.evento || ''} onChange={(e) => gat(j, { evento: e.target.value, pasta: e.target.value === 'arquivo_novo' ? g.pasta || '' : undefined, fluxo: undefined })}>
                        {EVENTOS.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></label>
                    {g.evento === 'arquivo_novo' && <label className="flex items-center gap-1.5">pasta<input type="text" aria-label="Pasta observada" placeholder="caminho completo de uma pasta permitida" spellCheck={false} {...marca(`gatilho ${j + 1}.pasta`, `${sel} w-64 max-w-full`)} value={g.pasta ?? ''} onChange={(e) => gat(j, { pasta: e.target.value })} /></label>}
                    {g.evento === 'automacao_terminou' && <label className="flex items-center gap-1.5">qual (vazio = qualquer outra)<input type="text" aria-label="Automação observada" placeholder="identificador" spellCheck={false} {...marca(`gatilho ${j + 1}.fluxo`, `${sel} w-40`)} value={g.fluxo ?? ''} onChange={(e) => gat(j, { fluxo: e.target.value.trim() || undefined })} /></label>}
                    <label className="flex items-center gap-1.5">no máximo<input type="number" min={1} max={12} aria-label="Disparos por hora" {...marca(`gatilho ${j + 1}.max_por_hora`, `${sel} w-16`)} value={g.max_por_hora ?? 4} onChange={(e) => gat(j, { max_por_hora: Number(e.target.value) })} />disparos por hora</label>
                    <span className="basis-full k-meta">O que já existe quando a automação é ligada não dispara: só o que chegar depois. Acima do teto, o evento fica anotado no histórico como “pulada”.</span></>}
                {def.gatilhos.length > 1 && <button className="k-icone" aria-label={`Tirar o gatilho ${j + 1}`} onClick={() => { setDef({ ...def, gatilhos: def.gatilhos.filter((_, k) => k !== j) }); semErros(); }}><X size={14} /></button>}
                {['hora', 'minutos', 'dias', 'dias_mes', 'evento', 'pasta', 'fluxo', 'max_por_hora'].map((c) => <span key={c} className="basis-full empty:hidden">{falta(`gatilho ${j + 1}.${c}`)}</span>)}
            </div>)}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-k-sm text-koema-muted">
                <button className="k-btn k-btn-sm" onClick={() => setDef({ ...def, gatilhos: [...def.gatilhos, { id: `gatilho-${def.gatilhos.length + 1}`, tipo: 'horario', hora: '08:00', dia_util: true }] })}>Acrescentar um horário</button>
                <label className="flex items-center gap-1.5">no máximo<input type="number" min={1} max={96} aria-label="Execuções por dia" {...marca('fluxo.ajustes.max_por_dia', `${sel} w-20`)} value={def.ajustes?.max_por_dia ?? 24} onChange={(e) => aj({ max_por_dia: Number(e.target.value) })} />vezes por dia</label>
                {def.gatilhos.some((g) => g.tipo !== 'manual') && <label className="flex items-center gap-1.5">se a máquina estava desligada na hora<select aria-label="Execução atrasada" className={sel} value={def.ajustes?.atraso ?? 'uma'} onChange={(e) => aj({ atraso: e.target.value as 'uma' | 'nenhuma' })}><option value="uma">roda uma vez ao voltar</option><option value="nenhuma">não roda</option></select></label>}
                <span className="basis-full empty:hidden">{falta('fluxo.ajustes.max_por_dia')}</span>
            </div>
        </section>
        {/* Onda ação (item 5): a mesma automação em duas visões. A lista é a de sempre (e a que abre); o grafo desenha o mesmo rascunho. */}
        <div role="radiogroup" aria-label="Visão dos passos" className="inline-flex p-0.5 rounded-k-md bg-koema-line/[0.07] select-none">
            {(['lista', 'grafo'] as const).map((v) => <button key={v} role="radio" aria-checked={visao === v} onClick={() => trocaVisao(v)}
                className={`min-h-[30px] px-3 text-k-sm rounded-k-sm ${visao === v ? 'bg-koema-surface text-koema-text font-medium shadow-k1' : 'text-koema-muted hover:text-koema-text'}`}>{v === 'lista' ? 'Lista' : 'Grafo'}</button>)}
        </div>
        </div>
        <div className={`automacoes-corpo ${modo === 'conversa' ? 'com-conversa' : 'avancado'}`}>
            <div className="automacoes-conversa-coluna" hidden={modo !== 'conversa'}><ConversaMontagem def={def} tipos={tipos} ocupado={ocupado} aoOcupar={setOcupado} aoPropor={(d) => { setDef(nova ? d : { ...d, id: def.id }); setI(0); semErros(); }} /></div>
            {modo === 'conversa' || visao === 'grafo' ? <section aria-label="Grafo da automação" className={`k-card self-start p-3 ${modo === 'avancado' ? 'lg:col-span-2' : ''}`} >
                <GrafoEditor id={id} def={def} salvo={!nova} selecionado={p?.id ?? null} aoSelecionar={(no) => { const j = def.passos.findIndex((x) => x.id === no); if (j >= 0) setI(j); }} rotulo={ROTULO_GRAFO(tipos)} />
                {/* as mesmas ações da lista, para nada se perder nesta visão: acrescentar, mudar a ordem e tirar o passo escolhido */}
                <div className="mt-2 flex flex-wrap items-center gap-2 text-k-sm text-koema-muted">
                    <select aria-label="Acrescentar um passo" {...marca('fluxo.passos', sel)} value="" onChange={(e) => { if (e.target.value) acrescenta(e.target.value); }}>
                        <option value="">Acrescentar um passo…</option>{Object.keys(tipos.tipos || {}).map((t) => <option key={t} value={t}>{NOME_TIPO[t] || t}: {tipos.tipos[t].frase}</option>)}</select>
                    {p && <><span className="min-w-0 truncate">Passo {i + 1} de {def.passos.length}: {p.nome || NOME_TIPO[p.tipo] || p.tipo}</span>
                        <button className="k-icone" disabled={i === 0} aria-label="Mover o passo para antes" onClick={() => move(i, i - 1)}><ArrowUp size={14} className="-rotate-90" /></button>
                        <button className="k-icone" disabled={i === def.passos.length - 1} aria-label="Mover o passo para depois" onClick={() => move(i, i + 1)}><ArrowDown size={14} className="-rotate-90" /></button>
                        <button className="k-icone" aria-label="Tirar o passo escolhido" onClick={() => tiraPasso(i)}><X size={14} /></button>
                        <label className="flex items-center gap-1.5">{p.tipo === 'condicao' ? 'Quando verdadeiro' : 'Segue para'}
                            <select {...marca(`passo ${i + 1}.proximo`, sel)} aria-label={p.tipo === 'condicao' ? 'Destino quando verdadeiro' : 'Destino seguinte'} value={p.proximo ?? ''} onChange={e => {
                                const proximo = e.target.value || undefined;
                                setDef({ ...def, passos: def.passos.map((x, j) => j === i ? { ...x, proximo } : x) }); semErros();
                            }}>
                                <option value="">Próximo na lista</option><option value="@fim">Fim</option>
                                {p.proximo && p.proximo !== '@fim' && !def.passos.slice(i + 1).some(x => x.id === p.proximo) && <option value={p.proximo}>Destino indisponível</option>}
                                {def.passos.slice(i + 1).map(x => <option key={x.id} value={x.id}>{x.nome || x.id}</option>)}
                            </select>
                        </label>{falta(`passo ${i + 1}.proximo`)}
                        {p.tipo === 'condicao' && <label className="flex items-center gap-1.5">Quando falso
                            <select aria-label="Destino quando falso" className={sel} value={p.params.se_falso === 'pular' ? String(p.params.pular_ate ?? '') : '@fim'} onChange={e => {
                                const destino = e.target.value;
                                const params = { ...p.params, se_falso: destino === '@fim' ? 'encerrar' : 'pular', pular_ate: destino === '@fim' ? undefined : destino };
                                setDef({ ...def, passos: def.passos.map((x, j) => j === i ? { ...x, params } : x) }); semErros();
                            }}>
                                <option value="@fim">Fim</option>{def.passos.slice(i + 1).map(x => <option key={x.id} value={x.id}>{x.nome || x.id}</option>)}
                            </select>
                        </label>}
                    </>}
                    {def.passos.length === 0 && <span>Sem passos ainda: acrescente o primeiro.{falta('fluxo.passos')}</span>}
                </div>
            </section> : <section aria-label="Passos" className="k-card self-start">
                {def.passos.length === 0 && <p className="px-4 py-3 text-k-sm text-koema-muted">Sem passos ainda. Acrescente o primeiro abaixo.{falta('fluxo.passos')}</p>}
                {def.passos.map((x, j) => { const ex = exec?.passos?.find((y) => y.id === x.id), e = fixados[x.id] ? ESTADO_PASSO.fixado : ex && ESTADO_PASSO[ex.estado]; return <div key={x.id} className={`k-rowline flex items-center gap-1 pr-2 ${j === i ? 'bg-koema-line/[0.06]' : ''}`}>
                    <button aria-pressed={j === i} onClick={() => setI(j)} className="min-w-0 flex-1 text-left px-4 py-2.5">
                        <span className="flex items-center gap-2"><span className={`k-meta w-4 shrink-0 ${j === i ? '!text-koema-muted' : ''}`}>{j + 1}.</span><span className="min-w-0 truncate text-koema-text font-medium">{x.nome || NOME_TIPO[x.tipo] || x.tipo}</span>{vivos.some(([k]) => k.startsWith(`passo ${j + 1}.`)) ? <span className="shrink-0 inline-flex items-center gap-1.5 text-k-xs text-koema-muted"><Ponto tom="vermelho" />a completar</span> : e && <Chip tom={e[1]}>{e[0]}</Chip>}</span>
                        <span className={`block pl-6 k-meta truncate ${j === i ? '!text-koema-muted' : ''}`}>{tipos.tipos[x.tipo]?.frase}{x.tipo === 'condicao' && x.params.se_falso === 'pular' && x.params.pular_ate ? ` · pula até ${x.params.pular_ate}` : ''}</span></button>
                    <button className="k-icone" disabled={j === 0} aria-label={`Subir o passo ${j + 1}`} onClick={() => move(j, j - 1)}><ArrowUp size={14} /></button>
                    <button className="k-icone" disabled={j === def.passos.length - 1} aria-label={`Descer o passo ${j + 1}`} onClick={() => move(j, j + 1)}><ArrowDown size={14} /></button>
                    <button className="k-icone" aria-label={`Tirar o passo ${j + 1}`} onClick={() => { setDef({ ...def, passos: def.passos.filter((_, k) => k !== j) }); setI(Math.max(0, Math.min(i, def.passos.length - 2))); semErros(); }}><X size={14} /></button>
                </div>; })}
                <div className="k-rowline px-4 py-2.5"><select aria-label="Acrescentar um passo" {...marca('fluxo.passos', sel)} value="" onChange={(e) => { if (e.target.value) acrescenta(e.target.value); }}>
                    <option value="">Acrescentar um passo…</option>{Object.keys(tipos.tipos || {}).map((t) => <option key={t} value={t}>{NOME_TIPO[t] || t}: {tipos.tipos[t].frase}</option>)}</select></div>
            </section>}
            {p && tp ? <section aria-label={`Passo ${i + 1}`} className={`k-card self-start ${modo === 'conversa' ? 'automacoes-painel-passo' : visao === 'grafo' ? 'lg:col-span-2' : ''}`}>
                <div className="px-4 pt-3"><p className="k-label">{p.nome || NOME_TIPO[p.tipo] || p.tipo}</p><p className="k-meta">{tp.frase}</p><p className="k-meta">Entrada: {tp.params.map((k) => NOME_PARAM[k] || k).join(', ')}</p><details className="k-detalhe"><summary>Detalhe técnico</summary><p className="k-meta font-mono break-all">saída: {tp.saida?.join(', ') || 'dado da fonte'}</p></details><p className="k-meta">{porCampo.size ? (vivos.some(([k]) => k.startsWith(`passo ${i + 1}.`)) ? 'Há campos a corrigir neste passo.' : 'Sem erro apontado neste passo na última validação.') : 'Salvar valida a definição inteira no servidor.'}</p></div>
                <div role="tablist" aria-label="Painel do passo" className="flex flex-wrap gap-1 px-3 py-2 border-b border-koema-line/[0.07]">
                    {(['parametros', 'entrada', 'saida', 'ajustes'] as const).map((a) => <button key={a} role="tab" aria-selected={aba === a} onClick={() => setAba(a)} className={`px-2.5 h-8 text-k-sm rounded-k-sm ${aba === a ? 'bg-koema-line/10 text-koema-text font-medium' : 'text-koema-muted hover:bg-koema-line/[0.06]'}`}>{{ parametros: 'Parâmetros', entrada: 'Entrada', saida: 'Saída', ajustes: 'Ajustes' }[a]}</button>)}
                </div>
                <div role="tabpanel" className="px-4 py-3 space-y-3">
                    {aba === 'parametros' && <>
                        <div><label className="block text-k-sm text-koema-muted">Nome do passo<input {...marca(`passo ${i + 1}.nome`, `${campo} mt-1`)} value={p.nome || ''} placeholder={NOME_TIPO[p.tipo]} onChange={(e) => mudaPasso({ nome: e.target.value || undefined })} /></label>{falta(`passo ${i + 1}.nome`)}</div>
                        {tp.params.filter((k) => k !== 'args' && (k !== 'pular_ate' || p.params.se_falso === 'pular') && (k !== 'direita' || !/vazio/.test(String(p.params.operador)))).map((k) => <div key={k} className="text-k-sm text-koema-muted">
                            <label className="block">{NOME_PARAM[k] || k}
                                {k === 'fonte' ? <select {...marca(`passo ${i + 1}.params.${k}`, `${sel} mt-1 block`)} value={String(p.params.fonte ?? '')} onChange={(e) => mudaPasso({ params: { fonte: e.target.value } })}>{Object.entries(tipos.fontes || {}).map(([f, o]) => <option key={f} value={f} disabled={!o.ligada}>{nomeFonte(f)}: {fraseFonte(f, o.descricao).toLowerCase()}{o.externo ? ' (conteúdo de fora)' : ''}{o.ligada ? '' : ' (desligada)'}</option>)}</select>
                                    : k === 'operador' ? <select {...marca(`passo ${i + 1}.params.${k}`, `${sel} mt-1 block`)} value={String(p.params.operador ?? '')} onChange={(e) => mudaParam(k, e.target.value)}>{tipos.operadores.map((o) => <option key={o} value={o}>{NOME_OPER[o] || o}</option>)}</select>
                                        : k === 'se_falso' ? <select {...marca(`passo ${i + 1}.params.${k}`, `${sel} mt-1 block`)} value={String(p.params.se_falso ?? 'encerrar')} onChange={(e) => mudaParam(k, e.target.value)}><option value="encerrar">encerra a automação</option><option value="pular">pula alguns passos</option></select>
                                            : k === 'pular_ate' ? <select {...marca(`passo ${i + 1}.params.${k}`, `${sel} mt-1 block`)} value={String(p.params.pular_ate ?? '')} onChange={(e) => mudaParam(k, e.target.value || undefined)}><option value="">escolha o passo…</option>{def.passos.slice(i + 1).map((x) => <option key={x.id} value={x.id}>{x.nome || x.id}</option>)}</select>
                                                : k === 'ate' && p.tipo === 'esperar_ate' && !/\{\{/.test(String(p.params.ate ?? '')) ? <CampoDataHora key={`${p.id}-ate`} iso={p.params.ate} classe={campo} muda={(v) => mudaParam(k, v)} />
                                                : <textarea rows={k === 'pedido' || k === 'texto' ? 5 : 1} {...marca(`passo ${i + 1}.params.${k}`, `${campo} mt-1`)} value={String(p.params[k] ?? '')} onChange={(e) => mudaParam(k, e.target.value)} />}
                            </label>
                            {falta(`passo ${i + 1}.params.${k}`)}
                            {tp.aceita_referencia.includes(k) && refs.length > 0 && <select aria-label={`Inserir em ${NOME_PARAM[k] || k} um dado de passo anterior`} className={`${sel} mt-1`} value="" onChange={(e) => { if (e.target.value) mudaParam(k, `${String(p.params[k] ?? '')}${e.target.value}`); }}>
                                <option value="">Inserir dado de um passo anterior…</option>{refs.map((r) => <option key={r} value={r}>{r.replace(/[{}]/g, '').replace(/^passos\./, '').replace('.saida', ' →')}</option>)}</select>}
                        </div>)}
                        {p.tipo === 'ler_fonte' && tipos.fontes[String(p.params.fonte)]?.args.map((a) => <div key={a}><label className="block text-k-sm text-koema-muted">{NOME_ARG[a] || a}
                            <input {...marca(`passo ${i + 1}.params.args.${a}`, `${campo} mt-1`)} value={String((p.params.args as Record<string, unknown> | undefined)?.[a] ?? '')} onChange={(e) => mudaParam('args', { ...(p.params.args as object), [a]: /^(limite|linhas)$/.test(a) && e.target.value ? Number(e.target.value) : e.target.value })} /></label>{falta(`passo ${i + 1}.params.args.${a}`)}</div>)}
                        {p.tipo === 'ler_fonte' && tipos.fontes[String(p.params.fonte)]?.externo && <p className="k-meta">Esta fonte traz conteúdo de fora: a execução fica marcada como tendo lido conteúdo externo.</p>}
                    </>}
                    {aba === 'entrada' && <VerDado d={pe?.entrada} inteiro={ct?.entrada} />}
                    {aba === 'saida' && <>
                        {pe?.erro && <p className="text-k-sm text-koema-danger break-words">Falhou: {pe.erro}</p>}
                        <VerDado d={pe?.saida} inteiro={ct?.saida} />
                        {leitura && (fixados[p.id] != null ? <div className="space-y-1.5">
                            <label className="block text-k-sm text-koema-muted">Saída fixada: o teste usa este dado em vez de ler de novo<textarea rows={6} aria-label="Saída fixada" className={`${campo} mt-1 font-mono`} value={fixados[p.id]} onChange={(e) => setFixados({ ...fixados, [p.id]: e.target.value })} /></label>
                            <button className="k-btn k-btn-sm" onClick={() => setFixados(Object.fromEntries(Object.entries(fixados).filter(([k]) => k !== p.id)))}>Soltar</button></div>
                            : <button className="k-btn k-btn-sm" disabled={ct?.saida === undefined} title={ct?.saida === undefined ? 'Teste primeiro: a saída a fixar é a do último teste' : 'O próximo teste usa esta saída em vez de ler de novo'} onClick={() => setFixados({ ...fixados, [p.id]: JSON.stringify(ct?.saida, null, 2) })}>Fixar esta saída</button>)}
                    </>}
                    {aba === 'ajustes' && <>
                        <div><label className="block text-k-sm text-koema-muted">Tempo máximo deste passo, em segundos (até {tp.prazo_max_ms / 1000})<input type="number" min={1} max={tp.prazo_max_ms / 1000} {...marca(`passo ${i + 1}.ajustes.prazo_ms`, `${campo} mt-1`)} value={p.ajustes?.prazo_ms ? p.ajustes.prazo_ms / 1000 : ''} placeholder="padrão do tipo"
                            onChange={(e) => mudaAjuste({ prazo_ms: e.target.value ? Number(e.target.value) * 1000 : undefined })} /></label>{falta(`passo ${i + 1}.ajustes.prazo_ms`)}</div>
                        <div><label className="block text-k-sm text-koema-muted">Nota para você (não muda o que o passo faz)<input {...marca(`passo ${i + 1}.ajustes.nota`, `${campo} mt-1`)} value={p.ajustes?.nota || ''} onChange={(e) => mudaAjuste({ nota: e.target.value || undefined })} /></label>{falta(`passo ${i + 1}.ajustes.nota`)}</div>
                    </>}
                </div>
            </section> : <div className="k-card self-start"><Vazio titulo="Escolha um passo" sub="O painel mostra os parâmetros, a entrada, a saída e os ajustes do passo escolhido." /></div>}
        </div>
        <details className="k-detalhe"><summary>Catálogo de passos e conectores</summary><div className="automacoes-catalogo">{Object.entries(tipos.tipos).map(([t, dados]) => <article key={t}><h3>{NOME_TIPO[t] || t}</h3><p>{dados.frase}</p><p>Entrada: {dados.params.map((k) => NOME_PARAM[k] || k).join(', ')}</p><p>Saída: {dados.saida?.map((k) => NOME_SAIDA[k] || k).join(', ') || 'dado da fonte consultada'}</p><button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => acrescenta(t)}>Adicionar {NOME_TIPO[t] || t}</button></article>)}</div><div className="automacoes-catalogo">{Object.entries(tipos.fontes).map(([f, dados]) => <article key={f}><h3>{nomeFonte(f)}</h3><p>{fraseFonte(f, dados.descricao)}</p><p>{dados.ligada ? 'Conectado ao servidor' : 'Não conectado ao servidor'}</p><p>Parâmetros: {dados.args.map((a) => NOME_ARG[a] || a).join(', ') || 'nenhum'} · Saída: dados da fonte</p></article>)}</div><p className="k-meta">E-mail, SAP (leitura), WhatsApp, agenda, web e planilhas: conectores ainda não disponíveis neste servidor. Arquivos: leitura de texto em pastas liberadas. A conversa informa limites; não executa conectores ausentes.</p></details>
        {!nova && <p className="k-meta">Editar uma automação ligada cria a versão seguinte como rascunho; a que está ligada continua rodando até você ligar a nova. <button className="k-btn k-btn-sm k-btn-danger ml-1 align-middle" onClick={() => void arquiva()}>Arquivar esta automação</button></p>}
    </fieldset>;
}

// ── Histórico: uma linha por execução; abrir mostra os passos com entrada e saída (prévia; o conteúdo inteiro só existe em teste).
function Historico({ id }: { id: string }) {
    const { dado, erro, denovo } = useLeituraViva<{ execucoes: Exec[] }>(`f/historico?id=${id}&limite=60`, 6000), [aberta, setAberta] = useState<string | null>(null);
    // onda uso diário: cancelar a execução em curso (o passo que roda é interrompido; o que já rodou fica; não conta como falha)
    const cancela = async () => {
        if (!(await confirma({ titulo: 'Cancelar esta execução?', linhas: ['O passo que está rodando é interrompido e os seguintes não rodam. O que já rodou fica como está.', 'No histórico ela aparece como “cancelada por você”; não conta como falha.'], rotulo: 'Cancelar a execução', perigo: true }))) return;
        manda('f/cancelar', { id }).then(() => { avisa('Execução cancelada.'); window.setTimeout(denovo, 400); }, (x) => { avisa(`Não deu: ${erroLegivel(x)}.`, true); denovo(); });
    };
    if (!dado) return erro ? <div className="k-card"><Vazio erro titulo="Sem o histórico" sub="O serviço local não respondeu." acao={<button className="k-btn" onClick={denovo}>Tentar de novo</button>} /></div> : <Esqueleto linhas={3} oQue="o histórico" />;
    return <div className="k-coluna-central w-full max-w-[860px] space-y-3">
        <p className="flex items-center gap-2"><a className="k-icone" href={`#/automacoes/${id}`} aria-label="Voltar à automação" title="Voltar à automação"><ArrowLeft size={16} /></a><span className="text-koema-text font-medium">Histórico de {id}</span></p>
        {dado.execucoes.length === 0 ? <div className="k-card"><Vazio titulo="Nenhuma execução ainda" sub="Testes e execuções aparecem aqui, da mais nova para a mais antiga." /></div>
            : <section aria-label="Execuções" className="k-card">{dado.execucoes.map((e) => { const r = RESULTADO[e.resultado]; return <div key={e.exec + e.inicio} className="k-rowline">
                <button aria-expanded={aberta === e.exec} disabled={!e.passos?.length} onClick={() => setAberta(aberta === e.exec ? null : e.exec)} className="w-full text-left px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Ponto tom={r?.[1] || 'neutro'} /><span className="text-koema-text">{quando(e.inicio)}</span>
                    <span className="k-meta">{e.modo === 'teste' ? 'teste' : { horario: 'no horário', intervalo: 'por intervalo', manual: 'rodada à mão', evento: 'por evento' }[e.gatilho?.tipo] || e.gatilho?.tipo}{e.atrasada_de ? ` · atrasada de ${e.atrasada_de}` : ''}{e.fim ? ` · ${Math.max(1, Math.round((e.fim - e.inicio) / 1000))} s` : ''}</span>
                    <span className={`ml-auto text-k-sm ${r?.[1] === 'vermelho' ? 'text-koema-danger' : 'text-koema-muted'}`}>{r?.[0] || e.resultado}{e.quantas ? ` ×${e.quantas}` : ''}{e.motivo ? `: ${e.motivo}` : ''}</span>
                    {e.contaminada && <Chip tom="ambar">leu conteúdo externo</Chip>}
                </button>
                {!erro && e.resultado === 'rodando' && <div className="px-4 pb-2 space-y-2"><button className="k-btn k-btn-sm k-btn-danger" onClick={() => void cancela()}>Cancelar esta execução</button>
                    {Number.isInteger(e.versao) && <GrafoExecucao id={id} exec={e.exec} vivo rotulo={ROTULO_GRAFO(null)} />}</div>}
                {aberta === e.exec && <div className="px-4 pb-3 space-y-2">
                    {/* onda ação (item 5): a execução desenhada sobre a versão QUE RODOU */}
                    {Number.isInteger(e.versao) && <GrafoExecucao id={id} exec={e.exec} rotulo={ROTULO_GRAFO(null)} />}
                    {e.passos?.map((x, j) => <div key={x.id} className="pl-3 border-l-2 border-koema-line/15">
                        <p className="flex items-center gap-2 text-k-sm"><span className="text-koema-text">{j + 1}. {x.id}</span><Chip tom={ESTADO_PASSO[x.estado]?.[1] || 'neutro'}>{ESTADO_PASSO[x.estado]?.[0] || x.estado}</Chip></p>
                        {x.erro && <p className="text-k-sm text-koema-danger break-words">{x.erro}</p>}
                        {x.saida && <p className="k-meta break-words">saída: {x.saida.previa}</p>}
                    </div>)}
                    {e.sessoes_harness?.map((s) => <a key={s} className="block text-k-sm underline text-koema-text" href={`#/conversa/${s}`}>Abrir o que a Koema respondeu neste passo</a>)}
                </div>}
            </div>; })}</section>}
    </div>;
}

interface ExecucaoRotinaOD {
    id: string;
    status: string;
    startedAt: number;
    conversationId?: string;
    error?: string;
}
interface RotinaOD {
    id: string;
    name: string;
    prompt: string;
    enabled: boolean;
    schedule: { kind: string; time?: string; minute?: number; timezone?: string; weekday?: number };
    target: { mode: string; projectId?: string };
    nextRunAt: number | null;
    lastRun?: ExecucaoRotinaOD | null;
}
interface ProjetoRotina { id: string; nome: string }

const HORARIOS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

function RotinasOD195() {
    const [rotinas, setRotinas] = useState<RotinaOD[]>([]);
    const [projetos, setProjetos] = useState<ProjetoRotina[]>([]);
    const [historico, setHistorico] = useState<Record<string, ExecucaoRotinaOD[]>>({});
    const [nome, setNome] = useState('');
    const [prompt, setPrompt] = useState('');
    const [kind, setKind] = useState('daily');
    const [time, setTime] = useState('09:00');
    const [minute, setMinute] = useState(0);
    const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    const [weekday, setWeekday] = useState(1);
    const [mode, setMode] = useState('create_each_run');
    const [projectId, setProjectId] = useState('');
    const [editId, setEditId] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState('');

    const carregar = async () => {
        try {
            const response = await comToken('/api/routines');
            if (!response.ok) throw new Error(`Rotinas: ${response.status}`);
            const data = await response.json();
            setRotinas(data.routines || []);
            setError('');
        } catch (cause) {
            setError(erroLegivel(cause));
        }
    };

    const carregarProjetos = async () => {
        try {
            const response = await comToken('/api/k/estudio/projetos');
            if (!response.ok) return;
            const data = await response.json();
            setProjetos(data.projetos || []);
        } catch {
            setProjetos([]);
        }
    };

    useEffect(() => {
        void carregar();
        void carregarProjetos();
        const timer = window.setInterval(() => void carregar(), 2000);
        return () => window.clearInterval(timer);
    }, []);

    useEffect(() => {
        const ids = Object.keys(historico);
        if (!ids.length) return;
        const timer = window.setInterval(() => ids.forEach(id => void lerHistorico(id)), 2000);
        return () => window.clearInterval(timer);
    }, [Object.keys(historico).join(',')]);

    const lerHistorico = async (id: string) => {
        try {
            const response = await comToken(`/api/routines/${encodeURIComponent(id)}/runs?limit=20`);
            if (!response.ok) throw new Error(`Histórico: ${response.status}`);
            const data = await response.json();
            setHistorico(value => ({ ...value, [id]: data.runs || [] }));
        } catch (cause) {
            setError(erroLegivel(cause));
        }
    };

    const limpar = () => {
        setNome(''); setPrompt(''); setKind('daily'); setTime('09:00'); setMinute(0);
        setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
        setWeekday(1); setMode('create_each_run'); setProjectId(''); setEditId(null);
    };

    const salvar = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const dados = new FormData(event.currentTarget);
        const nomeRotina = String(dados.get('name') || '').trim();
        const promptRotina = String(dados.get('prompt') || '');
        setBusy('salvar'); setError('');
        const schedule = kind === 'hourly' ? { kind, minute }
            : { kind, time, timezone, ...(kind === 'weekly' ? { weekday } : {}) };
        const target = mode === 'reuse' ? { mode, projectId } : { mode };
        try {
            const response = await comToken(editId ? `/api/routines/${encodeURIComponent(editId)}` : '/api/routines', {
                method: editId ? 'PATCH' : 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name: nomeRotina, prompt: promptRotina, schedule, target, enabled: true }),
            });
            if (!response.ok) throw new Error((await response.json()).error || `Salvar: ${response.status}`);
            limpar();
            await carregar();
        } catch (cause) {
            setError(erroLegivel(cause));
        } finally {
            setBusy('');
        }
    };

    const editar = (routine: RotinaOD) => {
        setEditId(routine.id); setNome(routine.name); setPrompt(routine.prompt);
        setKind(routine.schedule.kind); setTime(routine.schedule.time || '09:00');
        setMinute(routine.schedule.minute || 0); setTimezone(routine.schedule.timezone || 'UTC');
        setWeekday(routine.schedule.weekday ?? 1); setMode(routine.target.mode);
        setProjectId(routine.target.projectId || '');
    };

    const alterar = async (routine: RotinaOD, action: 'run' | 'toggle' | 'delete') => {
        if (action === 'delete' && !window.confirm(`Excluir a rotina ${routine.name}?`)) return;
        setBusy(routine.id); setError('');
        try {
            const response = await comToken(`/api/routines/${encodeURIComponent(routine.id)}${action === 'run' ? '/run' : ''}`, {
                method: action === 'run' ? 'POST' : action === 'toggle' ? 'PATCH' : 'DELETE',
                ...(action === 'toggle' ? { headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ enabled: !routine.enabled }) } : {}),
            });
            if (!response.ok && response.status !== 202) {
                const data = await response.json().catch(() => ({}));
                throw new Error(data.error || `Ação: ${response.status}`);
            }
            await carregar();
            if (action === 'run') await lerHistorico(routine.id);
        } catch (cause) {
            setError(erroLegivel(cause));
        } finally {
            setBusy('');
        }
    };

    return <section className="mx-auto w-full max-w-[1120px] k-card p-4 space-y-4" aria-label="Rotinas OpenDesign">
        <header><h2 className="text-koema-text text-lg font-semibold">Rotinas</h2>
            <p className="k-meta">Agenda diária, semanal ou horária; edite, pause, execute e consulte o histórico.</p></header>
        {error && <p role="alert" className="text-k-sm text-koema-danger">{error}</p>}
        <form className="grid gap-3 md:grid-cols-2" onSubmit={salvar}>
            <label className="text-k-sm">Nome<input className={campo} name="name" required value={nome} onChange={e => setNome(e.target.value)} /></label>
            <label className="text-k-sm">Fuso IANA
                <input className={campo} required value={timezone} onChange={e => setTimezone(e.target.value)}
                    disabled={kind === 'hourly'} />
            </label>
            <label className="text-k-sm md:col-span-2">Instrução
                <textarea className={campo} name="prompt" required rows={3} value={prompt}
                    onChange={e => setPrompt(e.target.value)} />
            </label>
            <label className="text-k-sm">Agenda<select className={sel} value={kind} onChange={e => setKind(e.target.value)}>
                <option value="hourly">A cada hora</option><option value="daily">Diária</option>
                <option value="weekdays">Dias úteis</option><option value="weekly">Semanal</option>
            </select></label>
            {kind === 'hourly' ? <label className="text-k-sm">Minuto da hora
                <input className={campo} type="number" min="0" max="59" value={minute}
                    onChange={e => setMinute(Number(e.target.value))} />
            </label> : <label className="text-k-sm">Horário
                <input className={campo} type="time" required value={time} onChange={e => setTime(e.target.value)} />
            </label>}
            {kind === 'weekly' && <label className="text-k-sm">Dia<select className={sel} value={weekday} onChange={e => setWeekday(Number(e.target.value))}>
                {HORARIOS_SEMANA.map((day, index) => <option key={day} value={index}>{day}</option>)}
            </select></label>}
            <label className="text-k-sm">Projeto<select className={sel} value={mode} onChange={e => setMode(e.target.value)}>
                <option value="create_each_run">Criar projeto a cada execução</option><option value="reuse">Reutilizar projeto</option>
            </select></label>
            {mode === 'reuse' && <label className="text-k-sm">Projeto existente
                <select className={sel} required value={projectId}
                    onChange={e => setProjectId(e.target.value)}>
                <option value="">Escolha um projeto</option>{projetos.map(projeto => <option key={projeto.id} value={projeto.id}>{projeto.nome}</option>)}
            </select></label>}
            <div className="flex gap-2 md:col-span-2">
                <button className="k-btn k-btn-primary" disabled={busy === 'salvar'}>
                    {editId ? 'Salvar edição' : 'Criar rotina'}
                </button>
                {editId && <button className="k-btn" type="button" onClick={limpar}>Cancelar edição</button>}</div>
        </form>
        <ul className="space-y-3">{rotinas.map(routine => <li key={routine.id} className="rounded-k-md border border-koema-line/15 p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2"><strong className="text-koema-text">{routine.name}</strong>
                <span className="k-meta">
                    {routine.schedule.kind === 'hourly'
                        ? `a cada hora no minuto ${routine.schedule.minute}`
                        : `${routine.schedule.kind} · ${routine.schedule.time} ${routine.schedule.timezone}`}
                </span>
                <span className="k-meta">{routine.enabled ? 'ativa' : 'pausada'}{routine.lastRun ? ` · ${routine.lastRun.status}` : ''}</span>
            </div>
            <p className="k-meta">Próxima execução: {routine.enabled && routine.nextRunAt
                ? new Date(routine.nextRunAt).toLocaleString() : 'não agendada'}</p>
            {routine.lastRun?.error && <p className="text-k-sm text-koema-danger">{routine.lastRun.error}</p>}
            <div className="flex flex-wrap gap-2">
                <button className="k-btn k-btn-sm" disabled={busy === routine.id}
                    onClick={() => void alterar(routine, 'run')}>Rodar agora</button>
                <button className="k-btn k-btn-sm" disabled={busy === routine.id}
                    onClick={() => editar(routine)}>Editar</button>
                <button className="k-btn k-btn-sm" disabled={busy === routine.id}
                    onClick={() => void alterar(routine, 'toggle')}>
                    {routine.enabled ? 'Pausar' : 'Retomar'}
                </button>
                <button className="k-btn k-btn-sm" onClick={() => void lerHistorico(routine.id)}>
                    Histórico
                </button>
                <button className="k-btn k-btn-sm" disabled={busy === routine.id}
                    onClick={() => void alterar(routine, 'delete')}>Excluir</button>
            </div>
            {historico[routine.id]?.map(run => <p key={run.id} className="k-meta">
                {new Date(run.startedAt).toLocaleString()} · {run.status}
                {run.conversationId ? <a className="ml-2 underline"
                    href={`#/conversa/${encodeURIComponent(run.conversationId)}`}>Abrir conversa</a> : null}
            </p>)}
        </li>)}</ul>
    </section>;
}

export default function Automacoes({ rota }: { rota: string }) {
    const [, , id, sub] = rota.split('/');
    if (id) {
        return sub === 'historico'
            ? <Historico id={decodeURIComponent(id)} />
            : <Editor key={id} id={decodeURIComponent(id)} />;
    }
    return <div className="space-y-5">
        <RotinasOD195 />
        <Editor key="nova" id="nova" />
        <details className="mx-auto w-full max-w-[1120px] k-detalhe">
            <summary>Suas automações · avisos e agendamentos</summary>
            <div className="pt-4"><ListaFluxos /></div>
        </details>
        {/* onda 18f (C7): webhook local e fila de contas dos agentes */}
        <details className="mx-auto w-full max-w-[1120px] k-detalhe" data-dobra-webhook>
            <summary>Webhook e fila de contas</summary>
            <div className="pt-4"><WebhookEFila /></div>
        </details>
        {/* D692 · fila durável de canal: estado visível (só leitura) */}
        <details className="mx-auto w-full max-w-[1120px] k-detalhe" data-dobra-fila-canal>
            <summary>Fila de mensagens do canal</summary>
            <div className="pt-4"><FilaCanalEstado /></div>
        </details>
    </div>;
}
