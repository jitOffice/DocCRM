module.exports = {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Reuse the existing Jest CommonJS configuration.
  ...require('./jest-e2e.config.cjs'),
  testRegex: 'test/password-reset\\.e2e-spec\\.ts$',
  setupFiles: ['<rootDir>/test/setup-password-reset-env.ts'],
};
