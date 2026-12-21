// Onda 3 (c) · sentidos: microfone, câmera e leitura de tela. Tudo DESLIGADO por padrão.
// Fábio 19/12: "por padrão já deixa sempre ligado ao abrir". Com `arquivo`, o que o DONO ligou (com confirmação) fica gravado e volta
// ligado quando o app abre (`religar`); desligar apaga do arquivo. Sem `arquivo` (ensaio), o estado some quando a ponte reinicia.
// Ligar pede confirmação; desligar não (é o lado seguro). Cada sentido expõe "ligado desde HH:MM".
// Além do que o app ligou, a leitura mostra o que está em uso DE FATO na máquina (outro programa pode ter ligado): o indicador não mente.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, recusa, exigeConfirmacao, roda, tenta } from '../onda2/comum.mjs';

export const SENTIDOS = {
  microfone: { nome: 'Microfone', efeito: 'o app passa a poder ouvir pelo microfone desta máquina', unidade: null },
  camera: { nome: 'Câmera', efeito: 'sobe a câmera-IA (koema-camera-ia.service: câmera virtual com desfoque e enquadramento)', unidade: 'koema-camera-ia.service' },
  tela: { nome: 'Leitura de tela', efeito: 'o app passa a poder capturar a sua tela', unidade: null },
};
const hhmm = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false });
const ativo = async (u) => (await roda('systemctl', ['--user', 'is-active', u])).saida.trim() === 'active';
const desde = async (u) => Date.parse((await roda('systemctl', ['--user', 'show', u, '-p', 'ActiveEnterTimestamp', '--value'])).saida.trim().replace(/^\w+ /, '')) || null;

// Leitura do estado real (só leitura; nenhum dispositivo é aberto).
export const OBSERVAR = {
  async microfone() { // quem está gravando do microfone agora, pelo PipeWire; fluxo sem nome de aplicativo é infraestrutura de áudio (cancelamento de eco)
    const r = await roda('pactl', ['list', 'source-outputs']);
    const apps = [...r.saida.matchAll(/application\.name = "([^"]{1,60})"/g)].map((m) => m[1]);
    return { em_uso: apps.length > 0, por: [...new Set(apps)], fonte: 'pactl list source-outputs' };
  },
  async camera() { // serviços de câmera da Koema + qualquer processo do usuário com /dev/video* aberto
    const por = new Set(); let d = null;
    for (const u of ['koema-camera-ia.service', 'koema-vigia-rosto.service']) if (await ativo(u)) { por.add(u); d ??= await desde(u); }
    for (const pid of tenta(() => fs.readdirSync('/proc'), []).filter((x) => /^\d+$/.test(x))) tenta(() => {
      if (fs.readdirSync(`/proc/${pid}/fd`).some((f) => tenta(() => /^\/dev\/video\d+$/.test(fs.readlinkSync(`/proc/${pid}/fd/${f}`)), false))) por.add(fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim());
    });
    return { em_uso: por.size > 0, por: [...por], desde: d, fonte: 'systemd do usuário + /proc/*/fd' };
  },
  async tela() { // último uso do MCP koema-tela (hora e ferramenta; nunca o título da janela) e o Sunshine (espelha a tela no tablet)
    const ultima = tenta(() => { const t = fs.readFileSync(path.join(HOME, '.koema/tela/acoes.log'), 'utf8').trimEnd().split('\n').at(-1); const o = JSON.parse(t); return { em: Date.parse(o.ts.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')) || null, ferramenta: String(o.ferramenta).slice(0, 40) }; }, null);
    const sunshine = await ativo('koema-sunshine.service');
    return { em_uso: sunshine, por: sunshine ? ['koema-sunshine.service'] : [], desde: sunshine ? await desde('koema-sunshine.service') : null, ultima_captura: ultima, fonte: '~/.koema/tela/acoes.log + systemd do usuário' };
  },
};
const EFEITOS = {
  ligar: async (u) => (await roda('systemctl', ['--user', 'start', u], { timeout: 20000 })).ok,
  desligar: async (u) => (await roda('systemctl', ['--user', 'stop', u], { timeout: 20000 })).ok,
};

export function criarSentidos({ agora = Date.now, observar = OBSERVAR, efeitos = EFEITOS, arquivo = null } = {}) {
  const st = Object.fromEntries(Object.keys(SENTIDOS).map((k) => [k, { ligado: false, desde: null }]));
  const grava = () => { if (arquivo) tenta(() => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(arquivo, JSON.stringify(Object.keys(st).filter((k) => st[k].ligado)), { mode: 0o600 }); }); };
  const def = (id) => (typeof id === 'string' && Object.hasOwn(SENTIDOS, id) ? SENTIDOS[id] : recusa(400, `sentido desconhecido; existem: ${Object.keys(SENTIDOS).join(', ')}`));
  return {
    async estado() {
      const saida = {};
      for (const [id, s] of Object.entries(SENTIDOS)) {
        const obs = await Promise.resolve().then(() => observar[id]()).catch(() => null), e = st[id];
        const fora = !e.ligado && obs?.em_uso;
        saida[id] = { nome: s.nome, ligado: e.ligado, desde: e.desde,
          indicador: e.ligado ? `ligado desde ${hhmm(e.desde)}` : fora ? `em uso fora do app${obs.desde ? ` desde ${hhmm(obs.desde)}` : ''} (${obs.por.join(', ')})` : null,
          observado: obs };
      }
      return { sentidos: saida, padrao: arquivo ? 'o que você ligou volta ligado quando o app abre; desligar tira' : 'tudo desligado; o estado some quando a ponte reinicia' };
    },
    async ligar(corpo) {
      const s = def(corpo.sentido), e = st[corpo.sentido];
      if (e.ligado) recusa(409, `${s.nome} já está ligado desde ${hhmm(e.desde)}`);
      const resumo = `Ligar ${s.nome}: ${s.efeito}. Fica um indicador visível "ligado desde HH:MM" até você desligar.`;
      exigeConfirmacao(corpo, resumo);
      if (s.unidade && !await efeitos.ligar(s.unidade)) recusa(502, `não consegui ligar ${s.unidade}; ${s.nome} segue desligado`);
      e.ligado = true; e.desde = agora(); grava();
      return { feito: resumo, indicador: `ligado desde ${hhmm(e.desde)}`, desfazer: { rota: '/api/k/o3/sentidos/desligar', corpo: { sentido: corpo.sentido } } };
    },
    async desligar(corpo) {
      const s = def(corpo.sentido), e = st[corpo.sentido];
      const parou = s.unidade ? await efeitos.desligar(s.unidade) : true;
      e.ligado = false; e.desde = null; grava(); // o app deixa de usar de qualquer jeito; se o serviço não parou, a leitura observada continua mostrando
      if (!parou) recusa(502, `o app desligou ${s.nome}, mas ${s.unidade} não parou: confira o indicador`);
      return { feito: `Desligar ${s.nome}` };
    },
    // Ao abrir o app: volta ligado o que o dono deixou ligado (o arquivo só guarda nomes de sentidos conhecidos).
    async religar() {
      const ids = (arquivo ? tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), []) : []) || [];
      const feitos = [];
      for (const id of Array.isArray(ids) ? ids : []) {
        if (!Object.hasOwn(SENTIDOS, id) || st[id].ligado) continue;
        if (SENTIDOS[id].unidade && !await efeitos.ligar(SENTIDOS[id].unidade)) continue;
        st[id].ligado = true; st[id].desde = agora(); feitos.push(id);
      }
      return feitos;
    },
    // Para a casca do app (Electron) decidir se libera getUserMedia / desktopCapturer: só com o sentido ligado aqui.
    permitido: (id) => st[id]?.ligado === true,
  };
}
