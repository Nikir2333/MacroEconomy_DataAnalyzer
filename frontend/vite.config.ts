import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Static-first setup: the collector writes JSON beside each workbook, and the
// sync script copies those payloads into public/data before dev/build. The
// browser then fetches plain static files — no API server or database needed.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
