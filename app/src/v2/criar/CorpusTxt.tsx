import { useRef, useState } from 'react';
import { comToken, useRota } from '../api';

const MAX = 65536;
const FASE = { na_fila: 'Na fila', processando: 'Processando', pronta: 'Pronta',
  falhou: 'Falhou', interrompida: 'Interrompida' } as const;
type Item = { id: string; nome: string; revisao: number; fase: keyof typeof FASE; indexada: number | null };
type Retirado = Pick<Item, 'id' | 'nome' | 'revisao'>;
type Lista = { documentos: Item[]; retirados?: Retirado[]; somenteLeitura: boolean };
type Pagina = { id: string; revisao: number; itens: { id: string; indice: number; texto: string }[]; proximo: number | null };

async function chama<T>(rota: string, dados?: object): Promise<T> {
  const res = await comToken('/api/k/corpus/' + rota, dados ? {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(dados),
  } : undefined);
  if (!res.ok) {
    const msgs: Record<number, string> = {
      400: 'Escolha um TXT UTF-8 não vazio e confira o nome.',
      403: 'Este perfil não permite esta operação.',
      404: 'Este TXT não está neste corpus.',
      409: 'A geração mudou, já está na fila ou o corpus atingiu o limite. Confira a lista.',
      413: 'Escolha um TXT de até 64 KiB.',
      507: 'O corpus local atingiu o limite de espaço.',
    };
    throw new Error(msgs[res.status] || 'Não foi possível confirmar a operação local. Tente novamente.');
  }
  return res.json();
}

function Conteudo() {
  const { dado, erro, carregando, denovo } = useRota<Lista>('corpus/listar', 1500);
  const [selecao, selecionar] = useState<{ arquivo: File; opId: string } | null>(null);
  const [trechos, mostrar] = useState<Pagina | null>(null);
  const [ocupado, ativar] = useState(false);
  const [aviso, avisar] = useState('');
  const [confirmacao, confirmar] = useState<Retirado | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const chamada = useRef(false);

  async function operar(f: () => Promise<void>) {
    if (chamada.current) return;
    chamada.current = true; ativar(true); avisar('');
    try { await f(); } catch (e) {
      avisar(e instanceof Error && !(e instanceof TypeError) ? e.message : 'Não foi possível acessar o corpus local.');
      denovo();
    } finally { chamada.current = false; ativar(false); }
  }

  function ingerir() {
    if (!selecao || !dado || dado.somenteLeitura) return;
    void operar(async () => {
      const { arquivo, opId } = selecao;
      if (arquivo.size > MAX) throw new Error('Escolha um TXT de até 64 KiB.');
      const bytes = new Uint8Array(await arquivo.arrayBuffer());
      const base64 = btoa(Array.from(bytes, n => String.fromCharCode(n)).join(''));
      await chama<Item>('ingerir', { nome: arquivo.name, opId, base64 });
      selecionar(null);
      if (entrada.current) entrada.current.value = '';
      denovo();
    });
  }

  function abrir(d: Item, inicio?: number) {
    if (d.indexada === null) return;
    const q = new URLSearchParams({ id: d.id, revisao: String(d.indexada), inicio: String(inicio ?? 0) });
    void operar(async () => { mostrar(await chama<Pagina>('trechos?' + q)); });
  }

  return <>
    <p className="docs-meta">Adicione um TXT de até 64 KiB. Ele fica no corpus deste perfil e não vira uma página de Documentos.</p>
    {carregando && <p role="status">Consultando o corpus…</p>}
    {erro && <p role="alert">Não foi possível consultar o corpus local. <button className="k-btn" type="button" onClick={denovo}>Tentar de novo</button></p>}
    {dado?.somenteLeitura && <p className="docs-meta">Corpus em modo somente leitura.</p>}
    {dado && !dado.somenteLeitura && <div>
      <label htmlFor="corpus-arquivo">Arquivo TXT</label>{' '}
      <input id="corpus-arquivo" type="file" accept=".txt,text/plain" ref={entrada} disabled={ocupado}
        onChange={e => {
          const arquivo = e.currentTarget.files?.item(0);
          selecionar(arquivo ? { arquivo, opId: crypto.randomUUID() } : null); avisar('');
        }} />{' '}
      <button className="k-btn" type="button" disabled={ocupado || !selecao} onClick={ingerir}>Ingerir TXT</button>
      {selecao && <button className="k-btn" type="button" disabled={ocupado} onClick={() => {
        selecionar(null); avisar(''); if (entrada.current) entrada.current.value = '';
      }}>Cancelar seleção</button>}
    </div>}
    {aviso && <p role="alert" className="docs-erro">{aviso}</p>}
    {dado?.documentos.length === 0 && <p className="docs-meta">Nenhum TXT neste corpus.</p>}
    {dado && dado.documentos.length > 0 && <ul aria-label="TXT do corpus">{dado.documentos.map(d => {
      const atual = trechos?.id === d.id && trechos.revisao === d.indexada ? trechos : null;
      return <li key={d.id}>
        <p>{d.nome} · {FASE[d.fase]}{d.indexada !== null ? ' · Geração publicada ' + d.indexada : ''}</p>
        {d.indexada !== null && <button className="k-btn" type="button" disabled={ocupado}
          onClick={() => abrir(d)}>Ver trechos de {d.nome}</button>}
        {!dado.somenteLeitura && d.fase !== 'na_fila' && d.fase !== 'processando' &&
          <button className="k-btn" type="button" disabled={ocupado} onClick={() => void operar(async () => {
            await chama<Item>('reindexar', { id: d.id, revisao: d.revisao }); denovo();
          })}>Reindexar {d.nome}</button>}
        {!dado.somenteLeitura && d.fase !== 'na_fila' && d.fase !== 'processando' &&
          <button className="k-btn" type="button" disabled={ocupado} onClick={() => confirmar(d)}
            >Retirar {d.nome} do corpus</button>}
        {!dado.somenteLeitura && confirmacao?.id === d.id && <div role="group" aria-label="Confirmar retirada de TXT">
          <p>Retirar {d.nome} da lista ativa e esconder seus trechos? Você pode restaurá-lo depois.</p>
          <button className="k-btn" type="button" disabled={ocupado} onClick={() => confirmar(null)}>Cancelar retirada</button>
          <button className="k-btn" type="button" disabled={ocupado} onClick={() => void operar(async () => {
            await chama<Retirado>('retirar', { id: confirmacao.id, revisao: confirmacao.revisao });
            mostrar(prev => prev?.id === d.id ? null : prev);
            confirmar(null); denovo();
          })}>Confirmar retirada</button>
        </div>}
        {atual && <div aria-label={'Trechos de ' + d.nome}>
          {atual.itens.map(t => <div key={t.id}>
            <strong>Trecho {t.indice}</strong>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t.texto}</pre>
          </div>)}
          {atual.proximo !== null && <button className="k-btn" type="button" disabled={ocupado}
            onClick={() => abrir(d, atual.proximo!)}>Próximos trechos</button>}
          {atual.itens[0]?.indice > 1 && <button className="k-btn" type="button" disabled={ocupado}
            onClick={() => abrir(d, Math.max(0, atual.itens[0].indice - 9))}>Trechos anteriores</button>}
        </div>}
      </li>;
    })}</ul>}
    {!!dado?.retirados?.length && <section aria-label="TXT retirados">
      <h4 className="docs-meta">TXT retirados</h4>
      <ul>{dado.retirados.map(d => <li key={d.id}>
        {d.nome}{' '}
        {!dado.somenteLeitura && <button className="k-btn" type="button" disabled={ocupado} onClick={() => void operar(async () => {
          await chama<Item>('restaurar', { id: d.id, revisao: d.revisao }); denovo();
        })}>Restaurar {d.nome} no corpus</button>}
      </li>)}</ul>
    </section>}
  </>;
}

export default function CorpusTxt() {
  const [aberto, abrir] = useState(false);
  return <details onToggle={e => abrir(e.currentTarget.open)}>
    <summary>Corpus local de TXT</summary>
    {aberto && <Conteudo />}
  </details>;
}
