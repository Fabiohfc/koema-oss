// Onda 33r (item 3) · consentimento e controle do modo automático — persistido em <dados>/reunioes_auto.json.
// Nasce DESLIGADO (padrão = 'desligado'); três modos: 'desligado' | 'perguntar' | 'sempre'. Lista de programas e de
// horários em que nunca grava; retenção do áudio bruto (apagar depois de transcrito, como a ferramenta de
// referência faz por padrão — R17/R25 do catalog.csv).
import fs from 'node:fs';
import path from 'node:path';
import { tenta } from '../onda2/comum.mjs';
import { PROGRAMAS_CHAMADA } from './apps_chamada.mjs';

export const MODOS = Object.freeze(['desligado', 'perguntar', 'sempre']);
const PADRAO = Object.freeze({ modo: 'desligado', programas_proibidos: [], horarios_proibidos: [], apagar_audio_depois: true });
const HORA_OK = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function lerConfigAuto(arquivo) {
  const d = tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), null);
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ...PADRAO };
  return {
    modo: MODOS.includes(d.modo) ? d.modo : PADRAO.modo,
    programas_proibidos: Array.isArray(d.programas_proibidos) ? d.programas_proibidos.filter((p) => PROGRAMAS_CHAMADA.some((c) => c.id === p)) : [],
    horarios_proibidos: Array.isArray(d.horarios_proibidos) ? d.horarios_proibidos.filter((h) => h && HORA_OK.test(h.inicio) && HORA_OK.test(h.fim)) : [],
    apagar_audio_depois: d.apagar_audio_depois !== false,
  };
}
export function gravarConfigAuto(arquivo, parcial) {
  const atual = lerConfigAuto(arquivo), novo = { ...atual, ...parcial };
  if (!MODOS.includes(novo.modo)) throw new Error(`modo inválido; use: ${MODOS.join(', ')}`);
  if (!Array.isArray(novo.programas_proibidos) || !novo.programas_proibidos.every((p) => PROGRAMAS_CHAMADA.some((c) => c.id === p))) throw new Error('programa proibido desconhecido');
  if (!Array.isArray(novo.horarios_proibidos) || !novo.horarios_proibidos.every((h) => h && HORA_OK.test(h.inicio) && HORA_OK.test(h.fim))) throw new Error('horário inválido (use HH:MM)');
  fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(novo), { mode: 0o600 });
  fs.renameSync(`${arquivo}.tmp`, arquivo);
  return novo;
}
const minutos = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
/** Hora agora cai num intervalo proibido? Intervalo que vira a meia-noite (fim < início) é tratado como tal. */
export function horaProibidaAgora(config, data = new Date()) {
  const m = data.getHours() * 60 + data.getMinutes();
  return (config.horarios_proibidos || []).some(({ inicio, fim }) => {
    const i = minutos(inicio), f = minutos(fim);
    return i <= f ? m >= i && m < f : m >= i || m < f;
  });
}
/** O app/janela detectado (id de apps_chamada.mjs) está na lista de nunca-gravar? */
export const appProibido = (config, id) => Boolean(id) && (config.programas_proibidos || []).includes(id);
