import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Inlined fonts would be data: URLs, which the CSP font-src 'self' blocks.
  build: { assetsInlineLimit: 0 },
});
