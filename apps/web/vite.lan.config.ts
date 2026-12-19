import { mergeConfig } from 'vite';
import baseConfig from './vite.config';

export default mergeConfig(baseConfig, {
  server: {
    host: '0.0.0.0',
    allowedHosts: ['192.168.31.36', 'localhost', '127.0.0.1'],
    watch: {
      ignored: ['**/edge-*-profile*/**'],
    },
  },
});
