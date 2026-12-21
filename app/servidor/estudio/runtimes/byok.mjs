// Porta de apps/daemon/src/byok-tools.ts:185-286.
import fs from 'node:fs/promises';
import { lookup as lookupDns } from 'node:dns/promises';
import https from 'node:https';
import { isIP } from 'node:net';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const senseAudioImageModels = [
  'senseaudio-image-2.0-260319',
  'senseaudio-image-1.0-260319',
  'doubao-seedream-5-0-260128',
];

export const BYOK_SENSEAUDIO_TOOLS = Object.freeze([
  {
    type: 'function',
    function: {
      name: 'generate_image',
      description: 'Generate an image from a text prompt using SenseAudio image models.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string' },
          aspect_ratio: {
            type: 'string',
            enum: ['1:1', '16:9', '9:16', '4:3', '3:4'],
          },
          model: { type: 'string', enum: senseAudioImageModels },
        },
        required: ['prompt'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'generate_speech',
      description: 'Generate a text-to-speech voiceover using SenseAudio TTS.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          voice_id: { type: 'string' },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'generate_video',
      description: 'Generate a short video using SenseAudio video models.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string' },
          aspect_ratio: {
            type: 'string',
            enum: ['16:9', '9:16', '4:3', '3:4', '1:1'],
          },
          duration: { type: 'integer', minimum: 4, maximum: 15 },
          resolution: { type: 'string', enum: ['480p', '720p', '1080p'] },
          generate_audio: { type: 'boolean' },
        },
        required: ['prompt'],
      },
    },
  },
]);

// Porta de apps/daemon/src/byok-tools.ts:185-396,462+,481+,1443-1693.
export const BYOK_CATALOGOS = Object.freeze({
  senseaudio: Object.freeze({
    fala: { id: 'speech', metodo: 'POST', path: '/v1/audio/speech' },
    transcricao: {
      id: 'transcription',
      metodo: 'POST',
      path: '/v1/audio/transcriptions',
    },
  }),
  aihubmix: Object.freeze({
    imagem: { id: 'image', metodo: 'POST', path: '/v1/images/generations' },
    video: { id: 'video', metodo: 'POST', path: '/v1/videos/generations' },
    fala: { id: 'speech', metodo: 'POST', path: '/v1/audio/speech' },
  }),
});

const aihubmixImageModels = Object.freeze([
  'aihubmix-gpt-image-1',
  'aihubmix-dall-e-3',
]);

const aihubmixVideoAspectRatios = Object.freeze([
  '16:9',
  '9:16',
  '1:1',
  '4:3',
  '3:4',
]);

// Porta de apps/daemon/src/byok-tools.ts:293-423.
export const BYOK_AIHUBMIX_TOOLS = Object.freeze([
  {
    type: 'function',
    function: {
      name: 'generate_image',
      description: [
        'Generate an image from a text prompt using AIHubMix image models',
        '(OpenAI-compatible). Returns a URL pointing to the rendered PNG.',
        'After this tool succeeds, embed the URL in your reply with markdown',
        'image syntax — ![alt](url) — so the user sees the image inline. Use',
        'this whenever the user asks to draw, create, generate, design, or',
        'illustrate something visual.',
      ].join(' '),
      parameters: {
        type: 'object',
        properties: {
          prompt: {
            type: 'string',
            description: [
              'Detailed visual description of the image (Chinese or English are',
              'both fine). Include subject, style, lighting, composition.',
              'Maximum 2000 characters.',
            ].join(' '),
          },
          aspect_ratio: {
            type: 'string',
            enum: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            description: [
              'Output aspect ratio. 1:1 for square avatars and product shots,',
              '16:9 for hero banners, 9:16 for vertical phone posters, 4:3 for',
              'editorial covers, 3:4 for posters. Defaults to 1:1 when omitted.',
            ].join(' '),
          },
          model: {
            type: 'string',
            enum: aihubmixImageModels,
            description: 'Optional model override. Omit this to use the user-configured default from Settings (gpt-image-1 when unset).',
          },
        },
        required: ['prompt'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'generate_speech',
      description: [
        'Generate a text-to-speech voiceover using AIHubMix TTS',
        '(OpenAI-compatible). Returns a URL pointing to the rendered MP3.',
        'Use this whenever the user asks for narration, voiceover, speech,',
        'TTS, or spoken audio. After this tool succeeds, reply with a clickable',
        'markdown link to the MP3.',
      ].join(' '),
      parameters: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: 'Exact script to speak. Include only the words that should be spoken, not production notes.',
          },
          voice_id: {
            type: 'string',
            description: 'Optional OpenAI-style voice id (alloy, echo, fable, onyx, nova, shimmer). Defaults to alloy.',
          },
          model: {
            type: 'string',
            description: [
              'Optional TTS model override (an `aihubmix-` prefixed speech',
              'model id). Omit to use the user-configured default from Settings',
              '/ the composer voice-model picker.',
            ].join(' '),
          },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'generate_video',
      description: [
        'Generate a short video (4–15 seconds) from a text prompt using',
        'AIHubMix video models (e.g. the ByteDance Seedance gateway). This is',
        'an asynchronous call that can take 30 s to a few minutes — the daemon',
        'polls the job for you, so the user just sees the chat waiting. After',
        'this tool succeeds, embed the returned URL in your reply as a markdown',
        'link, e.g. `[▶ Play video](url)`, because the chat markdown renderer',
        'does not currently render `<video>` tags inline. Use this whenever the',
        'user asks for a video, clip, animation, or motion graphic.',
      ].join(' '),
      parameters: {
        type: 'object',
        properties: {
          prompt: {
            type: 'string',
            description: [
              'Detailed motion description of the video. Include subject,',
              'action / camera move / scene transitions, style, lighting.',
              'Chinese or English. Maximum 2000 characters.',
            ].join(' '),
          },
          aspect_ratio: {
            type: 'string',
            enum: aihubmixVideoAspectRatios,
            description: [
              'Output aspect ratio. 16:9 for cinematic, 9:16 for vertical',
              '(phone / TikTok), 1:1 for social square, 4:3 / 3:4 for editorial.',
              'Defaults to 16:9.',
            ].join(' '),
          },
          duration: {
            type: 'integer',
            minimum: 4,
            maximum: 15,
            description: [
              'Video length in seconds (integer). Allowed range 4–15; defaults',
              'to 5. Shorter durations finish faster.',
            ].join(' '),
          },
          model: {
            type: 'string',
            description: [
              'Optional model override (an `aihubmix-` prefixed video model id).',
              'Omit this to use the user-configured default from Settings / the',
              'composer video picker.',
            ].join(' '),
          },
          image_url: {
            type: 'string',
            description: [
              'Reference image for image-to-video (i2v) models — the first',
              'frame / character the video animates. Pass the daemon file URL of',
              'an image already in this project (e.g. an uploaded reference or a',
              'previously generated image, like',
              '/api/projects/<id>/files/<name>.png). REQUIRED when the selected',
              'model is an i2v model (its id contains "i2v"); for those models,',
              'if you omit it the daemon falls back to the most recent image in',
              'the project.',
            ].join(' '),
          },
        },
        required: ['prompt'],
      },
    },
  },
]);

const SENSEAUDIO_IMAGE_MODELS = new Set(senseAudioImageModels);
const IMAGE_SIZE_BY_ASPECT = Object.freeze({
  '1:1': '1024x1024',
  '16:9': '1280x720',
  '9:16': '720x1280',
  '4:3': '1024x768',
  '3:4': '768x1024',
});
const IMAGE_PROMPT_MAX_LENGTH = 2000;
const VIDEO_PROMPT_MAX_LENGTH = 2000;
const SENSEAUDIO_VIDEO_MODEL = 'doubao-seedance-2-0-260128';
const SENSEAUDIO_VIDEO_DURATION_DEFAULT = 5;
const SENSEAUDIO_VIDEO_DURATION_MIN = 4;
const SENSEAUDIO_VIDEO_DURATION_MAX = 15;
const SENSEAUDIO_VIDEO_MAX_POLLS = 120;
const SENSEAUDIO_VIDEO_POLL_INTERVAL_MS_DEFAULT = 5000;
const SENSEAUDIO_VIDEO_PROGRESS_LOG_EVERY = 12;
const SENSEAUDIO_VIDEO_ASPECT_RATIOS = Object.freeze([
  '16:9', '9:16', '4:3', '3:4', '1:1',
]);
const SENSEAUDIO_VIDEO_RESOLUTIONS = Object.freeze(['480p', '720p', '1080p']);
const SENSEAUDIO_TTS_MODEL = 'senseaudio-tts-1.5-260319';
const SENSEAUDIO_DEFAULT_VOICE_ID = 'female_0033_b';
const SENSEAUDIO_DEFAULT_BASE_URL = 'https://api.senseaudio.cn';
const HEX_AUDIO_PATTERN = /^[0-9a-f]+$/i;

function safeProjectId(projectId) {
  return typeof projectId === 'string'
    && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(projectId);
}

async function ensureImageProject(projectsRoot, projectId) {
  if (!safeProjectId(projectId)) throw new Error('project id is invalid');
  const root = path.resolve(projectsRoot);
  const directory = path.resolve(root, projectId);
  if (!directory.startsWith(`${root}${path.sep}`)) {
    throw new Error('project path escapes projects root');
  }
  await fs.mkdir(directory, { recursive: true });
  return directory;
}

function appendSenseAudioApiPath(baseUrl, suffix) {
  const base = String(baseUrl || SENSEAUDIO_DEFAULT_BASE_URL).replace(/\/+$/, '');
  const cleanSuffix = suffix.replace(/^\/+/, '');
  if (/\/v1(?:\/openai)?$/i.test(base)) return `${base}/${cleanSuffix}`;
  return `${base}/v1/${cleanSuffix}`;
}

// Porta de apps/daemon/src/byok-tools.ts:481-575.
export async function executeGenerateSpeech(args = {}, context = {}) {
  const text = typeof args.text === 'string' ? args.text.trim() : '';
  if (!text) return { ok: false, error: 'text is required' };

  let directory;
  try {
    directory = await (context.ensureProject || ensureImageProject)(
      context.projectsRoot,
      context.projectId,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `invalid projectId for speech storage: ${message}` };
  }

  if (!context.upstreamApiKey) {
    return { ok: false, error: 'no SenseAudio API key available' };
  }
  const voiceId = typeof args.voice_id === 'string' && args.voice_id.trim()
    ? args.voice_id.trim()
    : SENSEAUDIO_DEFAULT_VOICE_ID;
  const endpoint = appendSenseAudioApiPath(
    context.upstreamBaseUrl,
    't2a_v2',
  );
  let response;
  let data;
  try {
    response = await (context.fetchImpl || fetch)(endpoint, {
      ...context.requestInit,
      method: 'POST',
      redirect: 'error',
      headers: {
        authorization: `Bearer ${context.upstreamApiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: SENSEAUDIO_TTS_MODEL,
        text,
        stream: false,
        voice_setting: { voice_id: voiceId, speed: 1, vol: 1, pitch: 0 },
        audio_setting: {
          format: 'mp3', sample_rate: 32000, bitrate: 128000, channel: 2,
        },
      }),
    });
    const responseText = await response.text();
    if (!response.ok) {
      return {
        ok: false,
        error: `senseaudio speech ${response.status}: ${responseText.slice(0, 240)}`,
      };
    }
    try {
      data = JSON.parse(responseText);
    } catch {
      return {
        ok: false,
        error: `senseaudio speech non-JSON: ${responseText.slice(0, 200)}`,
      };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (data?.base_resp && data.base_resp.status_code !== 0) {
    return {
      ok: false,
      error: `senseaudio speech api error ${data.base_resp.status_code}: `
        + `${data.base_resp.status_msg || 'unknown'}`,
    };
  }
  const hex = data?.data?.audio;
  if (typeof hex !== 'string' || !hex) {
    return { ok: false, error: 'senseaudio speech response missing data.audio' };
  }
  if (hex.length % 2 !== 0 || !HEX_AUDIO_PATTERN.test(hex)) {
    return { ok: false, error: 'senseaudio speech response contained invalid hex audio' };
  }
  const bytes = Buffer.from(hex, 'hex');
  if (!bytes.length) {
    return { ok: false, error: 'senseaudio speech decoded zero bytes' };
  }
  const id = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
  const filename = `byok-speech-${id}.mp3`;
  await (context.writeFile || fs.writeFile)(path.join(directory, filename), bytes);
  return {
    ok: true,
    url: `/api/projects/${encodeURIComponent(context.projectId)}/files/${filename}`,
  };
}

function validImageDownloadUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return host !== 'localhost'
    && host !== '::1'
    && !host.startsWith('127.')
    && !host.startsWith('10.')
    && !host.startsWith('192.168.')
    && !/^172\.(1[6-9]|2\d|3[01])\./.test(host)
    && host !== '169.254.169.254';
}

function isPublicAddress(address) {
  if (isIP(address) === 4) {
    const octets = address.split('.').map(Number);
    const [first, second] = octets;
    return first !== 0
      && first !== 10
      && first !== 127
      && !(first === 169 && second === 254)
      && !(first === 172 && second >= 16 && second <= 31)
      && !(first === 192 && second === 168)
      && !(first === 100 && second >= 64 && second <= 127)
      && !(first === 192 && second === 0)
      && !(first === 192 && second === 88 && octets[2] === 99)
      && !(first === 192 && second === 0 && octets[2] === 2)
      && !(first === 198 && (second === 18 || second === 19))
      && !(first === 198 && second === 51 && octets[2] === 100)
      && !(first === 203 && second === 0 && octets[2] === 113)
      && first < 224;
  }
  if (isIP(address) === 6) {
    const normalized = address.toLowerCase();
    const mappedIpv4 = normalized.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
    if (mappedIpv4) return isPublicAddress(mappedIpv4);
    const firstSegment = Number.parseInt(normalized.split(':')[0] || '0', 16);
    return firstSegment >= 0x2000
      && firstSegment <= 0x3fff
      && !normalized.startsWith('2001:db8:');
  }
  return false;
}

async function fetchPinnedExternalAsset(rawUrl, requestInit = {}) {
  if (!validImageDownloadUrl(rawUrl)) throw new Error('external HTTPS URL required');
  const url = new URL(rawUrl);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addressFamily = isIP(hostname);
  let addresses;
  if (addressFamily) {
    addresses = [{ address: hostname, family: addressFamily }];
  } else {
    addresses = await lookupDns(hostname, { all: true, verbatim: true });
  }
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new Error('asset host resolves to a non-public address');
  }
  const pinned = addresses[0];
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method: 'GET',
      signal: requestInit.signal,
      servername: addressFamily ? undefined : hostname,
      lookup: (_host, _options, callback) => {
        callback(null, pinned.address, pinned.family);
      },
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      response.on('error', reject);
      response.on('end', () => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          for (const entry of Array.isArray(value) ? value : [value]) {
            if (entry !== undefined) headers.append(name, String(entry));
          }
        }
        resolve(new Response(Buffer.concat(chunks), {
          status: response.statusCode || 502,
          headers,
        }));
      });
    });
    request.on('error', reject);
    request.end();
  });
}

// porta de apps/daemon/src/byok-tools.ts:593.
export async function executeGenerateImage(args = {}, context = {}) {
  const promptRaw = typeof args.prompt === 'string' ? args.prompt.trim() : '';
  if (!promptRaw) return { ok: false, error: 'prompt is required' };
  const prompt = promptRaw.slice(0, IMAGE_PROMPT_MAX_LENGTH);
  const aspect = Object.hasOwn(IMAGE_SIZE_BY_ASPECT, args.aspect_ratio)
    ? args.aspect_ratio
    : '1:1';
  const model = SENSEAUDIO_IMAGE_MODELS.has(args.model)
    ? args.model
    : SENSEAUDIO_IMAGE_MODELS.has(context.defaultImageModel)
      ? context.defaultImageModel
      : 'senseaudio-image-2.0-260319';

  let directory;
  try {
    directory = await (context.ensureProject || ensureImageProject)(
      context.projectsRoot,
      context.projectId,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `invalid projectId for image storage: ${message}` };
  }

  let apiKey = context.upstreamApiKey;
  let baseUrl = context.upstreamBaseUrl || 'https://api.senseaudio.cn';
  if (!apiKey) {
    const provider = await context.resolveProviderConfig?.('senseaudio');
    apiKey = provider?.apiKey || '';
    if (provider?.baseUrl) baseUrl = provider.baseUrl;
  }
  if (!apiKey) return { ok: false, error: 'no SenseAudio API key available' };

  const fetchImpl = context.fetchImpl || fetch;
  const requestInit = context.requestInit || {};
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/v1/image/sync`;
  let imageUrl;
  try {
    const response = await fetchImpl(endpoint, {
      ...requestInit,
      method: 'POST',
      headers: {
        ...requestInit.headers,
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ model, prompt, size: IMAGE_SIZE_BY_ASPECT[aspect] }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return {
        ok: false,
        error: `senseaudio image ${response.status}: ${detail.slice(0, 240)}`,
      };
    }
    const data = await response.json();
    if (data?.base_resp && data.base_resp.status_code !== 0) {
      return {
        ok: false,
        error: `senseaudio image api error ${data.base_resp.status_code}: ${data.base_resp.status_msg || 'unknown'}`,
      };
    }
    if (typeof data?.error_message === 'string' && data.error_message) {
      return { ok: false, error: `senseaudio image: ${data.error_message}` };
    }
    if (typeof data?.url !== 'string' || !data.url) {
      return { ok: false, error: 'senseaudio image response missing url' };
    }
    imageUrl = data.url;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  if (!validImageDownloadUrl(imageUrl) && !context.fetchExternalAsset) {
    return { ok: false, error: 'image download failed: external HTTPS URL required' };
  }
  let bytes;
  try {
    const assetRequestInit = { redirect: 'error' };
    const response = context.fetchExternalAsset
      ? await context.fetchExternalAsset(imageUrl, assetRequestInit)
      : context.fetchImpl
        ? await fetchImpl(imageUrl, { ...assetRequestInit, method: 'GET' })
        : await fetchPinnedExternalAsset(imageUrl, requestInit);
    if (!response.ok) return { ok: false, error: `image download ${response.status}` };
    bytes = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `image download failed: ${message}` };
  }
  if (bytes.length === 0) {
    return { ok: false, error: 'image download returned zero bytes' };
  }

  const id = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
  const filename = `byok-${id}.png`;
  await (context.writeFile || fs.writeFile)(path.join(directory, filename), bytes);
  return {
    ok: true,
    url: `/api/projects/${encodeURIComponent(context.projectId)}/files/${filename}`,
  };
}

function sanitizeVideoAspectRatio(raw) {
  return typeof raw === 'string' && SENSEAUDIO_VIDEO_ASPECT_RATIOS.includes(raw)
    ? raw
    : '16:9';
}

function sanitizeVideoResolution(raw) {
  return typeof raw === 'string' && SENSEAUDIO_VIDEO_RESOLUTIONS.includes(raw)
    ? raw
    : '720p';
}

function sanitizeVideoDuration(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return SENSEAUDIO_VIDEO_DURATION_DEFAULT;
  }
  return Math.max(
    SENSEAUDIO_VIDEO_DURATION_MIN,
    Math.min(SENSEAUDIO_VIDEO_DURATION_MAX, Math.round(raw)),
  );
}

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

// porta de apps/daemon/src/byok-tools.ts:748-970.
/** OD163: create, poll, download, and persist a SenseAudio video job. */
export async function executeGenerateVideo(args = {}, context = {}) {
  const rawPrompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
  if (!rawPrompt) return { ok: false, error: 'prompt is required' };
  const prompt = rawPrompt.slice(0, VIDEO_PROMPT_MAX_LENGTH);
  const ratio = sanitizeVideoAspectRatio(args.aspect_ratio);
  const resolution = sanitizeVideoResolution(args.resolution);
  const duration = sanitizeVideoDuration(args.duration);
  const generateAudio = args.generate_audio === true;

  let directory;
  try {
    directory = await (context.ensureProject || ensureImageProject)(
      context.projectsRoot,
      context.projectId,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `invalid projectId for video storage: ${message}` };
  }

  let apiKey = context.upstreamApiKey;
  let baseUrl = context.upstreamBaseUrl || 'https://api.senseaudio.cn';
  if (!apiKey) {
    const provider = await context.resolveProviderConfig?.('senseaudio');
    apiKey = provider?.apiKey || '';
    if (provider?.baseUrl) baseUrl = provider.baseUrl;
  }
  if (!apiKey) return { ok: false, error: 'no SenseAudio API key available' };

  const fetchImpl = context.fetchImpl || fetch;
  const requestInit = context.requestInit || {};
  const endpoint = baseUrl.replace(/\/+$/, '');
  let taskId;
  try {
    const response = await fetchImpl(`${endpoint}/v1/video/create`, {
      ...requestInit,
      method: 'POST',
      headers: {
        ...requestInit.headers,
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: SENSEAUDIO_VIDEO_MODEL,
        content: [{ type: 'text', text: prompt }],
        duration,
        resolution,
        ratio,
        provider_specific: { generate_audio: generateAudio },
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return {
        ok: false,
        error: `senseaudio video create ${response.status}: ${detail.slice(0, 240)}`,
      };
    }
    const data = await response.json();
    if (typeof data?.task_id !== 'string' || !data.task_id) {
      return { ok: false, error: 'senseaudio video create response missing task_id' };
    }
    taskId = data.task_id;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  const pollInterval = context.videoPollIntervalMs
    ?? SENSEAUDIO_VIDEO_POLL_INTERVAL_MS_DEFAULT;
  let videoUrl = '';
  for (let attempt = 0; attempt < SENSEAUDIO_VIDEO_MAX_POLLS; attempt += 1) {
    await sleep(pollInterval);
    let response;
    try {
      response = await fetchImpl(
        `${endpoint}/v1/video/status?id=${encodeURIComponent(taskId)}`,
        {
          ...requestInit,
          method: 'GET',
          headers: { ...requestInit.headers, authorization: `Bearer ${apiKey}` },
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, error: `senseaudio video poll failed: ${message}` };
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return {
        ok: false,
        error: `senseaudio video status ${response.status}: ${detail.slice(0, 240)}`,
      };
    }
    const data = await response.json();
    if (data?.status === 'completed') {
      if (typeof data.video_url !== 'string' || !data.video_url) {
        return {
          ok: false,
          error: 'senseaudio video status completed but missing video_url',
        };
      }
      videoUrl = data.video_url;
      break;
    }
    if (data?.status === 'failed') {
      return {
        ok: false,
        error: `senseaudio video failed: ${data.error_message || 'unknown reason'}`,
      };
    }
    if ((attempt + 1) % SENSEAUDIO_VIDEO_PROGRESS_LOG_EVERY === 0) {
      const progress = typeof data.progress === 'number' ? data.progress : '?';
      context.log?.(
        `[proxy:senseaudio] generate_video poll ${attempt + 1}/`
        + `${SENSEAUDIO_VIDEO_MAX_POLLS} task=${taskId} `
        + `status=${data.status ?? 'unknown'} progress=${progress}`,
      );
    }
  }
  if (!videoUrl) {
    return {
      ok: false,
      error: `senseaudio video timed out after ${SENSEAUDIO_VIDEO_MAX_POLLS} polls`,
    };
  }

  let bytes;
  try {
    const response = context.fetchExternalAsset
      ? await context.fetchExternalAsset(videoUrl, { ...requestInit, redirect: 'error' })
      : await fetchPinnedExternalAsset(videoUrl, requestInit);
    if (!response.ok) return { ok: false, error: `video download ${response.status}` };
    bytes = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `video download failed: ${message}` };
  }
  if (bytes.length === 0) {
    return { ok: false, error: 'video download returned zero bytes' };
  }

  const id = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
  const filename = `byok-video-${id}.mp4`;
  await (context.writeFile || fs.writeFile)(path.join(directory, filename), bytes);
  return {
    ok: true,
    url: `/api/projects/${encodeURIComponent(context.projectId)}/files/${filename}`,
  };
}

export function criarFerramentasBYOK({ cofre, fetchImpl = fetch, endpoints = {} } = {}) {
  async function chamar(provedor, tipo, entrada) {
    const op = BYOK_CATALOGOS[provedor]?.[tipo];
    if (!op) throw new Error('Operação BYOK não suportada.');
    const cred = await cofre?.obter?.(provedor);
    if (!cred?.valor) {
      throw new Error(`Credencial ${provedor} indisponível no cofre da Koema.`);
    }
    const base = endpoints[provedor];
    if (!base) throw new Error(`Endpoint ${provedor} não configurado.`);
    const url = new URL(op.path, base);
    const resp = await fetchImpl(url, {
      method: op.metodo,
      headers: {
        authorization: `Bearer ${cred.valor}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(entrada),
      signal: AbortSignal.timeout(120000),
    });
    if (!resp.ok) {
      throw new Error(`${provedor}/${tipo} recusou a solicitação (HTTP ${resp.status}).`);
    }
    return resp.json();
  }
  return Object.freeze({
    catalogo: BYOK_CATALOGOS,
    senseAudioTools: BYOK_SENSEAUDIO_TOOLS,
    gerarVideo: (entrada) => chamar('aihubmix', 'video', entrada),
    gerarFala: (entrada) => chamar(entrada.provedor || 'senseaudio', 'fala', entrada),
    gerarImagem: (entrada) => chamar('aihubmix', 'imagem', entrada),
  });
}
