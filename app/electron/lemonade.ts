// O motor continua local; a porta pode mudar sem recompilar o app.
const porta = Number(process.env.KOEMA_LEMONADE_PORT || 13305);
const BASE_URL = `http://127.0.0.1:${Number.isInteger(porta) && porta > 0 && porta < 65536 ? porta : 13305}/api/v1`;
const MODEL_NAME = /^[A-Za-z0-9._-]{1,200}$/;

export interface LemonadeModel {
    id: string;
    downloaded: boolean;
    size?: number;
    labels?: string[];
    loaded?: boolean;
}

async function request(path: string, init?: RequestInit, timeoutMs = 30_000) {
    const response = await fetch(`${BASE_URL}${path}`, {
        ...init,
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`Lemonade HTTP ${response.status}`);
    return response.json();
}

export async function getLemonadeStatus() {
    try {
        const [modelsResult, health] = await Promise.all([
            request('/models'),
            request('/health'),
        ]);
        const loaded = new Set(
            (health.all_models_loaded || []).map((item: { model_name: string }) => item.model_name),
        );
        const models: LemonadeModel[] = (modelsResult.data || [])
            .filter((model: LemonadeModel) => model.downloaded)
            .map((model: LemonadeModel) => ({ ...model, loaded: loaded.has(model.id) }));
        return { online: true, version: health.version, models };
    } catch (error) {
        return { online: false, models: [], error: error instanceof Error ? error.message : String(error) };
    }
}

export async function loadLemonadeModel(modelName: string) {
    if (!MODEL_NAME.test(modelName)) throw new Error('Nome de modelo inválido');
    return request('/load', { method: 'POST', body: JSON.stringify({ model_name: modelName }) }, 15 * 60_000);
}

export async function unloadLemonadeModels() {
    return request('/unload', { method: 'POST' });
}
