import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  resolve: {
    tsconfigPaths: true,
  },
  preview: {
    headers: { 'Content-Security-Policy': "frame-ancestors 'none'" },
  },
  server: {
    headers: { 'Content-Security-Policy': "frame-ancestors 'none'" },
    port: 8080,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:8070',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
