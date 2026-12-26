// 빌드 설정. main / preload / renderer 세 갈래를 한 번에 번들한다 (out/main, out/preload, out/renderer).
// scripts/*.ts 도 main 쪽 진입점으로 같이 번들해서 src/main/* 과 같은 청크를 공유한다.
// (따로 컴파일하면 Vault 같은 클래스가 두 벌 생겨 instanceof 와 i18n 상태가 어긋난다.)

import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

/**
 * 개발 서버에서만 CSP 를 완화한다. Vite HMR 클라이언트는 inline script 와 ws 연결이 필요하다.
 * 프로덕션 빌드(loadFile)에서는 index.html 의 `script-src 'self'` 가 그대로 남는다.
 */
function devCsp(): Plugin {
  return {
    name: 'seorap:dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html
        .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace(
          "default-src 'self'",
          "default-src 'self' ws://localhost:* http://localhost:*",
        );
    },
  };
}

export default defineConfig({
  main: {
    build: {
      externalizeDeps: true,
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/main.ts'),
          'dev-functional': resolve(__dirname, 'scripts/dev-functional.ts'),
          'debug-shots': resolve(__dirname, 'scripts/debug-shots.ts'),
          'docs-functional': resolve(__dirname, 'scripts/docs-functional.ts'),
          'gen-icons': resolve(__dirname, 'scripts/gen-icons.ts'),
          'planner-functional': resolve(
            __dirname,
            'scripts/planner-functional.ts',
          ),
          'quit-save': resolve(__dirname, 'scripts/quit-save.ts'),
          'run-tests': resolve(__dirname, 'scripts/run-tests.ts'),
        },
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: true,
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          toast: resolve(__dirname, 'src/preload/toast.ts'),
          reminder: resolve(__dirname, 'src/preload/reminder.ts'),
        },
      },
    },
  },
  renderer: {
    plugins: [react(), devCsp()],
    build: {
      minify: true,
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          toast: resolve(__dirname, 'src/renderer/toast/toast.html'),
          reminder: resolve(__dirname, 'src/renderer/reminder/reminder.html'),
        },
      },
    },
  },
});
