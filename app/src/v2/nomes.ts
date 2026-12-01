// Um nome por coisa e um estado por nome (rodada 10, M1 e M7). Toda tela que cita uma destas peças usa o nome e o rótulo de estado daqui:
// mesmo rótulo = mesmo valor em todas as telas. O termo técnico vai no `title` ou atrás de uma dobra.
import type { Tom } from './kit';
import { useRota } from './api';

export const NOME = {
    /** programa que lê e envia as mensagens da Caixa de entrada */
    waCaixa: 'WhatsApp da Caixa de entrada',
    /** segundo cliente de WhatsApp, o que mora dentro do serviço central (pareamento próprio) */
    waCentral: 'WhatsApp do serviço central',
    central: 'Serviço central',
    nucleo: 'núcleo de conversa',
} as const;
export const TECNICO = {
    waCaixa: 'serviço koema-whatsapp deste computador (daemon, porta 8797)',
    waCentral: 'cliente de WhatsApp dentro do gateway (porta 3000)',
    central: 'gateway (porta 3000)',
    nucleo: 'brain',
} as const;

export interface DaemonWa { servico: string; estado: string; desde: number | null; precisa_pareamento: boolean; qr_pagina: string | null; escrita: boolean }
const CAIXA: Record<string, [Tom, string]> = { pronto: ['verde', 'Pronto'], iniciando: ['azul', 'Iniciando'], desconectado: ['ambar', 'Desconectado'], qr: ['ambar', 'Esperando o pareamento'],
    falha_auth: ['vermelho', 'Falha de autenticação'], falhou: ['vermelho', 'Não iniciou'], parado: ['neutro', 'Parado'], desconhecido: ['neutro', 'Estado desconhecido'] };
/** A leitura do WhatsApp da Caixa de entrada (a cada 10 s), a mesma em toda tela. */
export const useWaCaixa = () => useRota<DaemonWa>('o2/whatsapp', 10000);
export const estadoWaCaixa = (r: { dado: DaemonWa | null | undefined; carregando: boolean }): [Tom, string] =>
    (r.dado ? CAIXA[r.dado.estado] || CAIXA.desconhecido : r.carregando ? ['neutro', 'Verificando'] : ['vermelho', 'Sem resposta']);

const WA_CENTRAL: Record<string, [Tom, string, string]> = {
    connected: ['verde', 'Conectado', 'Há um celular pareado com o serviço central.'],
    connecting: ['azul', 'Conectando', 'A sessão está abrindo.'],
    qr: ['ambar', 'Aguardando leitura do código', 'Falta ler o código abaixo com o celular.'],
    disconnected: ['neutro', 'Desconectado', 'Nenhum celular pareado com o serviço central agora.'],
};
/** Estado que o serviço central publica para o WhatsApp dele (ligação ao vivo ou consulta), em português. */
export const estadoWaCentral = (bruto: string | null | undefined, qr: boolean): [Tom, string, string] =>
    WA_CENTRAL[bruto === 'connected' || bruto === 'open' ? 'connected' : qr ? 'qr' : bruto || ''] || ['neutro', bruto || 'Estado desconhecido', 'O serviço central informou um estado que esta tela não conhece.'];

/** Estado do serviço central pela consulta de estado: [tom, rótulo]. */
export const estadoCentral = (r: { dado: { gateway?: string } | null | undefined; carregando: boolean }): [Tom, string] =>
    (!r.dado ? (r.carregando ? ['neutro', 'verificando'] : ['vermelho', 'sem resposta']) : r.dado.gateway === 'online' ? ['verde', 'no ar'] : ['ambar', r.dado.gateway || 'desconhecido']);
export const estadoNucleo = (b?: string) => (b === 'connected' ? 'ligado' : b === 'disconnected' ? 'desligado' : b || 'desconhecido');
