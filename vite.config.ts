import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const target = `http://localhost:${process.env.API_PORT ?? 8787}`;
if (process.env.VERCEL && !(process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_PUBLISHABLE_KEY)) console.warn('\nVITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY is missing: inviting someone will not work on this deployment.\n');
export default defineConfig({
  plugins: [react()],
  build: { target: 'es2022' },
  server: { proxy: { '/api': target, '/ws': { target, ws: true } } },
});
