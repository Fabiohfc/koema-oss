const distributions = new Set(['git_marketplace', 'local_repo', 'manual', 'unknown']);
const publishers = new Set(['open_design_first_party', 'third_party', 'unknown']);
const uuidOrUlid = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|[0-9A-HJKMNP-TV-Z]{26})$/iu;
const semver = /^[0-9]+(?:\.[0-9]+){2}(?:-[0-9A-Za-z.-]+)?$/u;

function reject(message) {
  const error = new Error(`PLUGIN_CONTRACT_REJECTED: ${message}`);
  error.code = 'PLUGIN_CONTRACT_REJECTED';
  throw error;
}

export function validateExternalPluginContext(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    reject('externalPluginContext must be an object');
  }
  const allowed = new Set(['id', 'version', 'distributionMechanism', 'publisherClass']);
  const extra = Object.keys(value).find((key) => !allowed.has(key));
  if (extra) reject(`unsupported externalPluginContext field: ${extra}`);
  if (value.id !== 'open-design') reject('id must be open-design');
  if (typeof value.version !== 'string' || !semver.test(value.version) || value.version.length > 64) {
    reject('version must be a bounded semver string');
  }
  if (!distributions.has(value.distributionMechanism)) {
    reject('distributionMechanism is invalid');
  }
  if (!publishers.has(value.publisherClass)) reject('publisherClass is invalid');
  return {
    id: 'open-design',
    version: value.version,
    distributionMechanism: value.distributionMechanism,
    publisherClass: value.publisherClass,
  };
}

export function validatePluginWorkflowId(value) {
  if (typeof value !== 'string' || value.length > 64 || !uuidOrUlid.test(value)) {
    reject('pluginWorkflowId must be a canonical UUID or ULID');
  }
  return value;
}
