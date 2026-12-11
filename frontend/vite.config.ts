import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Static-first setup: the collector writes JSON beside each workbook, and the
// sync script copies those payloads into public/data before dev/build. The
// browser then fetches plain static files — no API server or database needed.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    // The tree-shaken ECharts chunk is ~556 KB by itself; splitting zrender out
    // creates a circular chunk, so raise the default 500 KB notice slightly.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Keep the two chart engines in their own cached chunks instead of one
        // large entry bundle; the app shell stays small across data refreshes.
        manualChunks(id) {
          if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) {
            return 'echarts';
          }
          if (id.includes('node_modules/lightweight-charts')) return 'price-charts';
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/react-router')
          ) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
