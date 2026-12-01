import assert from 'node:assert/strict';
import test from 'node:test';
import { loadLemonadeModel } from './lemonade.ts';

test('rejeita nomes antes de chamar o servidor local', async () => {
    await assert.rejects(() => loadLemonadeModel('../../cmd.exe'), /inválido/);
});
