// Camada 2 · embaralha o texto já empacotado e minificado pela camada 1. Usa o `javascript-obfuscator` instalado
// à parte em tmp_testes/onda26d_exp/ferramentas (pasta do dono, package.json próprio — nunca em node_modules do app).
// Se não estiver instalado ou a rede não deixou baixar, devolve null e quem chamou usa só a saída da camada 1.
// O embaralhador mora fora do projeto (nunca nos pacotes do app). KOEMA_OFUSCADOR troca o lugar; o padrão é a pasta de ferramentas de build do dono.
const CAMINHO_FERRAMENTA = process.env.KOEMA_OFUSCADOR || `${process.env.HOME}/work/koema_ferramentas_build/node_modules/javascript-obfuscator/dist/index.js`;

// javascript-obfuscator 4.2.2 transforma x && {valor:x.valor} em função com
// argumentos avaliados antes da chamada: x=null quebra o pacote. Não usar essa
// transformação; as demais camadas de ofuscação continuam ativas.
// Opções conservadoras: NUNCA mangle de chaves de objeto/JSON (quebraria rotas e dado gravado em disco), nunca globais
// (nada daqui é consumido de fora). stringArray cifra os literais de texto (mensagens, nomes internos) mas o valor
// DECODIFICADO em tempo de execução é idêntico — não muda nenhuma mensagem que a pessoa lê nem nenhuma chave de JSON.
export function opcoesPadrao({ controlFlowFlattening = false } = {}) {
  return {
    compact: true,
    simplify: true,
    renameGlobals: false,
    identifierNamesGenerator: 'hexadecimal',
    controlFlowFlattening,
    controlFlowFlatteningThreshold: 0.3,
    deadCodeInjection: false,
    selfDefending: false,
    unicodeEscapeSequence: false,
    stringArray: true,
    stringArrayThreshold: 0.75,
    stringArrayEncoding: ['base64'],
    stringArrayRotate: true,
    stringArrayShuffle: true,
    transformObjectKeys: false,
    splitStrings: false,
    target: 'node',
    sourceMap: false,
  };
}

export async function tentarOfuscar(texto, opcoes) {
  let mod;
  try { mod = await import(CAMINHO_FERRAMENTA); } catch (e) { return { ok: false, motivo: `javascript-obfuscator não encontrado em ${CAMINHO_FERRAMENTA}: ${e.message}` }; }
  const t0 = performance.now();
  let resultado;
  try { resultado = mod.default.obfuscate(texto, opcoes); } catch (e) { return { ok: false, motivo: `javascript-obfuscator falhou: ${e.message}` }; }
  const ms = performance.now() - t0;
  return { ok: true, texto: resultado.getObfuscatedCode(), ms };
}
