import { defineConfig, loadEnv } from 'vite';

// IP tiskárny pro vývojový proxy: PRINTER_IP v prostředí nebo v .env.local, jinak hotspot tiskárny.
export default defineConfig(({ mode }) => {
const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
const PRINTER = env.PRINTER || `http://${env.PRINTER_IP || '192.168.44.1'}`;
return {
  base: './',
  build: { outDir: 'dist', assetsDir: 'assets', target: 'es2019', chunkSizeWarningLimit: 900 },
  server: {
    host: true,
    port: 5199,
    proxy: {
      '/cgi-bin': { target: PRINTER, changeOrigin: true },
      '/js/workers': { target: PRINTER, changeOrigin: true },
      '/prj': { target: PRINTER, changeOrigin: true },
      '/img': { target: PRINTER, changeOrigin: true },
    },
  },
};
});
