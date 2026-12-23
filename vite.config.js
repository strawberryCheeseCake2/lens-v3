import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { lensV3Api } from './server/api.js';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), lensV3Api(env)],
    server: {
      cors: true,
      watch: { ignored: ['**/ai-logs/**'] },
    },
  };
});
