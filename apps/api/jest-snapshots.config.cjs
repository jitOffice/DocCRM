// eslint-disable-next-line @typescript-eslint/no-require-imports -- Jest CJS configuration
const base = require('./jest.config.cjs');
module.exports = {
  ...base,
  testRegex:
    '(src/documents/document-snapshots\\.spec\\.ts|test/m2-snapshots-offline\\.e2e-spec\\.ts)$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.typecheck.json' }] },
  maxWorkers: 1,
  testTimeout: 15000,
};
