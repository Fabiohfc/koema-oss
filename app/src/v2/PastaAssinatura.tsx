import { useState } from 'react';
import { useRota, doisTempos, erroLegivel } from './api';
import { avisa, confirma } from './kit';
type Pasta = { pasta: string; modo: 'leitura' | 'escrita'; desde: string; valida: boolean };
type Estado = { ativa: boolean; aviso: string; raiz_pronta: boolean; pastas: Pasta[] };
const pergunta = (titulo: string, rotulo: string) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo });
const campo = 'glass-input !py-1.5 text-k-sm w-full min-w-0';
const nome = (p: string) => (p === '' ? 'Pasta de trabalho inteira' : p);
/** D917 (r22, versão sem motor local): liberar uma pasta da área de trabalho para a assinatura ler (e gravar arquivo novo), com cartão por pasta. */
export function PastaAssinatura() {
  const r = useRota<Estado>('h/area/assinatura'), [ocupado, setOcupado] = useState(false), [pasta, setPasta] = useState(''), [modo, setModo] = useState<'leitura' | 'escrita'>('leitura');
  const [arq, setArq] = useState(''), [txt, setTxt] = useState(''), [onde, setOnde] = useState('');
  const e = r.dado;
  if (!e?.ativa) return null;
  const falha = (x: unknown) => avisa(`Não deu: ${erroLegivel(x)}.`, true);
  const roda = async (rota: string, corpo: Record<string, unknown>, titulo: string, rotulo: string) => {
    setOcupado(true);
    try { const x = await doisTempos<{ feito: string }>(rota, corpo, pergunta(titulo, rotulo)); if (x) { avisa(`${x.feito}.`); r.denovo(); return true; } } catch (x) { falha(x); } finally { setOcupado(false); }
    return false;
  };
  const gravaveis = e.pastas.filter((p) => p.modo === 'escrita' && p.valida);
  return <section aria-label="Pasta pela assinatura" className="my-2 px-2 text-k-sm space-y-2" data-pasta-assinatura>
    <p className="font-medium">Pasta pela assinatura</p>
    <p role="note" className="k-meta">{e.aviso} Esta versão não traz motor local. Libere só pastas que podem sair do computador.</p>
    {!e.raiz_pronta && <p className="k-meta">A pasta de trabalho ainda não foi preparada (Conversa › Permissão › Preparar pasta de trabalho).</p>}
    <ul className="space-y-1">{e.pastas.map((p) => <li key={p.pasta || '.'} className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-koema-text">{nome(p.pasta)} · {p.modo === 'escrita' ? 'ler e gravar' : 'ler'}{p.valida ? '' : ' (invalidada: a pasta mudou; libere de novo)'}</span>
      <button className="k-btn k-btn-sm k-btn-ghost" disabled={ocupado} onClick={() => void roda('h/area/assinatura/revogar', { pasta: p.pasta }, '', '')}>Revogar</button></li>)}
      {!e.pastas.length && <li className="k-meta">Nenhuma pasta liberada.</li>}</ul>
    <form className="flex flex-wrap gap-2" onSubmit={(ev) => { ev.preventDefault(); void roda('h/area/assinatura/conceder', { pasta: pasta.trim().replace(/\/+$/, ''), modo }, 'Liberar esta pasta para a assinatura?', 'Liberar').then((ok) => { if (ok) setPasta(''); }); }}>
      <input aria-label="Pasta a liberar, dentro da pasta de trabalho (vazio = a pasta inteira)" className={campo} placeholder="Pasta (vazio = a pasta de trabalho inteira)" value={pasta} onChange={(x) => setPasta(x.target.value)} />
      <select aria-label="O que liberar" className={campo + ' !w-auto'} value={modo} onChange={(x) => setModo(x.target.value as 'leitura' | 'escrita')}><option value="leitura">Só ler</option><option value="escrita">Ler e gravar (cada gravação pede OK)</option></select>
      <button className="k-btn k-btn-sm shrink-0" disabled={ocupado || !e.raiz_pronta}>Liberar pasta</button>
    </form>
    {gravaveis.length > 0 && <form className="space-y-1" onSubmit={(ev) => { ev.preventDefault(); void roda('h/area/assinatura/gravar', { pasta: onde || gravaveis[0].pasta, arquivo: arq.trim(), conteudo: txt }, 'Gravar este arquivo novo?', 'Gravar').then((ok) => { if (ok) { setArq(''); setTxt(''); } }); }}>
      <p className="k-meta">Gravar um arquivo novo (cole aqui o texto da resposta). Nunca sobrescreve arquivo existente.</p>
      <select aria-label="Pasta de destino" className={campo} value={onde || gravaveis[0].pasta} onChange={(x) => setOnde(x.target.value)}>{gravaveis.map((p) => <option key={p.pasta || '.'} value={p.pasta}>{nome(p.pasta)}</option>)}</select>
      <input aria-label="Nome do arquivo novo (.txt, .md, .csv, .tsv ou .json)" className={campo} placeholder="nome.txt" value={arq} onChange={(x) => setArq(x.target.value)} />
      <textarea aria-label="Texto do arquivo" className={campo} rows={4} value={txt} onChange={(x) => setTxt(x.target.value)} />
      <button className="k-btn k-btn-sm" disabled={ocupado || !arq.trim() || !txt}>Gravar arquivo</button>
    </form>}
  </section>;
}
