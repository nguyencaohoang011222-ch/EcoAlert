import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // works from any folder, not only the root of a domain
  server: { port: 3100, strictPort: true },
  preview: { port: 3100, strictPort: true },
  build: {
    rollupOptions: { input: ['index.html', 'teacher.html', 'parent.html'] },
  },
});
