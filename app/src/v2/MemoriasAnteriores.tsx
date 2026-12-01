// r23 · Memórias anteriores: antes moravam no primeiro uso (passo "memorias"); agora são uma seção de Configurações, a qualquer hora.
// A lógica é a mesma (varredura, prévia, importação com confirmação em dois tempos, desfazer, habilidades e colegas); o servidor
// (servidor/importacao/rotas_memoria.mjs) já era independente do guia.
import { useCallback, useEffect, useState } from 'react';
import { pega, manda, doisTempos, erroLegivel } from './api';
import type { ReactNode } from 'react';
import { Detalhe, confirma } from './kit';
import BuscaMemoriasComputador from './primeira/BuscaMemoriasComputador';
import type { FonteMemoria, ImportacaoMemoria, PacoteHabilidades, PreviaMemoria } from './primeira/api';

const Erro = ({ children }: { children: ReactNode }) => (children ? <p role="alert" className="text-k-sm text-koema-danger break-words">{children}</p> : null);

/** Conserto 4: skills/agentes do Claude Code importados como HABILIDADES DO APP, pelo importador de plugins que já existe
 *  (servidor/mods/conteudos.mjs) — não como nota de texto. Mesma varredura de risco daquele importador (`analisarPlugin`,
 *  reaproveitada no servidor); aqui só decido e mando o pacote pronto para a rota real. */
function HabilidadesClaudeCode({ fonte }: { fonte: FonteMemoria }) {
    const [pacote, setPacote] = useState<PacoteHabilidades | null>(null), [ocupado, setOcupado] = useState(false), [feito, setFeito] = useState<{ importados: number; recusados: number } | null>(null), [erro, setErro] = useState('');
    const olhar = async () => { setOcupado(true); setErro(''); try { setPacote(await pega<PacoteHabilidades>(`h/memoria-fontes/habilidades-pacote?fonte=${fonte.id}`)); } catch (x) { setErro(erroLegivel(x)); } finally { setOcupado(false); } };
    const importar = async () => {
        if (!pacote?.zipBase64) return;
        setOcupado(true); setErro('');
        try {
            // Mesma rota real do app: enviar o zip devolve a prévia oficial (sem confirmação — é só leitura/conferência); importar grava de verdade (com confirmação).
            const previa = await manda<{ id: string; sha: string; itens: { recusado: boolean }[] }>('mods/conteudos/enviar', { parte: pacote.zipBase64, indice: 0, final: true, formato: 'plugin' });
            const aprovados = previa.itens.filter((i) => !i.recusado).length, recusados = previa.itens.length - aprovados;
            const r = await doisTempos<{ feito: string }>('mods/conteudos/importar', { id: previa.id, sha: previa.sha },
                (resumo) => confirma({ titulo: 'Importar como habilidades do app?', linhas: resumo.split('\n'), rotulo: 'Importar' }));
            if (r) setFeito({ importados: aprovados, recusados });
        } catch (x) { setErro(erroLegivel(x)); } finally { setOcupado(false); }
    };
    // TIME-PORTATIL 1.1.4 · item 4: agentes também viram colegas da Sala (responde o motor local; sem permissão de ler/gravar).
    const [colegas, setColegas] = useState<{ salvos: string[]; pulados: { nome: string; motivo: string }[] } | null>(null);
    const trazerColegas = async () => {
        setOcupado(true); setErro('');
        try {
            const r = await doisTempos<{ salvos: string[]; pulados: { nome: string; motivo: string }[] }>('h/memoria-fontes/importar-colegas', { fonte: fonte.id },
                (resumo) => confirma({ titulo: 'Trazer como colegas da Sala?', linhas: resumo.split('\n'), rotulo: 'Trazer' }));
            if (r) setColegas(r);
        } catch (x) { setErro(erroLegivel(x)); } finally { setOcupado(false); }
    };
    return <div className="k-card !py-3 space-y-2">
        <p className="text-koema-text font-semibold">{fonte.programa}</p>
        <p className="k-meta">{fonte.notas_estimadas} {fonte.notas_estimadas === 1 ? 'encontrada' : 'encontradas'}.</p>
        {!pacote && !feito && <button className="k-btn" disabled={ocupado} onClick={() => void olhar()}>{ocupado ? 'Olhando…' : 'Ver o que há'}</button>}
        {pacote && !feito && (pacote.vazio ? <p className="k-meta">Nenhuma com nome no padrão do app; nada para importar.</p> : <>
            <p className="text-koema-text">{pacote.itens.filter((i) => !i.recusado).length} {pacote.itens.filter((i) => !i.recusado).length === 1 ? 'pronta' : 'prontas'} para importar{pacote.itens.some((i) => i.recusado) ? `; ${pacote.itens.filter((i) => i.recusado).length} recusada(s) pela conferência` : ''}.</p>
            {pacote.ignorados.length > 0 && <Detalhe rotulo="Detalhe técnico"><p className="k-meta">Fora do padrão de nome do app: {pacote.ignorados.join(', ')}.</p></Detalhe>}
            <button className="k-btn k-btn-primary" disabled={ocupado || !pacote.itens.some((i) => !i.recusado)} onClick={() => void importar()}>{ocupado ? 'Importando…' : 'Importar como habilidades do app'}</button>
        </>)}
        {fonte.id === 'claude_agents' && pacote && !pacote.vazio && !colegas && <button className="k-btn" disabled={ocupado || !pacote.itens.some((i) => !i.recusado)} onClick={() => void trazerColegas()}>{ocupado ? 'Trazendo…' : 'Trazer como colegas da Sala'}</button>}
        {colegas && <p className="text-koema-text" role="status">{colegas.salvos.length} {colegas.salvos.length === 1 ? 'colega novo' : 'colegas novos'} na Sala{colegas.pulados.length ? `; ${colegas.pulados.length} ficou(aram) de fora: ${colegas.pulados.map((x) => `${x.nome} (${x.motivo})`).join(', ')}` : ''}.</p>}
        {feito && <p className="text-koema-text" role="status">Trouxe {feito.importados} {feito.importados === 1 ? 'habilidade' : 'habilidades'}{feito.recusados ? `; ${feito.recusados} ficou(aram) de fora pela conferência` : ''}. Você encontra em Configurações › Extensões.</p>}
        <Erro>{erro}</Erro>
    </div>;
}

/** Passo novo (onda 29b): memórias de agentes e de Koema de versões anteriores, achadas no mapeamento do computador. UM
 *  botão principal (importar o que está marcado); "Agora não" é a saída discreta. Cada importação passa por confirmação
 *  forte e mostra o que foi recusado (credencial) ou posto em quarentena (texto com cara de instrução) antes de gravar. */
function MemoriasEncontradas({ fontes: conhecidas, aoContinuar }: { fontes: FonteMemoria[]; aoContinuar?: () => void }) {
    const [encontradas, setEncontradas] = useState<FonteMemoria[]>([]);
    const receberFontes = useCallback((novas: FonteMemoria[]) => setEncontradas(novas), []);
    const fontes = [...new Map([...conhecidas, ...encontradas].map(fonte => [fonte.caminho, fonte])).values()];
    const [visiveis, setVisiveis] = useState(100);
    // Skills/agentes do Claude Code têm seção própria (viram habilidades do app, não nota de texto) — fora da lista de notas.
    const conferidas = fontes.filter((f) => f.existe && f.formato === 'conferido' && !['claude_skills', 'claude_agents'].includes(f.id));
    const habilidades = fontes.filter((f) => f.existe && f.notas_estimadas > 0 && ['claude_skills', 'claude_agents'].includes(f.id));
    const [marcadas, setMarcadas] = useState<Set<string>>(new Set(conferidas.filter((f) => f.notas_estimadas > 0).map((f) => f.id)));
    const [previa, setPrevia] = useState<PreviaMemoria | null>(null), [resultado, setResultado] = useState<ImportacaoMemoria | null>(null);
    const [ocupado, setOcupado] = useState(false), [erro, setErro] = useState(''), [desfeito, setDesfeito] = useState(false);
    const alternar = (id: string) => setMarcadas((m) => { const n = new Set(m); n.has(id) ? n.delete(id) : n.add(id); return n; });
    const importar = async () => {
        setOcupado(true); setErro(''); setResultado(null);
        try {
            const fontesEscolhidas = [...marcadas];
            const p = await manda<PreviaMemoria>('h/memoria-fontes/previa', { fontes: fontesEscolhidas }); setPrevia(p);
            const r = await doisTempos<ImportacaoMemoria>('h/memoria-fontes/importar', { fontes: fontesEscolhidas },
                (resumo) => confirma({ titulo: 'Importar estas memórias?', linhas: resumo.split('\n'), rotulo: 'Importar' }));
            if (r) setResultado(r);
        } catch (x) { setErro(erroLegivel(x)); } finally { setOcupado(false); }
    };
    const desfazer = async () => {
        if (!resultado?.lote) return;
        setErro('');
        try { const r = await doisTempos<{ feito: string }>('h/memoria-fontes/desfazer', { lote: resultado.lote }, (resumo) => confirma({ titulo: 'Desfazer esta importação?', linhas: [resumo], rotulo: 'Desfazer', perigo: true })); if (r) setDesfeito(true); }
        catch (x) { setErro(erroLegivel(x)); }
    };
    if (!fontes.length || (!conferidas.length && !habilidades.length)) return <div className="space-y-3"><BuscaMemoriasComputador aoEncontrar={receberFontes} /><div className="k-card !py-3 space-y-2"><p className="text-koema-text">Não encontrei memórias importáveis nas pastas conhecidas. Isso não significa que não existam em outros locais: você pode ampliar a busca ou continuar sem importar agora.</p>
        {aoContinuar && <div className="flex justify-end"><button className="k-btn k-btn-primary" onClick={aoContinuar}>Continuar</button></div>}</div></div>;
    return <div className="space-y-3" data-memorias>
        <BuscaMemoriasComputador aoEncontrar={receberFontes} />
        {conferidas.length > 0 && <ul className="k-card divide-y divide-koema-line/[0.07]">{conferidas.slice(0, visiveis).map((f) => <li key={f.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-3">
            <input type="checkbox" id={`fonte-${f.id}`} checked={marcadas.has(f.id)} onChange={() => alternar(f.id)} disabled={ocupado || !!resultado} className="mt-1 shrink-0" />
            <div className="min-w-0 flex-1"><label htmlFor={`fonte-${f.id}`} className="block cursor-pointer"><p className="text-koema-text font-semibold">{f.programa}</p>
                <p className="k-meta">{f.tipo === 'registro_agente' ? 'Registro de conversa encontrado; o conteúdo será conferido na prévia' : f.notas_estimadas > 0 ? `cerca de ${f.notas_estimadas} ${f.notas_estimadas === 1 ? 'nota encontrada' : 'notas encontradas'}` : 'encontrado, mas vazio'}</p></label>
                {/* Fora do <label>: um <details> dentro do alvo de clique do checkbox marcaria/desmarcaria a fonte ao só abrir o detalhe. */}
                <Detalhe rotulo="Detalhe técnico" className="mt-1"><p className="k-meta break-all">{f.caminho}</p></Detalhe></div>
        </li>)}</ul>}
        {conferidas.length > visiveis && <button className="k-btn" onClick={() => setVisiveis(valor => valor + 100)}>Mostrar mais fontes ({conferidas.length - visiveis} restantes)</button>}
        {fontes.some((f) => f.existe && f.formato === 'nao_conferido') && <p className="k-meta">Também vi {fontes.filter((f) => f.existe && f.formato === 'nao_conferido').map((f) => f.programa).join(', ')} neste computador, mas ainda não confiro esse formato para importar com segurança. Nada foi lido deles.</p>}
        {conferidas.length > 0 && !resultado && <div className="flex flex-wrap items-center gap-2">
            <button className="k-btn k-btn-primary" disabled={ocupado || !marcadas.size} onClick={() => void importar()}>{ocupado ? 'Lendo e conferindo…' : 'Importar o que está marcado'}</button>
            {aoContinuar && <button className="k-btn k-btn-ghost" disabled={ocupado} onClick={aoContinuar}>Agora não</button>}
        </div>}
        <Erro>{erro}</Erro>
        {previa && !resultado && ocupado && <p className="k-meta" role="status">Conferindo {previa.aceitas + previa.quarentena} notas…</p>}
        {resultado && <div className="k-card !py-3 space-y-1.5" role="status" data-resultado-memoria>
            <p className="text-koema-text">{desfeito ? 'Desfeito: nenhuma dessas notas ficou.' : <>Trouxe {resultado.importadas} {resultado.importadas === 1 ? 'nota sua' : 'notas suas'}{resultado.quarentena ? `; ${resultado.quarentena} ficou(aram) de fora porque tinha(m) instrução escondida` : ''}{resultado.recusadas_credencial ? `; ${resultado.recusadas_credencial} arquivo(s) com credencial nunca foram lidos` : ''}.</>}</p>
            {!desfeito && resultado.lote && <button className="k-btn" onClick={() => void desfazer()}>Desfazer esta importação</button>}
            {!desfeito && aoContinuar && <div className="flex justify-end"><button className="k-btn k-btn-primary" onClick={aoContinuar}>Continuar</button></div>}
        </div>}
        {habilidades.length > 0 && <div className="space-y-2"><p className="k-label">Habilidades e colegas que você já tinha</p>
            {habilidades.map((f) => <HabilidadesClaudeCode key={f.id} fonte={f} />)}</div>}
        {aoContinuar && conferidas.length === 0 && habilidades.length > 0 && <div className="flex justify-end"><button className="k-btn k-btn-primary" onClick={aoContinuar}>Continuar</button></div>}
    </div>;
}

/** Seção de Configurações › Dados e sistema › Memórias anteriores. */
export default function MemoriasAnteriores() {
    // As fontes já conhecidas chegam ANTES de a lista aparecer: o estado inicial das caixas marcadas é calculado a partir delas.
    const [conhecidas, setConhecidas] = useState<FonteMemoria[] | null>(null), [erroMapa, setErroMapa] = useState('');
    useEffect(() => { void pega<{ fontes: FonteMemoria[] }>('h/memoria-fontes/mapa').then((r) => setConhecidas(r.fontes || []), (x) => { setErroMapa(erroLegivel(x)); setConhecidas([]); }); }, []);
    return <div className="space-y-3">
        <p className="k-meta">Se você já usou a Koema ou outro agente neste computador, daqui dá para trazer as memórias e as habilidades de antes. Nada é importado sem eu te mostrar antes, e dá para desfazer.</p>
        {conhecidas === null ? <p className="k-meta" role="status">Procurando…</p> : <>{erroMapa && <Erro>{`Não consegui ler a lista de fontes conhecidas: ${erroMapa}. Use "Procurar no computador" abaixo.`}</Erro>}<MemoriasEncontradas fontes={conhecidas} /></>}
    </div>;
}
