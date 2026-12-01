// Onda 19d (seção 10) · Cofre: todos os segredos que o app guarda (chaves de fonte, credenciais de conector, credenciais de conexão MCP),
// num lugar só. Direção: para o dono conferir o que está guardado e de quem é; a ação em destaque é trocar. A tela mostra NOME e DATAS;
// o valor nunca vem do servidor. O valor novo, ao trocar, é lido do campo no envio e o campo é esvaziado (não entra em estado nem em
// armazenamento do navegador). O relatório de arquivos soltos é só leitura: caminho, tamanho e permissão, nunca o conteúdo.
import { useRef, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useRota, doisTempos, erroLegivel, ha, plural, bytes } from './api';
import { Chip, Esqueleto, Vazio, Campo, Detalhe, avisa, confirma } from './kit';

interface Entrada { escopo: string; escopo_nome: string; id: string; dono: string | null; criado: string | null; usado: string | null; trocado: string | null }
interface Lista { cofre: { nome: string; simulado: boolean; indisponivel: boolean }; entradas: Entrada[]; nota: string }
interface Soltos { lugares: string[]; achados: { caminho: string; servico: string; motivo: string; bytes: number; permissao: string; outros_leem: boolean; mudado: string }[]; passos: string[]; nota: string }
const quando = (t: string | null, nunca: string) => (t ? ha(Date.parse(t)) : nunca);
const pergunta = (titulo: string, rotulo: string) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo, perigo: true });

export default function Cofre() {
    const r = useRota<Lista>('fontes/cofre/lista'), s = useRota<Soltos>('fontes/cofre/soltos'), [troca, setTroca] = useState(''), [erro, setErro] = useState(''), novo = useRef<HTMLInputElement>(null);
    if (!r.dado) return r.erro ? <Vazio erro titulo="Sem o cofre" sub="O serviço local não respondeu." acao={<button className="k-btn" onClick={r.denovo}>Tentar de novo</button>} /> : <Esqueleto linhas={3} oQue="o cofre" />;
    const { cofre, entradas } = r.dado, chave = (e: Entrada) => `${e.escopo}:${e.id}`;
    const trocar = async (e: Entrada) => {
        setErro('');
        try {
            const d = await doisTempos<{ feito: string }>('fontes/cofre/trocar', { escopo: e.escopo, id: e.id, segredo: novo.current?.value || '' }, pergunta(`Trocar o segredo de ${e.dono || e.id}?`, 'Trocar'));
            if (!d) return;
            if (novo.current) novo.current.value = '';
            setTroca(''); avisa(`${d.feito}.`); r.denovo();
        } catch (x) { setErro(erroLegivel(x)); }
    };
    const revogar = (e: Entrada) => doisTempos<{ feito: string }>('fontes/cofre/revogar', { escopo: e.escopo, id: e.id }, pergunta(`Revogar o segredo de ${e.dono || e.id}?`, 'Revogar'))
        .then((d) => { if (d) { avisa(`${d.feito}.`); r.denovo(); } }, (x) => avisa(`Não deu: ${erroLegivel(x)}.`, true));
    return <div data-cofre-tela className="space-y-6">
        <p className="text-k-sm text-koema-muted">Tudo o que o app guarda em segredo mora aqui: chaves de fonte de modelo, credenciais de conector e de conexão. A tela mostra o nome e as datas; o valor nunca volta para ela.</p>
        <div className="flex flex-wrap items-center gap-2" data-cofre-onde>
            <KeyRound size={16} className="shrink-0 text-koema-accent" aria-hidden />
            <span className="text-k-sm text-koema-text">{cofre.nome}</span>
            {cofre.simulado && <Chip tom="ambar">cofre de teste: some ao reiniciar</Chip>}
            {cofre.indisponivel && <Chip tom="vermelho">indisponível: nada é guardado</Chip>}
        </div>
        {/* onda30e (item 4 da auditoria onda29d): o número aqui e o número da seção de arquivos soltos, abaixo, não podiam se contradizer
            na mesma tela ("Nenhum segredo guardado" ao lado de uma lista de achados) — agora os dois são frases do mesmo formato, uma
            olhando o cofre do app, a outra olhando o disco; nenhuma promete o que a outra decide. */}
        <p data-cofre-contagem className="text-k-sm text-koema-text">No cofre do app: <b className="font-semibold">{entradas.length}</b>{entradas.length === 0 ? '.' : ` ${plural(entradas.length, 'segredo guardado', 'segredos guardados')}.`}</p>
        {entradas.length === 0 ? <div data-cofre-vazio className="rounded-k-lg border border-dashed border-koema-line/25 px-4 py-10 text-center">
            <p className="text-k-md font-medium text-koema-text">Nenhum segredo guardado ainda</p>
            <p className="mt-1 text-k-sm text-koema-muted">Quando você cadastrar uma chave, ela aparece aqui pelo nome.</p>
            <a href="#/config/contas" className="k-btn k-btn-primary mt-4 inline-flex">Cadastrar uma chave</a>
        </div> : <ul aria-label="Segredos guardados" className="k-card px-4">
            {entradas.map((e) => <li key={chave(e)} data-segredo={chave(e)} className="k-rowline py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className="min-w-0 flex-1 basis-[220px]">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium text-koema-text break-words">{e.dono || e.id}</span><Chip>{e.escopo_nome}</Chip></span>
                        <span className="k-meta block break-words">{e.criado ? `guardado ${quando(e.criado, '')}` : 'guardado antes de o app registrar datas'} · {e.usado ? `usado ${quando(e.usado, '')}` : 'sem uso registrado'} · {e.trocado ? `trocado ${quando(e.trocado, '')}` : 'nunca trocado'}</span>
                    </span>
                    <button className="k-btn k-btn-sm" aria-expanded={troca === chave(e)} onClick={() => { setErro(''); setTroca(troca === chave(e) ? '' : chave(e)); }}>Trocar…</button>
                    <button className="k-btn k-btn-sm k-btn-danger" onClick={() => void revogar(e)}>Revogar</button>
                </div>
                {troca === chave(e) && <form className="mt-2.5 flex flex-wrap items-end gap-2.5" onSubmit={(x) => { x.preventDefault(); void trocar(e); }}>
                    <div className="min-w-0 flex-1 basis-[240px]"><Campo rotulo={e.escopo === 'conector' ? 'Senha nova' : 'Valor novo'} dica="Vai direto para o cofre, por cima do antigo, e não volta para a tela. Emita o valor novo no serviço antes.">
                        <input ref={novo} type="password" autoComplete="off" spellCheck={false} autoFocus aria-label={`Valor novo do segredo de ${e.dono || e.id}`} maxLength={400} className="w-full h-8 px-2 mt-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent" /></Campo></div>
                    <button type="submit" className="k-btn k-btn-sm k-btn-primary">Guardar o novo</button>
                    <button type="button" className="k-btn k-btn-sm" onClick={() => setTroca('')}>Cancelar</button>
                    {erro && <p role="alert" className="basis-full text-k-sm text-koema-danger break-words">Não troquei: {erro}.</p>}
                </form>}
            </li>)}
        </ul>}
        {/* onda30e: dobrado por padrão (print e tela compartilhada não devem abrir sozinhos numa lista de arquivo de credencial); o
            caminho de cada achado só aparece dentro de "Detalhe técnico", nunca solto na tela. */}
        {!s.dado ? <p role="status" className="py-2 text-k-sm text-koema-muted">{s.erro ? 'Não deu para montar o relatório de arquivos soltos.' : 'Olhando os lugares conhecidos…'}</p> : <>
            <details className="k-detalhe" data-cofre-soltos open={false}>
                <summary>{s.dado.achados.length === 0 ? `Nenhum arquivo de chave achado nos ${plural(s.dado.lugares.length, 'lugar conhecido', 'lugares conhecidos')}` : `Achei ${plural(s.dado.achados.length, 'arquivo de chave', 'arquivos de chave')} neste computador (não abri nenhum)`}</summary>
                <p className="k-meta mt-1.5">{s.dado.nota}</p>
                {s.dado.achados.length > 0 && <ul className="mt-2">{s.dado.achados.map((a) => <li key={a.caminho} data-solto className="k-rowline py-2 text-k-sm">
                    <span className="font-medium text-koema-text">{a.servico}</span>
                    <span className="k-meta block break-words">{a.motivo} · {bytes(a.bytes)} · permissão {a.permissao}{a.outros_leem ? ' (outros usuários conseguem ler)' : ''} · mudado {ha(Date.parse(a.mudado))}</span>
                    <Detalhe rotulo="Detalhe técnico"><p className="k-meta font-mono break-all">{a.caminho}</p></Detalhe>
                </li>)}</ul>}
                <details className="k-detalhe mt-2" open={s.dado.achados.length > 0}><summary>Como reemitir uma chave que está em arquivo</summary>
                    <ol className="mt-1 list-decimal pl-5 space-y-1 text-k-sm text-koema-text">{s.dado.passos.map((p) => <li key={p}>{p}</li>)}</ol>
                    <p className="k-meta mt-1.5">Lugares olhados: {s.dado.lugares.join(', ')}.</p></details>
            </details>
        </>}
    </div>;
}
