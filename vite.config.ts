import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { bridgePort, devPort, previewPort } from './src/agents/protocol.ts'

const policy = [
  "default-src 'self'",
  `connect-src 'self' https://api.github.com http://127.0.0.1:${bridgePort}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://avatars.githubusercontent.com",
  "script-src 'self'",
  "base-uri 'self'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ')

// Only in the build: the dev server needs an inline script for React Refresh.
const csp: Plugin = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
}

export default defineConfig({ plugins: [react(), csp], base: './', server: { port: devPort, strictPort: true }, preview: { port: previewPort, strictPort: true }, test: { environment: 'jsdom', setupFiles: './src/test/setup.ts' } })
