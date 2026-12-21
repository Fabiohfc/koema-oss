// Porta de apps/daemon/src/integrations/vela-profile.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
const AMR_PROFILE_ENV = 'OPEN_DESIGN_AMR_PROFILE';
const VELA_PROFILE_ENV = 'VELA_PROFILE';
const DEFAULT_PROFILE = 'prod';
const ALLOWED_PROFILES = new Set(['prod', 'test', 'feature-test', 'local']);

// porta de apps/daemon/src/integrations/vela-profile.ts:10
export function resolveAmrProfile(env = process.env) {
  const source = (env[AMR_PROFILE_ENV] || '').trim() ? AMR_PROFILE_ENV : VELA_PROFILE_ENV;
  const raw = (env[AMR_PROFILE_ENV] || env[VELA_PROFILE_ENV] || '').trim();
  if (!raw) return DEFAULT_PROFILE;
  if (ALLOWED_PROFILES.has(raw)) return raw;
  console.warn(
    `[amr] invalid ${source}="${raw}"; expected prod, test, feature-test, or local; falling back to ${DEFAULT_PROFILE}`,
  );
  return DEFAULT_PROFILE;
}

// porta de apps/daemon/src/integrations/vela-profile.ts:21
export function amrVelaProfileEnv(env = process.env) {
  return { VELA_PROFILE: resolveAmrProfile(env) };
}
