/* eslint-disable @typescript-eslint/no-require-imports */
module.exports = {
  ...require('../jest-e2e.config.cjs'),
  rootDir: '..',
  setupFiles: ['<rootDir>/test/setup-password-reset-env.ts'],
  testRegex: 'test/(self-password-reset|password-reset)\\.e2e-spec\\.ts$',
};
