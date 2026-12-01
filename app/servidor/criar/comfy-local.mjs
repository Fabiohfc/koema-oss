import http from 'node:http';
import { randomInt } from 'node:crypto';
import { setTimeout as espera } from 'node:timers/promises';
import { crc32, inflateSync } from 'node:zlib';
import { recusa } from '../onda2/comum.mjs';

export const MODELO_COMFY = 'v1-5-pruned-emaonly-fp16.safetensors';
export const QUADRO_COMFY = 256;
export const TETO_PNG_COMFY = 384 * 1024;
const TETO_JSON = 256 * 1024;
const ASSINATURA_PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const PNG = /^[a-z0-9_-]{1,140}\.png$/i;
const INDISPONIVEL = 'ComfyUI local indisponível. Inicie o ComfyUI neste computador e tente novamente.';
const RECUSADO = 'O ComfyUI local não aceitou o pedido. Confira se o checkpoint local ' + MODELO_COMFY + ' está disponível.';
const INVALIDO = 'O ComfyUI local não devolveu uma prévia PNG válida.';
const TEMPO = 'O ComfyUI local não concluiu a tempo. Confira a fila local antes de tentar novamente.';

// Valida o PNG RGB/RGBA de 8 bits que este workflow produz, sem inflar além do quadro fixo.
export function pngComfyValido(b) {
  if (!Buffer.isBuffer(b) || b.length < 57 || b.length > TETO_PNG_COMFY || !b.subarray(0, 8).equals(ASSINATURA_PNG)) return false;
  const blocos = [];
  let canais, aposDados = false;
  for (let i = 8; i + 12 <= b.length;) {
    const tamanho = b.readUInt32BE(i), j = i + 8 + tamanho;
    if (j + 4 > b.length || crc32(b.subarray(i + 4, j)) !== b.readUInt32BE(j)) return false;
    const tipo = b.toString('latin1', i + 4, i + 8);
    if (i === 8) {
      if (tipo !== 'IHDR' || tamanho !== 13 || b.readUInt32BE(i + 8) !== QUADRO_COMFY ||
        b.readUInt32BE(i + 12) !== QUADRO_COMFY || b[i + 16] !== 8 || ![2, 6].includes(b[i + 17]) ||
        b[i + 18] || b[i + 19] || b[i + 20]) return false;
      canais = b[i + 17] === 2 ? 3 : 4;
    } else if (tipo === 'IDAT') {
      if (aposDados) return false;
      if (tamanho) blocos.push(b.subarray(i + 8, j));
    } else if (tipo === 'IEND') {
      if (tamanho !== 0 || j + 4 !== b.length || !blocos.length) return false;
      const linha = QUADRO_COMFY * canais + 1, esperado = QUADRO_COMFY * linha;
      try {
        const pixels = inflateSync(Buffer.concat(blocos), { maxOutputLength: esperado });
        if (pixels.length !== esperado) return false;
        for (let k = 0; k < esperado; k += linha) if (pixels[k] > 4) return false;
        return true;
      } catch { return false; }
    } else {
      if (!/^[a-z][A-Za-z]{3}$/.test(tipo)) return false;
      if (blocos.length) aposDados = true;
    }
    i = j + 4;
  }
  return false;
}

function pipeline(texto, seed) {
  return {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: MODELO_COMFY } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: texto, clip: ['1', 1] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: 'text, watermark', clip: ['1', 1] } },
    4: { class_type: 'EmptyLatentImage', inputs: { width: QUADRO_COMFY, height: QUADRO_COMFY, batch_size: 1 } },
    5: { class_type: 'KSampler', inputs: { model: ['1', 0], seed, steps: 6, cfg: 6.5, sampler_name: 'euler', scheduler: 'normal',
      positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0], denoise: 1 } },
    6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    7: { class_type: 'PreviewImage', inputs: { images: ['6', 0] } },
  };
}

// TCP direto: sem URL vinda da tela, DNS, proxy, cookies, credenciais ou redirects.
async function pedir(porta, caminho, sinal, corpo, imagem = false) {
  const teto = imagem ? TETO_PNG_COMFY : TETO_JSON;
  return new Promise((resolve, reject) => {
    const p = http.request({ hostname: '127.0.0.1', port: porta, path: caminho, method: corpo ? 'POST' : 'GET',
      agent: false, signal: sinal,
      ...(corpo ? { headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(corpo) } } : {}),
    }, r => {
      const erro = mensagem => {
        const e = Object.assign(new Error(mensagem), { status: 502 });
        reject(e);
        r.destroy();
      };
      r.on('error', reject);
      const mime = String(r.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (r.statusCode !== 200 || mime !== (imagem ? 'image/png' : 'application/json'))
        return erro(caminho === '/prompt' ? RECUSADO : INVALIDO);
      if (Number(r.headers['content-length']) > teto) return erro(INVALIDO);
      const partes = [];
      let total = 0;
      r.on('data', b => {
        total += b.length;
        if (total > teto) return erro(INVALIDO);
        partes.push(b);
      });
      r.on('end', () => {
        const bytes = Buffer.concat(partes, total);
        if (imagem) return resolve(bytes);
        try { resolve(JSON.parse(bytes.toString('utf8'))); }
        catch { erro(INVALIDO); }
      });
    });
    p.on('error', reject);
    p.end(corpo);
  });
}

export function criarComfyLocal({ porta = '8188', prazoMs = 90_000, intervaloMs = 350 } = {}) {
  const numero = typeof porta === 'string' && /^[0-9]{1,5}$/.test(porta) ? Number(porta) : 0;
  return async texto => {
    if (!numero || numero > 65535) recusa(503, 'Porta do ComfyUI local inválida. Confira KOEMA_COMFY_PORT.');
    const sinal = AbortSignal.timeout(prazoMs), seed = randomInt(0, 2 ** 32);
    try {
      const iniciado = await pedir(numero, '/prompt', sinal, JSON.stringify({ prompt: pipeline(texto, seed) }));
      const id = iniciado?.prompt_id;
      if (typeof id !== 'string' || !UUID.test(id)) recusa(502, INVALIDO);
      while (!sinal.aborted) {
        const historico = await pedir(numero, '/history/' + id, sinal);
        if (!historico || typeof historico !== 'object' || Array.isArray(historico)) recusa(502, INVALIDO);
        const item = historico[id];
        if (!item) { await espera(intervaloMs, undefined, { signal: sinal }); continue; }
        if (!item.status?.completed || item.status.status_str !== 'success')
          recusa(502, 'O ComfyUI local não concluiu a geração. Confira o modelo e a fila local.');
        const imgs = item.outputs?.[7]?.images, ref = imgs?.[0];
        if (!Array.isArray(imgs) || imgs.length !== 1 || ref?.type !== 'temp' || ref.subfolder !== '' ||
          typeof ref.filename !== 'string' || !PNG.test(ref.filename)) recusa(502, INVALIDO);
        const q = new URLSearchParams({ filename: ref.filename, subfolder: '', type: 'temp' });
        const png = await pedir(numero, '/view?' + q, sinal, undefined, true);
        if (!pngComfyValido(png)) recusa(502, INVALIDO);
        return { png, seed };
      }
      recusa(504, TEMPO);
    } catch (e) {
      if (sinal.aborted) recusa(504, TEMPO);
      if (e?.status) recusa(e.status, e.message);
      recusa(503, INDISPONIVEL);
    }
  };
}
