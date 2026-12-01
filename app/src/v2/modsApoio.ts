// Onda núcleo 2 (item 2) · mods na tela: tipos, o comando de barra e a leitura dos mods ligados (o que não é componente mora aqui).
import { useRota } from './api';

export interface ComandoMod { mod: string; barra: string; descricao: string; modelo: string; campos: { nome: string; rotulo: string; padrao: string }[]; enviar: boolean }
export interface PainelMod { mod: string; mod_nome: string; titulo: string; rota: string; componente: 'lista' | 'tabela' | 'contador' | 'texto'; caminho: string | null; campos: string[] }
export interface Ativos { ligada: boolean; comandos: ComandoMod[]; paineis: PainelMod[] }

/** `/nome resto` → o texto-modelo do mod com os campos preenchidos. O que vem depois do comando preenche os campos, na ordem, separados por " | ".
 *  Campo sem valor e sem padrão fica à vista como [rótulo], e aí o texto NUNCA é enviado direto: vai ao campo de mensagem para o dono completar. */
export function barraDeMod(texto: string, comandos: ComandoMod[] | undefined): { mod: string; barra: string; texto: string; enviar: boolean } | null {
    const m = /^\s*\/([a-z][a-z0-9-]{1,31})(?:\s+([\s\S]*))?$/.exec(texto), c = m && comandos?.find((x) => x.barra === m[1]);
    if (!m || !c) return null;
    const dados = (m[2] ?? '').split(' | ').map((x) => x.trim()); let falta = false;
    const valor = (nome: string) => { const i = c.campos.findIndex((f) => f.nome === nome), f = c.campos[i], v = (c.campos.length === 1 ? (m[2] ?? '').trim() : dados[i]) || f.padrao; if (!v) falta = true; return v || `[${f.rotulo}]`; };
    const pronto = c.campos.length ? c.modelo.replace(/\{([a-z][a-z0-9_]*)\}/g, (_x, nome: string) => valor(nome)) : c.modelo;
    return { mod: c.mod, barra: c.barra, texto: pronto, enviar: c.enviar && !falta };
}
export const useModsAtivos = () => useRota<Ativos>('mods/ativos', 30_000);

