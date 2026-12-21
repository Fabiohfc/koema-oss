import { useState } from 'react';
import { useRota, manda, doisTempos, erroLegivel } from './api';
import { confirma, avisa } from './kit';
import { CartaoVerificacao, type CartaoConexao } from './ConexoesFluxo';
import EscolherPacote from './EscolherPacote';
import { prepararMcpDePacote, prepararColegaDePacote } from './passagensDePacote';

type Verificacao = { veredito: string; cartao: CartaoConexao };
type DecisaoPendente = { tipo: string; nome: string; explicacao: string; bloco?: unknown; exato?: string };
type Origem = { plugin: string; versao: string; hash: string; decisoes?: DecisaoPendente[] };
type Item = { tipo: string; nome: string; descricao: string; exato: string; sha: string; recusado?: boolean; legada?: boolean; motivo?: string; procedencia?: Origem; versoes?: { sha: string; exato: string }[] };
type Proposta = { id: string; tipo: string; nome: string; exato: string; antes: string; recusado: boolean; verificacao: Verificacao; diff: { linhas: { t: string; s: string }[] } };
type Previa = { id: string; sha: string; itens: Item[]; procedencia: Origem; verificacao: Verificacao; ignorados: string[]; decisoes: DecisaoPendente[] };
type Estado = { itens: Item[]; grupos: Record<string, Origem>; propostas: Proposta[]; mods?: { nome: string; versoes: { sha: string }[] }[] };
const campo = 'w-full min-w-0 px-3 py-2 rounded-k-sm bg-koema-line/[0.07] text-koema-text';
const pergunta = (resumo: string) => confirma({ titulo: 'Conferir o texto', linhas: resumo.split('\n'), rotulo: 'Confirmar alteração', perigo: true });
const textoDoCorpo = (s: string) => s.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
const rotulo: Record<string, string> = { skill: 'Habilidade', command: 'Comando', agent: 'Colega', mod: 'Mod' };

function DecisoesPendentes({ decisoes }: { decisoes: DecisaoPendente[] }) {
    if (!decisoes.length) return null;
    return <div aria-label="Precisa da sua decisão" className="space-y-2"><h4 className="font-medium">Precisa da sua decisão</h4>{decisoes.map((d, n) => <article key={n} className="k-card p-3 space-y-2"><p>{d.nome}: {d.explicacao}</p>
        {d.tipo === 'mcp' ? <button className="k-btn" onClick={() => { prepararMcpDePacote(d.bloco); location.hash = '/config/conectores'; }}>Rever conexão {d.nome}</button> : <><button className="k-btn" onClick={() => avisa('Hooks com código não são suportados nesta versão.')}>Ver limite desta versão</button>{d.exato && <details className="k-detalhe"><summary>Detalhe técnico</summary><pre className="whitespace-pre-wrap break-words">{d.exato}</pre></details>}</>}
    </article>)}</div>;
}

/** `aba` é controlada por quem chama (a tela Mods, pela aba de página): plugin · skills · propostas · exportar. */
export default function ConteudosPessoais({ aba }: { aba: 'plugin' | 'skills' | 'propostas' | 'exportar' }) {
    const estado = useRota<Estado>('mods/conteudos', 5000);
    const [pre, setPre] = useState<Previa | null>(null), [origem, setOrigem] = useState(''), [tipo, setTipo] = useState('pasta');
    const [nome, setNome] = useState(''), [descricao, setDescricao] = useState(''), [corpo, setCorpo] = useState(''), [base, setBase] = useState<string | null>(null);
    const [leitura, setLeitura] = useState<{ exato: string; verificacao: Verificacao } | null>(null);
    const [ocupado, setOcupado] = useState(false), [erro, setErro] = useState(''), [terceiros, setTerceiros] = useState(false);
    const age = async (fn: () => Promise<void>) => { setErro(''); setOcupado(true); try { await fn(); } catch (e) { setErro(erroLegivel(e)); } finally { setOcupado(false); } };
    const agir = async (acao: string, c: Record<string, unknown>) => { const r = await doisTempos<{ feito: string }>(`mods/conteudos/${acao}`, c, pergunta); if (r) { avisa(r.feito); estado.denovo(); return true; } return false; };
    const editar = (i?: Item) => { setNome(i?.nome ?? ''); setDescricao(i?.descricao ?? ''); setCorpo(i ? textoDoCorpo(i.exato) : ''); setBase(i?.sha ?? null); setLeitura(null); };
    const atual = estado.dado?.itens.find((i) => i.tipo === 'skill' && i.nome === nome);
    return <section aria-label="Seus conteúdos" data-conteudos className="space-y-4">
        {aba === 'plugin' && <div data-plugin-importacao className="space-y-3">
            <p className="text-koema-muted">Traga um plugin Claude Code. Habilidades, comandos e colegas entram como textos do app. Conexões precisam de uma decisão separada.</p>
            {!pre && <><EscolherPacote<Previa> formato="plugin" recebeu={setPre} ocupado={ocupado} />
                <details className="k-detalhe"><summary>Colar caminho do plugin</summary><form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void age(async () => setPre(await manda<Previa>('mods/conteudos/previa', { [tipo]: origem }))); }}>
                    <label>Tipo de origem<select className={campo} value={tipo} onChange={(e) => setTipo(e.target.value)}><option value="pasta">Pasta</option><option value="zip">Arquivo .zip</option></select></label>
                    <label>Caminho do plugin<input className={campo} value={origem} onChange={(e) => setOrigem(e.target.value)} /></label><button className="k-btn" disabled={ocupado || !origem}>Conferir plugin</button>
                </form></details></>}
            {pre && <section aria-label="Conferência do plugin" data-plugin-revisao className="space-y-3">
                <CartaoVerificacao cartao={pre.verificacao.cartao} />
                <ul className="space-y-2">{pre.itens.map((i, n) => <li key={`${i.tipo}:${i.nome}:${n}`} data-plugin-item data-recusado={i.recusado ? 'sim' : 'nao'} className="k-card p-3 break-words">
                    <strong>{rotulo[i.tipo]}: {i.nome}</strong><p>{i.recusado ? `Recusado: ${i.motivo}` : i.tipo === 'command' ? `Acrescenta o comando /${i.nome}.` : i.tipo === 'agent' ? 'Disponível como colega de texto. Não entra na Sala automaticamente.' : 'Será importado como texto.'}</p>
                    <details className="k-detalhe"><summary>O que o modelo vai ler</summary><pre className="whitespace-pre-wrap break-words" data-texto-exato>{i.exato}</pre></details>
                </li>)}</ul>
                <DecisoesPendentes decisoes={pre.decisoes} />
                <details className="k-detalhe"><summary>Detalhe técnico</summary><p>{pre.procedencia.plugin} · {pre.procedencia.versao} · {pre.sha}</p><p>Arquivos ignorados, nunca instalados: {pre.ignorados.join(', ') || 'nenhum'}</p></details>
                <div className="flex flex-wrap gap-2">{pre.itens.some((i) => !i.recusado) && <button className="k-btn" disabled={ocupado} onClick={() => void age(async () => { if (await agir('importar', { id: pre.id, sha: pre.sha })) setPre(null); })}>Importar itens aceitos…</button>}
                    <button className="k-btn k-btn-ghost" disabled={ocupado} onClick={() => void age(async () => { await manda('mods/conteudos/descartar', { id: pre.id }); setPre(null); })}>Descartar plugin</button></div>
            </section>}
            {Object.entries(estado.dado?.grupos ?? {}).map(([id, g]) => <article key={id} data-plugin-grupo className="k-card p-3 space-y-2"><p>{g.plugin} · versão {g.versao}</p><DecisoesPendentes decisoes={g.decisoes ?? []} /><details className="k-detalhe"><summary>Detalhe técnico</summary><p className="break-all">sha256 {g.hash}</p></details><button className="k-btn" disabled={ocupado} onClick={() => void age(async () => { await agir('removerGrupo', { grupo: id }); })}>Remover grupo…</button></article>)}
            {!!estado.dado?.itens.filter((i) => i.tipo === 'agent').length && <section aria-label="Colegas dos plugins" className="space-y-2"><h4 className="font-medium">Colegas disponíveis</h4>{estado.dado.itens.filter((i) => i.tipo === 'agent').map((i) => <article className="k-card p-3" key={i.nome}><p>{i.nome}: {i.descricao}</p><p className="k-meta">Papel de texto disponível à conversa. Escolha um motor antes de cadastrar na Sala.</p><button className="k-btn" onClick={() => { prepararColegaDePacote(i.nome, i.exato); location.hash = '/agentes/sala/novo'; }}>Preparar colega {i.nome}</button></article>)}</section>}
        </div>}
        {aba === 'skills' && <div data-skill-editor className="space-y-3">
            <p className="text-koema-muted">Escreva uma habilidade para a conversa. Cada alteração guarda a versão anterior.</p>
            {/* D1021: as habilidades desta máquina (legadas, centenas no arsenal) ficam recolhidas; as próprias e o formulário vêm primeiro. */}
            <div className="flex flex-wrap gap-2"><button className="k-btn" onClick={() => editar()}>Nova habilidade</button>{estado.dado?.itens.filter((i) => i.tipo === 'skill' && !i.legada).map((i) => <button className="k-btn" key={i.nome} onClick={() => editar(i)}>Editar {i.nome}</button>)}</div>
            {!!estado.dado?.itens.some((i) => i.tipo === 'skill' && i.legada) && <details className="k-detalhe" data-legadas><summary>Habilidades desta máquina ({estado.dado.itens.filter((i) => i.tipo === 'skill' && i.legada).length})</summary><div className="flex flex-wrap gap-2 mt-2">{estado.dado.itens.filter((i) => i.tipo === 'skill' && i.legada).map((i) => <button className="k-btn" key={i.nome} onClick={() => editar(i)}>Editar {i.nome}</button>)}</div></details>}
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void age(async () => setLeitura(await manda('mods/conteudos/conferirSkill', { nome, descricao, corpo }))); }}>
                <label className="block">Nome da habilidade<input className={campo} value={nome} readOnly={base !== null} onChange={(e) => { setNome(e.target.value); setLeitura(null); }} maxLength={32} required /></label>
                <label className="block">Descrição<input className={campo} value={descricao} onChange={(e) => { setDescricao(e.target.value); setLeitura(null); }} maxLength={300} required /></label>
                <label className="block">Texto da habilidade<textarea className={campo} rows={8} value={corpo} onChange={(e) => { setCorpo(e.target.value); setLeitura(null); }} maxLength={60000} required /></label>
                <button className="k-btn" disabled={ocupado || !nome || !corpo}>Conferir habilidade</button>
            </form>
            {leitura && <section aria-label="Conferência da habilidade" data-skill-revisao className="space-y-2"><CartaoVerificacao cartao={leitura.verificacao.cartao} /><h4>O que o modelo vai ler</h4><pre data-skill-exato className="whitespace-pre-wrap break-words k-card p-3">{leitura.exato}</pre>
                {leitura.verificacao.veredito !== 'nao_ligo' && <button className="k-btn" disabled={ocupado} onClick={() => void age(async () => { if (await agir('salvarSkill', { nome, descricao, corpo, base })) { setLeitura(null); editar(); } })}>Salvar habilidade…</button>}</section>}
            {!!atual?.versoes?.length && <section aria-label="Versões anteriores" className="space-y-2"><h4>Versões anteriores</h4>{atual.versoes.map((v, n) => <p key={`${v.sha}:${n}`}><button className="k-btn" disabled={ocupado} onClick={() => void age(async () => { if (await agir('restaurar', { tipo: 'skill', nome, versao: v.sha })) editar(); })}>Restaurar versão {n + 1}…</button><span className="k-meta ml-2">{v.sha.slice(0, 12)}</span></p>)}</section>}
        </div>}
        {aba === 'propostas' && <section aria-label="Propostas de ajuste" data-ajustes className="space-y-3"><p className="text-koema-muted">A conversa pode propor mudanças às suas habilidades e aos seus mods. Você confere e decide aqui.</p>
            {!estado.dado?.propostas.length && <p>Nenhuma proposta aguardando decisão.</p>}
            {estado.dado?.propostas.map((p) => <article data-ajuste key={p.id} className="k-card p-3 space-y-2"><h4>{rotulo[p.tipo]}: {p.nome}</h4><CartaoVerificacao cartao={p.verificacao.cartao} /><pre data-ajuste-diff className="whitespace-pre-wrap break-words">{p.diff.linhas.map((l) => `${l.t} ${l.s}`).join('\n')}</pre><details className="k-detalhe"><summary>Antes e depois, texto exato</summary><p>Antes</p><pre className="whitespace-pre-wrap break-words">{p.antes}</pre><p>Depois</p><pre className="whitespace-pre-wrap break-words">{p.exato}</pre></details>
                {!p.recusado && <button className="k-btn" disabled={ocupado} onClick={() => void age(async () => { await agir('aplicar', { id: p.id }); })}>Aplicar proposta…</button>}<button className="k-btn k-btn-ghost" disabled={ocupado} onClick={() => void age(async () => { await manda('mods/conteudos/descartarProposta', { id: p.id }); estado.denovo(); })}>Descartar proposta</button></article>)}
            {estado.dado?.itens.filter((i) => i.versoes?.length).map((i) => <button key={`${i.tipo}:${i.nome}`} className="k-btn" disabled={ocupado} onClick={() => void age(async () => { await agir('restaurar', { tipo: i.tipo, nome: i.nome, versao: i.versoes!.at(-1)!.sha }); })}>Desfazer alteração de {i.nome}…</button>)}
            {estado.dado?.mods?.filter((m) => m.versoes.length).map((m) => <div key={m.nome} className="space-y-2"><button className="k-btn" disabled={ocupado} onClick={() => void age(async () => { await agir('restaurar', { tipo: 'mod', nome: m.nome, versao: m.versoes[0].sha }); })}>Desfazer alteração de {m.nome}…</button><details className="k-detalhe"><summary>Versões anteriores de {m.nome}</summary>{m.versoes.map((v) => <button key={v.sha} className="k-btn" disabled={ocupado} onClick={() => void age(async () => { await agir('restaurar', { tipo: 'mod', nome: m.nome, versao: v.sha }); })}>Restaurar {v.sha.slice(0, 8)}…</button>)}</details></div>)}
        </section>}
        {aba === 'exportar' && <section data-exportar className="space-y-3"><p>Leve seus mods e habilidades para outro computador em um único .zip.</p><p className="k-meta">Só textos e descrições do pacote. Conteúdos de plugins ficam de fora até você marcar abaixo.</p>
            <label className="flex gap-2"><input type="checkbox" checked={terceiros} onChange={(e) => setTerceiros(e.target.checked)} />Incluir também textos de plugins de outras pessoas, mesmo sem licença informada</label>
            <button className="k-btn" disabled={ocupado} onClick={() => void age(async () => {
                const r = await manda<{ base64: string; nome: string }>('mods/conteudos/exportar', { incluirTerceiros: terceiros });
                const b = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0)), url = URL.createObjectURL(new Blob([b], { type: 'application/zip' }));
                const a = document.createElement('a'); a.href = url; a.download = r.nome; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
            })}>Exportar meu pacote</button>
        </section>}
        {(erro || estado.erro) && <p role="alert" className="text-koema-danger break-words">{erro || estado.erro}</p>}
    </section>;
}
