import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { applyLiveArtifactOutputMapping } from '../servidor/estudio/artefatos/vivos.mjs';

describe('OD107 · applyLiveArtifactOutputMapping', () => {
    test('applies declarative mappings and transforms', () => {
        const output = {
            json: {
                title: 'Q2 Metrics',
                rows: [
                    { name: 'Revenue', value: 42, extra: { ignored: true } },
                    { name: 'Activation', value: 0.73 },
                ],
            },
            count: 2,
        };

        assert.deepEqual(applyLiveArtifactOutputMapping({
            output,
            source: {
                type: 'daemon_tool',
                toolName: 'project_files.read_json',
                input: { path: 'metrics.json' },
                outputMapping: {
                    dataPaths: [
                        { from: 'json.title', to: 'summary.title' },
                        { from: 'json.rows.0.value', to: 'summary.primaryValue' },
                    ],
                    transform: 'identity',
                },
                refreshPermission: 'manual_refresh_granted_for_read_only',
            },
        }), { summary: { title: 'Q2 Metrics', primaryValue: 42 } });

        assert.deepEqual(applyLiveArtifactOutputMapping({
            output,
            source: {
                type: 'daemon_tool',
                toolName: 'project_files.read_json',
                input: { path: 'metrics.json' },
                outputMapping: {
                    dataPaths: [{ from: 'json.rows', to: 'rows' }],
                    transform: 'compact_table',
                },
                refreshPermission: 'manual_refresh_granted_for_read_only',
            },
        }), {
            columns: [
                { key: 'name', label: 'Name' },
                { key: 'value', label: 'Value' },
            ],
            rows: [
                { name: 'Revenue', value: 42 },
                { name: 'Activation', value: 0.73 },
            ],
            count: 2,
            truncated: false,
        });

        assert.deepEqual(applyLiveArtifactOutputMapping({
            output: { metric: { label: 'Revenue', value: 42, unit: 'k' } },
            source: {
                type: 'daemon_tool',
                toolName: 'project_files.read_json',
                input: { path: 'metrics.json' },
                outputMapping: {
                    dataPaths: [{ from: 'metric', to: 'metric' }],
                    transform: 'metric_summary',
                },
                refreshPermission: 'manual_refresh_granted_for_read_only',
            },
        }), {
            label: 'Revenue',
            value: 42,
            unit: 'k',
            source: { label: 'Revenue', value: 42, unit: 'k' },
        });
    });
});
