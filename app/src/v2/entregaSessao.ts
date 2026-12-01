// Adaptador da leitura da Entrega, compartilhado pelo fluxo da conversa e pela tela.
import { pega } from './api';
import { criaLeituraEntrega } from './entregaLeitura';

interface Versao { n: number; turno: number | null; em: number | null; sha: string | null; bytes: number }
export interface Artefato { id: string; tipo: 'arquivo' | 'plano'; nome: string; caminho: string | null; versoes: Versao[] }
export interface ComentarioE { id: string; artefato: string; nome: string; versao: number; linha: number; trecho: string; comentario: string; enviado: boolean; mensagem: string }
interface Ver { sessao: string; artefatos: Artefato[]; comentarios: ComentarioE[]; limites: { trecho: number; comentario: number } }

export async function leEntrega(sessao: string) {
    const v = await pega<Ver>(`h/entrega?id=${encodeURIComponent(sessao)}`);
    if (v.sessao !== sessao) throw new Error('A Entrega respondeu com outra conversa.');
    return v;
}
export const listaEntrega = criaLeituraEntrega(leEntrega);
