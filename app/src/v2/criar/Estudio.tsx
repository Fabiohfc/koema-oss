// Onda 1b · Criar › Estúdio: a tela do runtime nativo do Estúdio (servidor/estudio/estudio.mjs), aberta pelo Criar como os
// outros módulos. Tudo pelas rotas existentes: criar projeto (nome + tipo + sistema opcional), conversar (POST estudio/enviar),
// ler a sessão do harness (GET h/sessao — a MESMA leitura da Conversa) e reusar o cartão de aprovação do harness
// (CartaoAprovacao de ../Conversa, com a confirmação forte que ele já tem). Quando o GET estudio/projeto traz `perguntas`,
// o formulário do OD vira campos aqui e as respostas voltam no próximo enviar; as direções viram cartões escolhíveis.
// A prévia é um iframe sandbox SEM allow-same-origin servido por GET /api/k/estudio/arquivo (CSP de prévia dos artefatos).
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileText, FolderOpen, RefreshCw, Send, SwatchBook } from 'lucide-react';
import { erroLegivel, pega, posta } from '../api';
import { CartaoAprovacao } from '../Conversa';
import { Md } from '../kit';
import type { Aprovacao, Proj } from '../conversas';
import type { Sobre } from './modelo';
import './estudio.css';

interface ResumoProjeto { id: string; nome: string; kind: string; fase: string; criado?: string }
interface TipoEstudio { id: string; nome: string }
interface CartaoDirecao { id: string; label: string; mood?: string; palette?: string[] }
interface PerguntaOD { id: string; label?: string; type?: string; required?: boolean; placeholder?: string; options?: (string | { label?: string; value?: string })[]; cards?: CartaoDirecao[] }
interface FormularioOD { id: string; title: string; lang: string; questions: PerguntaOD[] }
interface EstadoEstudio {
  projeto: { id: string; nome: string; kind: string; sistema: string | null };
  arquivos: string[]; fase: string; perguntas: FormularioOD[] | null; sessao: string; erro: string | null; chavePrevia?: string;
}

const FASES: Record<string, string> = { plano: 'Plano', producao: 'Produção', edicao: 'Edição direta' };
const valorOpcao = (o: string | { label?: string; value?: string }) => typeof o === 'string' ? o : (o.value ?? o.label ?? '');
const rotuloOpcao = (o: string | { label?: string; value?: string }) => typeof o === 'string' ? o : (o.label ?? o.value ?? '');

async function envia<T>(rota: string, corpo: unknown): Promise<T> {
  const r = await posta(rota, corpo);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { erro?: string }).erro || `recusado (${r.status})`);
  return d as T;
}

/** Campo de uma pergunta do OD: radio/select viram escolha única, checkbox/switch marca lista, o resto é texto simples. */
function Campo({ q, chave, valor, mudar }: { q: PerguntaOD; chave: string; valor: string | string[]; mudar: (v: string | string[]) => void }) {
  const opcoes = (q.options || []).map(valorOpcao);
  const tem = (v: string) => Array.isArray(valor) ? valor.includes(v) : valor === v;
  const marca = (v: string) => Array.isArray(valor) ? (tem(v) ? valor.filter((x) => x !== v) : [...valor, v]) : v;
  const rotulo = q.label || q.id;
  const inputId = `est-${chave}`;
  if (q.type === 'radio' || q.type === 'select') {
    return <fieldset className="est-campo"><legend>{rotulo}{q.required && <span aria-hidden="true"> *</span>}</legend>
      {q.type === 'radio'
        ? <div role="radiogroup" aria-label={rotulo}>{opcoes.map((v) => <label key={v} className="est-opcao"><input type="radio" name={inputId} value={v} checked={tem(v)} onChange={() => mudar(v)} />{rotuloOpcao(q.options!.find((o) => valorOpcao(o) === v)!)}</label>)}</div>
        : <select value={typeof valor === 'string' ? valor : ''} onChange={(e) => mudar(e.target.value)} aria-label={rotulo}><option value="">Escolha…</option>{opcoes.map((v) => <option key={v} value={v}>{rotuloOpcao(q.options!.find((o) => valorOpcao(o) === v)!)}</option>)}</select>}
    </fieldset>;
  }
  if (q.type === 'checkbox' || q.type === 'switch') {
    return <fieldset className="est-campo"><legend>{rotulo}{q.required && <span aria-hidden="true"> *</span>}</legend>
      <div>{opcoes.length ? opcoes.map((v) => <label key={v} className="est-opcao"><input type="checkbox" checked={tem(v)} onChange={() => mudar(marca(v))} />{rotuloOpcao(q.options!.find((o) => valorOpcao(o) === v)!)}</label>)
        : <label className="est-opcao"><input type="checkbox" checked={tem('sim')} onChange={() => mudar(tem('sim') ? [] : ['sim'])} />Sim</label>}</div>
    </fieldset>;
  }
  if (q.type === 'textarea') return <label className="est-campo">{rotulo}{q.required && <span aria-hidden="true"> *</span>}<textarea rows={3} value={typeof valor === 'string' ? valor : ''} placeholder={q.placeholder} onChange={(e) => mudar(e.target.value)} /></label>;
  return <label className="est-campo">{rotulo}{q.required && <span aria-hidden="true"> *</span>}
    <input type={q.type === 'number' ? 'number' : q.type === 'date' ? 'date' : q.type === 'color' ? 'color' : q.type === 'url' || q.type === 'email' || q.type === 'tel' ? q.type : 'text'} value={typeof valor === 'string' ? valor : ''} placeholder={q.placeholder} onChange={(e) => mudar(e.target.value)} /></label>;
}

/** direction-cards: as direções do OD como cartões escolhíveis (paleta à vista); a escolha vira `direcao` no próximo enviar. */
function CartoesDirecao({ q, escolhido, mudar }: { q: PerguntaOD; escolhido: string; mudar: (id: string) => void }) {
  const rotulo = q.label || q.id;
  return <fieldset className="est-campo est-direcoes"><legend>{rotulo}{q.required && <span aria-hidden="true"> *</span>}</legend>
    <div className="est-grade-direcoes" role="radiogroup" aria-label={rotulo}>
      {(q.cards || []).map((c) => <button key={c.id} type="button" role="radio" aria-checked={escolhido === c.id} aria-pressed={escolhido === c.id} data-direcao={c.id}
        className={`est-direcao${escolhido === c.id ? ' escolhida' : ''}`} onClick={() => mudar(c.id)}>
        <span className="est-direcao-paleta" aria-hidden="true">{(c.palette || []).slice(0, 4).map((cor, i) => <i key={i} style={{ background: cor }} />)}</span>
        <strong>{c.label || c.id}</strong><span className="est-direcao-mood">{c.mood}</span>
      </button>)}
    </div>
  </fieldset>;
}

export default function Estudio({ id }: { id: string | null }) {
  const [estado, setEstado] = useState<EstadoEstudio | null>(null); // GET estudio/projeto?id=
  const [lista, setLista] = useState<{ projetos: ResumoProjeto[]; tipos: TipoEstudio[] }>({ projetos: [], tipos: [] }); // GET estudio/projetos
  const [sessao, setSessao] = useState<Proj | null>(null); // GET h/sessao?id= — a mesma leitura que a Conversa usa
  const [nome, setNome] = useState(''), [kind, setKind] = useState('prototype'), [sistema, setSistema] = useState('');
  const [pedido, setPedido] = useState('');
  const [respostas, setRespostas] = useState<Record<string, string | string[]>>({}); // `formulario/pergunta` → valor
  const [ocupado, setOcupado] = useState(false), [erro, setErro] = useState('');
  const [arquivoAtivo, setArquivoAtivo] = useState('');
  const [previaEm, setPreviaEm] = useState(0); // muda quando a lista de arquivos muda: força o iframe a reler
  const ultimoEstadoTurno = useRef('');
  const sistemas = useRotaSegura();
  const carregandoLista = useCallback(async () => {
    try { setLista(await pega<{ projetos: ResumoProjeto[]; tipos: TipoEstudio[] }>('estudio/projetos')); }
    catch (e) { setErro(erroLegivel(e)); }
  }, []);
  const carregarEstado = useCallback(async () => {
    if (!id) { setEstado(null); return; }
    try { setEstado(await pega<EstadoEstudio>(`estudio/projeto?id=${encodeURIComponent(id)}`)); }
    catch (e) { setErro(erroLegivel(e)); }
  }, [id]);
  const carregarSessao = useCallback(async () => {
    const sess = estado?.sessao; if (!sess) { setSessao(null); return; }
    try { setSessao((await pega<{ projecoes: Proj }>(`h/sessao?id=${encodeURIComponent(sess)}&desde=999999999`)).projecoes); }
    catch (e) { setErro(erroLegivel(e)); }
  }, [estado?.sessao]);
  useEffect(() => { void carregandoLista(); void carregarEstado(); }, [carregandoLista, carregarEstado]);
  useEffect(() => { void carregarSessao(); }, [carregarSessao]);
  // turno em curso: leitura viva; ocioso: leitura lenta. Quando o turno TERMINA, o projeto é recarregado (arquivos e perguntas novos).
  const rodando = sessao?.status === 'running' || sessao?.status === 'waiting_approval';
  useEffect(() => {
    if (!id) return;
    const tempo = window.setInterval(() => void carregarSessao(), rodando ? 1200 : 5000);
    return () => window.clearInterval(tempo);
  }, [rodando, carregarSessao, id]);
  useEffect(() => {
    const estadoAgora = sessao?.status ?? '';
    if (ultimoEstadoTurno.current && ultimoEstadoTurno.current !== 'idle' && estadoAgora === 'idle') void carregarEstado();
    ultimoEstadoTurno.current = estadoAgora;
  }, [sessao?.status, carregarEstado]);
  // a lista de arquivos mudou (turno gravou): a prévia relê o documento
  const arquivosChave = (estado?.arquivos || []).join('|');
  useEffect(() => { setPreviaEm((n) => n + 1); }, [arquivosChave]);

  const criar = async () => {
    setOcupado(true); setErro('');
    try {
      const d = await envia<{ id: string }>('estudio/projeto', { nome: nome.trim(), kind, ...(sistema ? { sistema } : {}) });
      window.location.hash = `#/criar/estudio/${encodeURIComponent(d.id)}`;
    } catch (e) { setErro(erroLegivel(e)); } finally { setOcupado(false); }
  };
  const enviar = async (extra?: { respostas?: Record<string, Record<string, string | string[]>>; direcao?: string }) => {
    const texto = pedido.trim(); if (!texto || !id) return;
    setOcupado(true); setErro('');
    try {
      await envia('estudio/enviar', { projeto: id, texto, ...(extra?.respostas ? { respostas: extra.respostas } : {}), ...(extra?.direcao ? { direcao: extra.direcao } : {}) });
      setPedido(''); setRespostas({});
      await carregarSessao();
    } catch (e) { setErro(erroLegivel(e)); } finally { setOcupado(false); }
  };
  // respostas do question-form do OD: validação de obrigatórias + o mesmo formato de mensagem do host do Open Design
  const formularios = estado?.perguntas || [];
  const faltam = formularios.flatMap((f) => f.questions.filter((q) => q.required && !(typeof respostas[`${f.id}/${q.id}`] === 'string' ? (respostas[`${f.id}/${q.id}`] as string).trim() : (respostas[`${f.id}/${q.id}`] || []).length > 0)));
  const enviarRespostas = async () => {
    const pacote: Record<string, Record<string, string | string[]>> = {};
    const linhas: string[] = [];
    for (const f of formularios) {
      pacote[f.id] = {};
      linhas.push(`[form answers — ${f.id}]`);
      for (const q of f.questions) {
        const v = respostas[`${f.id}/${q.id}`];
        pacote[f.id][q.id] = v ?? '';
        const display = Array.isArray(v) ? v.join(', ') : (typeof v === 'string' && v.trim() ? v : '(sem resposta)');
        linhas.push(`- ${q.label || q.id}: ${display}`);
      }
    }
    const direcao = typeof respostas['__direcao__'] === 'string' ? respostas['__direcao__'] : undefined;
    await enviar({ respostas: pacote, ...(direcao ? { direcao } : {}) });
  };

  const pendente = (sessao?.aprovacoes || []).filter((a) => a.estado === 'pendente').at(-1) as Aprovacao | undefined;
  const frasesDeTurno = !sessao ? '' : sessao.status === 'running' ? 'Trabalhando no projeto…'
    : sessao.status === 'waiting_approval' ? 'Esperando a sua aprovação no cartão abaixo.'
      : sessao.turnos.length ? 'Ocioso: o último turno terminou.' : 'Ainda sem turnos: descreva o que quer criar.';
  const opcoes = estado?.arquivos || [];
  const selecionado = arquivoAtivo && opcoes.includes(arquivoAtivo) ? arquivoAtivo
    : opcoes.includes('index.html') ? 'index.html' : opcoes.find((a) => /\.html?$/i.test(a)) || opcoes[0] || '';
  const rotuloKind = (k: string) => lista.tipos.find((t) => t.id === k)?.nome || k;
  const atualizarTudo = async () => { setErro(''); await Promise.all([carregandoLista(), carregarEstado(), carregarSessao()]); };

  return <section className="criar criar-modulo estudio" aria-label="Estúdio" data-estudio>
    <header className="cm-topo est-topo">
      <a className="k-icone" href="#/criar" aria-label="Voltar ao Criar" title="Voltar ao Criar"><ArrowLeft size={18} /></a>
      <div><span className="criar-sobretitulo">Estúdio nativo · composição Open Design</span><h2>{estado?.projeto.nome || 'Estúdio'}</h2></div>
      {estado && <span className="k-meta est-fase" data-fase={estado.fase}>{FASES[estado.fase] || estado.fase}</span>}
      <button className="k-btn k-btn-sm ml-auto" disabled={ocupado} onClick={() => void atualizarTudo()}><RefreshCw size={15} />Atualizar</button>
    </header>
    {erro && <p role="alert" className="criar-erro est-erro">{erro}</p>}
    {!id ? <div className="est-entrada" data-entrada>
      <div className="est-novo k-card">
        <h3>Um pedido, uma peça inteira.</h3>
        <p>O Estúdio conversa com você, planeja a direção visual e grava os arquivos do projeto (HTML, CSS, JS) neste computador. Cada gravação pede o seu cartão.</p>
        <label className="est-campo">Nome do projeto<input value={nome} maxLength={120} autoComplete="off" onChange={(e) => setNome(e.target.value)} /></label>
        <label className="est-campo">O que vamos criar
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {(lista.tipos.some((t) => t.id === kind) ? lista.tipos : [{ id: 'prototype', nome: 'Protótipo de interface' }]).map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
          </select></label>
        <label className="est-campo">Sistema de design (opcional)
          <select value={sistema} onChange={(e) => setSistema(e.target.value)}>
            <option value="">Nenhum</option>
            {(sistemas?.sistemas.filter((s) => s.disponivel) || []).map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select></label>
        <button className="k-btn k-btn-primary" disabled={ocupado || nome.trim().length < 2} onClick={() => void criar()}><FolderOpen size={16} />{ocupado ? 'Criando…' : 'Criar projeto'}</button>
      </div>
      <div className="est-lista k-card"><h3>Seus projetos</h3>
        {lista.projetos.length ? <ul>{lista.projetos.map((p) => <li key={p.id}><a href={`#/criar/estudio/${encodeURIComponent(p.id)}`}><strong>{p.nome}</strong><span>{rotuloKind(p.kind)} · {FASES[p.fase] || p.fase}</span></a></li>)}</ul>
          : <p>Nenhum projeto ainda. O primeiro nasce do formulário ao lado.</p>}
      </div>
    </div> : !estado ? <p role="status" className="est-vazio">Abrindo o projeto…</p> : <div className="est-trabalho">
      <aside className="est-conversa k-card" aria-label="Conversa do projeto">
        <div className="est-dialogo" role="log" aria-label="Conversa do projeto" aria-live="polite" data-dialogo>
          <p className="est-assinatura"><SwatchBook size={15} aria-hidden="true" />Koema · Estúdio</p>
          {(sessao?.mensagens || []).filter((m) => m.texto.trim()).map((m) => <div key={m.seq} className={`est-fala ${m.papel === 'user' ? 'voce' : 'koema'}`} data-papel={m.papel}><span>{m.papel === 'user' ? 'Você' : 'Koema'}</span>{m.papel === 'user' ? <p>{m.texto}</p> : <Md>{m.texto}</Md>}</div>)}
          {rodando && <p role="status" className="est-andamento"><span className="criar-pontos" aria-hidden="true"><i /><i /><i /></span>{frasesDeTurno}</p>}
          {!rodando && sessao && <p role="status" className="k-meta est-ocioso" data-estado-turno={sessao.status}>{frasesDeTurno}</p>}
        </div>
        {pendente && sessao && <div className="est-cartao" data-cartao-estudio><CartaoAprovacao key={pendente.id} a={pendente} h={sessao} /></div>}
        {formularios.length > 0 && <div className="est-formulario" data-question-form>
          <h3>{formularios.map((f) => f.title || 'Perguntas').join(' · ')}</h3>
          {formularios.map((f) => <div key={f.id} className="est-form-corpo">
            {f.questions.map((q) => q.type === 'direction-cards'
              ? <CartoesDirecao key={`${f.id}/${q.id}`} q={q} escolhido={typeof respostas['__direcao__'] === 'string' ? respostas['__direcao__'] : ''} mudar={(id) => setRespostas((r) => ({ ...r, __direcao__: id }))} />
              : <Campo key={`${f.id}/${q.id}`} q={q} chave={`${f.id}/${q.id}`} valor={respostas[`${f.id}/${q.id}`] ?? ''} mudar={(v) => setRespostas((r) => ({ ...r, [`${f.id}/${q.id}`]: v }))} />)}
          </div>)}
          <div className="est-acoes"><button className="k-btn k-btn-primary" disabled={ocupado || rodando || faltam.length > 0} onClick={() => void enviarRespostas()}>Enviar respostas</button>
            {faltam.length > 0 && <span className="k-meta">Falta responder {faltam.map((q) => q.label || q.id).join(', ')}.</span>}</div>
        </div>}
        <form className="est-compositor" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
          <label htmlFor="est-pedido" className="sr-only">Pedido para o Estúdio</label>
          <textarea id="est-pedido" aria-label="Pedido para o Estúdio" rows={3} maxLength={120000} value={pedido} placeholder="Descreva o que quer criar ou mudar…" onChange={(e) => setPedido(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void enviar(); } }} />
          <div className="est-acoes"><span className="k-meta">Ctrl+Enter envia</span>
            <button type="submit" className="k-btn k-btn-primary" disabled={ocupado || pedido.trim().length < 3} aria-label="Enviar pedido"><Send size={15} />Enviar</button></div>
        </form>
      </aside>
      <div className="est-previa k-card" aria-label="Prévia do projeto" data-previa>
        <header className="est-previa-topo"><h3>Arquivos do projeto</h3><span className="k-meta">{estado.projeto.kind ? rotuloKind(estado.projeto.kind) : ''}{estado.projeto.sistema ? ` · ${estado.projeto.sistema}` : ''}</span></header>
        {estado.erro && <p role="alert" className="criar-erro">{estado.erro}</p>}
        {opcoes.length === 0 ? <div className="est-previa-vazia"><FileText size={28} strokeWidth={1} aria-hidden="true" /><p>Nenhum arquivo ainda.</p><p className="k-meta">As gravações aprovadas aparecem aqui e podem ser vistas na prévia.</p></div> : <>
          <ul className="est-arquivos" data-arquivos>{opcoes.map((a) => <li key={a}><button aria-pressed={a === selecionado} className={a === selecionado ? 'ativo' : ''} onClick={() => setArquivoAtivo(a)}>{a}</button></li>)}</ul>
          {selecionado && <iframe key={`${selecionado}:${previaEm}`} title="Prévia do Estúdio" data-previa-iframe src={`/api/k/estudio/arquivo?projeto=${encodeURIComponent(estado.projeto.id)}&caminho=${encodeURIComponent(selecionado)}&k=${encodeURIComponent(estado.chavePrevia || '')}`} sandbox="allow-scripts" referrerPolicy="no-referrer" />}
        </>}
      </div>
    </div>}
  </section>;
}

/** Os sistemas de design disponíveis vêm da mesma leitura do Criar (d/sobre); erro aqui não derruba a tela. */
function useRotaSegura(): Sobre | null {
  const [sobre, setSobre] = useState<Sobre | null>(null);
  useEffect(() => { pega<Sobre>('d/sobre').then(setSobre, () => {}); }, []);
  return sobre;
}