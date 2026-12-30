import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative URLs, so the built folder works from any path on any static host.
  base: './',
  plugins: [react()],
  // Meyda (hydra-synth's audio analyser) and raf-loop expect a Node-style `global`.
  define: { global: 'globalThis' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
})
