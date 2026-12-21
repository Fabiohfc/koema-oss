// Onda 2 · Estúdio › Sistemas de design e Kit de marca: a tela que o OD tem em DesignSystemsTab.tsx (lista "Seus sistemas" ×
// "Presets oficiais", criar, editar, excluir, importar projeto local, "Create with AI") e em BrandsTab.tsx + NewBrandModal.tsx
// (extrair marca de um site, progresso, finalizar, lista, excluir). Tudo pelas rotas que já existem em servidor/estudio:
// sistemas-od.mjs (estudio/sistema*, estudio/sistema/jobs) e marca/brand-routes.mjs (estudio/marcas*).
// Diferenças do OD (de propósito): a confirmação de exclusão é inline (role=alertdialog) e não window.confirm, que o
// Playwright descarta sozinho; a importação local pede o caminho absoluto da pasta (a tela não tem seletor de pasta nativo).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FolderInput, Pencil, Plus, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { comToken, erroLegivel, pega, posta } from '../api';

export interface SistemaCatalogo { id: string; nome: string; origem?: string; categoria?: string; swatches?: string[] }
interface PackageInfo { manifest: Record<string, unknown>; availableFiles: string[] }
interface PassoJob { id: string; title: string; status: string; message?: string }
interface Job { id: string; status: string; steps: PassoJob[]; message?: string | null; error?: string | null }
interface MetaMarca { id: string; status: string; sourceUrl?: string | null; projectId?: string | null; designSystemId?: string | null; error?: string | null }
interface Marca { meta: MetaMarca; brand?: { name?: string } | null }

/** Corpo de erro nos dois formatos: Koema (`erro`) e OD (`error`/`message`, nas rotas de marca). */
async function chama<T>(r: Promise<Response>): Promise<T> {
  const resp = await r;
  const d = await resp.json().catch(() => ({})) as { erro?: string; error?: string; message?: string };
  if (!resp.ok) throw new Error(d.erro || d.message || d.error || `recusado (${resp.status})`);
  return d as T;
}
const manda = <T,>(rota: string, corpo: unknown) => chama<T>(posta(rota, corpo));
// O catálogo pode vir com ou sem o prefixo `user:` (OD lista `user:<pasta>`); as rotas de CRUD do usuário pedem a pasta.
const pasta = (id: string) => id.replace(/^user:/, '');
// porta de servidor/estudio/sistemas/jobs.mjs:430 (createDesignSystemDraft): o id do rascunho sai do título
const idDoTitulo = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64);
// porta de apps/web/src/components/BrandPreviewCard.tsx (hostnameOf): nome da marca, senão o host da origem
const hostDe = (u?: string | null) => { try { return u ? new URL(u).hostname : ''; } catch { return u || ''; } };
const ROTULO_STATUS: Record<string, string> = {
  extracting: 'Extraindo…', ready: 'Pronta', needs_input: 'Precisa de você', failed: 'A extração falhou', draft: 'Rascunho',
};
const ROTULO_PASSO: Record<string, string> = { pending: 'na fila', running: 'em andamento', succeeded: 'concluído', failed: 'falhou' };

/** Pedido de exclusão inline: o OD usa window.confirm com o mesmo texto (dsManager.deleteConfirm / brandDetail.deleteConfirm). */
function Confirma({ texto, onSim, onNao }: { texto: string; onSim: () => void; onNao: () => void }) {
  return <div role="alertdialog" aria-label="Confirmar exclusão" className="est-ds-confirma">
    <p>{texto}</p>
    <button type="button" className="k-btn k-btn-sm" onClick={onSim}>Confirmar exclusão</button>
    <button type="button" className="k-btn k-btn-sm" onClick={onNao}>Cancelar</button>
  </div>;
}

export function SistemasDesignOD({ sistemas, recarregar }: { sistemas: SistemaCatalogo[] | null; recarregar: () => Promise<void> }) {
  const [modo, setModo] = useState<'' | 'novo' | 'ia' | 'importar'>('');
  const [aba, setAba] = useState<'meus' | 'oficiais'>('meus');
  const [nome, setNome] = useState(''), [categoria, setCategoria] = useState(''), [designMd, setDesignMd] = useState('');
  const [resumo, setResumo] = useState(''), [caminho, setCaminho] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [editando, setEditando] = useState<{
    id: string;
    md: string;
    readme: string | null;
  } | null>(null);
  const [excluir, setExcluir] = useState<SistemaCatalogo | null>(null);
  const [pacote, setPacote] = useState<{ id: string; info: PackageInfo } | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [ocupado, setOcupado] = useState(false), [erro, setErro] = useState(''), [aviso, setAviso] = useState('');
  const projetosAntes = useRef<Set<string>>(new Set());
  const tituloJob = useRef('');

  const meus = useMemo(() => (sistemas || []).filter((s) => s.origem === 'usuario'), [sistemas]);
  const oficiais = useMemo(() => (sistemas || []).filter((s) => s.origem === 'fabrica'), [sistemas]);
  const abre = (m: typeof modo) => {
    setModo(modo === m ? '' : m);
    setErro('');
    setAviso('');
    setNome('');
    setCategoria('');
    setDesignMd('');
    setResumo('');
    setCaminho('');
    setGithubUrl('');
  };
  const roda = async (f: () => Promise<void>) => {
    setOcupado(true); setErro(''); setAviso('');
    try { await f(); } catch (e) { setErro(erroLegivel(e)); } finally { setOcupado(false); }
  };

  // porta de apps/web/src/components/DesignSystemsTab.tsx (onCreate → createUserDesignSystem): nome + categoria (+ DESIGN.md)
  const criar = () => roda(async () => {
    const id = idDoTitulo(nome);
    if (!id) throw new Error('Dê um nome com letras ou números.');
    await manda('estudio/sistema/criar', { id, name: nome.trim(), category: categoria.trim() || 'other', ...(designMd.trim() ? { designMd } : {}) });
    await recarregar(); setModo(''); setAba('meus'); setAviso(`Sistema "${nome.trim()}" criado.`);
  });
  const abrirEdicao = (s: SistemaCatalogo) => roda(async () => {
    const id = `user:${pasta(s.id)}`;
    const [md, readme] = await Promise.all([
      pega<string>(`estudio/sistema?id=${encodeURIComponent(id)}&what=design`),
      pega<string>(`estudio/sistema/arquivo-texto?id=${encodeURIComponent(id)}&file=README.md`),
    ]);
    setEditando({ id: s.id, md: typeof md === 'string' ? md : '',
      readme: typeof readme === 'string' ? readme : null });
  });
  // porta de apps/web/src/components/DesignSystemsTab.tsx:1528-1558: abrir o detalhe carrega o packageInfo.
  const verPacote = (s: SistemaCatalogo) => roda(async () => {
    const id = `user:${pasta(s.id)}`;
    const info = await pega<PackageInfo>(`estudio/sistema?id=${encodeURIComponent(id)}&what=packageInfo`);
    setPacote({ id: s.id, info });
  });
  const salvarEdicao = () => roda(async () => {
    if (!editando) return;
    await manda('estudio/sistema/atualizar', {
      id: pasta(editando.id),
      designMd: editando.md,
      ...(editando.readme !== null
        ? { files: { manual: { 'README.md': editando.readme } } }
        : {}),
    });
    await recarregar(); setEditando(null); setAviso('DESIGN.md salvo.');
  });
  // porta de apps/web/src/components/DesignSystemsTab.tsx:746 (deleteSystem): confirmação, apaga, relê o catálogo
  const apagar = (s: SistemaCatalogo) => roda(async () => {
    setExcluir(null);
    await manda('estudio/sistema/apagar', { id: pasta(s.id) });
    await recarregar(); setAviso(`"${s.nome}" foi removido deste computador.`);
  });
  const baixar = (s: SistemaCatalogo) => roda(async () => {
    const d = await pega<{ zip: string }>(`estudio/sistema/arquivo?id=${encodeURIComponent(pasta(s.id))}`);
    const bytes = Uint8Array.from(atob(d.zip), (c) => c.charCodeAt(0));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' })); a.download = `${pasta(s.id)}.zip`; a.click();
    URL.revokeObjectURL(a.href);
  });
  // porta de apps/web/src/providers/registry.ts:1243 (importLocalDesignSystem)
  const importar = () => roda(async () => {
    const r = await manda<{ id: string }>('estudio/sistema/importar', { path: caminho.trim(), ...(nome.trim() ? { name: nome.trim() } : {}) });
    await recarregar(); setModo(''); setAba('meus'); setAviso(`Projeto importado como "${r.id}".`);
  });
  // porta de apps/daemon/src/design-systems/generation-jobs.ts:201-205
  // O job cria o rascunho e roda o agente num projeto do Estúdio.
  const gerar = () => roda(async () => {
    const titulo = nome.trim();
    const lista = await pega<{ projetos: { id: string }[] }>('estudio/projetos');
    projetosAntes.current = new Set(lista.projetos.map((p) => p.id)); tituloJob.current = titulo;
    const github = githubUrl.trim();
    setJob(await manda<Job>('estudio/sistema/jobs', {
      title: titulo,
      ...(resumo.trim() ? { summary: resumo.trim() } : {}),
      ...(github ? { provenance: { githubUrls: [github] } } : {}),
    }));
  });
  const jobId = job?.id, jobVivo = job && job.status !== 'succeeded' && job.status !== 'failed';
  useEffect(() => {
    if (!jobId || !jobVivo) return;
    const t = window.setInterval(() => {
      void pega<Job>(`estudio/sistema/job?id=${encodeURIComponent(jobId)}`).then(setJob, (e) => setErro(erroLegivel(e)));
      // shortcut: o job não expõe o id do projeto; acha o projeto novo com o título do job (troque se o job passar a trazê-lo)
      void pega<{ projetos: { id: string; nome: string }[] }>('estudio/projetos').then((d) => {
        const p = d.projetos.find((x) => x.nome === tituloJob.current && !projetosAntes.current.has(x.id));
        if (p) window.location.hash = `#/criar/estudio/${encodeURIComponent(p.id)}`;
      }, () => {});
    }, 1200);
    return () => window.clearInterval(t);
  }, [jobId, jobVivo]);
  useEffect(() => { if (job?.status === 'succeeded') void recarregar(); }, [job?.status, recarregar]);

  const lista = aba === 'meus' ? meus : oficiais;
  return <section className="est-ds k-card" aria-label="Sistemas de design" data-sistemas-od>
    <header className="est-ds-topo"><h3>Sistemas de design</h3>
      <div className="est-ds-acoes">
        <button type="button" className="k-btn k-btn-sm" aria-expanded={modo === 'novo'} onClick={() => abre('novo')}><Plus size={15} />Novo sistema de design</button>
        <button type="button" className="k-btn k-btn-sm" aria-expanded={modo === 'ia'} onClick={() => abre('ia')}><Wand2 size={15} />Criar com IA</button>
        <button type="button" className="k-btn k-btn-sm" aria-expanded={modo === 'importar'} onClick={() => abre('importar')}><FolderInput size={15} />Importar projeto local</button>
      </div>
    </header>
    {erro && <p role="alert" className="criar-erro">{erro}</p>}
    {aviso && <p role="status" className="k-meta">{aviso}</p>}
    {modo === 'novo' && <form className="est-ds-form" aria-label="Novo sistema de design" onSubmit={(e) => { e.preventDefault(); void criar(); }}>
      <label className="est-campo">Nome<input type="text" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} /></label>
      <label className="est-campo">Categoria<input type="text" value={categoria} maxLength={60} placeholder="other" onChange={(e) => setCategoria(e.target.value)} /></label>
      <label className="est-campo">DESIGN.md (opcional)<textarea rows={6} value={designMd} onChange={(e) => setDesignMd(e.target.value)} /></label>
      <div className="est-acoes"><button type="submit" className="k-btn k-btn-primary" disabled={ocupado || !nome.trim()}>{ocupado ? 'Criando…' : 'Criar sistema'}</button>
        <button type="button" className="k-btn" onClick={() => setModo('')}>Cancelar</button></div>
    </form>}
    {modo === 'ia' && <form className="est-ds-form" aria-label="Criar com IA" onSubmit={(e) => { e.preventDefault(); void gerar(); }}>
      <p className="k-meta">O agente grava DESIGN.md, README.md, SKILL.md e a prévia num projeto do Estúdio; cada gravação pede o seu cartão.</p>
      <label className="est-campo">Nome do sistema<input type="text" value={nome} maxLength={120} disabled={!!jobVivo} onChange={(e) => setNome(e.target.value)} /></label>
      <label className="est-campo">Resumo<textarea rows={3} value={resumo} disabled={!!jobVivo} onChange={(e) => setResumo(e.target.value)} /></label>
          <label className="est-campo">Repositório GitHub opcional
            <input type="url" value={githubUrl} disabled={!!jobVivo}
              onChange={(e) => setGithubUrl(e.target.value)} />
          </label>
      <div className="est-acoes"><button type="submit" className="k-btn k-btn-primary" disabled={ocupado || !!jobVivo || !nome.trim()}><Sparkles size={15} />{jobVivo ? 'Gerando…' : 'Gerar sistema'}</button>
        <button type="button" className="k-btn" disabled={!!jobVivo} onClick={() => setModo('')}>Cancelar</button></div>
      {job && <ol className="est-ds-passos" aria-label="Progresso da geração" aria-live="polite">
        {job.steps.map((p) => <li key={p.id} data-status={p.status}><strong>{p.title}</strong> · {ROTULO_PASSO[p.status] || p.status}{p.message ? ` · ${p.message}` : ''}</li>)}
      </ol>}
      {job?.status === 'failed' && <p role="alert" className="criar-erro">{job.error || job.message || 'A geração falhou.'}</p>}
      {job?.status === 'succeeded' && <p role="status" className="k-meta">{job.message || 'Sistema pronto para revisão.'}</p>}
    </form>}
    {modo === 'importar' && <form className="est-ds-form" aria-label="Importar projeto local" onSubmit={(e) => { e.preventDefault(); void importar(); }}>
      <label className="est-campo">Pasta do projeto local<input type="text" value={caminho} placeholder="/caminho/absoluto/do/projeto" onChange={(e) => setCaminho(e.target.value)} /></label>
      <label className="est-campo">Nome (opcional)<input type="text" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} /></label>
      <div className="est-acoes"><button type="submit" className="k-btn k-btn-primary" disabled={ocupado || !caminho.trim().startsWith('/')}>{ocupado ? 'Importando…' : 'Importar'}</button>
        <button type="button" className="k-btn" onClick={() => setModo('')}>Cancelar</button></div>
    </form>}
    <div role="tablist" aria-label="Origem dos sistemas" className="est-ds-abas">
      <button type="button" role="tab" aria-selected={aba === 'meus'} onClick={() => setAba('meus')}>Seus sistemas ({meus.length})</button>
      <button type="button" role="tab" aria-selected={aba === 'oficiais'} onClick={() => setAba('oficiais')}>Presets oficiais ({oficiais.length})</button>
    </div>
    <div role="tabpanel" aria-label={aba === 'meus' ? 'Seus sistemas' : 'Presets oficiais'}>
      {sistemas === null ? <p role="status" aria-busy="true" className="k-meta">Carregando sistemas…</p>
        : !lista.length ? <p className="k-meta">{aba === 'meus'
          ? 'Nenhum sistema de design ainda. Crie um a partir do contexto real do produto, revise o rascunho e use-o nos projetos.'
          : 'Nenhum preset oficial encontrado.'}</p>
          : <ul className="est-ds-lista">{lista.map((s) => <li key={s.id} data-sistema={s.id}>
            <span className="est-direcao-paleta" aria-hidden="true">{(s.swatches || []).slice(0, 4).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
            <span className="est-ds-nome"><strong>{s.nome}</strong><span className="k-meta">{s.categoria}{aba === 'oficiais' ? ' · somente leitura' : ' · rascunho'}</span></span>
            <button type="button" className="k-btn k-btn-sm" aria-label={`Ver pacote ${s.nome}`} disabled={ocupado}
              onClick={() => void verPacote(s)}>Ver pacote</button>
            {pacote?.id === s.id && <section aria-label={`Pacote de ${s.nome}`} data-package-info>
              <h4>Pacote: {s.nome}</h4>
              <p data-package-files>{pacote.info.availableFiles.join(', ')}</p>
              <pre data-package-manifest>{JSON.stringify(pacote.info.manifest, null, 2)}</pre>
            </section>}
            {aba === 'meus' && <span className="est-ds-botoes">
              <button type="button" className="k-icone" aria-label={`Editar ${s.nome}`} title="Editar DESIGN.md" disabled={ocupado} onClick={() => void abrirEdicao(s)}><Pencil size={15} /></button>
              <button type="button" className="k-icone" aria-label={`Baixar ${s.nome}`} title="Baixar (.zip + SKILLS.md)" disabled={ocupado} onClick={() => void baixar(s)}><Download size={15} /></button>
              <button type="button" className="k-icone" aria-label={`Excluir ${s.nome}`} title="Excluir" disabled={ocupado} onClick={() => setExcluir(s)}><Trash2 size={15} /></button>
            </span>}
            {excluir?.id === s.id && <Confirma texto={`Excluir "${s.nome}"? Isso remove o rascunho do sistema de design deste computador.`}
              onSim={() => void apagar(s)} onNao={() => setExcluir(null)} />}
            {editando?.id === s.id && <form className="est-ds-form est-ds-editor" aria-label={`Editar ${s.nome}`} onSubmit={(e) => { e.preventDefault(); void salvarEdicao(); }}>
              <label className="est-campo">DESIGN.md<textarea rows={12} value={editando.md} onChange={(e) => setEditando({ ...editando, md: e.target.value })} /></label>
              {editando.readme !== null && <label className="est-campo">README.md gerado<textarea rows={8} value={editando.readme}
                onChange={(e) => setEditando({ ...editando, readme: e.target.value })} /></label>}
              <div className="est-acoes"><button type="submit" className="k-btn k-btn-primary" disabled={ocupado}>Salvar</button>
                <button type="button" className="k-btn" onClick={() => setEditando(null)}>Cancelar</button></div>
            </form>}
          </li>)}</ul>}
    </div>
  </section>;
}

export function KitDeMarcaOD({ aoMudar }: { aoMudar: () => Promise<void> }) {
  const [marcas, setMarcas] = useState<Marca[] | null>(null);
  const [aberto, setAberto] = useState(false), [url, setUrl] = useState('');
  const [designMd, setDesignMd] = useState('');
  const [html, setHtml] = useState('');
  const [entrada, setEntrada] = useState<'url' | 'design'>('url');
  const [fase, setFase] = useState<'idle' | 'starting' | 'error'>('idle'), [erro, setErro] = useState('');
  const [excluir, setExcluir] = useState<string | null>(null), [ocupado, setOcupado] = useState('');
  const refresh = useCallback(async () => {
    try { setMarcas((await pega<{ brands: Marca[] }>('estudio/marcas')).brands || []); } catch (e) { setErro(erroLegivel(e)); setMarcas((m) => m ?? []); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  // porta de apps/web/src/components/BrandsTab.tsx:76-91: enquanto alguma extrai ou espera, relê a cada 4 s
  const emCurso = (marcas || []).some((b) => b.meta.status === 'extracting' || b.meta.status === 'needs_input');
  useEffect(() => {
    if (!emCurso) return;
    const t = window.setInterval(() => void refresh(), 4000);
    return () => window.clearInterval(t);
  }, [emCurso, refresh]);

  // porta de apps/web/src/runtime/useBrandExtract.ts (run) + BrandsTab.tsx:145 (handleCreated → abre o projeto da marca)
  const extrair = async () => {
    const alvo = url.trim(), markdown = designMd.trim();
    if ((!alvo && !markdown) || fase === 'starting') return;
    setFase('starting'); setErro('');
    try {
      // porta de apps/web/src/components/NewBrandModal.tsx:64-72
      const r = await manda<{ id: string; projectId: string }>('estudio/marcas', {
        ...(alvo ? { url: alvo } : {}),
        ...(markdown ? { designMd: markdown } : {}),
        locale: 'pt-BR',
      });
      setAberto(false); setFase('idle'); await refresh(); await aoMudar();
      window.location.hash = `#/criar/estudio/${encodeURIComponent(r.projectId)}`;
    } catch (e) { setFase('error'); setErro(erroLegivel(e) || 'A extração falhou'); }
  };
  // porta de apps/web/src/components/NewBrandModal.tsx:76-83 (designMd)
  const importarDesignMd = async () => {
    const markdown = designMd.trim();
    if (!markdown || fase === 'starting') return;
    setFase('starting'); setErro('');
    try {
      const r = await manda<{ id: string; projectId: string }>(
        'estudio/marcas', { designMd: markdown, locale: 'pt-BR' },
      );
      setAberto(false); setFase('idle'); await refresh(); await aoMudar();
      window.location.hash = `#/criar/estudio/${encodeURIComponent(r.projectId)}`;
    } catch (e) {
      setFase('error'); setErro(erroLegivel(e) || 'A importação falhou');
    }
  };
  // porta de apps/web/src/components/ProjectView.tsx:13311-13342 (extractBrandFromHtml)
  const extrairHtml = async (m: MetaMarca) => {
    const conteudo = html.trim();
    if (!conteudo || ocupado) return;
    setOcupado(m.id); setErro('');
    try {
      await manda(
        `estudio/marcas/${encodeURIComponent(m.id)}/extract-from-html`,
        { html: conteudo, baseUrl: m.sourceUrl || 'https://site-ficticio.invalid/' },
      );
      setHtml(''); await refresh(); await aoMudar();
    } catch (e) {
      setErro(erroLegivel(e));
    } finally { setOcupado(''); }
  };
  // porta de apps/web/src/components/ProjectView.tsx:13262-13268 (continue extraction)
  const continuar = async (m: MetaMarca) => {
    setOcupado(m.id); setErro('');
    try {
      await manda(`estudio/marcas/${encodeURIComponent(m.id)}/continue-extraction`, {});
      await refresh(); await aoMudar();
      if (m.projectId) window.location.hash = `#/criar/estudio/${encodeURIComponent(m.projectId)}`;
    } catch (e) {
      setErro(erroLegivel(e));
    } finally { setOcupado(''); }
  };
  // porta de apps/web/src/runtime/brands.ts:56 (finalizeBrandProject)
  const finalizar = async (m: MetaMarca) => {
    setOcupado(m.id); setErro('');
    try { await manda(`estudio/marcas/${encodeURIComponent(m.id)}/finalize`, { projectId: m.projectId }); await refresh(); await aoMudar(); }
    catch (e) { setErro(erroLegivel(e)); } finally { setOcupado(''); }
  };
  // porta de apps/web/src/components/BrandPreviewCard.tsx:129 (deleteBrand): DELETE, relê a lista e o catálogo
  const apagar = async (id: string) => {
    setExcluir(null); setOcupado(id); setErro('');
    try { await chama(comToken(`/api/k/estudio/marcas/${encodeURIComponent(id)}`, { method: 'DELETE' })); await refresh(); await aoMudar(); }
    catch (e) { setErro(erroLegivel(e)); } finally { setOcupado(''); }
  };

  return <section className="est-ds k-card" aria-label="Kit de marca" data-marcas-od>
    <header className="est-ds-topo"><h3>Kit de marca</h3>
      <div className="est-ds-acoes">
        <button type="button" className="k-btn k-btn-sm" aria-expanded={aberto}
          onClick={() => { setAberto(!aberto); setUrl(''); setFase('idle'); setErro(''); }}>
          <Sparkles size={15} />Extrair marca de um site
        </button>
      </div>
    </header>
    {aberto &&
      <div className="est-ds-form" aria-label="Extrair marca de um site">
      <div className="est-acoes" role="group" aria-label="Origem da marca">
        <button type="button" className="k-btn k-btn-sm" aria-pressed={entrada === 'url'}
          onClick={() => setEntrada('url')}>Site</button>
        <button type="button" className="k-btn k-btn-sm" aria-pressed={entrada === 'design'}
          onClick={() => setEntrada('design')}>Colar DESIGN.md</button>
      </div>
      {entrada === 'url' ? <form aria-label="Extrair marca de um site" onSubmit={(e) => { e.preventDefault(); void extrair(); }}>
        <label className="est-campo">Endereço do site<input type="url" inputMode="url"
          autoComplete="url" value={url} placeholder="https://exemplo.invalid"
          disabled={fase === 'starting'} onChange={(e) => setUrl(e.target.value)} /></label>
        <div className="est-acoes">
          <button type="submit" className="k-btn k-btn-primary"
            disabled={fase === 'starting' || !url.trim()}>
            {fase === 'starting' ? 'Extraindo…' : 'Extrair'}
          </button>
          <button type="button" className="k-btn" disabled={fase === 'starting'}
            onClick={() => setAberto(false)}>Cancelar</button>
        </div>
      </form> : <form aria-label="Importar DESIGN.md" onSubmit={(e) => { e.preventDefault(); void importarDesignMd(); }}>
        <label className="est-campo">DESIGN.md<textarea rows={12} value={designMd}
          disabled={fase === 'starting'} onChange={(e) => setDesignMd(e.target.value)} /></label>
        <div className="est-acoes">
          <button type="submit" className="k-btn k-btn-primary"
            disabled={fase === 'starting' || !designMd.trim()}>
            {fase === 'starting' ? 'Importando…' : 'Importar DESIGN.md'}
          </button>
        </div>
      </form>}
      <button type="button" className="k-btn" disabled={fase === 'starting'} onClick={() => setAberto(false)}>Cancelar</button>
    </div>}
    {erro && <p role="alert" className="criar-erro">{erro}</p>}
    {marcas === null ? <p role="status" aria-busy="true" className="k-meta">Carregando marcas…</p>
      : !marcas.length ? <p className="k-meta">Nenhum kit de marca ainda. Extraia um de um site para começar.</p>
        : <ul className="est-ds-lista" aria-label="Marcas">{marcas.map(({ meta, brand }) => {
          const nome = brand?.name?.trim() || hostDe(meta.sourceUrl) || meta.id;
          return <li key={meta.id} data-marca={meta.id} data-status={meta.status}>
            <span className="est-ds-nome"><strong>{nome}</strong><span className="k-meta">{hostDe(meta.sourceUrl)}{meta.sourceUrl ? ' · ' : ''}
              <span role="status">{ROTULO_STATUS[meta.status] || meta.status}</span></span></span>
            <span className="est-ds-botoes">
              {meta.projectId && <a className="k-btn k-btn-sm" href={`#/criar/estudio/${encodeURIComponent(meta.projectId)}`} aria-label={`Abrir projeto de ${nome}`}>Abrir projeto</a>}
              {meta.status !== 'ready' && meta.projectId && <button type="button" className="k-btn k-btn-sm" disabled={!!ocupado} aria-label={`Finalizar ${nome}`}
                onClick={() => void finalizar(meta)}>{ocupado === meta.id ? 'Finalizando…' : 'Finalizar'}</button>}
              {meta.status === 'needs_input' && meta.projectId &&
                <button type="button" className="k-btn k-btn-sm" disabled={!!ocupado}
                  aria-label={`Continuar extração de ${nome}`}
                  onClick={() => void continuar(meta)}>Continuar extração</button>}
              <button type="button" className="k-icone" aria-label={`Excluir ${nome}`} title="Excluir" disabled={!!ocupado} onClick={() => setExcluir(meta.id)}><Trash2 size={15} /></button>
            </span>
            {meta.status === 'needs_input' &&
              <form className="est-ds-form" aria-label={`Colheita do Browser para ${nome}`}
                onSubmit={(e) => { e.preventDefault(); void extrairHtml(meta); }}>
              <label className="est-campo">HTML salvo pelo Browser
                <textarea rows={6} value={html} disabled={!!ocupado}
                  onChange={(e) => setHtml(e.target.value)} />
              </label>
              <button type="submit" className="k-btn k-btn-sm" disabled={!!ocupado || !html.trim()}>Usar colheita do Browser</button>
            </form>}
            {meta.status === 'failed' && meta.error && <p className="k-meta">{meta.error}</p>}
            {excluir === meta.id && <Confirma texto={`Excluir "${nome}"? A marca e o sistema de design dela saem deste computador.`}
              onSim={() => void apagar(meta.id)} onNao={() => setExcluir(null)} />}
          </li>;
        })}</ul>}
  </section>;
}
