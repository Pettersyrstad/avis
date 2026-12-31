import { defineConfig } from 'vite'
const server = {
  port: 5176,
  strictPort: true,
  host: 'localhost',
  proxy: { '/api': { target: 'http://127.0.0.1:5177', changeOrigin: true } },
}
export default defineConfig({
  base: './',
  server: {
    ...server,
    fs: { deny: ['.env', '.env.*', '**/.git/**', '**/.cache/**', '**/*.pem', '**/*.crt'] },
  },
  preview: server,
  build: { assetsInlineLimit: 0 },
})
