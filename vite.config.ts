import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  // GitHub Pages: substitua pelo nome exato do seu novo repositório
  base: '/nexus-trader-orig/',
  plugins: [react(), tailwindcss()],
  server: {
    // Permite acesso via túneis públicos (localhost.run / trycloudflare / loca.lt) para testes.
    allowedHosts: true,
  },
  preview: {
    allowedHosts: true,
  },
})
