// 문서 뷰어의 경로 판단. 남이 만든 문서가 주소를 정하므로 막아야 할 쪽을 주로 본다.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  docFromArgv,
  resolveDocImage,
  resolveFromDoc,
} from '../../../src/main/doc-path';

const DOC = path.resolve('/work/repo/docs/guide.md');

describe('docFromArgv', () => {
  it('finds the document among flags Chromium adds', () => {
    const file = path.resolve('/work/a b.md');
    expect(
      docFromArgv(['app.exe', '--allow-file-access', file, '--x=1'], '/'),
    ).toBe(file);
  });
  it('resolves a relative path against the caller folder', () => {
    expect(docFromArgv(['app.exe', 'README.MD'], '/work')).toBe(
      path.resolve('/work/README.MD'),
    );
  });
  it('returns null when no document was passed', () => {
    expect(docFromArgv(['app.exe', '--hidden', '.', 'a.txt'], '/')).toBeNull();
    expect(docFromArgv(['app.exe', '--file=a.md'], '/')).toBeNull();
  });
});

describe('resolveFromDoc', () => {
  it('follows relative paths, including a parent folder', () => {
    expect(resolveFromDoc(DOC, './a.md#top')).toBe(
      path.resolve('/work/repo/docs/a.md'),
    );
    expect(resolveFromDoc(DOC, '../assets/%ED%95%9C.png?raw=true')).toBe(
      path.resolve('/work/repo/assets/한.png'),
    );
  });
  it('keeps a stray percent sign instead of throwing', () => {
    expect(resolveFromDoc(DOC, '100%.png')).toBe(
      path.resolve('/work/repo/docs/100%.png'),
    );
  });
  it.runIf(process.platform === 'win32')(
    'refuses network shares and other drives',
    () => {
      for (const raw of [
        '\\\\evil\\share\\a.png',
        '//evil/share/a.png',
        '%5C%5Cevil%5Cshare%5Ca.png',
        '\\\\%3F\\UNC\\evil\\share\\a.png',
        'Q:\\a.png',
      ])
        expect(resolveFromDoc(DOC, raw), raw).toBeNull();
    },
  );
});

describe('resolveDocImage', () => {
  it('serves images only', () => {
    expect(resolveDocImage(DOC, 'a.PNG')).not.toBeNull();
    expect(resolveDocImage(DOC, '../.env')).toBeNull();
    expect(resolveDocImage(DOC, 'secret.txt?x=.png')).toBeNull();
  });
});
