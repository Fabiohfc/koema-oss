import type { Destino } from './ModeloCriar';
import type { Ficha, Peca, Tipo } from './modelo';
// O transporte é injetável para testar contratos sem servidor, GPU ou portas.
export function cliente(transporte: (url: string, init?: RequestInit) => Promise<Response>) {
 async function ler<T>(rota: string): Promise<T> {
  const r = await transporte(`/api/k/${rota}`);
  const d = await r.json();
  if (!r.ok) throw new Error(d.erro || `Não foi possível carregar (${r.status})`);
  return d;
 }
 async function enviar<T>(rota: string, corpo: unknown): Promise<T> {
  const r = await transporte(`/api/k/${rota}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  const d = await r.json();
  if (!r.ok) throw new Error(d.erros?.[0]?.mensagem || d.erro || `Não foi possível concluir (${r.status})`);
  return d;
 }
 return { ler, enviar,
  biblioteca: async (pagina = 1) => {
   const d = await ler<{ itens?: Ficha[]; imagens?: Ficha[]; pagina?: number; paginas?: number }>(`imagens/biblioteca?pagina=${pagina}&por=24`);
   return { itens: d.itens || d.imagens || [], pagina: d.pagina || pagina, paginas: d.paginas || 1 };
  },
  exportar: (id: string, versao: number, formato: 'png' | 'pdf' | 'pptx') => enviar<{ arquivo: string }>('d/exportar', { id, versao, formato }),
  // Onda 26e: logo do deck (PNG/JPG em base64, sem o prefixo "data:...;base64,").
  definirLogo: (id: string, conteudo: string, canto: string, tamanho: string) => enviar<{ logo: { canto: string; tamanho: string; mime: string } }>('d/logo/definir', { id, conteudo, canto, tamanho }),
  ajustarLogo: (id: string, op: { canto?: string; tamanho?: string }) => enviar<{ logo: { canto: string; tamanho: string } }>('d/logo/ajustar', { id, ...op }),
  removerLogo: (id: string) => enviar<{ logo: null }>('d/logo/remover', { id }),
  gerar: (tipo: Tipo, pedido: string, op: { sistema: string; para: string; mensagem: string; proporcao: string; quantidade: number; modelo?: 'local' | 'nuvem'; destino?: Destino }) => tipo === 'imagem'
   ? enviar<{ trabalho: string }>('imagens/gerar', { pedido, proporcao: op.proporcao, quantidade: op.quantidade, onde: 'local' })
   : enviar<{ id: string; versao: number }>('d/gerar', { pedido, ...(op.modelo ? { modelo: op.modelo } : {}), ...(op.destino ? { destino: op.destino } : {}), brief: { tipo: 'lamina', sistema: op.sistema, para_quem: op.para, mensagem: op.mensagem } }),
  salvar: (id: string, base: number, peca: Peca) => enviar<{ versao: number }>('d/salvar', { id, base, peca, origem: 'edicao' }),
  pedir: (id: string, texto: string, elemento?: string, modelo?: 'local' | 'nuvem', destino?: Destino) => enviar<{ versao: number; peca: Peca }>('d/pedir', { id, texto, ...(elemento ? { elemento } : {}), ...(modelo ? { modelo } : {}), ...(destino ? { destino } : {}) }),
  // Onda 31k (D619, item 1) · Deck de verdade: a tela consulta se há motor ANTES de pedir o roteiro; busca "o último X" nas
  // pastas liberadas e só lê depois de a pessoa confirmar; a geração manda pedido + fontes (anexo já lido, ou arquivo
  // confirmado da busca) para o MESMO /d/gerar que a Lâmina usa, com brief.tipo "deck".
  motorDeck: () => ler<{ disponivel: boolean; tipo?: 'local' | 'nuvem'; motivo?: string }>('d/criar/deck/motor'),
  buscarFontes: (raiz: string, q: string) => ler<{ raiz: string; termo: string; parou: string | null;
   candidatos: { caminho: string; modificado: number; bytes: number }[] }>(`d/criar/deck/fontes/buscar?raiz=${encodeURIComponent(raiz)}&q=${encodeURIComponent(q)}`),
  anexar: (nome: string, base64: string) => enviar<{ ok: boolean; id: string; nome: string; tipo: string; bytes: number; texto: string | null; cortado: boolean; aviso: string | null }>('anexo', { nome, base64 }),
  gerarDeck: (pedido: string, op: { sistema: string; confidencial?: boolean; modelo?: 'local' | 'nuvem'; destino?: Destino;
   anexos?: { id?: string; nome: string; texto?: string }[]; fonteRaiz?: { raiz: string; caminho: string } }) =>
   enviar<{ id: string; versao: number; peca: Peca; fontes_usadas?: string[]; fontes_avisos?: { nome: string; motivo: string }[] }>('d/gerar',
    { pedido, ...(op.modelo ? { modelo: op.modelo } : {}), ...(op.destino ? { destino: op.destino } : {}), confidencial: op.confidencial === true, brief: { tipo: 'deck', sistema: op.sistema },
      ...(op.anexos?.length ? { anexos: op.anexos } : {}), ...(op.fonteRaiz ? { fonteRaiz: op.fonteRaiz } : {}) }),
 };
}
