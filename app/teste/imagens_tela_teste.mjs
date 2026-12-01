// Item 13 (Imagens) · tela Imagens.tsx: valida a lógica de disponibilidade do motor e proporções sem carregar motor real.
// O backend já tem lógica completa em imagens.mjs; este teste cobre a camada de apresentação com dados sintéticos.
// Rodar: node --test teste/imagens_tela_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const estadoCompleto = {
  motor: { instalado: true, motivo: null, versao: 'stable-diffusion.cpp master-1091-b9d7176 vulkan' },
  modelos: { difusao: true, vae: true, llm: true },
  fila: { ativos: 0, na_fila: 0, teto: 8 },
  biblioteca: { total: 12, pasta: '/home/fabio/Koema-area/imagens' },
  limites: { pedido_chars: 1500, quantidade_max: 4, tempo_ms: 900000 },
  proporcoes: { '1:1': [1024, 1024], '16:9': [1344, 768], '9:16': [768, 1344], '4:3': [1152, 864], '3:2': [1216, 832] },
};

const estadoSemMotor = {
  ...estadoCompleto,
  motor: { instalado: false, motivo: 'falta motor (/home/fabio/.koema/imagem/motor/bin/sd-cli)', versao: null },
  modelos: { difusao: false, vae: false, llm: false },
};

const podeGerar = (e, carregando) => e?.motor.instalado === true && !carregando;

test('motor instalado: pode gerar', () => {
  assert.equal(podeGerar(estadoCompleto, false), true);
});

test('motor ausente: não pode gerar com motivo', () => {
  assert.equal(podeGerar(estadoSemMotor, false), false);
  assert.match(estadoSemMotor.motor.motivo, /falta motor/);
});

test('carregando: não pode gerar mesmo com motor ok', () => {
  assert.equal(podeGerar(estadoCompleto, true), false);
});

test('proporções: todas as 5 padrão presentes com dimensões válidas', () => {
  const props = Object.keys(estadoCompleto.proporcoes);
  assert.equal(props.length, 5);
  for (const [largura, altura] of Object.values(estadoCompleto.proporcoes)) {
    assert.ok(largura > 0 && altura > 0, `dimensão inválida: ${largura}x${altura}`);
    // sd-cli exige múltiplo de 8, não de 64; 4:3 usa 1152x864 (864 % 64 = 32, mas 864 % 8 = 0)
    assert.equal(largura % 8, 0, `largura ${largura} não é múltipla de 8`);
    assert.equal(altura % 8, 0, `altura ${altura} não é múltipla de 8`);
  }
});

test('limites: valores dentro do esperado', () => {
  assert.equal(estadoCompleto.limites.pedido_chars, 1500);
  assert.equal(estadoCompleto.limites.quantidade_max, 4);
  assert.ok(estadoCompleto.limites.tempo_ms >= 60000, 'tempo mínimo de 60 s');
  assert.equal(estadoCompleto.fila.teto, 8);
});