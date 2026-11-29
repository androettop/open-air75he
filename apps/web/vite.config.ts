import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  plugins: [react()],
  resolve: {
    // In dev, use the protocol package's sources directly so changes hot-reload.
    alias: Object.fromEntries(
      command === 'serve' ? [['@open-air75he/protocol', fileURLToPath(new URL('../../packages/protocol/src/index.ts', import.meta.url))]] : [],
    ) as Record<string, string>,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
}))
