import { useLeituraViva } from '../agentes/useLeituraViva';
import type { Proj, NoTurno } from '../conversas';
import { atividadeArquivo } from './frentes';
import Presenca from './Presenca';

/** Projeção e árvore relidas nesta frente: falha não deixa animação do último registro. */
export default function PresencaArquivo({ sessao, pasta, arquivo }: { sessao: string; pasta: string; arquivo?: string }) {
    const q = `?id=${encodeURIComponent(sessao)}`;
    const h = useLeituraViva<{ projecoes: Proj }>(`h/sessao${q}&desde=999999999`, 3000);
    const a = useLeituraViva<{ turnos: NoTurno[] }>(`h/arvore${q}`, 3000);
    const modo = !h.erro && !a.erro ? atividadeArquivo(h.dado?.projecoes || null, a.dado?.turnos || [], pasta, arquivo) : null;
    return modo ? <p role="status" className="lg:col-span-2 k-card px-3 py-2 flex items-center gap-2 text-k-sm text-koema-muted"><Presenca estado="trabalhando" />Koema {modo === 'lendo' ? 'lendo' : 'gravando'} {arquivo ? 'este arquivo' : 'nesta pasta'}</p> : null;
}
