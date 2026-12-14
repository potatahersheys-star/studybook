import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      workbox: {
        // Cache everything (incl. the MediaPipe WASM + gesture model and the text recognizer) so the app works offline.
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,wasm,task,gz}'],
        globIgnores: ['**/vision_wasm_module_internal.*'],
        maximumFileSizeToCacheInBytes: 40 * 1024 * 1024,
      },
      manifest: {
        name: 'StudyBook',
        short_name: 'StudyBook',
        description: 'Turn your handouts into a flipbook you control with hand gestures.',
        theme_color: '#1e1b4b',
        background_color: '#0f0e1a',
        display: 'standalone',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
    }),
  ],
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
});
