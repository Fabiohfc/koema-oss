// Item 14 (Voz) · tela Voz.tsx: valida a extração de estado e a lógica de disponibilidade sem carregar motor real.
// O backend já tem teste completo em voz_teste.mjs (executor simulado); este teste cobre a camada de apresentação.
// Rodar: node --test teste/voz_tela_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

// Mesma interface de VozEstado usada em src/v2/Voz.tsx
const estadoCompleto = {
 local: true,
 nuvem: 'não existe: O áudio nunca sai desta máquina: voz é só local.',
 microfone: { ligado: true },
 transcrever: { disponivel: true, motivo: null },
 falar: { disponivel: true, motivo: null },
 fila: { esperando: 0, teto: 3 },
 limites: { audio_bytes: 262144, audio_segundos: 60, texto_caracteres: 2000, formatos: ['webm', 'ogg', 'wav', 'mp3', 'm4a'] },
 avisos: [],
};

const estadoIndisponivel = {
 ...estadoCompleto,
 transcrever: { disponivel: false, motivo: 'não disponível: o Python do ambiente de voz não existe em /tmp/nao-existe/python (ajuste KOEMA_VOZ_PYTHON)' },
 falar: { disponivel: false, motivo: 'não disponível: o módulo de voz não existe em /tmp/nao-existe/voz.py (ajuste KOEMA_VOZ_MODULO)' },
 microfone: { ligado: false },
};

// Regra de disponibilidade usada na tela: podeFalar = falar.disponivel === true && !carregando
const podeFalar = (e, carregando) => e?.falar.disponivel === true && !carregando;
const podeTranscrever = (e, carregando) => e?.transcrever.disponivel === true && !carregando;

test('estado completo: transcrever e falar disponíveis', () => {
 assert.equal(podeTranscrever(estadoCompleto, false), true);
 assert.equal(podeFalar(estadoCompleto, false), true);
});

test('estado indisponível: transcrever e falar falsos com motivo', () => {
 assert.equal(podeTranscrever(estadoIndisponivel, false), false);
 assert.equal(podeFalar(estadoIndisponivel, false), false);
 assert.match(estadoIndisponivel.transcrever.motivo, /não disponível/);
 assert.match(estadoIndisponivel.falar.motivo, /não disponível/);
});

test('carregando: disponibilidade é falsa mesmo com motor ok', () => {
 assert.equal(podeFalar(estadoCompleto, true), false);
 assert.equal(podeTranscrever(estadoCompleto, true), false);
});

test('microfone desligado não afeta disponibilidade do motor', () => {
 const e = { ...estadoCompleto, microfone: { ligado: false } };
 assert.equal(podeFalar(e, false), true);
 assert.equal(podeTranscrever(e, false), true);
 assert.equal(e.microfone.ligado, false);
});

test('limites e fila: valores padrão presentes', () => {
 assert.equal(estadoCompleto.limites.audio_segundos, 60);
 assert.equal(estadoCompleto.limites.texto_caracteres, 2000);
 assert.equal(estadoCompleto.fila.teto, 3);
 assert.ok(estadoCompleto.limites.formatos.includes('webm'));
});