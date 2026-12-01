// Visão de uma frente do quadro (#/frente/<id>): o que o quadro sabe dela e o que está ligado a ela e tem fonte viva.
// Nada é inferido: decisão e pendência só entram se citarem o código da frente; sessão só se tiver o nome do agente da frente.
import { MessageCircle, ListChecks } from 'lucide-react';
import { useVivo, ha, cortadoNaOrigem, semMarca } from './api';
import { Vazio, Esqueleto, Chip, TituloTela } from './kit';
import { novaConversa, rascunha } from './conversas';

const cita = (texto: string | undefined, id: string) => !!texto && new RegExp(`(^|[^\\w])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w]|$)`, 'i').test(texto);
const Campo = ({ rotulo, children }: { rotulo: string; children: React.ReactNode }) => <div className="k-rowline py-3"><p className="k-meta">{rotulo}</p><div className="mt-0.5 text-koema-text break-words">{children}</div></div>;

export default function Frente({ id }: { id: string }) {
    const v = useVivo(), f = v.hoje?.frentes?.find((x) => x.id === id);
    if (!v.hoje) return v.carregou ? <div className="k-card"><Vazio erro titulo="Sem dados do quadro" sub="O serviço local não respondeu; não dá para mostrar a frente." acao={<button className="k-btn" onClick={v.recarrega}>Tentar de novo</button>} /></div> : <Esqueleto linhas={3} oQue="a frente" />;
    if (!f) return <div className="k-card"><Vazio titulo="Esta frente não está mais aberta" sub="Ela pode ter sido encerrada ou renomeada no quadro." acao={<a className="k-btn inline-flex" href="#/hoje/frentes" draggable={false}>Ver as frentes abertas</a>} /></div>;
    const decisoes = v.hoje.decisoes?.filter((d) => cita(`${d.titulo} ${d.contexto || ''} ${d.proposta} ${d.escopo || ''}`, f.id)) ?? [];
    const pendencias = v.hoje.pendencias?.filter((p) => cita(p.texto, f.id)) ?? [];
    const sessoes = f.agente ? v.agentes?.tmux?.filter((s) => s.nome === f.agente) ?? [] : [];
    const conversa = () => {
        if (!novaConversa()) return;
        rascunha(`Sobre a frente "${f.assunto}"${f.status ? ` (situação: ${semMarca(f.status).slice(0, 300)})` : ''}${f.proximo ? `, próximo passo: ${semMarca(f.proximo).slice(0, 300)}` : ''}.\n\n`);
        window.location.assign('#/conversa');
    };
    return (
        <article className="max-w-[820px]">
            <p className="k-meta">Frente do quadro · mexida {ha(f.atualizado)}</p>
            <TituloTela className="mt-1 !px-0">{f.assunto}</TituloTela>
            <div className="mt-3 flex flex-wrap gap-2">
                {f.sessao && <a className="k-btn inline-flex items-center gap-2" href={`#/agentes/tarefas/${encodeURIComponent(f.sessao)}`} draggable={false}><ListChecks size={15} />Abrir próxima tarefa</a>}
                <button className="k-btn k-btn-primary inline-flex items-center gap-2" onClick={conversa}><MessageCircle size={15} />Conversar sobre esta frente</button>
            </div>
            <div className="mt-4">
                {f.proximo && <Campo rotulo="Próximo passo">{semMarca(f.proximo)}</Campo>}
                {f.status && <Campo rotulo="Situação">{semMarca(f.status)}{cortadoNaOrigem(f.status) && <p className="k-meta mt-1">Texto cortado na origem: o quadro guarda só 300 caracteres.</p>}</Campo>}
                {f.etapas && <Campo rotulo="Etapas"><span className="flex items-center gap-3"><span className="h-1.5 w-40 max-w-full rounded-full bg-koema-line/10 overflow-hidden"><span className="block h-full bg-koema-accent" style={{ width: `${(100 * f.etapas.feitas) / (f.etapas.total || 1)}%` }} /></span>{f.etapas.feitas} de {f.etapas.total} feitas</span></Campo>}
                {f.agente && <Campo rotulo="Quem toca">{f.agente}{sessoes.map((s) => <span key={s.nome} className="ml-2.5 inline-flex items-center gap-2 align-middle">
                    <Chip tom={s.precisa ? 'ambar' : 'verde'} ponto>{s.precisa ? 'sessão parada, esperando uma tecla sua' : `sessão aberta, ativa ${ha(s.atividade)}`}</Chip><a className="text-k-sm underline text-koema-muted" href="#/agentes" draggable={false}>ver em Agentes</a></span>)}</Campo>}
                {decisoes.length > 0 && <Campo rotulo={`Decisões pendentes que citam ${f.id}`}><ul className="space-y-1">{decisoes.map((d) => <li key={d.id}><a className="underline" href="#/hoje" draggable={false}>{d.id}</a> · {d.titulo}</li>)}</ul></Campo>}
                {pendencias.length > 0 && <Campo rotulo={`Pendências com você que citam ${f.id}`}><ul className="space-y-1">{pendencias.map((p, i) => <li key={i}>{semMarca(p.texto)}</li>)}</ul></Campo>}
            </div>
            <p className="k-meta mt-3">Vem do quadro da Koema (código <span className="font-mono">{f.id}</span>). Decisões e pendências só aparecem aqui quando citam o código da frente; o que não cita não é ligado por adivinhação.</p>
        </article>
    );
}
