import { lookup as dnsLookup } from 'node:dns/promises';
import net from 'node:net';
import { recusa } from '../../onda2/comum.mjs';

function publicAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b, c] = address.split('.').map(Number);
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (!net.isIPv6(address)) return false;
  const normalized = address.toLowerCase();
  return /^[23][0-9a-f]{0,3}:/.test(normalized) &&
    !normalized.startsWith('2001:db8:') &&
    !normalized.startsWith('ff') &&
    !normalized.startsWith('fe8') &&
    !normalized.startsWith('fe9') &&
    !normalized.startsWith('fea') &&
    !normalized.startsWith('feb');
}

// porta de apps/daemon/src/public-asset-fetch.ts:67
export function createValidatingLookup(lookupImpl = dnsLookup) {
  return (hostname, options, callback) => {
    const cb = (typeof options === 'function' ? options : callback);
    const opts = typeof options === 'function' ? {} : (options ?? {});
    lookupImpl(hostname, opts, (error, address, family) => {
      if (error) return cb(error);
      const addresses = Array.isArray(address)
        ? address
        : [{ address, family }];
      for (const entry of addresses) {
        const resolved = typeof entry === 'string' ? entry : entry.address;
        if (!publicAddress(String(resolved))) {
          return cb(new Error(
            `public asset host resolves to a non-public address: ${resolved}`,
          ));
        }
      }
      return cb(null, address, family);
    });
  };
}

// porta de apps/daemon/src/public-asset-fetch.ts:120
export async function safeFetch(input, {
  fetchImpl = globalThis.fetch,
  lookup = dnsLookup,
  maxBytes = 2_000_000,
  timeoutMs = 5_000,
  maxRedirects = 5,
  signal,
} = {}) {
  const controller = new AbortController();
  const forwardAbort = () => controller.abort(signal.reason);
  if (signal?.aborted) forwardAbort();
  else signal?.addEventListener('abort', forwardAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let current;
  try {
    current = new URL(input);
    for (let redirect = 0; ; redirect += 1) {
      const host = current.hostname.replace(/^\[|\]$/g, '');
      if (
        !['http:', 'https:'].includes(current.protocol) ||
        current.username || current.password || host === 'localhost' ||
        host.endsWith('.local') || !publicAddress(host) && net.isIP(host)
      ) recusa(400, 'host local ou protocolo inseguro');

      let addresses;
      if (net.isIP(host)) {
        addresses = [{ address: host }];
      } else {
        try {
          addresses = await Promise.race([
            lookup(host, { all: true, verbatim: true }),
            rejectWhenAborted(controller.signal),
          ]);
        } catch {
          if (controller.signal.aborted) throw controller.signal.reason;
          recusa(400, 'host não resolve');
        }
      }
      if (!addresses?.length || addresses.some(item => !publicAddress(item.address))) {
        recusa(400, 'host local ou protocolo inseguro');
      }

      const response = await fetchImpl(current.href, {
        signal: controller.signal,
        redirect: 'manual',
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers?.get?.('location');
        if (!location || redirect >= maxRedirects) recusa(502, 'redirecionamento remoto inválido');
        current = new URL(location, current);
        continue;
      }
      if (!response.ok) recusa(502, 'fetch remoto falhou');
      const bytes = await readLimitedBody(response, maxBytes);
      return { response, bytes, url: current.href };
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

function rejectWhenAborted(signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

async function readLimitedBody(response, maxBytes) {
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        recusa(413, 'resposta excede limite');
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, size);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > maxBytes) recusa(413, 'resposta excede limite');
  return bytes;
}
