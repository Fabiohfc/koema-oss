// Porta de apps/daemon/src/chat-artifacts/maintenance.ts:1.

export function resolveChatArtifactMaintenanceIntervalMs(env = process.env) {
    const raw = env.OD_CHAT_ARTIFACT_MAINTENANCE_INTERVAL_MS;
    if (typeof raw !== 'string' || raw.trim().length === 0) return 0;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.floor(parsed);
}

export async function runChatArtifactMaintenancePass(store, options = {}) {
    if (!store || typeof store.reconcileSnapshots !== 'function'
        || typeof store.gc !== 'function') {
        throw new TypeError('chat artifact store required');
    }
    const reconcile = await store.reconcileSnapshots(options.reconcileOptions);
    const gc = store.gc({ dryRun: options.gcDryRun === true });
    return { reconcile, gc };
}

export function startChatArtifactMaintenance(options) {
    if (!options || !options.store) throw new TypeError('chat artifact store required');
    const logger = options.logger ?? ((message) => console.warn(message));
    const intervalMs = Number.isFinite(options.intervalMs) && options.intervalMs > 0
        ? options.intervalMs : 0;
    const runImmediately = options.runImmediately !== false;
    let inFlight = null;
    let overlappedTicks = 0;
    let stopped = false;

    const runPass = () => {
        if (inFlight) {
            overlappedTicks += 1;
            return inFlight;
        }
        const pass = (async () => {
            try {
                const result = await runChatArtifactMaintenancePass(options.store, options);
                if (result.gc.snapshotsSwept || result.gc.blobsSwept
                    || result.gc.orphanFilesSwept) {
                    logger(`[chat-artifacts] gc snapshots=${result.gc.snapshotsSwept} `
                        + `blobs=${result.gc.blobsSwept} `
                        + `bytes=${result.gc.bytesReclaimed} `
                        + `orphans=${result.gc.orphanFilesSwept}`);
                }
                options.onPass?.(result);
            } catch (error) {
                logger(`[chat-artifacts] maintenance pass failed: ${String(error)}`);
            } finally {
                inFlight = null;
            }
        })();
        inFlight = pass;
        return pass;
    };

    if (runImmediately) void runPass();
    if (!intervalMs) {
        return {
            get enabled() { return false; },
            get overlappedTicks() { return overlappedTicks; },
            stop: async () => { await inFlight; },
        };
    }

    const timer = setInterval(() => {
        if (!stopped) void runPass();
    }, intervalMs);
    timer.unref?.();
    return {
        get enabled() { return !stopped; },
        get overlappedTicks() { return overlappedTicks; },
        stop: async () => {
            stopped = true;
            clearInterval(timer);
            await inFlight;
        },
    };
}
