import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { SeloAmbiente, BUILD, useAmbiente } from './v2/Ambiente';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import Sidebar, { TabBar } from './components/layout/Sidebar';
import CommandPalette from './components/layout/CommandPalette';
import { PanelLeft, SquarePen, ArrowLeft, ArrowRight } from 'lucide-react';
import { estadoJanela, BotoesJanela, SO_CONFIG, configFora, abreConfigSeparada } from './v2/janela';
import { useLoja, novaConversa, abreConversa, semAnexos, loja } from './v2/conversas';
import { prefs, usePrefs, mudaPrefs, temaEscuro } from './v2/prefs';
import { AGORA, itemDoSlug, CONFIG_DESTINOS } from './nav';
import { destinoAntigo } from './v2/criar/modelo';
import { VivoCtx, useVivoFonte, useRota, milTokens, espera, saida, nomeModelo, estadoModeloLocal } from './v2/api';
import { IndicadorSentidos } from './v2/Sentidos';
import { Avisos, Dialogo, Ponto, Esqueleto, Falado, Vazio, useEsc } from './v2/kit';
import { AvisoNavegador } from './v2/AvisoNavegador'; // onda 19c: pedido do navegador do agente à vista em qualquer tela
import { useKoemaSocket } from './hooks/useKoemaSocket';
import { usePrimeira } from './v2/primeira/api';
import { useQuemResponde } from './v2/Modelo';
import Consentimento from './v2/primeira/Consentimento';
import BarraEstado from './v2/BarraEstado';
import { NOME, TECNICO, useWaCaixa, estadoWaCaixa, estadoCentral, estadoNucleo } from './v2/nomes';
import { emConstrucao, escondidaNoTime, usePortatil } from './v2/sala/construcao';

// Telas em lazy(): o boot baixa só a casca; cada tela vira um chunk buscado no clique.

const Hoje = lazy(() => import('./v2/Hoje'));
const Conversa = lazy(() => import('./v2/Conversa'));
const Agentes = lazy(() => import('./v2/Agentes'));
const Memoria = lazy(() => import('./v2/Memoria'));
const Atividade = lazy(() => import('./v2/Atividade'));
const Config = lazy(() => import('./v2/Config'));
const Arquivos = lazy(() => import('./v2/Arquivos'));
const Inbox = lazy(() => import('./v2/Inbox'));
const Frente = lazy(() => import('./v2/Frente'));
const Terminal = lazy(() => import('./v2/Terminal'));
const Automacoes = lazy(() => import('./v2/Automacoes'));
const Predador = lazy(() => import('./v2/Predador'));
const Reunioes = lazy(() => import('./v2/Reunioes'));
const Repositorio = lazy(() => import('./v2/Repositorio')); // Onda 18: integração git segura
const Criar = lazy(() => import('./v2/criar/Criar'));
const OpenDesign = lazy(() => import('./v2/OpenDesign'));
const Primeira = lazy(() => import('./v2/primeira/Primeira')); // onda 19e: a primeira conversa (app sem configuração)
const Saude = lazy(() => import('./v2/primeira/Saude')); // onda 19e

const cruDoHash = () => window.location.hash.replace(/^#\/?/, '').split('?')[0].split('/')[0];
// #/frente/<id> é a visão de uma frente do quadro: não é item da navegação, é aberta pela lateral e pela Hoje
const slugDoHash = () => (SO_CONFIG || CONFIG_DESTINOS[cruDoHash()] ? 'config' : cruDoHash() === 'frente' ? 'frente' : itemDoSlug(cruDoHash())?.slug ?? itemDoSlug(prefs().inicio)?.slug ?? 'conversa'); // sem endereço, abre na tela escolhida em Configurações (padrão: conversa)
const TELA_CHEIA = new Set(['conversa', 'memoria', 'arquivos', 'terminal', 'criar', 'opendesign']); // telas que ocupam a altura toda e rolam por dentro

/** Nome da tela na faixa do topo; na conversa, o começo da primeira mensagem. */
function Titulo({ ativo, label }: { ativo: string; label: string }) {
  const { chat } = useLoja();
  const prim = ativo === 'conversa' ? chat.find((m) => m.role === 'user') : null;
  return <h1 className="min-w-0 truncate text-koema-text px-1">{ativo !== 'conversa' ? label : prim?.role === 'user' ? semAnexos(prim.content) : 'Nova conversa'}</h1>;
}

const PEDACO_VELHO = /dynamically imported module|Importing a module script failed|Loading chunk|error loading dynamically imported/i;

class ViewErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  // D1011: depois de atualizar o app, a aba aberta pede pedaços de JS da versão anterior; recarrega sozinha uma vez (janela de 30 s evita laço).
  componentDidCatch(erro: unknown) {
    if (!PEDACO_VELHO.test(String((erro as Error)?.message ?? erro))) return;
    try {
      if (Date.now() - Number(sessionStorage.getItem('koema-recarga-pedaco') || 0) < 30000) return;
      sessionStorage.setItem('koema-recarga-pedaco', String(Date.now()));
    } catch { return; }
    window.location.reload();
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div role="alert" className="p-8">
      <h2 className="text-xl text-koema-text mb-3">Não foi possível abrir esta seção</h2>
      <p className="text-koema-muted mb-4">O app pode ter sido atualizado ou houve uma falha no carregamento. Recarregue para tentar novamente.</p>
      <button className="k-btn" onClick={() => window.location.reload()}>Tentar de novo</button>
    </div>;
  }
}

function App() {
  const koemaState = useKoemaSocket();
  const vivo = useVivoFonte();
  const primeira = usePrimeira(); // onda 19e
  // Rota vive no hash (#/conversa): F5 e link direto preservam a tela; endereço antigo cai na tela que absorveu a função.
  const [ativo, setAtivo] = useState(slugDoHash);
  const [rota, setRota] = useState(() => window.location.hash); // endereço inteiro: a lateral marca o item aberto (frente, seção)
  const lateral = !usePrefs().lateralRecolhida;
  const [gaveta, setGaveta] = useState(false); // janela estreita: a lateral abre por cima, como gaveta
  const [paletaAberta, setPaletaAberta] = useState(false);
  const [larga, setLarga] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  const gavetaRef = useRef<HTMLDivElement>(null), abrirMenuRef = useRef<HTMLButtonElement>(null), estavaAberta = useRef(false);
  const mainRef = useRef<HTMLElement>(null), lateralToggleRef = useRef<HTMLButtonElement>(null);
  useEsc(gaveta && !paletaAberta, useCallback(() => setGaveta(false), []));
  useEffect(() => {
    const q = window.matchMedia('(min-width: 768px)');
    const mudou = () => { setLarga(q.matches); if (q.matches) setGaveta(false); };
    q.addEventListener('change', mudou);
    mudou();
    return () => q.removeEventListener('change', mudou);
  }, []);
  useEffect(() => {
    // Se uma gaveta for desmontada enquanto a paleta está aberta, guardar a
    // origem pendente até a paleta fechar. Ela continua sendo o modal ativo.
    if (paletaAberta) return;
    if (gaveta && !estavaAberta.current) gavetaRef.current?.querySelector<HTMLElement>('[data-fechar-gaveta]')?.focus();
    else if (!gaveta && estavaAberta.current) {
      if (larga) (lateralToggleRef.current ?? mainRef.current)?.focus();
      else abrirMenuRef.current?.focus();
    }
    estavaAberta.current = gaveta;
  }, [gaveta, larga, paletaAberta]);
  const navegaGaveta = (ev: ReactKeyboardEvent<HTMLDivElement>) => {
    if (ev.key !== 'Tab') return;
    const itens = Array.from(ev.currentTarget.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], summary, input:not([disabled]), [tabindex="0"]',
    )).filter((el) => el.tabIndex >= 0 && !el.closest('[inert], [aria-hidden="true"]') && el.getClientRects().length > 0);
    const primeiro = itens[0], ultimo = itens.at(-1);
    if (!primeiro || !ultimo) return;
    if (ev.shiftKey && document.activeElement === primeiro) { ev.preventDefault(); ultimo.focus(); }
    else if (!ev.shiftKey && document.activeElement === ultimo) { ev.preventDefault(); primeiro.focus(); }
  };
  // API de navegação do Chromium: diz se há para onde voltar ou avançar (sem ela, os botões ficam sempre ativos)
  const nav = (window as unknown as { navigation?: { canGoBack: boolean; canGoForward: boolean } }).navigation;
  // B1 (D619): versão do time esconde área em construção dos atalhos Alt 1-9 e mostra uma tela honesta na rota direta.
  const portatil = usePortatil();
  const alternaLateral = useCallback(() => mudaPrefs({ lateralRecolhida: !prefs().lateralRecolhida }), []);
  const alternaTema = useCallback(() => mudaPrefs({ tema: temaEscuro() ? 'claro' : 'escuro' }), []);

  useEffect(() => {
    // endereço antigo cai na tela que absorveu a função; #/atualizacoes cai em Configurações, seção Sobre
    const sync = () => {
      // tela com mudança não salva (guarda de saída): o endereço volta e quem registrou pergunta antes de sair
      // shortcut: o endereço recusado fica repetido no histórico de voltar; trocar por history.back() se isso incomodar.
      if (saida.pede && window.location.hash !== saida.de) { const destino = window.location.hash; window.history.replaceState(null, '', saida.de); return saida.pede(destino); }
      const novoCriar = destinoAntigo(window.location.hash);
      if (novoCriar !== window.location.hash) window.history.replaceState(null, '', novoCriar);
      const destinoConfig = CONFIG_DESTINOS[cruDoHash()];
      if (destinoConfig) window.history.replaceState(null, '', `#/config/${destinoConfig}`);
      const s = slugDoHash(), cru = cruDoHash(); setAtivo(s); setRota(window.location.hash);
      // #/conversa/<id>: abre a conversa do endereço (voltar, avançar e recarregar passam por aqui)
      const cid = s === 'conversa' ? decodeURIComponent(window.location.hash.split('/')[2] || '') : '';
      if (cid && cid !== loja.id) { const rota = window.location.hash; void abreConversa(cid).then((ok) => { if (ok === false && window.location.hash === rota) window.history.replaceState(null, '', '#/conversa'); }); }
      else if (s === 'conversa' && !cid && loja.id) window.history.replaceState(null, '', `#/conversa/${encodeURIComponent(loja.id)}`); /* voltar à tela Conversa devolve o endereço da conversa aberta */ if (cru !== s) { window.history.replaceState(null, '', `#/${s}${/^(atualizacoes|updates)$/.test(cru) ? '/sobre' : ''}`); window.dispatchEvent(new HashChangeEvent('hashchange')); } };
    sync();
    window.addEventListener('koema-tema', alternaTema);
    window.addEventListener('hashchange', sync);
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('koema-tema', alternaTema); };
  }, [alternaTema]);
  // Configurações é área própria: guarda de onde a pessoa veio, para o "Voltar ao app" (e o Esc) devolverem para lá.
  const ultima = useRef('');
  useEffect(() => { if (ativo !== 'config') ultima.current = window.location.hash; }, [ativo]);
  const voltar = useCallback(() => { window.location.replace(ultima.current && !ultima.current.startsWith('#/config') ? ultima.current : `#/${prefs().inicio}`); }, []);
  const goTo = useCallback((slug: string) => { const destino = CONFIG_DESTINOS[slug] ? `config/${CONFIG_DESTINOS[slug]}` : slug; window.location.hash = `#/${destino}`; if (!saida.pede) setAtivo(destino.split('/')[0]); setGaveta(false); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (SO_CONFIG) return; // a janela das configurações não tem telas para onde ir
      const agoraVisivel = AGORA.filter((i) => !escondidaNoTime(i.slug, portatil)); // retomada 18/11: mesma régua do menu do time
      if (e.altKey && /^[1-9]$/.test(e.key) && agoraVisivel[Number(e.key) - 1]) { e.preventDefault(); goTo(agoraVisivel[Number(e.key) - 1].slug); }
      else if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') { e.preventDefault(); alternaLateral(); }
      else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); if (novaConversa()) goTo('conversa'); }
      else if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key === ',') { e.preventDefault(); goTo('config'); }
      else if (e.altKey && !e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); if (e.key === 'ArrowLeft') window.history.back(); else window.history.forward(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goTo, alternaLateral, portatil]);

  // O <main> é o elemento rolável: volta ao topo a cada troca de tela.
  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [ativo]);

  const item = itemDoSlug(ativo) ?? { label: 'Frente' };
  const renderContent = () => {
    // B1 (D619): rota direta de uma área em construção, na versão do time: tela honesta, nunca a tela de mentira.
    if (portatil === true && emConstrucao(ativo)) return <div className="k-card"><Vazio titulo="Isto ainda está em construção nesta versão" sub={`${item.label} ainda não passou no percurso do dono nesta versão do time.`} /></div>;
    switch (ativo) {
      case 'hoje': return <Hoje />;
      case 'conversa': return <Consentimento estado={primeira.estado}><Conversa /></Consentimento>;
      case 'agentes': return <Agentes />;
      case 'memoria': return <Memoria />;
      case 'atividade': return <Atividade />;
      case 'reunioes': return <Reunioes />;
      case 'criar': return <Criar rota={rota} />;
      case 'opendesign': return <OpenDesign rota={rota} />;
      case 'canais': return <Inbox />; // pareamento e ligações moram em Configurações > WhatsApp (um endereço só)
      case 'arquivos': return <Arquivos />;
      case 'terminal': return <Terminal />;
      case 'automacoes': return <Automacoes rota={rota} />;
      case 'predador': return <Predador id={rota.split('/')[2] || ''} />;
      case 'repositorio': return <Repositorio />; // Onda 18
      case 'saude': return <Saude />; // onda 19e
      case 'frente': return <Frente id={decodeURIComponent(rota.split('/')[2] || '')} />;
      default: return <div className="k-card"><Vazio titulo={item.label} sub="Tela declarada na navegação e ainda sem conteúdo." /></div>;
    }
  };

  const m = vivo.motor, a = m?.ativos?.[0], caiu = vivo.semConexao, esp = espera(vivo);
  // onda30e (item 2 da auditoria onda29d): sem modelo local, diz quem responde (assinatura ou fonte) em vez de só "motor sem modelo".
  const quem = useQuemResponde(), rotuloMotor = a ? nomeModelo(a.id) : m ? (quem.assinatura ? `assinatura ${quem.assinatura}` : quem.fonte ? `fonte "${quem.fonte}"` : 'motor sem modelo') : 'motor: sem dados';
  const gw = useRota<{ gateway?: string; brain?: string }>('/api/status', 10000);
  const desde = caiu ? new Date(caiu).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  const cheia = TELA_CHEIA.has(ativo);
  // M1 (rodada 10): a barra mostra o WhatsApp que a Caixa de entrada usa, com o mesmo nome e o mesmo estado de Configurações › WhatsApp.
  // O WhatsApp do serviço central é outra conexão e só aparece, com o nome dele, naquela seção.
  const [, wa] = estadoWaCaixa(useWaCaixa()), [tomCentral, rotCentral] = estadoCentral(gw);
  // onda 18c (P2-8): build e estado do serviço central não berram em toda tela; build só no ensaio, o estado do central abre num clique
  const amb = useAmbiente(), ensaio = amb.modo === 'ensaio', simulado = amb.motor === 'motor simulado', [verCentral, setVerCentral] = useState(false);
  // Onda 19e: app sem configuração abre na primeira conversa (a Koema se apresenta, pede um motor e se configura). Ao concluir, cai na conversa.
  if (primeira.precisa && primeira.estado && !SO_CONFIG) return <Suspense fallback={<div className="p-6"><Esqueleto /></div>}><Primeira estado={primeira.estado} aoConcluir={(sessao) => { window.location.hash = `#/conversa/${encodeURIComponent(sessao)}`; void primeira.recarrega(); }} /></Suspense>;
  if (ativo === 'config' && !SO_CONFIG && configFora()) { abreConfigSeparada(window.location.hash.split('/')[2] || 'aparencia'); window.setTimeout(voltar, 0); }
  // Área de Configurações: sem a lateral da conversa, sem abas e sem barra de estado. Duas colunas: seções | conteúdo.
  if (ativo === 'config') return (
    <VivoCtx.Provider value={vivo}>
      <div className="relative k-app-shell flex overflow-clip bg-koema-bg">{/* onda 18f (P3-13): clip, não hidden: scrollIntoView não rola a casca */}
        <Dialogo /><Avisos /><AvisoNavegador />
        <ViewErrorBoundary><Suspense fallback={<div className="p-6 flex-1"><Esqueleto /></div>}><Config state={koemaState} voltar={voltar} semConexao={caiu ? desde : null} /></Suspense></ViewErrorBoundary>
      </div>
    </VivoCtx.Provider>
  );
  return (
    <VivoCtx.Provider value={vivo}>
      <div className="relative k-app-shell flex overflow-clip bg-koema-bg">{/* onda 18f (P3-13): clip, não hidden: scrollIntoView não rola a casca */}
        <button disabled={gaveta} aria-hidden={gaveta || undefined} onClick={() => mainRef.current?.focus()} className="sr-only focus:not-sr-only focus:fixed focus:z-[130] focus:top-2 focus:left-2 k-btn">Pular para o conteúdo</button>
        {lateral && <Sidebar ativo={ativo} rota={rota} onTabChange={goTo} recolhe={alternaLateral} controleRef={lateralToggleRef} />}
        {gaveta && <div ref={gavetaRef} className="md:hidden" data-gaveta role="dialog" aria-modal="true" aria-label="Menu de navegação" inert={paletaAberta || undefined} aria-hidden={paletaAberta || undefined} onKeyDown={navegaGaveta}>
          <button tabIndex={-1} aria-hidden="true" className="fixed inset-0 z-[80] bg-black/40" onClick={() => setGaveta(false)} />
          <Sidebar gaveta ativo={ativo} rota={rota} onTabChange={goTo} recolhe={() => setGaveta(false)} />
        </div>}
        <CommandPalette onPick={goTo} onOpenChange={setPaletaAberta} />
        <Dialogo /><Avisos /><AvisoNavegador />
        {/* Hoje, Agentes e Motor se atualizam sozinhas a cada 6 s: o leitor de tela ouve só quando estes números mudam. */}
        <Falado>{!vivo.carregou ? '' : caiu ? 'Sem conexão com a ponte da interface. O que está na tela é o último dado recebido.'
          : `${esp.total} esperando você${esp.faltam.length ? ` (sem dados de ${esp.faltam.join(', ')}: a conta pode estar incompleta)` : ''}: ${esp.faltam.includes('decisões') ? 'decisões indisponíveis' : `${esp.decisoes} ${esp.decisoes === 1 ? 'decisão pendente' : 'decisões pendentes'}`}, ${esp.sessoes} ${esp.sessoes === 1 ? 'sessão de agente esperando' : 'sessões de agente esperando'} uma tecla, ${esp.pendencias} ${esp.pendencias === 1 ? 'pendência' : 'pendências'} do quadro, ${esp.conversa} nas conversas com a Koema. ${a ? `Modelo ${nomeModelo(a.id)} ${estadoModeloLocal(a)}.` : m ? (quem.assinatura ? `Sem modelo local carregado: responde pela assinatura ${quem.assinatura}.` : quem.fonte ? `Sem modelo local carregado: responde pela fonte ${quem.fonte}.` : 'Motor local sem modelo carregado.') : ''}`}</Falado>
        <div className="flex-1 min-w-0 flex flex-col" inert={gaveta || undefined} aria-hidden={gaveta || undefined}>
          {/* Faixa do topo: desktop mantém barra completa; mobile vira ☰ | título centrado | nova conversa numa linha simétrica. */}
          <header className={`k-drag shrink-0 h-[var(--k-topo)] flex items-center border-b border-koema-line/[0.09]`}>
            {/* Desktop: barra original com todos os botões, selos e ações */}
            <div className="hidden md:flex w-full items-center gap-0.5 pl-2.5 pr-2">
              {!lateral && <button onClick={alternaLateral} className="k-icone" aria-label="Mostrar a lateral" title="Mostrar a lateral (Ctrl B)"><PanelLeft size={16} /></button>}
              <button onClick={() => { if (novaConversa()) goTo('conversa'); }} className={`k-icone ${lateral ? '' : '!hidden'}`} aria-label="Nova conversa" title="Nova conversa (Ctrl Shift O)"><SquarePen size={16} /></button>
              <button onClick={() => window.history.back()} disabled={nav ? !nav.canGoBack : false} className="k-icone disabled:opacity-35 disabled:pointer-events-none" aria-label="Voltar" title="Voltar (Alt ←)"><ArrowLeft size={16} /></button>
              <button onClick={() => window.history.forward()} disabled={nav ? !nav.canGoForward : false} className="k-icone disabled:opacity-35 disabled:pointer-events-none !hidden sm:!inline-flex" aria-label="Avançar" title="Avançar (Alt →)"><ArrowRight size={16} /></button>
              <Titulo ativo={ativo} label={item.label} />
              <span className="flex-1" />
              <SeloAmbiente />
              <IndicadorSentidos />
              {/* onda 27: lupa e engrenagem tiradas do cabeçalho a pedido do dono — já tem "Buscar" e "Configurações" na lateral
                  (aberta ou na gaveta do celular), e Ctrl K / Ctrl , continuam funcionando de qualquer tela, lateral aberta ou não. */}
              {estadoJanela && <BotoesJanela />}
            </div>
            {/* Mobile: ☰ esquerda, título centrado, nova conversa direita — simétrico, limpo, uma linha */}
            <div className="md:hidden flex w-full items-center px-4">
              <button ref={abrirMenuRef} onClick={() => setGaveta(true)} className="k-icone shrink-0" aria-label="Abrir menu" title="Abrir menu"><PanelLeft size={20} /></button>
              <h1 className="flex-1 text-center min-w-0 truncate text-koema-text font-semibold text-[var(--k-fs-lg)] px-3">{item.label}</h1>
              <button onClick={() => { if (novaConversa()) goTo('conversa'); }} className="k-icone shrink-0" aria-label="Nova conversa" title="Nova conversa"><SquarePen size={20} /></button>
            </div>
          </header>

          <main id="conteudo" ref={mainRef} tabIndex={-1} className={`relative outline-none flex-1 min-h-0 overflow-x-hidden flex flex-col ${cheia ? 'overflow-y-auto lg:overflow-hidden' : 'overflow-y-auto'}`}>
            <ViewErrorBoundary key={ativo}><Suspense fallback={<div className="p-4 md:p-6"><Esqueleto /></div>}>
              {caiu && <p role="alert" className="shrink-0 mx-4 md:mx-6 mt-3 px-4 py-2.5 rounded-k-md border border-koema-danger/40 bg-koema-danger/10 text-k-sm text-koema-text">
                <b className="font-semibold">Sem conexão com a ponte desde {desde}.</b> Tudo nesta tela é o último dado recebido antes disso, não o estado de agora.</p>}
              <div className={`${ativo === 'opendesign' ? 'w-full' : ativo === 'conversa' || ativo === 'criar' ? '' : ativo === 'memoria' || ativo === 'arquivos' || ativo === 'terminal' ? 'px-4 md:px-6 py-4' : 'mx-auto w-full max-w-[1120px] px-4 md:px-6 py-4 md:py-5'} ${cheia ? 'flex-1 min-h-0' : 'shrink-0'} ${caiu ? 'opacity-60' : ''} md:!mx-auto`}>{renderContent()}</div>
            </Suspense></ViewErrorBoundary>
          </main>

          {(ativo !== 'conversa' || caiu) && <BarraEstado itens={[
            ...(caiu ? [{ id: 'conexao', texto: `sem conexão desde ${desde}`, conteudo: <span role="status" data-sem-conexao className="text-koema-danger font-semibold">sem conexão desde {desde}</span> }] : []),
            { id: 'motor', texto: rotuloMotor, conteudo: <span className="inline-flex items-center gap-2"><Ponto tom={caiu ? 'neutro' : a ? (a.ocupado ? 'azul' : 'verde') : m && (quem.assinatura || quem.fonte) ? 'verde' : 'ambar'} /><b className="font-semibold text-koema-text">{rotuloMotor}</b></span> },
            ...(!(lateral && larga) ? [{ id: 'pendencias', texto: `${vivo.hoje || vivo.agentes ? esp.total : '—'} esperando você${esp.faltam.length ? ` (parcial: sem dados de ${esp.faltam.join(', ')})` : ''}`, conteudo: <>{vivo.hoje || vivo.agentes ? esp.total : '—'} esperando você{esp.faltam.length ? ` (parcial: sem dados de ${esp.faltam.join(', ')})` : ''}</> }] : []),
            { id: 'central', emDetalhe: true, texto: `${NOME.central} ${rotCentral}${gw.dado ? `, ${NOME.nucleo} ${estadoNucleo(gw.dado.brain)}` : ''}`, conteudo: <button data-selo type="button" aria-expanded={verCentral} onClick={() => setVerCentral(!verCentral)} aria-label={`${NOME.central} ${rotCentral}${verCentral && gw.dado ? ` · ${NOME.nucleo} ${estadoNucleo(gw.dado.brain)}` : ''}`} title={`${TECNICO.central}; ${TECNICO.nucleo}. Estado conferido a cada 10 segundos`} className="inline-flex items-center gap-1.5 hover:text-koema-text"><Ponto tom={tomCentral === 'vermelho' && !ensaio ? 'neutro' : tomCentral} /><span>serviço central{verCentral ? ` ${rotCentral}${gw.dado ? ` · ${NOME.nucleo} ${estadoNucleo(gw.dado.brain)}` : ''}` : ''}</span></button> },
            { id: 'whatsapp', emDetalhe: true, texto: `${NOME.waCaixa} ${wa}`, conteudo: <span data-wa-caixa title={TECNICO.waCaixa}>{NOME.waCaixa} <b className="font-semibold text-koema-text">{wa}</b></span> },
            ...(!simulado ? [{ id: 'gpu', emDetalhe: true, texto: `Placa de vídeo ${m?.maquina?.gpu_pct != null ? `${m.maquina.gpu_pct}%` : '—'}`, conteudo: <>Placa de vídeo {m?.maquina?.gpu_pct != null ? `${m.maquina.gpu_pct}%` : '—'}</> }] : []),
            ...(a?.contexto ? [{ id: 'contexto', emDetalhe: true, texto: `contexto ${milTokens(a.contexto)} mil`, conteudo: <>contexto {milTokens(a.contexto)} mil</> }] : []),
            ...(ensaio ? [{ id: 'build', emDetalhe: true, texto: `Build da tela: ${BUILD || 'sem data'}`, conteudo: <span data-build>Build da tela: {BUILD || 'sem data'}</span> }] : []),
          ]} />}
          <TabBar />
        </div>
      </div>
    </VivoCtx.Provider>
  );
}

export default App;
