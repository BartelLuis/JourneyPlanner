import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 1600,
  },
  server: {
    proxy: {
      '/api': {
        target: process.env.JP_API_TARGET ?? 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
      '/login': {
        target: process.env.JP_API_TARGET ?? 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
      '/logout': {
        target: process.env.JP_API_TARGET ?? 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
      '/healthz': {
        target: process.env.JP_API_TARGET ?? 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
    },
  },
})
