// Onda 31s (D619) · B1: a parte PURA do dado — zero import, zero DOM, zero rede. Separada de construcao.ts (que soma o hook
// React) só para o teste de unidade (node --test) poder importar isto direto, sem puxar `document`/`fetch` pela cadeia de
// módulos da tela. Um arquivo só continua valendo: construcao.ts reexporta tudo daqui, então quem já importava dele não muda nada.
export type EstadoArea = 'pronto' | 'em_construcao';

/** chave = o `slug` de src/nav.ts para uma tela inteira; 'sala' é a aba Sala dentro de Agentes (sem nav próprio: a
 *  gating dela mora dentro de src/v2/Sala.tsx, não aqui). D619: Criar, Sala, Reuniões e Predador nascem em construção;
 *  o resto é "pronto" por padrão (ver `estadoDaArea`). Mudar o estado de uma área é editar a linha dela aqui. */
export const ESTADO_AREAS: Record<string, EstadoArea> = {
    criar: 'em_construcao',
    sala: 'em_construcao',
    reunioes: 'em_construcao',
    predador: 'pronto', // 24/11: Fábio liberou o Predador inteiro para o time (REA, Craft Anything, CLI-Anything embarcados)
};

export const estadoDaArea = (slug: string): EstadoArea => ESTADO_AREAS[slug] ?? 'pronto';
export const emConstrucao = (slug: string): boolean => estadoDaArea(slug) === 'em_construcao';

/** Retomada 18/11 (percurso do time no pacote): áreas da lateral (`slug` de src/nav.ts) e seções de Configurações (id de
 *  `SECOES` em src/v2/Config.tsx) que dependem de serviço que só existe na casa do dono — o WhatsApp da Caixa de entrada, o
 *  koema-tela (uso do computador), os repositórios da Koema. Na versão do time a tela dizia "não respondeu"/"Ativo" sem nada
 *  por trás; some do menu como o que está em construção. No dono, nada muda. */
export const SO_NO_DONO: ReadonlySet<string> = new Set(['canais', 'whatsapp', 'permissoes', 'filas', 'computador', 'repos']);

/** Esconder da versão do time: só quando já se sabe que é portátil E a área está em construção ou só existe no dono. */
export const escondidaNoTime = (slug: string, portatil: boolean | undefined): boolean => portatil === true && (emConstrucao(slug) || SO_NO_DONO.has(slug));
