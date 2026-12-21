import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    createOdNextRunProtocol,
    markerMayContinue,
    OD_NEXT_PLAN_OUTPUT_INSTRUCTIONS,
    composeOdNextMarkerProductionTurn,
    renderOdNextProductionReadyInstructions,
    renderOdNextProductionHostProtocol,
} from '../servidor/estudio/od/production-marker.mjs';
import { comporSistema, criarEstudio } from '../servidor/estudio/estudio.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const key = '5e819e50c013db87';
const marker = `<od-production-ready key="${key}" />`;

describe('OD006 · createOdNextRunProtocol (apps/daemon/tests/strategies/od-next/production-marker.test.ts)', () => {
    test('recognizes a split marker and hides it from streaming and persisted text', () => {
        const text = `Plan: build a landing page and a deck.\n${marker}`;
        for (let split = 0; split <= text.length; split++) {
            const stream = createOdNextRunProtocol(null, key);
            const visible = stream.push(text.slice(0, split)) + stream.push(text.slice(split));
            const result = stream.finish();
            assert.equal(result.parsed.productionReady, true);
            assert.equal(visible + result.visibleTail, 'Plan: build a landing page and a deck.\n');
            assert.equal(result.parsed.visibleText, visible + result.visibleTail);
        }
    });

    const rejected = [
        'Plan only.',
        `Plan.\n<od-production-ready key="0000" />`,
        `Plan.\n${marker}\n<od-production-ready key="0000" />`,
        `${marker}\nPlan.`,
        `Plan.\n\`\`\`xml\n${marker}\n\`\`\``,
        `Plan.\n> ${marker}`,
        `Plan.\n    ${marker}`,
        `Example: \`${marker}\``,
        `Plan.\n> Ready.${marker}`,
        `Plan.\n    Ready.${marker}`,
        `Plan.\nExample: \`unfinished code ${marker}`,
        `Plan.\\${marker}`,
        `Plan.\n"${marker}"`,
        `Plan.\n${marker}\nOne more question.`,
        `Plan.\n<od-production-ready key="${key}"`,
        marker,
    ];
    for (const text of rejected) {
        test(`does not continue for a missing, quoted, stale or incomplete signal: ${text}`, () => {
            const stream = createOdNextRunProtocol(null, key);
            for (const char of text)
                stream.push(char);
            assert.equal(stream.finish().parsed.productionReady, false);
        });
    }

    const relaxedAccepted = [
        ['no newline', `计划已完成。${marker}`, '计划已完成。'],
        ['inline after a code span', `创建 \`index.html\`。${marker}`, '创建 `index.html`。'],
        ['spaces before marker', `计划已完成。 ${marker}\n`, '计划已完成。 \n'],
        ['bare control line', `计划已完成。\nod-production-ready key="${key}"`, '计划已完成。\n'],
        ['missing self-closing slash', `计划已完成。\n<od-production-ready key="${key}">`, '计划已完成。\n'],
        ['missing closing quote and slash', `计划已完成。\n<od-production-ready key="${key}>`, '计划已完成。\n'],
        ['inline non-self-closing tag', `计划已完成。<od-production-ready key="${key}">`, '计划已完成。'],
    ];
    for (const [name, text, expected] of relaxedAccepted) {
        test(`accepts a terminal ${name} without leaking it at any chunk boundary`, () => {
            for (let split = 0; split <= text.length; split++) {
                const stream = createOdNextRunProtocol(null, key);
                const visible = stream.push(text.slice(0, split)) + stream.push(text.slice(split));
                const result = stream.finish();
                assert.equal(result.parsed.productionReady, true);
                assert.equal(visible + result.visibleTail, expected);
                assert.equal(result.parsed.visibleText, expected);
            }
            const stream = createOdNextRunProtocol(null, key);
            let visible = '';
            for (const char of text)
                visible += stream.push(char);
            const result = stream.finish();
            assert.equal(result.parsed.productionReady, true);
            assert.equal(visible + result.visibleTail, expected);
        });
    }

    const relaxedRejected = [
        `计划。<od-production-ready key="0000" />`,
        `计划。\n<od-production-ready key="0000">`,
        `计划。\n<od-production-ready key="${key}0>`,
        `计划。${marker}还有一个问题。`,
        `计划。\nod-production-ready key="0000"`,
        `计划。\nod-production-ready key="${key}`,
        `计划。\nod-production-ready key="${key}"\n还有一个问题。`,
        `计划。\n> od-production-ready key="${key}"`,
        `计划。\n\`\`\`\nod-production-ready key="${key}"\n\`\`\``,
        `计划。\n说明：od-production-ready key="${key}"`,
        `od-production-ready key="${key}"`,
    ];
    for (const text of relaxedRejected) {
        test(`keeps relaxed syntax from authorizing a stale, quoted or non-terminal signal: ${text}`, () => {
            const stream = createOdNextRunProtocol(null, key);
            for (const char of text)
                stream.push(char);
            assert.equal(stream.finish().parsed.productionReady, false);
        });
    }

    for (const text of [`计划。${marker}`, `计划。\nod-production-ready key="${key}"`]) {
        test(`does not authorize relaxed syntax from raw stdout: ${text}`, () => {
            const stream = createOdNextRunProtocol(null, key);
            stream.push(text, false);
            assert.equal(stream.finish().parsed.productionReady, false);
        });
    }

    test('accepts duplicate current markers at the end, including fragmented streams', () => {
        const text = `Plan.\n${marker}\n${marker}\n`;
        for (let split = 0; split <= text.length; split++) {
            const stream = createOdNextRunProtocol(null, key);
            const visible = stream.push(text.slice(0, split)) + stream.push(text.slice(split));
            const result = stream.finish();
            assert.equal(result.parsed.productionReady, true);
            assert.equal(visible + result.visibleTail, 'Plan.\n');
        }
    });

    test('cannot authorize production from a marker hidden in a retired block', () => {
        for (const close of ['', '</open-design-runtime-state>']) {
            const stream = createOdNextRunProtocol(null, key);
            stream.push(`Visible plan.\n<open-design-runtime-state>\n${marker}${close}`);
            assert.equal(stream.finish().parsed.productionReady, false);
        }
    });

    test('does not gate a plain answer on a malformed legacy block', () => {
        const stream = createOdNextRunProtocol(null, key);
        stream.push('Done.\n<open-design-runtime-state>\n{broken}\n</open-design-runtime-state>');
        const { parsed } = stream.finish();
        assert.equal(parsed.visibleText.trim(), 'Done.');
        assert.equal(parsed.productionReady, false);
    });

    test('bounds a very long line without treating its suffix as a new control line', () => {
        const stream = createOdNextRunProtocol(null, key);
        const text = 'x'.repeat(5000) + marker;
        const visible = stream.push(text.slice(0, 4500)) + stream.push(text.slice(4500));
        const { parsed, visibleTail } = stream.finish();
        assert.equal(parsed.productionReady, false);
        assert.equal(visible + visibleTail, text);
    });

    test('does not treat raw stdout as a model continuation request', () => {
        const stream = createOdNextRunProtocol(null, key);
        stream.push('Plan.\n');
        stream.push(marker, false);
        assert.equal(stream.finish().parsed.productionReady, false);
    });

    test('keeps a long fenced example from becoming an executable marker', () => {
        const stream = createOdNextRunProtocol(null, key);
        stream.push('```' + 'x'.repeat(5000));
        stream.push(`\n${marker}\n`);
        assert.equal(stream.finish().parsed.productionReady, false);
    });

    test.skip('replays a recorded Codex CLI turn without inventing a continuation — motivo: '
        + 'o app substitui o leitor de eventos do CLI pelo harness de sessão', () => {});

    test('does not parse or validate retired model contracts', () => {
        const protocol = createOdNextRunProtocol(null, key);
        protocol.push('Hello.');
        assert.deepEqual(protocol.finish().parsed, { visibleText: 'Hello.', productionReady: false });
    });

    test('hides host handoff markers from streamed and persisted conversation text', () => {
        const protocol = createOdNextRunProtocol(null, key);
        let visible = '';
        visible += protocol.push('Done.\n<od-done key="abcd"/>\n<od-next key="abcd" value="More"/>');
        visible += protocol.push('\n<od-focus key="abcd" open="index.html"/>');
        const result = protocol.finish();
        assert.equal(visible + result.visibleTail, 'Done.\n');
        assert.equal(result.parsed.visibleText, 'Done.\n');
        assert.doesNotMatch(result.parsed.visibleText, /od-(?:done|next|focus)/);
    });
});

describe('OD006 · marcador de plano e liquidação (derivado do OD)', () => {
    test('the copied core and current plan contract distinguish plan-only from production', () => {
        const prompt = comporSistema({ politica: true, cenarioAuto: true, agenteDeFabrica: true,
            fase: 'plano', productionKey: key });
        assert.match(prompt, /First distinguish a plan requested as the final answer/);
        assert.match(prompt, /The user need not also say "do not execute"/);
        assert.match(prompt, /ends with that plan,[\s\S]*without a production-ready\s+marker or an added artifact/);
        assert.doesNotMatch(prompt, new RegExp(key));
        assert.match(renderOdNextProductionReadyInstructions(key), new RegExp(`<od-production-ready key="${key}" />`));
        assert.match(prompt, /## Role[\s\S]*## Discovery prerequisite/);
        assert.equal(OD_NEXT_PLAN_OUTPUT_INSTRUCTIONS.includes('Do not emit the marker for a plan-only/no-write request'), true);
        assert.equal(renderOdNextProductionReadyInstructions('not-hex'), '');
    });

    test('continues only a current plan with a visible valid terminal marker and no pending question', () => {
        const base = { inputStage: 'request', executionIntent: 'produce', route: 'full_plan',
            runs: [], questionForms: 0 };
        const parsed = { visibleText: 'Plan.', productionReady: true };
        assert.equal(markerMayContinue(base, parsed), true);
        for (const patch of [
            [{ ...base }, { visibleText: ' ', productionReady: true }],
            [{ ...base }, { visibleText: 'Plan.', productionReady: false }],
            [{ ...base, inputStage: 'production' }, parsed],
            [{ ...base, executionIntent: 'plan_only' }, parsed],
            [{ ...base, route: 'direct_edit' }, parsed],
            [{ ...base, runs: [{ inputStage: 'production' }] }, parsed],
            [{ ...base, questionForms: 1 }, parsed],
        ])
            assert.equal(markerMayContinue(...patch), false);
    });

    test('production key is unique per plan and request turn uses that exact key', async t => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od006-'));
        t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
        const sessions = new Map();
        const optionsBySession = new Map();
        let sessionNumber = 0;
        const harness = () => ({
            novaSessao: () => {
                const sessao = `session-${++sessionNumber}`;
                sessions.set(sessao, []);
                return { sessao };
            },
            assinar: () => {},
            enviar: (sessao, _texto, _origin, options) => {
                optionsBySession.set(sessao, options);
                return { turno: 1 };
            },
            enviarInterno: () => ({ turno: 2 }),
            desde: sessao => ({ eventos: sessions.get(sessao) || [] }),
        });
        const api = criarEstudio({ raiz: path.join(dir, 'estudio'), harness });
        const { id } = api.criarProjeto({ nome: 'Prato de formas inventado', kind: 'prototype' });
        const result = await api.enviar({ projeto: id, texto: 'Crie um catálogo fictício de formas.' });
        assert.equal(result.fase, 'plano');
        const firstPrompt = api.sistemaDaSessao(result.sessao);
        const firstRequest = optionsBySession.get(result.sessao).clientSystemPrompt;
        const firstKey = /<od-production-ready key="([a-f0-9]{16})" \/>/.exec(firstRequest)?.[1];
        assert.ok(firstKey);
        assert.doesNotMatch(firstPrompt, new RegExp(firstKey));
        const second = api.criarProjeto({ nome: 'Círculo de formas inventado', kind: 'prototype' });
        const next = await api.enviar({ projeto: second.id, texto: 'Crie outro catálogo fictício.' });
        const secondPrompt = api.sistemaDaSessao(next.sessao);
        const secondRequest = optionsBySession.get(next.sessao).clientSystemPrompt;
        const secondKey = /<od-production-ready key="([a-f0-9]{16})" \/>/.exec(secondRequest)?.[1];
        assert.ok(secondKey);
        assert.notEqual(secondKey, firstKey);
        assert.match(firstPrompt, /A request to save the plan as a file does not authorize executing its steps/);
    });

    test('production continuation uses the OD host protocol and run index', () => {
        const runKey = 'a1b2c3d4e5f60718';
        const request = composeOdNextMarkerProductionTurn({
            taskExecutionId: 'task-synthetic', taskRunIndex: 1,
            hostProtocolText: renderOdNextProductionHostProtocol(runKey),
        });
        const protocol = createOdNextRunProtocol(null, runKey);
        const raw = `Done.\n<od-production-ready key="${runKey}" />`;
        protocol.push(raw);
        assert.match(request, new RegExp(`<od-done key="${runKey}"\\/>`));
        assert.match(request, new RegExp(`<od-next key="${runKey}"`));
        assert.match(request, new RegExp(`<od-focus key="${runKey}"`));
        assert.match(request, /task_run_index="1"/);
        assert.equal(protocol.finish().parsed.productionReady, true);
    });

    test('PONTE_DUMP records only the raw control line and response hash', async t => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od006-dump-'));
        const prior = process.env.PONTE_DUMP;
        process.env.PONTE_DUMP = dir;
        t.after(() => {
            if (prior === undefined) delete process.env.PONTE_DUMP;
            else process.env.PONTE_DUMP = prior;
            fs.rmSync(dir, { recursive: true, force: true });
        });
        const sessions = new Map();
        let sendOptions;
        const harness = () => ({
            novaSessao: () => { sessions.set('session-1', []); return { sessao: 'session-1' }; },
            assinar: () => {}, enviar: (_sessao, _texto, _origin, options) => {
                sendOptions = options;
                return { turno: 1 };
            },
            enviarInterno: () => ({ turno: 2 }),
            desde: sessao => ({ eventos: sessions.get(sessao) || [] }),
        });
        const api = criarEstudio({ raiz: path.join(dir, 'estudio'), harness });
        const { id } = api.criarProjeto({ nome: 'Projeto de ensaio', kind: 'prototype' });
        const result = await api.enviar({ projeto: id, texto: 'Crie uma página de ensaio.' });
        const request = sendOptions.clientSystemPrompt;
        const currentKey = /<od-production-ready key="([a-f0-9]{16})" \/>/.exec(request)?.[1];
        const raw = `Plano sintético.\n<od-production-ready key="${currentKey}" />`;
        const protocol = sendOptions.streamProtocol();
        protocol.push(raw);
        const { parsed } = protocol.finish();
        sendOptions.onProtocolFinish(parsed, raw, result.turno);
        const file = path.join(dir, `${result.sessao}_turno1.marker.json`);
        const proof = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.equal(proof.chaveDoPedido, currentKey);
        assert.equal(proof.linhaCrua, `<od-production-ready key="${currentKey}" />`);
        assert.equal(proof.sha256Resposta.length, 64);
        assert.equal(fs.readFileSync(file, 'utf8').includes('Plano sintético.'), false);
    });
});
