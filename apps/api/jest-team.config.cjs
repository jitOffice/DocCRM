module.exports = {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ...require('./jest-e2e.config.cjs'),
  testRegex: 'test/team-management[.]e2e-spec[.]ts$',
  setupFiles: ['<rootDir>/test/setup-team-env.ts'],
};
