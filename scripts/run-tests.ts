// `npm test`: 격리된 임시 폴더에서 Electron 을 띄워 dev-functional 을 실행한다.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LAST_WORDS } from './quit-save';

const root = path.join(__dirname, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'seorap-test-'));
// electron 패키지의 기본 export 는 실행 파일 경로 문자열이다.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const electronPath: unknown = require('electron');
if (typeof electronPath !== 'string')
  throw new Error('electron binary path not found');

const launch = (script: string, dir: string): number => {
  const result = spawnSync(electronPath, ['.'], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      SEORAP_USER_DATA: path.join(dir, 'userdata'),
      SEORAP_DATA_DIR: path.join(dir, 'data'),
      SEORAP_DEBUG_SCRIPT: path.join(root, 'out', 'main', script),
    },
    timeout: 5 * 60 * 1000,
  });
  if (result.error) console.error(result.error);
  return result.status ?? 1;
};

/** 꺼진 뒤 디스크에 남은 것이 종료 직전의 화면과 같은가. */
function checkQuit(dir: string): boolean {
  const data = path.join(dir, 'data');
  const { items } = JSON.parse(
    fs.readFileSync(path.join(data, 'index.json'), 'utf8'),
  ) as { items: Seorap.Item[] };
  const texts = items.map((i) => i.text);
  const ok =
    texts.length === 1 &&
    texts[0] === LAST_WORDS &&
    items.every((i) => fs.existsSync(path.join(data, i.file ?? '')));
  console.log('[test]', ok ? 'PASS' : 'FAIL', 'quit keeps the last edits');
  if (!ok) console.log('  left on disk:', texts);
  return ok;
}

const quitDir = path.join(tmp, 'quit');
const passed = [
  launch('dev-functional.js', path.join(tmp, 'main')) === 0,
  launch('planner-functional.js', path.join(tmp, 'planner')) === 0,
  launch('docs-functional.js', path.join(tmp, 'docs')) === 0,
  launch('quit-save.js', quitDir) === 0 && checkQuit(quitDir),
].every(Boolean);

try {
  fs.rmSync(tmp, { recursive: true, force: true });
} catch {
  /* ignore */
}
process.exit(passed ? 0 : 1);
