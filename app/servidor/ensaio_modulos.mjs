// Onda servidor · executores SIMULADOS dos módulos voz, imagens e design para a instância de ensaio (KOEMA_UI_DADOS).
// Nenhum modelo é carregado, nenhum programa é aberto, a placa de vídeo não é tocada e nada é gravado fora da pasta do ensaio.
// Tudo o que sai daqui leva a palavra SIMULADO, para ninguém confundir com resultado de verdade.
import fs from 'node:fs';
import path from 'node:path';

// PNG válido de 1 × 1 (transparente): o mínimo que passa pela conferência de assinatura do módulo de imagens.
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const linha = (o) => ({ ok: true, codigo: 0, tempo: false, saida: JSON.stringify(o) + '\n', erro: '' });

// Mesmo contrato de `executarPadrao` de voz/voz.mjs: (python, ['-B', servico, operação, ...], { entrada }) → uma linha JSON na saída.
export async function vozSimulada(_python, args, { entrada = '' } = {}) {
  const [op, a1] = args.slice(2);
  if (op === 'estado') return linha({ ok: true, transcrever: { ok: true }, falar: { ok: true }, avisos: ['SIMULADO: instância de ensaio, nenhum modelo de voz é carregado'] });
  if (op === 'transcrever') return linha({ ok: true, texto: `(SIMULADO) áudio de ${fs.statSync(a1).size} bytes`, duracao_s: 1, segundos: 0 });
  if (op === 'falar') { const b = Buffer.from(`OggS(SIMULADO:${String(entrada).length} caracteres)`); fs.writeFileSync(a1, b, { mode: 0o600 }); return linha({ ok: true, bytes: b.length, segundos: 0 }); }
  return { ok: false, codigo: 2, tempo: false, saida: '', erro: 'operação desconhecida (simulador de voz)' };
}

// Mesmo contrato de `executarPadrao` de imagens/imagens.mjs: (motor, args, { sinal, aoTexto }). Grava o PNG de 1 × 1 no caminho de `-o`.
export async function imagemSimulada(_motor, args, { sinal, aoTexto } = {}) {
  if (args[0] === '--version') return { ok: true, codigo: 0, saida: 'SIMULADO (instância de ensaio)\n' };
  const passos = Number(args[args.indexOf('--steps') + 1]) || 1, destino = args[args.indexOf('-o') + 1];
  for (let i = 1; i <= passos; i++) {
    if (sinal?.aborted) return { ok: false, codigo: 'SIGTERM', saida: 'cancelado' };
    aoTexto?.(`|=====| ${i}/${passos} - 0.01s/it\n`);
    await new Promise((r) => setTimeout(r, 5));
  }
  fs.writeFileSync(destino, PNG_1X1, { mode: 0o600 });
  return { ok: true, codigo: 0, saida: 'SIMULADO\n' };
}

// Os arquivos que o módulo de imagens exige presentes (motor e três pesos): marcadores vazios dentro da pasta do ensaio.
export function pecasDeImagemSimuladas(raiz, modelo) {
  const motor = path.join(raiz, 'motor', 'bin', 'sd-cli'), modelos = path.join(raiz, 'modelos');
  fs.mkdirSync(path.dirname(motor), { recursive: true, mode: 0o700 }); fs.mkdirSync(modelos, { recursive: true, mode: 0o700 });
  for (const arq of [motor, ...[modelo.difusao, modelo.vae, modelo.llm].map((n) => path.join(modelos, n))]) if (!fs.existsSync(arq)) fs.writeFileSync(arq, '', { mode: 0o600 });
  return { raiz, motor, modelos };
}

// Design: exportador que NÃO abre o Chrome (grava um arquivo marcador) e modelo que devolve uma peça mínima fixa (sem dado).
export const exportadorSimulado = () => {
  const grava = (cabeca) => async (_html, destino) => { const b = Buffer.concat([cabeca, Buffer.from('\nSIMULADO: instância de ensaio, nada foi desenhado\n')]); fs.mkdirSync(path.dirname(destino), { recursive: true }); fs.writeFileSync(destino, b, { mode: 0o600 }); return { arquivo: destino, bytes: b.length }; };
  return { disponivel: () => ({ pdf: { ok: true, simulado: true }, png: { ok: true, simulado: true }, html: { ok: true } }), pdf: grava(Buffer.from('%PDF-1.4')), png: grava(PNG_1X1) };
};
// Forja: os três papéis (motor, construtor, auditor) devolvem o módulo de exemplo feito à mão que mora em forja/exemplos. Nenhum modelo é
// chamado; o que a Forja confere por código (espec, plano, caminho, checagem estática, manifesto) roda de verdade em cima desse exemplo.
export function forjaSimulada(dirExemplo) {
  const blocos = () => [...fs.readFileSync(path.join(dirExemplo, 'ESPEC.md'), 'utf8').matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));
  return { motor: { espec: async () => blocos()[0], plano: async () => blocos()[1] },
    construtor: async () => ({ arquivos: blocos()[1].arquivos.map((a) => ({ caminho: a.caminho, conteudo: fs.readFileSync(path.join(dirExemplo, 'modulo', a.caminho), 'utf8') })) }),
    auditor: async () => ({ achados: [{ gravidade: 'nota', arquivo: 'index.html', texto: 'SIMULADO: auditor de ensaio, nenhum modelo leu o módulo' }] }) };
}
export const pecaSimulada = async ({ pedido = '' } = {}) => ({ formato: 1, tipo: 'lamina', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: 'SIMULADO',
  paginas: [{ id: 'p1', elementos: [{ id: 't', tipo: 'titulo', caixa: [96, 96, 1200, 120], texto: 'SIMULADO: peça de ensaio' },
    { id: 'n', tipo: 'numero', caixa: [96, 300, 500, 200], rotulo: 'Caracteres do pedido', valor: String(String(pedido).length) }] }] });
