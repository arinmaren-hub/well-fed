/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH задаётся в GitHub Actions как "/<имя-репозитория>/".
// Локально приложение работает из корня.
const base = process.env.BASE_PATH ?? '/';
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const commit = (process.env.GITHUB_SHA ?? '').slice(0, 7) || 'local';

// Политика безопасности страницы: скрипты и данные только с нашего адреса, никаких внешних загрузок.
// Встроенный скрипт темы (против белой вспышки) разрешён по точному хешу.
const csp = {
  name: 'wf-csp',
  apply: 'build' as const,
  transformIndexHtml(html: string) {
    const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
    const policy = [
      "default-src 'self'",
      // 'wasm-unsafe-eval' — только для WebAssembly (декодер штрихкодов из нашей же сборки), не для eval()
      `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(' ')}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self'",
      "connect-src 'self'",
      "worker-src 'self'",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'none'",
    ].join('; ');
    return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="no-referrer" />`);
  },
};

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
    __COMMIT__: JSON.stringify(commit),
  },
  plugins: [
    react(),
    csp,
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: 'Well Fed',
        short_name: 'Well Fed',
        description: 'Хорошая еда без лишних забот. Персональный помощник по питанию.',
        lang: 'ru',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        // Глубокий зелёный бренда: не белый, поэтому нет вспышки ни в одной теме
        background_color: '#23392F',
        theme_color: '#23392F',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // .wasm — декодер штрихкодов: сканер работает без интернета
        globPatterns: ['**/*.{js,css,html,png,webp,svg,json,webmanifest,wasm}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Сценарные проверки подбора гоняют движок десятки раз подряд; на 2-ядерном CI это 8–11 с, а не 5 по умолчанию.
    testTimeout: 20_000,
    // Нагрузочные проверки (*.perf.ts) запускаются вручную: npx vitest run --dir src/test/perf --config vite.config.ts
    include: process.env.SIM ? ['audit/**/*.sim.ts'] : process.env.PERF ? ['src/test/perf/**/*.perf.ts'] : ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
