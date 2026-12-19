/** M2 offline HTTP integration. No AppModule, dotenv, migrations, reset or live vendor calls. */
module.exports = {
  rootDir: '.',
  moduleFileExtensions: ['js', 'json', 'ts'],
  testRegex: 'test/m2-jitword-offline\\.e2e-spec\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.typecheck.json' }] },
  testEnvironment: 'node',
  maxWorkers: 1,
  testTimeout: 15000,
  moduleNameMapper: { '^@doccrm/shared$': '<rootDir>/../../packages/shared/src/index.ts' },
};
