import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { carregarTs } from './_carregar_ts.mjs';

const ponte = carregarTs(
  new URL('../src/v2/criar/ponteEstudio.ts', import.meta.url),
);

describe('OD135 · buildSpeakerNotesSlideLabel', () => {
  it('vincula o rótulo ao slide ativo com notas', async () => {
    const { buildSpeakerNotesSlideLabel } = await ponte;
    const slides = [
      { speakerNotes: 'Abertura' },
      { speakerNotes: 'Encerramento' },
    ];
    const activeIndex = 1;

    assert.equal(slides[activeIndex].speakerNotes, 'Encerramento');
    assert.equal(
      buildSpeakerNotesSlideLabel(activeIndex + 1, slides.length),
      'Slide 2 / 2',
    );
  });

  it('mantém a posição ativa quando o slide não tem notas', async () => {
    const { buildSpeakerNotesSlideLabel } = await ponte;
    const slides = [{ speakerNotes: 'Abertura' }, { speakerNotes: '' }];
    const activeIndex = 1;

    assert.equal(slides[activeIndex].speakerNotes, '');
    assert.equal(
      buildSpeakerNotesSlideLabel(activeIndex + 1, slides.length),
      'Slide 2 / 2',
    );
  });

  it('usa um slide como total mínimo', async () => {
    const { buildSpeakerNotesSlideLabel } = await ponte;

    assert.equal(buildSpeakerNotesSlideLabel(1, 0), 'Slide 1 / 1');
  });
});
