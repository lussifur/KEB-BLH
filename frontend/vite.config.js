import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  server: {
    proxy: {
      '/api': process.env.DEV_API_TARGET || 'http://localhost:5050',
      '/uploads/public': process.env.DEV_API_TARGET || 'http://localhost:5050',
    },
  },
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react()],
})
