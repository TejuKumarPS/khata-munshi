import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  // The AWS streaming SDK (stream.js) expects a Node-style `global`.
  define: { global: 'globalThis' },
  build: { target: 'es2022' },
  server: { port: 5173 },
  test: { environment: 'node' },
})
