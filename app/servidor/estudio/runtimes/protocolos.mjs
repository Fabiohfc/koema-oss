// Portas JSON-RPC de apps/daemon/src/agent-protocol/{acp,pi-rpc,codex-app-server}/session.ts.
import { EventEmitter } from 'node:events';

const INITIALIZE_METHOD = 'initialize';
const OPEN_METHOD = 'session/new';

const START_METHOD = Object.freeze({
  acp: 'session/prompt',
  'pi-rpc': 'prompt',
  'codex-app-server': 'turn/start',
});

const CANCEL_METHOD = Object.freeze({
  acp: 'session/cancel',
  'pi-rpc': 'session/cancel',
  'codex-app-server': 'turn/cancel',
});

/** A JSON-RPC session adapter over an injected bidirectional transport. */
export class SessaoAgente extends EventEmitter {
  constructor({ transporte, protocolo = 'acp', timeoutMs = 30000 } = {}) {
    super();
    if (!transporte?.send || !transporte?.on) {
      throw new TypeError('transporte bidirecional necessário');
    }
    if (!START_METHOD[protocolo]) throw new Error(`Protocolo não suportado: ${protocolo}`);
    this.transporte = transporte;
    this.protocolo = protocolo;
    this.timeoutMs = timeoutMs;
    this.seq = 0;
    this.pendentes = new Map();
    this.estado = 'new';
    this.turno = null;
    transporte.on('message', (message) => this.#receive(message));
    transporte.on('exit', (info) => this.#onExit(info));
  }

  #receive(value) {
    let message = value;
    if (typeof value === 'string') {
      try {
        message = JSON.parse(value);
      } catch (error) {
        this.emit('protocolError', error);
        return;
      }
    }
    if (message?.id != null && this.pendentes.has(message.id)) {
      const pending = this.pendentes.get(message.id);
      clearTimeout(pending.timer);
      this.pendentes.delete(message.id);
      if (message.error) {
        pending.reject(new Error(String(message.error.message || 'erro do protocolo')));
      } else {
        pending.resolve(message.result ?? message);
      }
      return;
    }
    this.emit(message?.method || 'message', message?.params ?? message);
  }

  #onExit(info) {
    this.estado = 'closed';
    for (const pending of this.pendentes.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Servidor de agente encerrou.'));
    }
    this.pendentes.clear();
    this.emit('exit', info);
  }

  #request(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendentes.delete(id);
        reject(new Error(`timeout: ${method}`));
      }, this.timeoutMs);
      timer.unref?.();
      this.pendentes.set(id, { resolve, reject, timer });
      try {
        this.transporte.send({ jsonrpc: '2.0', id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pendentes.delete(id);
        reject(error);
      }
    });
  }

  async abrir(params = {}) {
    if (this.estado !== 'new') throw new Error('sessão já iniciada');
    const method = this.protocolo === 'codex-app-server' ? INITIALIZE_METHOD : OPEN_METHOD;
    const result = await this.#request(method, params);
    this.estado = 'ready';
    return result;
  }

  async enviar(texto, params = {}) {
    if (this.estado !== 'ready') throw new Error('sessão não está pronta');
    this.estado = 'busy';
    try {
      const result = await this.#request(START_METHOD[this.protocolo], {
        text: String(texto),
        ...params,
      });
      this.turno = result?.turnId ?? result?.turn_id ?? this.turno;
      return result;
    } finally {
      if (this.estado === 'busy') this.estado = 'ready';
    }
  }

  async cancelar() {
    if (!['ready', 'busy'].includes(this.estado)) return false;
    const params = this.turno ? { turnId: this.turno } : {};
    await this.#request(CANCEL_METHOD[this.protocolo], params);
    this.estado = 'ready';
    return true;
  }

  async fechar() {
    if (this.estado === 'closed') return;
    try {
      await this.#request('session/close');
    } finally {
      this.estado = 'closed';
      this.transporte.close?.();
    }
  }
}

export const criarSessaoACP = (transporte) => new SessaoAgente({
  transporte,
  protocolo: 'acp',
});

export const criarSessaoPiRpc = (transporte) => new SessaoAgente({
  transporte,
  protocolo: 'pi-rpc',
});

export { attachCodexAppServerSession } from './protocolos/codex-app-server.mjs';

export const criarSessaoCodexAppServer = (transporte, options = {}) =>
  attachCodexAppServerSession({
    ...options,
    child: transporte,
  });

export {
  attachDshProfileSession,
  createDshProfileJsonlStream,
  deepseekHarnessProfile,
  parseDshProfileHostCommand,
  parseDshProfileModelsOutput,
  parseDshProfileProbeOutput,
  parseDshProfileRuntimeFrame,
} from './protocolos/dsh-profile.mjs';
