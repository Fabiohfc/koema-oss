import fs from 'node:fs/promises';
import path from 'node:path';
import { expandHomePrefix } from '../nucleo/home-expansion.mjs';

// Porta de apps/daemon/src/media/models.ts:33-70 e media/config.ts:82-112,260-290.
export const OD_MEDIA_PROVIDERS = Object.freeze([
  'openai', 'vela', 'volcengine', 'grok', 'hyperframes', 'nanobanana',
  'imagerouter', 'openrouter', 'custom-image', 'comfyui', 'bfl', 'fal',
  'leonardo', 'replicate', 'google', 'kling', 'midjourney', 'minimax',
  'suno', 'udio', 'elevenlabs', 'fishaudio', 'senseaudio', 'aihubmix', 'stub',
]);

const ENV_KEYS = Object.freeze({
  openai: ['OD_OPENAI_API_KEY', 'OPENAI_API_KEY', 'AZURE_API_KEY', 'AZURE_OPENAI_API_KEY'],
  vela: ['OD_VELA_API_KEY'],
  volcengine: ['OD_VOLCENGINE_API_KEY', 'ARK_API_KEY', 'VOLCENGINE_API_KEY'],
  grok: ['OD_GROK_API_KEY', 'XAI_API_KEY'],
  nanobanana: ['OD_NANOBANANA_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_API_KEY'],
  imagerouter: ['OD_IMAGEROUTER_API_KEY', 'IMAGEROUTER_API_KEY'],
  openrouter: ['OD_OPENROUTER_API_KEY', 'OPENROUTER_API_KEY'],
  'custom-image': ['OD_CUSTOM_IMAGE_API_KEY', 'CUSTOM_IMAGE_API_KEY'],
  bfl: ['OD_BFL_API_KEY', 'BFL_API_KEY'],
  fal: ['OD_FAL_KEY', 'FAL_KEY'],
  replicate: ['OD_REPLICATE_API_TOKEN', 'REPLICATE_API_TOKEN'],
  google: ['OD_GOOGLE_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_API_KEY'],
  kling: ['OD_KLING_API_KEY', 'KLING_API_KEY'],
  midjourney: ['OD_MIDJOURNEY_API_KEY'],
  minimax: ['OD_MINIMAX_API_KEY', 'MINIMAX_API_KEY'],
  suno: ['OD_SUNO_API_KEY'],
  udio: ['OD_UDIO_API_KEY'],
  elevenlabs: ['OD_ELEVENLABS_API_KEY', 'ELEVENLABS_API_KEY'],
  fishaudio: ['OD_FISHAUDIO_API_KEY', 'FISH_AUDIO_API_KEY'],
  senseaudio: ['OD_SENSEAUDIO_API_KEY', 'SENSEAUDIO_API_KEY'],
  aihubmix: ['OD_AIHUBMIX_API_KEY', 'AIHUBMIX_API_KEY'],
  leonardo: ['OD_LEONARDO_API_KEY', 'LEONARDO_API_KEY'],
});

const DEFAULT_BASE_URL = Object.freeze({
  openai: 'https://api.openai.com/v1',
  volcengine: 'https://ark.cn-beijing.volces.com/api/v3',
  grok: 'https://api.x.ai/v1',
  nanobanana: 'https://generativelanguage.googleapis.com',
  imagerouter: 'https://api.imagerouter.io/v1/openai',
  openrouter: 'https://openrouter.ai/api/v1',
  fal: 'https://fal.run',
  minimax: 'https://api.minimaxi.chat/v1',
  elevenlabs: 'https://api.elevenlabs.io',
  fishaudio: 'https://api.fish.audio',
  senseaudio: 'https://api.senseaudio.cn',
  aihubmix: 'https://aihubmix.com/v1',
  leonardo: 'https://cloud.leonardo.ai/api/rest/v1',
  vela: 'https://api.vela.ai/v1',
});

const PROVEDORES_NATIVOS = new Set(['grok', 'nanobanana', 'minimax', 'openrouter']);

export async function resolverConfigProvedor(providerId, projectRoot, env = process.env) {
  let apiKey;
  for (const name of ENV_KEYS[providerId] || []) {
    if (typeof env[name] === 'string' && env[name].trim()) {
      apiKey = env[name].trim();
      break;
    }
  }
  const configDirRaw = env.OD_MEDIA_CONFIG_DIR || env.OD_DATA_DIR;
  const configDir = configDirRaw
    ? path.resolve(projectRoot, expandHomePrefix(configDirRaw))
    : null;
  const configPath = configDir
    ? path.join(configDir, 'media-config.json')
    : path.join(projectRoot, '.od', 'media-config.json');
  let stored = {};
  try {
    stored = JSON.parse(await fs.readFile(configPath, 'utf8'))?.providers?.[providerId] || {};
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return {
    apiKey: apiKey || stored.apiKey || '',
    baseUrl: stored.baseUrl || DEFAULT_BASE_URL[providerId] || '',
    model: stored.model || '',
  };
}

export async function resolverAliasModelo(model, projectRoot, env = process.env) {
  if (env.OD_MEDIA_MODEL_ALIASES) {
    const aliases = JSON.parse(env.OD_MEDIA_MODEL_ALIASES);
    if (typeof aliases?.[model] === 'string' && aliases[model].trim()) return aliases[model].trim();
  }
  const configDirRaw = env.OD_MEDIA_CONFIG_DIR || env.OD_DATA_DIR;
  const configDir = configDirRaw
    ? path.resolve(projectRoot, expandHomePrefix(configDirRaw))
    : null;
  const configPath = configDir
    ? path.join(configDir, 'media-config.json')
    : path.join(projectRoot, '.od', 'media-config.json');
  try {
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    return typeof config.aliases?.[model] === 'string' && config.aliases[model].trim()
      ? config.aliases[model].trim()
      : model;
  } catch (error) {
    if (error.code === 'ENOENT') return model;
    throw error;
  }
}

function erroProvider(code, message, status = 400, retryable = false) {
  return Object.assign(new Error(message), { code, status, retryable });
}

// Porta de apps/daemon/src/media/index.ts:17-50 e apps/daemon/src/media/config.ts:359-380.
export async function gerarComRegistroOD(input, {
  env = process.env,
  fetchImpl = fetch,
  providerRegistry = {},
} = {}) {
  const config = await resolverConfigProvedor(input.providerId, input.projectRoot, env);
  if (!config.apiKey) {
    throw erroProvider('MEDIA_PROVIDER_NOT_CONFIGURED',
      `No API key configured for media provider "${input.providerId}".`, 503);
  }
  if (PROVEDORES_NATIVOS.has(input.providerId)) {
    return gerarComProvedorNativo(input, config, { env, fetchImpl });
  }
  const injectedAdapter = providerRegistry[input.providerId];
  if (typeof injectedAdapter === 'function') {
    return injectedAdapter({ input, config, fetchImpl, env });
  }
  const adapterNativo = {
    volcengine: gerarVolcengine,
    fal: gerarFal,
    leonardo: gerarLeonardo,
    elevenlabs: gerarElevenLabs,
    senseaudio: gerarSenseAudio,
    fishaudio: gerarFishAudio,
  }[input.providerId];
  if (adapterNativo) return adapterNativo(input, config, { fetchImpl, env });
  if (input.providerId === 'vela') {
    throw erroProvider('MEDIA_PROVIDER_UNSUPPORTED',
      'Provider "vela" requires the injected Vela command adapter.', 501);
  }
  if (!['openai', 'imagerouter', 'openrouter', 'custom-image', 'aihubmix'].includes(input.providerId)) {
    const adapter = providerRegistry[input.providerId];
    if (typeof adapter === 'function') {
      return adapter({ input, config, fetchImpl });
    }
    throw erroProvider('MEDIA_PROVIDER_UNSUPPORTED',
      `Provider "${input.providerId}" has no adapter registered in Koema.`, 501);
  }
  if (input.surface !== 'image') {
    throw erroProvider('MEDIA_PROVIDER_UNSUPPORTED',
      `Provider "${input.providerId}" does not support ${input.surface} through this adapter.`, 501);
  }
  const base = String(config.baseUrl || DEFAULT_BASE_URL[input.providerId] || '').replace(/\/$/, '');
  const model = config.model || input.model;
  let request;
  if (input.references?.length) {
    const form = new FormData();
    form.set('model', model);
    form.set('prompt', input.prompt || '');
    form.set('n', '1');
    form.set('size', input.aspect === '16:9' ? '1536x1024' : '1024x1024');
    for (const [index, reference] of input.references.entries()) {
      form.append('image[]', new Blob([reference.bytes], { type: reference.mime }),
        path.basename(reference.path) || `reference-${index + 1}.png`);
    }
    request = { method: 'POST', headers: { authorization: `Bearer ${config.apiKey}` }, body: form };
  } else {
    request = {
      method: 'POST',
      headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        prompt: input.prompt,
        n: 1,
        size: input.aspect === '16:9' ? '1536x1024' : '1024x1024',
        response_format: 'b64_json',
      }),
    };
  }
  const response = await fetchImpl(`${base}/images/${input.references?.length ? 'edits' : 'generations'}`, request);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const status = response.status;
    throw erroProvider(body.error?.code || 'MEDIA_PROVIDER_ERROR',
      body.error?.message || 'media provider request failed', status, status >= 500 || status === 429);
  }
  const encoded = body.data?.[0]?.b64_json;
  if (typeof encoded !== 'string' || !encoded) {
    throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
      'media provider returned no image data', 502, true);
  }
  return { bytes: Buffer.from(encoded, 'base64'), mime: 'image/png', providerId: input.providerId };
}

function jsonBody(input) {
  return JSON.stringify(input);
}

async function jsonResponse(response, provider, operation) {
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw erroProvider(`${provider.toUpperCase()}_INVALID_RESPONSE`,
      `${provider} ${operation} returned non-JSON`, 502, true);
  }
  if (!response.ok) {
    throw erroProvider(data.error?.code || `${provider.toUpperCase()}_ERROR`,
      data.error?.message || `${provider} ${operation} failed`, response.status,
      response.status >= 500 || response.status === 429);
  }
  return data;
}

async function bytesFromUrl(url, fetchImpl, provider, requestInit = {}) {
  const response = await fetchImpl(url, requestInit);
  if (!response.ok) {
    throw erroProvider(`${provider.toUpperCase()}_DOWNLOAD_FAILED`,
      `${provider} download failed`, response.status,
      response.status >= 500 || response.status === 429);
  }
  return Buffer.from(await response.arrayBuffer());
}

// Porta de apps/daemon/src/media/index.ts:1607-1675.
async function gerarVolcengine(input, config, { fetchImpl, env }) {
  if (input.surface === 'video') return gerarVolcengineVideo(input, config, { fetchImpl, env });
  if (input.surface !== 'image') {
    throw erroProvider('MEDIA_PROVIDER_UNSUPPORTED',
      `Provider "volcengine" does not support ${input.surface} through this adapter.`, 501);
  }
  const base = String(config.baseUrl || DEFAULT_BASE_URL.volcengine).replace(/\/$/, '');
  const size = input.aspect === '16:9' ? '1536x1024'
    : input.aspect === '9:16' ? '1024x1536' : '1024x1024';
  const response = await fetchImpl(`${base}/images/generations`, {
    method: 'POST',
    headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
    body: jsonBody({ model: config.model || input.model, prompt: input.prompt, size,
      response_format: 'b64_json' }),
  });
  const data = await jsonResponse(response, 'volcengine', 'image');
  const entry = data.data?.[0];
  if (typeof entry?.b64_json === 'string' && entry.b64_json) {
    return { bytes: Buffer.from(entry.b64_json, 'base64'), mime: 'image/png', providerId: 'volcengine' };
  }
  if (typeof entry?.url === 'string' && entry.url) {
    return { bytes: await bytesFromUrl(entry.url, fetchImpl, 'volcengine'), mime: 'image/png', providerId: 'volcengine' };
  }
  throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
    'volcengine image response missing b64_json/url', 502, true);
}

// Porta de apps/daemon/src/media/index.ts:1463-1605.
async function gerarVolcengineVideo(input, config, { fetchImpl, env }) {
  const base = String(config.baseUrl || DEFAULT_BASE_URL.volcengine).replace(/\/$/, '');
  const prompt = String(input.prompt || '').trim() || 'A short cinematic clip.';
  const ratio = ['1:1', '16:9', '9:16', '4:3', '3:4'].includes(input.aspect)
    ? input.aspect : '16:9';
  const duration = Number(input.length) || 5;
  const flags = [];
  if (!/--resolution\b/.test(prompt)) flags.push('--resolution 720p');
  if (!/--duration\b/.test(prompt)) flags.push(`--duration ${duration}`);
  if (!/--ratio\b/.test(prompt)) flags.push(`--ratio ${ratio}`);
  const content = [{ type: 'text', text: flags.length ? `${prompt} ${flags.join(' ')}` : prompt }];
  if (input.references?.[0]) content.push({ type: 'image_url', image_url: {
    url: `data:${input.references[0].mime};base64,${input.references[0].bytes.toString('base64')}`,
  } });
  const headers = { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' };
  const submitted = await jsonResponse(await fetchImpl(`${base}/contents/generations/tasks`, {
    method: 'POST', headers, body: jsonBody({ model: config.model || input.model, content }),
  }), 'volcengine', 'task create');
  if (!submitted.id) throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
    'volcengine task response missing id', 502, true);
  const maxPoll = Number(env?.OD_VOLCENGINE_VIDEO_MAX_POLL_MS || 720000);
  const interval = Number(env?.OD_MEDIA_POLL_INTERVAL_MS || 4000);
  const deadline = Date.now() + Math.max(0, maxPoll);
  let lastStatus = '';
  let url;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, Math.max(0, interval)));
    const status = await jsonResponse(await fetchImpl(
      `${base}/contents/generations/tasks/${encodeURIComponent(submitted.id)}`, { headers }),
    'volcengine', 'poll');
    lastStatus = status.status || '';
    input.onProgress?.(`volcengine task ${submitted.id} status=${lastStatus || 'pending'}`);
    if (lastStatus === 'succeeded') { url = status.content?.video_url; break; }
    if (lastStatus === 'failed' || lastStatus === 'cancelled') {
      throw erroProvider('VOLCENGINE_TASK_FAILED', status.error?.message || lastStatus, 502, false);
    }
  }
  if (!url) throw erroProvider('VOLCENGINE_TIMEOUT',
    `volcengine task did not finish in time (last status: ${lastStatus || 'unknown'})`, 504, true);
  return { bytes: await bytesFromUrl(url, fetchImpl, 'volcengine'), mime: 'video/mp4', providerId: 'volcengine' };
}

// Porta de apps/daemon/src/media/index.ts:3760-3800.
async function gerarFal(input, config, { fetchImpl, env }) {
  if (!['image', 'video'].includes(input.surface)) {
    throw erroProvider('MEDIA_PROVIDER_UNSUPPORTED',
      `Provider "fal" does not support ${input.surface} through this adapter.`, 501);
  }
  const model = config.model || input.model;
  const base = String(config.baseUrl || DEFAULT_BASE_URL.fal).replace(/\/$/, '');
  const endpoint = model.startsWith('fal-ai/') ? model : `fal-ai/${model}`;
  const size = ({ '16:9': 'landscape_16_9', '9:16': 'portrait_16_9',
    '4:3': 'landscape_4_3', '3:4': 'portrait_4_3' })[input.aspect] || 'square_hd';
  const falInput = input.surface === 'video'
    ? { prompt: input.prompt || 'A short cinematic clip.', aspect_ratio: input.aspect || '16:9',
      ...(input.length ? { duration: input.length } : {}) }
    : { prompt: input.prompt || 'A high-quality image.', num_images: 1,
      image_size: size, ...(endpoint.includes('flux-pro-ultra') ? { aspect_ratio: input.aspect || '1:1' } : {}) };
  if (input.references?.[0]) falInput.image_url =
    `data:${input.references[0].mime};base64,${input.references[0].bytes.toString('base64')}`;
  const response = await fetchImpl(`${base}/${endpoint}`, {
    method: 'POST',
    headers: { authorization: `Key ${config.apiKey}`, 'content-type': 'application/json' },
    body: jsonBody(falInput),
  });
  let data = await jsonResponse(response, 'fal', input.surface);
  const interval = Number(env?.OD_MEDIA_POLL_INTERVAL_MS || 1000);
  const deadline = Date.now() + Number(env?.OD_FAL_MAX_POLL_MS || 300000);
  if (data.status_url && data.response_url) {
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, interval)));
      const statusUrl = new URL(data.status_url);
      statusUrl.searchParams.set('logs', '0');
      const status = await jsonResponse(await fetchImpl(statusUrl, {
        headers: { authorization: `Key ${config.apiKey}` },
      }), 'fal', 'poll');
      input.onProgress?.(`fal task status=${status.status || 'pending'}`);
      if (status.status === 'COMPLETED') {
        data = await jsonResponse(await fetchImpl(data.response_url, {
          headers: { authorization: `Key ${config.apiKey}` },
        }), 'fal', 'result');
        break;
      }
      if (status.status === 'FAILED' || status.status === 'CANCELLED') {
        throw erroProvider('FAL_TASK_FAILED', status.error || 'fal task failed', 502, false);
      }
    }
    if (data.status_url) throw erroProvider('FAL_TIMEOUT', 'fal task did not finish in time', 504, true);
  }
  const assetUrl = input.surface === 'video'
    ? data.video?.url || data.videos?.[0]?.url : data.images?.[0]?.url;
  if (typeof assetUrl !== 'string' || !assetUrl) {
    throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
      `fal ${input.surface} response missing asset url`, 502, true);
  }
  return { bytes: await bytesFromUrl(assetUrl, fetchImpl, 'fal'),
    mime: input.surface === 'video' ? 'video/mp4' : (data.images?.[0]?.content_type || 'image/png'),
    providerId: 'fal' };
}

// Porta de apps/daemon/src/media/index.ts:2238-2330.
async function gerarLeonardo(input, config, { fetchImpl, env }) {
  if (input.surface !== 'image') {
    throw erroProvider('MEDIA_PROVIDER_UNSUPPORTED',
      `Provider "leonardo" does not support ${input.surface} through this adapter.`, 501);
  }
  const modelMap = {
    'leonardo-phoenix': '6b645e3a-d64f-4341-a6d8-7a3690fbf042',
    'leonardo-kino-xl': 'aa77f04e-3eec-4034-9c07-d0f619684628',
    'leonardo-flux-dev': 'b2614463-296c-462a-9586-aafdb8f00e36',
    'leonardo-flux-schnell': '1dd50843-d653-4516-a8e3-f0238ee453ff',
    'leonardo-anime-pastel': '1e60896f-3c26-4296-8ecc-53e2afecc132',
  };
  const model = config.model || input.model;
  const modelId = modelMap[model];
  if (!modelId) throw erroProvider('LEONARDO_MODEL_UNSUPPORTED',
    `unsupported leonardo.ai model: ${model}`, 400);
  const sizes = { '16:9': [1344, 768], '9:16': [768, 1344], '4:3': [1152, 896],
    '3:4': [896, 1152] };
  const [width, height] = sizes[input.aspect] || [1024, 1024];
  const body = { prompt: input.prompt || 'A high-quality reference image.', modelId,
    width, height, num_images: 1,
    ...(['leonardo-phoenix', 'leonardo-flux-dev', 'leonardo-flux-schnell'].includes(model)
      ? { contrast: 3.5 } : {}) };
  const base = String(config.baseUrl || DEFAULT_BASE_URL.leonardo).replace(/\/$/, '');
  const headers = { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' };
  const submitted = await jsonResponse(await fetchImpl(`${base}/generations`, {
    method: 'POST', headers, body: jsonBody(body),
  }), 'leonardo', 'submit');
  const id = submitted.sdGenerationJob?.generationId;
  if (!id) throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
    'leonardo.ai response missing generationId', 502, true);
  const deadline = Date.now() + Number(env?.OD_LEONARDO_MAX_POLL_MS || 120000);
  let url;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, Number(env?.OD_MEDIA_POLL_INTERVAL_MS || 2000)));
    const data = await jsonResponse(await fetchImpl(`${base}/generations/${encodeURIComponent(id)}`, { headers }),
      'leonardo', 'poll');
    const generation = data.generations_by_pk;
    if (generation?.status === 'COMPLETE') { url = generation.generated_images?.[0]?.url; break; }
    if (generation?.status === 'FAILED') throw erroProvider('LEONARDO_GENERATION_FAILED',
      'leonardo generation failed', 502, false);
  }
  if (!url) throw erroProvider('LEONARDO_TIMEOUT', 'leonardo generation timed out', 504, true);
  return { bytes: await bytesFromUrl(url, fetchImpl, 'leonardo'), mime: 'image/png', providerId: 'leonardo' };
}

// Porta de apps/daemon/src/media/index.ts:2634-2740.
async function gerarElevenLabs(input, config, { fetchImpl }) {
  if (input.surface !== 'audio') throw erroProvider('MEDIA_PROVIDER_UNSUPPORTED',
    `Provider "elevenlabs" does not support ${input.surface} through this adapter.`, 501);
  const model = config.model || input.model;
  const sound = input.audioKind === 'sfx' || /sound|sfx/i.test(model);
  const prompt = String(input.prompt || '').trim();
  if (!prompt) throw erroProvider('ELEVENLABS_EMPTY_PROMPT',
    `ElevenLabs ${sound ? 'SFX' : 'TTS'} prompt must not be empty. Pass --prompt before retrying.`, 400);
  if (sound && Array.from(prompt).length > 450) throw erroProvider('ELEVENLABS_PROMPT_TOO_LONG',
    `ElevenLabs SFX prompt exceeds 450 characters (${Array.from(prompt).length}). Shorten --prompt before retrying.`, 400);
  const wireModel = sound
    ? model === 'elevenlabs-sfx' ? 'eleven_text_to_sound_v2' : model
    : model === 'elevenlabs-v3' ? 'eleven_v3' : model;
  const base = String(config.baseUrl || DEFAULT_BASE_URL.elevenlabs).replace(/\/$/, '');
  const voice = encodeURIComponent(String(input.voice || '21m00Tcm4TlvDq8ikWAM').trim());
  const url = sound ? `${base}/v1/sound-generation?output_format=mp3_44100_128`
    : `${base}/v1/text-to-speech/${voice}?output_format=mp3_44100_128`;
  const body = sound ? { text: prompt, model_id: wireModel,
    duration_seconds: typeof input.duration === 'number' && Number.isFinite(input.duration)
      ? clamp(input.duration, 0.5, 30) : 5,
    prompt_influence: clamp(input.promptInfluence, 0, 1), ...(input.loop ? { loop: true } : {}) }
    : { text: prompt, model_id: wireModel,
      voice_settings: { stability: 1, similarity_boost: 1, style: 0, speed: 1, use_speaker_boost: true } };
  const response = await fetchImpl(url, { method: 'POST', headers: {
    'xi-api-key': config.apiKey, 'content-type': 'application/json' }, body: jsonBody(body) });
  if (!response.ok) {
    throw erroProvider('ELEVENLABS_ERROR', `elevenlabs ${sound ? 'sfx' : 'tts'} request failed`,
      response.status, response.status >= 500 || response.status === 429);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
    `elevenlabs ${sound ? 'sfx' : 'tts'} returned zero bytes`, 502, true);
  return { bytes, mime: 'audio/mpeg', providerId: 'elevenlabs' };
}

// Porta de apps/daemon/src/media/index.ts:3023-3205.
async function gerarSenseAudio(input, config, { fetchImpl }) {
  if (input.surface === 'audio') {
    const model = config.model || input.model;
    const wireModel = model === 'senseaudio-tts' ? 'senseaudio-tts-1.5-260319' : model;
    const voiceId = String(input.voice || 'female_0033_b').trim();
    const response = await fetchImpl(`${String(config.baseUrl || DEFAULT_BASE_URL.senseaudio).replace(/\/$/, '')}/v1/t2a_v2`, {
      ...input.requestInit,
      method: 'POST', headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
      body: jsonBody({ model: wireModel, text: String(input.prompt || '').trim() || 'This is a test.', stream: false,
        voice_setting: { voice_id: voiceId, speed: 1, vol: 1, pitch: 0 },
        audio_setting: { format: 'mp3', sample_rate: 32000, bitrate: 128000, channel: 2 } }),
    });
    const data = await senseAudioJson(response, 'tts');
    if (data.base_resp && data.base_resp.status_code !== 0) throw erroProvider('SENSEAUDIO_API_ERROR',
      `senseaudio tts api error ${data.base_resp.status_code}: ${data.base_resp.status_msg || 'unknown'}`,
      502, false);
    if (typeof data.data?.audio !== 'string' || !data.data.audio) throw erroProvider(
      'MEDIA_PROVIDER_INVALID_RESPONSE', 'senseaudio tts response missing data.audio', 502, true);
    const bytes = Buffer.from(data.data.audio, 'hex');
    if (!bytes.length) throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
      'senseaudio tts decoded zero bytes', 502, true);
    return { bytes, mime: 'audio/mpeg', providerId: 'senseaudio' };
  }
  if (input.surface !== 'image') throw erroProvider('MEDIA_PROVIDER_UNSUPPORTED',
    `Provider "senseaudio" does not support ${input.surface} through this adapter.`, 501);
  const prompt = String(input.prompt || 'A high-quality reference image.').trim().slice(0, 2000);
  const size = ({ '16:9': '1280x720', '9:16': '720x1280', '4:3': '1024x768', '3:4': '768x1024' })[input.aspect] || '1024x1024';
  const base = String(config.baseUrl || DEFAULT_BASE_URL.senseaudio).replace(/\/$/, '');
  const response = await fetchImpl(`${base}/v1/image/sync`, { method: 'POST',
    ...input.requestInit,
    headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
    body: jsonBody({ model: config.model || input.model, prompt, size,
      ...(input.references?.[0] ? { reference: `data:${input.references[0].mime};base64,${input.references[0].bytes.toString('base64')}` } : {}) }),
  });
  const data = await senseAudioJson(response, 'image');
  if (data.base_resp && data.base_resp.status_code !== 0) throw erroProvider('SENSEAUDIO_API_ERROR',
    `senseaudio image api error ${data.base_resp.status_code}: ${data.base_resp.status_msg || 'unknown'}`,
    502, false);
  if (data.error_message) throw erroProvider('SENSEAUDIO_API_ERROR',
    `senseaudio image api error: ${data.error_message}`, 502, false);
  if (!data.url) throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
    'senseaudio image response missing url', 502, true);
  return { bytes: await bytesFromUrl(data.url, fetchImpl, 'senseaudio', input.requestInit),
    mime: 'image/png', providerId: 'senseaudio' };
}

async function senseAudioJson(response, operation) {
  const text = await response.text();
  if (!response.ok) {
    throw erroProvider('SENSEAUDIO_ERROR',
      `senseaudio ${operation} ${response.status}: ${text.slice(0, 240)}`,
      response.status, response.status >= 500 || response.status === 429);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw erroProvider('SENSEAUDIO_INVALID_RESPONSE',
      `senseaudio ${operation} non-JSON: ${text.slice(0, 200)}`, 502, true);
  }
}

// Porta de apps/daemon/src/media/index.ts:3542-3605.
async function gerarFishAudio(input, config, { fetchImpl }) {
  if (input.surface !== 'audio') throw erroProvider('MEDIA_PROVIDER_UNSUPPORTED',
    `Provider "fishaudio" does not support ${input.surface} through this adapter.`, 501);
  const response = await fetchImpl(`${String(config.baseUrl || DEFAULT_BASE_URL.fishaudio).replace(/\/$/, '')}/v1/tts`, {
    method: 'POST', headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
    body: jsonBody({ text: String(input.prompt || '').trim() || 'This is a test.',
      format: 'mp3', mp3_bitrate: 128,
      model: (config.model || input.model) === 'fish-speech-2' ? 'speech-1.6' : config.model || input.model,
      normalize: true, latency: 'normal',
      ...(String(input.voice || '').trim() ? { reference_id: String(input.voice).trim() } : {}) }),
  });
  if (!response.ok) throw erroProvider('FISHAUDIO_ERROR', 'fishaudio tts request failed',
    response.status, response.status >= 500 || response.status === 429);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
    'fishaudio tts returned zero bytes', 502, true);
  return { bytes, mime: 'audio/mpeg', providerId: 'fishaudio' };
}

function clamp(value, min, max) {
  const number = Number(value);
  return Math.min(max, Math.max(min, Number.isFinite(number) ? number : min));
}

// Portas das funções renderGrokImage, renderNanoBananaImage e renderMinimaxImage
// em apps/daemon/src/media/index.ts:1677-1800, 2885-2965.
async function gerarComProvedorNativo(input, config, { env, fetchImpl }) {
  const model = String(config.model || input.model || '');
  const prompt = String(input.prompt || 'A high-quality reference image.');
  const base = String(config.baseUrl || DEFAULT_BASE_URL[input.providerId] || '').replace(/\/$/, '');
  if (input.providerId === 'openrouter') {
    return gerarImagemOpenRouter(input, config, fetchImpl, model, prompt, base);
  }
  let url;
  let headers;
  let body;
  let formato;
  if (input.providerId === 'grok') {
    url = `${base}/images/generations`;
    headers = { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' };
    body = {
      model, prompt, n: 1, aspect_ratio: grokAspect(input.aspect), response_format: 'b64_json',
    };
    formato = 'grok';
  } else if (input.providerId === 'nanobanana') {
    url = `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    headers = { 'content-type': 'application/json', 'x-goog-api-key': config.apiKey };
    body = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: { aspectRatio: googleAspect(input.aspect), imageSize: '1K' },
      },
    };
    formato = 'google';
  } else {
    const minimaxBase = String(env.OD_MINIMAX_IMAGE_BASE_URL || 'https://api.minimax.io')
      .trim().replace(/\/+$/, '');
    url = `${minimaxBase}/v1/image_generation`;
    headers = { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' };
    body = { model, prompt: String(input.prompt || '').trim() || prompt, response_format: 'base64', n: 1 };
    const ratio = minimaxAspect(input.aspect);
    if (ratio) body.aspect_ratio = ratio;
    if (input.references?.[0]) {
      const reference = input.references[0];
      body.subject_reference = [{
        type: 'character',
        image_file: `data:${reference.mime};base64,${reference.bytes.toString('base64')}`,
      }];
    }
    formato = 'minimax';
  }
  const response = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const status = response.status;
    throw erroProvider(data.error?.code || `${input.providerId.toUpperCase()}_ERROR`,
      data.error?.message || `${input.providerId} media request failed`, status,
      status >= 500 || status === 429);
  }
  if (formato === 'grok') {
    const encoded = data.data?.[0]?.b64_json;
    if (typeof encoded !== 'string' || !encoded) {
      throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
        'grok image response had no data', 502, true);
    }
    const bytes = Buffer.from(encoded, 'base64');
    return { bytes, mime: mimeForImageBytes(bytes), providerId: input.providerId };
  }
  if (formato === 'google') {
    const parts = data.candidates?.[0]?.content?.parts;
    const encoded = Array.isArray(parts)
      ? parts.find(part => typeof part.inlineData?.data === 'string')?.inlineData?.data
      : null;
    if (typeof encoded !== 'string' || !encoded) {
      throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
        'google image response had no inline image data', 502, true);
    }
    const mime = parts.find(part => typeof part.inlineData?.data === 'string')
      .inlineData.mimeType || 'image/png';
    return { bytes: Buffer.from(encoded, 'base64'), mime, providerId: input.providerId };
  }
  if (data.base_resp && data.base_resp.status_code !== 0) {
    throw erroProvider('MINIMAX_API_ERROR', data.base_resp.status_msg || 'minimax image API failed', 502, true);
  }
  const encoded = data.data?.image_base64?.[0];
  if (typeof encoded !== 'string' || !encoded) {
    throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
      'minimax image response had no image data', 502, true);
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length) {
    throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE', 'minimax returned empty image bytes', 502, true);
  }
  return { bytes, mime: 'image/png', providerId: input.providerId };
}

// Porta de apps/daemon/src/media/index.ts:1875-2000.
async function gerarImagemOpenRouter(input, config, fetchImpl, model, prompt, base) {
  if (input.surface !== 'image') {
    throw erroProvider('MEDIA_PROVIDER_UNSUPPORTED',
      `Provider "openrouter" does not support ${input.surface} through this adapter.`, 501);
  }
  const resolved = String(config.model || model).trim();
  const wireModel = resolved.startsWith('openrouter/') ? resolved.slice('openrouter/'.length) : resolved;
  const aspectRatio = openRouterAspect(input.aspect);
  const body = {
    model: wireModel,
    messages: [{ role: 'user', content: prompt }],
    modalities: wireModel.includes('gemini') ? ['image', 'text'] : ['image'],
    stream: false,
    image_config: { aspect_ratio: aspectRatio, image_size: '1K' },
  };
  const response = await fetchImpl(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.apiKey}`,
      'content-type': 'application/json',
      'HTTP-Referer': 'https://opendesign.dev',
      'X-Title': 'OpenDesign',
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw erroProvider(data.error?.code || 'OPENROUTER_ERROR',
      data.error?.message || 'openrouter image request failed', response.status,
      response.status >= 500 || response.status === 429);
  }
  const imageUrl = data.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  if (typeof imageUrl !== 'string' || !imageUrl) {
    throw erroProvider('MEDIA_PROVIDER_INVALID_RESPONSE',
      `openrouter image response contained no images for model ${wireModel}`, 502, true);
  }
  const match = imageUrl.match(/^data:image\/[^;]+;base64,(.+)$/s);
  if (match) {
    return { bytes: Buffer.from(match[1], 'base64'), mime: 'image/png', providerId: 'openrouter' };
  }
  if (imageUrl.startsWith('http')) {
    const imageResponse = await fetchImpl(imageUrl);
    if (!imageResponse.ok) {
      throw erroProvider('MEDIA_PROVIDER_ASSET_FETCH_FAILED',
        `openrouter image download ${imageResponse.status}`, imageResponse.status,
        imageResponse.status >= 500 || imageResponse.status === 429);
    }
    return { bytes: Buffer.from(await imageResponse.arrayBuffer()), mime: 'image/png', providerId: 'openrouter' };
  }
  return { bytes: Buffer.from(imageUrl, 'base64'), mime: 'image/png', providerId: 'openrouter' };
}

function openRouterAspect(aspect) {
  return ({ '1:1': '1:1', '16:9': '16:9', '9:16': '9:16', '4:3': '4:3', '3:4': '3:4' })[aspect]
    || '1:1';
}

function grokAspect(aspect) {
  return ({ '1:1': '1:1', '16:9': '16:9', '9:16': '9:16', '4:3': '4:3', '3:4': '3:4' })[aspect]
    || '16:9';
}

function mimeForImageBytes(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return 'image/png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return 'image/jpeg';
}

function googleAspect(aspect) {
  return ({ '1:1': '1:1', '16:9': '16:9', '9:16': '9:16', '4:3': '4:3', '3:4': '3:4' })[aspect]
    || '1:1';
}

function minimaxAspect(aspect) {
  return ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9'].includes(aspect)
    ? aspect
    : undefined;
}

export function providerForModel(model) {
  if (model.startsWith('vela/')) return 'vela';
  if (model.startsWith('fal-ai/')) return 'fal';
  if (model.startsWith('leonardo/')) return 'leonardo';
  if (model.startsWith('replicate/')) return 'replicate';
  if (model.startsWith('google/')) return 'google';
  if (model.startsWith('minimax/')) return 'minimax';
  if (model.startsWith('grok/')) return 'grok';
  if (model.startsWith('senseaudio/')) return 'senseaudio';
  if (model.startsWith('fishaudio/')) return 'fishaudio';
  if (model.startsWith('elevenlabs/')) return 'elevenlabs';
  if (model.startsWith('openrouter/')) return 'openrouter';
  if (model.startsWith('openai/')) return 'imagerouter';
  if (model.startsWith('aihubmix-')) return 'aihubmix';
  if (/^(gpt-image|dall-e)/.test(model)) return 'openai';
  if (model === 'custom-image') return 'custom-image';
  const exact = {
    'doubao-seedream-3-0-t2i-250415': 'volcengine',
    'doubao-seededit-3-0-i2i-250628': 'volcengine',
    'doubao-seedream-5-0-260128': 'senseaudio',
    'senseaudio-image-1.0-260319': 'senseaudio',
    'senseaudio-image-2.0-260319': 'senseaudio',
    'minimax-image-01': 'minimax',
    'grok-imagine-image': 'grok',
    'gemini-3.1-flash-image-preview': 'nanobanana',
    'flux-1.1-pro': 'bfl',
    'flux-pro': 'bfl',
    'flux-dev': 'bfl',
    'flux-schnell': 'bfl',
    'flux-kontext-pro': 'bfl',
    'flux-pro-ultra': 'fal',
    'flux-dev-fal': 'fal',
    'flux-schnell-fal': 'fal',
    'hyperframes-html': 'hyperframes',
  };
  if (exact[model]) return exact[model];
  if (/^(doubao-seedance|seedance)/.test(model)) return 'volcengine';
  if (/^(imagen-|gemini-3-pro-image)/.test(model)) return 'google';
  if (/^(ideogram|sdxl)/.test(model)) return 'replicate';
  if (/^(ideogram-v3-fal|recraft-v3-fal|sd-3\.5|veo-.*-fal|wan-.*-fal|sora-2)/.test(model)) return 'fal';
  if (/^(leonardo-|leonardo)/.test(model)) return 'leonardo';
  if (/^grok-imagine-video$/.test(model)) return 'grok';
  if (/^(minimax-video-01|minimax-tts)$/.test(model)) return 'minimax';
  if (/^grok-tts$/.test(model)) return 'grok';
  if (/^doubao-tts$/.test(model)) return 'volcengine';
  if (/^audiocraft$/.test(model)) return 'replicate';
  if (/^elevenlabs-/.test(model)) return 'elevenlabs';
  if (/^(fish-speech|fishaudio)/.test(model)) return 'fishaudio';
  if (/^(senseaudio-tts|suno-|udio-|lyria-)/.test(model)) {
    return model.startsWith('suno-') ? 'suno' : model.startsWith('udio-') ? 'udio' : 'senseaudio';
  }
  if (/^gpt-4o-mini-tts$/.test(model)) return 'openai';
  if (/^(veo-2|veo-3)$/.test(model)) return 'google';
  if (/^kling-/.test(model)) return 'kling';
  throw Object.assign(new Error(`Media model not found: "${model}"`), {
    code: 'MEDIA_MODEL_NOT_FOUND', status: 400, retryable: false,
  });
}
