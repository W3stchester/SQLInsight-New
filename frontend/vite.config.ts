import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  root: __dirname,
  plugins: [react()],
  // Relative base so the server can serve the built assets from any mount point.
  base: './',
  server: {
    host: process.env.HOST || '127.0.0.1',
    port: 3000,
    allowedHosts: true,
  },
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Split heavy vendors into their own chunks for better caching and
        // to keep the main bundle lean (charts/d3 are the bulk of the weight).
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (
              id.includes('recharts') ||
              id.includes('/d3-') ||
              id.includes('victory-vendor')
            ) {
              return 'charts'
            }
            return 'vendor'
          }
        },
      },
    },
  },
})
