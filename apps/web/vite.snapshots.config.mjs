// Repeatable component regression without loading .env files.
import config from './vite.config.ts';
export default {
  ...config,
  envDir: false,
  test: {
    ...config.test,
    fileParallelism: false,
    include: [
      'src/__tests__/documents.spec.ts',
      'src/__tests__/jitword-editor.spec.ts',
      'src/__tests__/document-snapshots.spec.ts',
    ],
  },
};
