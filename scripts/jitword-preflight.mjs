import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireApi = createRequire(path.join(root, 'apps/api/package.json'));
const dotenv = requireApi('dotenv');
// Use the API's exact configuration parser and env path resolver, without starting Nest or a DB.
requireApi('ts-node').register({
  transpileOnly: true,
  compilerOptions: { module: 'CommonJS', moduleResolution: 'node' },
});
const { getEnvFilePaths } = requireApi('./src/config/load-env.ts');
const { readJitwordConfiguration, missingJitwordCredentials } = requireApi(
  './src/config/jitword.config.ts',
);
process.chdir(path.join(root, 'apps/api'));
const files = getEnvFilePaths();
const env = { ...process.env };
const duplicates = [];
const seen = new Set();
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  for (const line of source.split(/\r?\n/)) {
    const key = line.match(/^\s*(?:export\s+)?(JITWORD_[A-Z0-9_]+)\s*=/)?.[1];
    if (key && seen.has(key)) duplicates.push({ file, name: key });
    if (key) seen.add(key);
  }
  const parsed = dotenv.parse(source);
  for (const [key, value] of Object.entries(parsed)) if (env[key] === undefined) env[key] = value;
}
let config;
try {
  config = readJitwordConfiguration(env);
} catch (error) {
  console.log(
    JSON.stringify(
      {
        status: 'BLOCKED',
        configurationFiles: files,
        error: error.message,
        liveAuthenticatedIntegrationVerified: false,
      },
      null,
      2,
    ),
  );
  process.exit(2);
}
const endpoints = [
  ['editor', config.editorUrl + '/', 'html'],
  ['SDK v1', config.sdkUrl, 'javascript'],
  ['SDK capability manifest', config.editorUrl + '/iframe-sdk/manifest.json', 'json'],
  ['SDK capability schema', config.editorUrl + '/iframe-sdk/capability.schema.json', 'json'],
  ['API manifest', config.apiBaseUrl + '/embed/manifest', 'json'],
];
const checks = await Promise.all(
  endpoints.map(async ([name, url, type]) => {
    try {
      const response = await fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (!response.ok || !response.headers.get('content-type')?.includes(type)) throw Error();
      let contract;
      if (name === 'API manifest') {
        const payload = await response.json();
        const data = payload.data;
        if (
          payload.code !== 200 ||
          data?.protocolVersion !== '1.0' ||
          data.activeChannel !== 'v1' ||
          !data.authModes?.includes('embed-ticket')
        )
          throw Error();
        contract = {
          protocolVersion: data.protocolVersion,
          loaderVersion: data.loaderVersion,
          ticketTtlSeconds: data.ticketTtlSeconds,
          sessionTtlSeconds: data.sessionTtlSeconds,
        };
      } else if (name === 'SDK capability manifest') {
        const data = await response.json();
        const required = [
          'document.listVersions',
          'document.listComments',
          'document.importDocx',
          'document.exportDocx',
          'auth.refreshRequired',
          'auth.sessionExpired',
        ];
        const names = Array.isArray(data.capabilities) ? data.capabilities.map((v) => v.name) : [];
        if (
          data.namespace !== 'px-doc.iframe-sdk' ||
          data.protocolVersion !== '1.0' ||
          data.activeChannel !== 'v1' ||
          !/^1\./.test(data.loaderVersion || '') ||
          required.some((v) => !names.includes(v))
        )
          throw Error();
        contract = {
          loaderVersion: data.loaderVersion,
          protocolVersion: data.protocolVersion,
          activeChannel: data.activeChannel,
          capabilityCount: names.length,
        };
      } else if (name === 'SDK capability schema') {
        const data = await response.json();
        if (!data.properties?.capabilities) throw Error();
      } else await response.arrayBuffer();
      return { name, pass: true, httpStatus: response.status, ...(contract ? { contract } : {}) };
    } catch {
      return { name, pass: false, error: '服务不可达或响应不符合官方契约' };
    }
  }),
);
// No POST, no credential header, no document creation. Live authenticated tests require user confirmation.
const missing = missingJitwordCredentials(config);
console.log(
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      documentation: 'https://inner.jitword.com/',
      status:
        !config.enabled || missing.length || checks.some((v) => !v.pass) || duplicates.length
          ? 'BLOCKED'
          : 'READY_FOR_LIVE_TEST',
      configurationFiles: files,
      duplicateConfigurationNames: duplicates,
      enabled: config.enabled,
      missingEnvironmentVariables: missing,
      checks,
      liveAuthenticatedIntegrationVerified: false,
      webhookCanonicalInputVerified: false,
      revisionContentEndpointVerified: false,
    },
    null,
    2,
  ),
);
process.exitCode = checks.some((v) => !v.pass)
  ? 1
  : !config.enabled || missing.length || duplicates.length
    ? 2
    : 0;
