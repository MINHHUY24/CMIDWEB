import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import type { Http2ServerRequest } from 'node:http2'
import { bannerPreloadPlugin } from './server/banner-preload.ts'
import { trellisPlugin } from './server/trellis-plugin.ts'

export default defineConfig(() => {
  const h2 = process.env.CMID_LOCAL_H2 === '1'
  const cert = process.env.CMID_LOCAL_TLS_CERT
  const key = process.env.CMID_LOCAL_TLS_KEY
  if (h2 && (!cert || !key)) throw new Error('CMID_LOCAL_H2 requires CMID_LOCAL_TLS_CERT and CMID_LOCAL_TLS_KEY.')
  const apiPort = Number(process.env.CMID_LOCAL_API_PORT ?? 3000)
  if (h2 && (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535)) throw new Error('Invalid CMID_LOCAL_API_PORT.')
  return {
    plugins: [react(), bannerPreloadPlugin(), trellisPlugin()],
    define: h2 ? { 'import.meta.env.VITE_API_URL': JSON.stringify('/api') } : undefined,
    server: {
      ...(h2 ? { host: 'localhost', https: { cert: readFileSync(cert!), key: readFileSync(key!) } } : {}),
      proxy: {
        ...(h2 ? {
          '^/api(?:/|$)': {
            target: `http://127.0.0.1:${apiPort}`,
            configure(proxy) {
              proxy.on('proxyReq', (upstream, request) => {
                const stream = (request as typeof request & Partial<Pick<Http2ServerRequest, 'stream'>>).stream;
                stream?.once('aborted', () => upstream.destroy());
              });
              proxy.on('proxyRes', (upstream, _request, downstream) => {
                downstream.once('close', () => {
                  // A reset HTTP/2 response can look finished even while its upstream is open.
                  if (!upstream.complete) upstream.destroy();
                });
                upstream.once('aborted', () => {
                  if (!downstream.writableFinished && !downstream.destroyed) downstream.destroy();
                });
              });
            },
          },
        } : {}),
        '/trellis-api': {
          target: 'http://127.0.0.1:7861',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/trellis-api/, ''),
        },
      },
    },
    preview: h2 ? { host: 'localhost' } : undefined,
  }
})
