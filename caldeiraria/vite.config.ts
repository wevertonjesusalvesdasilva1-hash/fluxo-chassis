import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// O módulo é publicado como arquivos estáticos em public/caldeiraria (a Vercel serve public/ sem build).
export default defineConfig({
  base: '/caldeiraria/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../public/caldeiraria',
    emptyOutDir: true,
    sourcemap: false,
  },
  test: {
    environment: 'node',
  },
})
