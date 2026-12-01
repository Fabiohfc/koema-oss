// Onda ação e extensões (item 6) + Onda 18 C10 · de onde veio o que o app mandou para a memória (conversa, data) e "esquecer o que veio da conversa X".
// Onda 18 C10 adiciona: proveniência de TODA nota do hub (frontmatter + git log), tombstone reversível e correção via quarentena.
// Direção: para o dono; a única ação é ver a origem e, se quiser, tirar de vista o que uma conversa propôs; o destaque é a PRÉVIA do que sai.
// Limite dito na tela: o app não apaga nada na memória do dono (hub e quarentena são de fora): esquecer é lixeira do app, restaurável.
import { useState } from 'react';
import { pega, manda, useRota, doisTempos, erroLegivel, ha, plural } from './api';
import { Chip, Detalhe, avisa, confirma } from './kit';

interface NotaO { chave: string; titulo: string; sessao: string; sessao_titulo: string; turno: number | null; em: number | null; esquecida: string | null }
interface Lista { notas: NotaO[]; lixeira: { id: string; sessao: string; em: number; restaurada: number | null; notas: number }[]; limite: string }
interface GitCommit { hash: string; data: string; autor: string; msg: string }
interface Proveniencia { id: string; caminho: string; frontmatter: Record<string, string>; modificada: number | null; git: GitCommit[] | null; origem: string | null; data: string | null; tags: string | null; descricao: string | null }
interface Tombstone { id: string; nota: string; em: number; motivo: string | null }
interface Correcao { id: string; nota: string; em: number; titulo: string; resumo: string }
const quando = (t: number | null) => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'data não registrada');
const falha = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);

export default function MemoriaOrigem() {
    const r = useRota<Lista>('o3/memoria-origem/lista'), [previa, setPrevia] = useState<{ sessao: string; saem: NotaO[] } | null>(null);
    // Onda 18 C10: estado para proveniência, tombstones e correções
    const [notaProv, setNotaProv] = useState('');
    const [prov, setProv] = useState<Proveniencia | null>(null);
    const [provErro, setProvErro] = useState<string | null>(null);
    const [tombstones, setTombstones] = useState<Tombstone[]>([]);
    const [correcoes, setCorrecoes] = useState<Correcao[]>([]);
    const [textoCorrecao, setTextoCorrecao] = useState('');
    const [corrigindoNota, setCorrigindoNota] = useState<string | null>(null);

    if (!r.dado) return null; // ponte antiga ou sem a rota: a tela de Memória fica como era
    const sessoes = [...new Map(r.dado.notas.map((n) => [n.sessao, n.sessao_titulo || `conversa ${n.sessao.slice(0, 8)}`])).entries()];
    const ve = (sessao: string) => pega<{ sessao: string; saem: NotaO[] }>(`o3/memoria-origem/previa?sessao=${encodeURIComponent(sessao)}`).then(setPrevia, falha);
    const esquece = (sessao: string) => doisTempos<{ feito: string }>('o3/memoria-origem/esquecer', { sessao }, (resumo) => confirma({ titulo: 'Esquecer o que veio desta conversa?', linhas: resumo.split('\n'), rotulo: 'Mandar para a lixeira', perigo: true }))
        .then((d) => { if (d) { avisa(`${d.feito}.`); setPrevia(null); r.denovo(); } }, falha);
    const restaura = (id: string) => manda<{ feito: string }>('o3/memoria-origem/restaurar', { id }).then((d) => { avisa(`${d.feito}.`); r.denovo(); }, falha);
    const lixo = r.dado.lixeira.filter((l) => !l.restaurada);

    // Onda 18 C10: carregar proveniência de uma nota
    const carregaProv = (id: string) => {
        if (!id.trim()) { setProv(null); setProvErro(null); return; }
        setNotaProv(id); setProvErro(null);
        pega<Proveniencia>(`o3/memoria-proveniencia/proveniencia?id=${encodeURIComponent(id)}`)
            .then((p) => { setProv(p); setProvErro(null); })
            .catch((e) => { setProv(null); setProvErro(erroLegivel(e)); });
    };
    // Onda 18 C10: carregar tombstones e correções
    const carregaTombstones = () => pega<{ tombstones: Tombstone[] }>('o3/memoria-proveniencia/tombstones').then((d) => setTombstones(d.tombstones)).catch(falha);
    const carregaCorrecoes = () => pega<{ correcoes: Correcao[] }>('o3/memoria-proveniencia/correcoes').then((d) => setCorrecoes(d.correcoes)).catch(falha);
    // Onda 18 C10: esquecer nota do hub (tombstone)
    const esqueceNota = (id: string) => {
        pega<{ id: string; titulo: string; aviso: string }>(`o3/memoria-proveniencia/esquecer-previa?id=${encodeURIComponent(id)}`)
            // onda 18e (P2-7): o servidor manda o texto (428 com pedido); o diálogo aberto e o clique liberam o token
            .then((p) => doisTempos<{ feito: string }>('o3/memoria-proveniencia/esquecer', { id }, () => confirma({ titulo: `Esquecer a nota "${p.titulo}"?`, linhas: [p.aviso], rotulo: 'Esquecer', perigo: true }))
                .then((d) => { if (!d) return; avisa(`${d.feito}.`); carregaTombstones(); }))
            .catch(falha);
    };
    // Onda 18 C10: restaurar nota do hub (remover tombstone)
    const restauraNota = (tombId: string) => manda<{ feito: string }>('o3/memoria-proveniencia/restaurar', { tombstone: tombId })
        .then((d) => { avisa(`${d.feito}.`); carregaTombstones(); }).catch(falha);
    // Onda 18 C10: propor correção
    const propoeCorrecao = (id: string) => {
        if (!textoCorrecao.trim()) { avisa('Digite o texto corrigido antes de enviar.', true); return; }
        manda<{ feito: string }>('o3/memoria-proveniencia/corrigir', { id, texto: textoCorrecao })
            .then((d) => { avisa(`${d.feito}.`); setTextoCorrecao(''); setCorrigindoNota(null); carregaCorrecoes(); })
            .catch(falha);
    };

    return <section aria-label="De onde veio a memória proposta pelo app" data-memoria-origem className="k-card shrink-0 px-4 py-3 max-h-[50vh] overflow-y-auto">
        <Detalhe rotulo={`De onde veio · ${plural(r.dado.notas.length, 'proposta do app', 'propostas do app')}${lixo.length ? ` · ${lixo.length} na lixeira` : ''}`}>
            <p className="k-meta">O que as conversas do app mandaram para a memória (quarentena), com a conversa e a data. Nota que entrou por outro caminho não tem conversa registrada.</p>
            {!r.dado.notas.length ? <p className="k-meta">Nenhuma conversa do app propôs memória ainda.</p> : <ul>{r.dado.notas.map((n) => <li key={n.chave} data-nota-origem={n.chave} className="k-rowline py-2 text-k-sm">
                <span className="flex flex-wrap items-baseline gap-x-2"><span className={`break-words ${n.esquecida ? 'line-through text-koema-faint' : 'text-koema-text'}`}>{n.titulo}</span>{n.esquecida && <Chip>na lixeira do app</Chip>}</span>
                <span className="k-meta block break-words">veio da conversa <a className="underline" href={`#/conversa/${n.sessao}`}>{n.sessao_titulo || n.sessao.slice(0, 8)}</a>{n.turno ? ` · turno ${n.turno}` : ''} · {quando(n.em)}{n.em ? ` (${ha(n.em)})` : ''}</span></li>)}</ul>}
            {sessoes.length > 0 && <div data-esquecer className="pt-1">
                <p className="k-meta">Esquecer o que veio de uma conversa:</p>
                <div className="flex flex-wrap gap-1.5 mt-1">{sessoes.map(([id, nome]) => <button key={id} className="k-btn k-btn-sm" aria-pressed={previa?.sessao === id} onClick={() => void ve(id)}>{nome}</button>)}</div>
                {previa && <div data-previa-esquecer className="mt-2 px-3 py-2 rounded-k-md border border-koema-line/15 text-k-sm">
                    {previa.saem.length ? <><p className="text-koema-text">Prévia: {plural(previa.saem.length, 'proposta sairia', 'propostas sairiam')} de vista. <b className="font-semibold">Nada saiu ainda.</b></p>
                        <ul className="my-1">{previa.saem.map((n) => <li key={n.chave} className="break-words">· {n.titulo}</li>)}</ul>
                        <p className="k-meta">{r.dado.limite}</p>
                        <div className="mt-1.5 flex justify-end gap-2"><button className="k-btn k-btn-sm" onClick={() => setPrevia(null)}>Cancelar</button><button className="k-btn k-btn-sm k-btn-danger" onClick={() => void esquece(previa.sessao)}>Esquecer…</button></div></>
                        : <p className="text-koema-muted">Nada desta conversa para esquecer (ou já está na lixeira).</p>}
                </div>}
            </div>}
            {lixo.length > 0 && <ul data-lixeira-memoria>{lixo.map((l) => <li key={l.id} className="k-rowline py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-k-sm"><span className="min-w-0 flex-1 text-koema-muted">Na lixeira: {plural(l.notas, 'proposta', 'propostas')} da conversa {l.sessao.slice(0, 10)} · {ha(l.em)}</span><button className="k-btn k-btn-sm" onClick={() => void restaura(l.id)}>Restaurar</button></li>)}</ul>}
        </Detalhe>

        {/* Onda 18 C10: Proveniência de qualquer nota do hub */}
        <Detalhe rotulo="De onde veio uma nota">
            <p className="k-meta">Veja de onde veio qualquer nota: data, marcadores, fonte e histórico de mudanças. Esqueça (dá para restaurar depois) ou proponha uma correção para você revisar.</p>
            <label className="flex items-center gap-2 mt-2 text-k-sm">
                <span className="text-koema-muted shrink-0">ID da nota:</span>
                <input type="text" value={notaProv} onChange={(e) => setNotaProv(e.target.value)} placeholder="ex: feedback_x ou skill_y" className="flex-1 min-w-0 px-2 py-1 rounded-k-sm border border-koema-line/20 bg-transparent text-koema-text" />
                <button className="k-btn k-btn-sm" onClick={() => carregaProv(notaProv)}>Ver</button>
            </label>
            {provErro && <p className="mt-2 text-k-sm text-koema-warn">{provErro}</p>}
            {prov && <div className="mt-2 px-3 py-2 rounded-k-md border border-koema-line/15 text-k-sm">
                <p className="text-koema-text font-medium">{prov.descricao || prov.id}</p>
                <p className="k-meta">Data: {prov.data || 'não registrada'} · Tags: {prov.tags || 'nenhuma'} · Fonte: {prov.origem || 'não declarada'}</p>
                {prov.modificada && <p className="k-meta">Modificada: {quando(prov.modificada)}</p>}
                {prov.git && prov.git.length > 0 && <div className="mt-1.5">
                    <p className="k-meta">Histórico de mudanças (últimas {prov.git.length}):</p>
                    <ul className="ml-3 mt-0.5">{prov.git.map((c, i) => <li key={i} className="k-meta">· {c.data.slice(0, 10)} · {c.autor} · {c.msg} ({c.hash.slice(0, 7)})</li>)}</ul>
                </div>}
                {!prov.git && <p className="k-meta mt-1">Sem histórico de mudanças disponível para esta memória.</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                    <button className="k-btn k-btn-sm k-btn-danger" onClick={() => esqueceNota(prov.id)}>Esquecer esta nota</button>
                    <button className="k-btn k-btn-sm" onClick={() => { setCorrigindoNota(prov.id); setTextoCorrecao(''); }}>Propor correção</button>
                </div>
                {corrigindoNota === prov.id && <div className="mt-2">
                    <textarea value={textoCorrecao} onChange={(e) => setTextoCorrecao(e.target.value)} rows={4} placeholder="Cole aqui o texto corrigido da nota…" className="w-full px-2 py-1 rounded-k-sm border border-koema-line/20 bg-transparent text-koema-text text-k-sm" />
                    <div className="mt-1 flex justify-end gap-2">
                        <button className="k-btn k-btn-sm" onClick={() => setCorrigindoNota(null)}>Cancelar</button>
                        <button className="k-btn k-btn-sm" onClick={() => propoeCorrecao(prov.id)}>Enviar para revisão</button>
                    </div>
                </div>}
            </div>}
        </Detalhe>

        {/* Onda 18 C10: Tombstones ativos */}
        <Detalhe rotulo={`Notas esquecidas · ${tombstones.length}`}>
            <p className="k-meta">Notas que sumiram da tela mas continuam guardadas na memória. Restaurar traz a nota de volta.</p>
            <button className="k-btn k-btn-sm mt-1" onClick={carregaTombstones}>Recarregar lista</button>
            {tombstones.length === 0 ? <p className="k-meta mt-1">Nenhuma nota esquecida.</p> : <ul className="mt-1">{tombstones.map((t) => <li key={t.id} className="k-rowline py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-k-sm">
                <span className="min-w-0 flex-1 text-koema-muted">{t.nota} · {quando(t.em)}{t.motivo ? ` · ${t.motivo}` : ''}</span>
                <button className="k-btn k-btn-sm" onClick={() => restauraNota(t.id)}>Restaurar</button>
            </li>)}</ul>}
        </Detalhe>

        {/* Onda 18 C10: Correções propostas */}
        <Detalhe rotulo={`Correções propostas · ${correcoes.length}`}>
            <p className="k-meta">Propostas de nova versão que esperam a sua revisão antes de entrar na memória.</p>
            <button className="k-btn k-btn-sm mt-1" onClick={carregaCorrecoes}>Recarregar lista</button>
            {correcoes.length === 0 ? <p className="k-meta mt-1">Nenhuma correção proposta.</p> : <ul className="mt-1">{correcoes.map((c) => <li key={c.id} className="k-rowline py-1.5 text-k-sm">
                <span className="block text-koema-text">{c.titulo}</span>
                <span className="k-meta">{c.nota} · {quando(c.em)}</span>
            </li>)}</ul>}
        </Detalhe>
    </section>;
}