// Voz, degrau V1 · ditado (áudio curto → texto) e "ouvir a resposta" (texto → áudio). Tudo local: não há caminho de nuvem aqui.
// O trabalho pesado é do `voz_servico.py` (ao lado), chamado UMA vez por pedido, por lista de argumentos, sem porta e sem
// processo residente. O áudio só toca o disco numa pasta temporária por pedido (em memória, quando há XDG_RUNTIME_DIR),
// apagada no fim, com ou sem erro. Só `node:`; nenhuma dependência nova.
// shortcut: cada pedido carrega o modelo a frio (segundos); para conversa por turnos (V2), trocar por um filho residente.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recusa, limpa, tenta } from '../onda2/comum.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const LIMITES = { audioBytes: 256 * 1024, segundos: 60, textoChars: 2000, fila: 3, tempoMs: 120_000, estadoMs: 30_000 };
export const MIMES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' };
export const SO_LOCAL = 'O áudio nunca sai desta máquina: voz é só local.';

// Sempre lista de argumentos, nunca shell. Devolve em vez de lançar: quem chama decide a mensagem.
export const executarPadrao = (cmd, args, { entrada = '', env, timeout = LIMITES.tempoMs } = {}) => new Promise((ok) => {
  const filho = execFile(cmd, args, { env, timeout, killSignal: 'SIGKILL', maxBuffer: 4 << 20 },
    (e, out, err) => ok({ ok: !e, codigo: e ? e.code ?? null : 0, tempo: Boolean(e?.killed), saida: out || '', erro: err || '' }));
  filho.stdin?.on('error', () => {}); filho.stdin?.end(entrada);
});

// `permitido()` é o consentimento do sentido "microfone" que a ponte já guarda (SENTIDOS.permitido('microfone')).
export function criarVoz({ executar = executarPadrao, relogio = Date.now, dados, permitido = () => false, ambiente = process.env,
  python = ambiente.KOEMA_VOZ_PYTHON || path.join(ambiente.HOME || os.homedir(), '.koema/venvs/whisper/bin/python'),
  modulo = ambiente.KOEMA_VOZ_MODULO || path.join(AQUI, 'voz_local.py'),
  servico = path.join(AQUI, 'voz_servico.py'),
  tmp = ambiente.KOEMA_VOZ_TMP || ambiente.XDG_RUNTIME_DIR || (dados ? path.join(dados, 'tmp') : os.tmpdir()),
  limites = {} } = {}) {
  const L = { ...LIMITES, ...limites };
  // O filho recebe só o necessário: nem token da ponte nem chave de API do ambiente passam. Sem rede para o cache de modelos.
  const envFilho = (dir) => ({
    ...Object.fromEntries(['HOME', 'PATH', 'LANG', 'LC_ALL', 'USER', 'XDG_CACHE_HOME', 'HF_HOME', 'HF_HUB_CACHE'].filter((k) => ambiente[k]).map((k) => [k, ambiente[k]])),
    KOEMA_VOZ_MODULO: modulo, HF_HUB_OFFLINE: '1', PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', ...(dir ? { TMPDIR: dir } : {}), // UTF-8: no Windows o Python lia/escrevia em cp1252
  });
  const faltam = () => [[python, 'o Python do ambiente de voz', 'KOEMA_VOZ_PYTHON'], [modulo, 'o módulo de voz', 'KOEMA_VOZ_MODULO'], [servico, 'o serviço de voz', null]]
    .filter(([c]) => !fs.existsSync(c)).map(([c, nome, v]) => `${nome} não existe em ${c}${v ? ` (ajuste ${v})` : ''}`);

  async function chama(op, args, { entrada, dir } = {}) {
    const falta = faltam();
    if (falta.length) recusa(503, `voz não disponível: ${falta.join('; ')}`);
    const r = await executar(python, ['-B', servico, op, ...args], { entrada, env: envFilho(dir), timeout: L.tempoMs });
    const j = tenta(() => JSON.parse(String(r.saida).trim().split('\n').at(-1)), null);
    if (!j || typeof j !== 'object') {
      if (r.tempo) recusa(504, `o serviço de voz passou de ${Math.round(L.tempoMs / 1000)} s e foi encerrado; tente um trecho menor`);
      if (r.codigo === 'ENOENT') recusa(503, `voz não disponível: não consegui executar ${python}`);
      recusa(502, `o serviço de voz falhou (código ${r.codigo}): ${limpa(String(r.erro).trim().split('\n').slice(-3).join(' | ').slice(-300)) || 'sem mensagem'}`);
    }
    if (j.codigo === 'modulo') recusa(503, `voz não disponível: ${limpa(j.erro || 'o módulo de voz não importou')}`);
    if (!j.ok) recusa({ longo: 413, vazio: 422, audio: 422, entrada: 400 }[j.codigo] || 502, limpa(j.erro || 'o serviço de voz recusou o pedido'));
    return j;
  }

  // Fila de um por vez (os dois modelos disputam a mesma CPU); acima do teto de espera, recusa em vez de acumular áudio.
  let cauda = Promise.resolve(), esperando = 0;
  const naFila = (fn) => {
    if (esperando >= L.fila) recusa(429, 'voz ocupada: há pedidos na frente; tente de novo em instantes');
    esperando++;
    const p = cauda.then(fn).finally(() => { esperando--; });
    cauda = p.catch(() => {});
    return p;
  };
  const comTemp = async (fn) => {
    fs.mkdirSync(tmp, { recursive: true });
    const dir = fs.mkdtempSync(path.join(tmp, 'koema-voz-')); // 0700
    try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
  const soLocal = (corpo) => { if (corpo.onde != null && corpo.onde !== 'local') recusa(403, SO_LOCAL); };

  let memo = null;
  return {
    limites: L,
    async estado() {
      const base = { local: true, nuvem: 'não existe: ' + SO_LOCAL, microfone: { ligado: permitido() === true }, fila: { esperando, teto: L.fila },
        limites: { audio_bytes: L.audioBytes, audio_segundos: L.segundos, texto_caracteres: L.textoChars, formatos: Object.keys(MIMES) } };
      const fora = (motivo) => ({ ...base, transcrever: { disponivel: false, motivo: `não disponível: ${motivo}` }, falar: { disponivel: false, motivo: `não disponível: ${motivo}` }, avisos: [] });
      const falta = faltam();
      if (falta.length) return fora(falta.join('; '));
      if (!memo || relogio() - memo.em > L.estadoMs) memo = { em: relogio(), j: await chama('estado', []).catch((e) => ({ falhou: e.message })) };
      if (memo.j.falhou) return fora(memo.j.falhou);
      const peca = (p) => ({ disponivel: p?.ok === true, motivo: p?.ok === true ? null : `não disponível: ${limpa(p?.motivo || 'o serviço não informou')}` });
      return { ...base, transcrever: peca(memo.j.transcrever), falar: peca(memo.j.falar), avisos: (memo.j.avisos || []).map(limpa) };
    },
    // corpo: { audio_base64, mime, onde?, origem? }. Responde com o texto; quem decide enviar é a tela (o texto vai para o compositor).
    // `origem: 'arquivo'`: a pessoa ESCOLHEU um arquivo do disco (ex.: reuniões) — a escolha já é o consentimento; não
    // usa o microfone nenhuma vez, então não exige o sentido "Microfone". Omitido (ditado) ou 'microfone': exige, como sempre.
    async transcrever(corpo) {
      soLocal(corpo);
      if (corpo.origem !== 'arquivo' && permitido() !== true) recusa(403, 'Microfone desligado: ligue o sentido "Microfone" para ditar.');
      const ext = typeof corpo.mime === 'string' ? MIMES[corpo.mime.split(';')[0].trim().toLowerCase()] : null;
      if (!ext) recusa(415, `formato de áudio não aceito; aceitos: ${Object.keys(MIMES).join(', ')}`);
      const b64 = corpo.audio_base64;
      if (typeof b64 !== 'string' || !b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) recusa(400, 'falta o áudio (audio_base64)');
      if (b64.length * 3 / 4 > L.audioBytes + 3) recusa(413, `áudio grande demais (teto ${Math.round(L.audioBytes / 1024)} KiB, cerca de ${L.segundos} s)`);
      const audio = Buffer.from(b64, 'base64');
      return naFila(() => comTemp(async (dir) => {
        const arq = path.join(dir, `entrada.${ext}`); // nome fixo: nada do pedido entra em caminho
        fs.writeFileSync(arq, audio, { mode: 0o600 });
        const j = await chama('transcrever', [arq, String(L.segundos)], { dir });
        // `feito` vai para o log de escritas: só tamanhos, nunca o que foi dito
        return { feito: `transcrever áudio (${audio.length} bytes)`, texto: String(j.texto || ''), duracao_s: j.duracao_s ?? null, segundos: j.segundos ?? null, local: true };
      }));
    },
    // corpo: { texto, onde? }. Devolve o áudio em base64 (OGG/Opus) para a tela tocar; nada fica guardado.
    async falar(corpo) {
      soLocal(corpo);
      const texto = typeof corpo.texto === 'string' ? corpo.texto.trim() : '';
      if (!texto) recusa(400, 'falta o texto para falar');
      if (texto.length > L.textoChars) recusa(413, `texto grande demais para ouvir de uma vez (${texto.length} caracteres; teto ${L.textoChars})`);
      const falta = faltam();
      if (falta.length) recusa(503, `voz não disponível: ${falta.join('; ')}`);
      return naFila(() => comTemp(async (dir) => {
        const saida = path.join(dir, 'fala.ogg');
        const j = await chama('falar', [saida], { entrada: texto, dir }); // o texto vai pela entrada padrão, nunca em argumento
        const audio = tenta(() => fs.readFileSync(saida), null);
        if (!audio?.length) recusa(502, 'o serviço de voz não devolveu áudio');
        return { feito: `falar texto (${texto.length} caracteres)`, mime: 'audio/ogg', audio_base64: audio.toString('base64'), bytes: audio.length, segundos: j.segundos ?? null, local: true };
      }));
    },
  };
}
