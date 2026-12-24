// 클립보드 감시기. electron.clipboard 를 흉내 내고 가짜 타이머로 tick 을 돌린다.
// 여기서 고정하는 동작: 변경 감지, 앱 자신이 쓴 것은 건너뛰되 바로 뒤의 사용자 복사는 놓치지 않는 것.

import { type ClipboardItem, clipboard } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClipboardWatcher } from '../../../src/main/clipboard';

vi.mock('electron', () => ({
  clipboard: {
    read: vi.fn(),
    readText: vi.fn(),
    write: vi.fn(),
    writeText: vi.fn(),
    clear: vi.fn(),
  },
  ClipboardItem: vi.fn(),
  nativeImage: { createFromBuffer: vi.fn(), createEmpty: vi.fn() },
}));

const INTERVAL = 800;
let onClipboard = '';
const setClipboard = (text: string): void => {
  onClipboard = text;
};

beforeEach(() => {
  vi.useFakeTimers();
  onClipboard = '';
  vi.mocked(clipboard.read).mockImplementation(() =>
    Promise.resolve(
      onClipboard
        ? ([
            {
              types: ['text/plain'],
              getType: () => Promise.resolve(new Blob([onClipboard])),
            },
          ] as unknown as ClipboardItem[])
        : ([] as ClipboardItem[]),
    ),
  );
});
afterEach(() => {
  vi.useRealTimers();
});

const tick = async (n = 1): Promise<void> => {
  await vi.advanceTimersByTimeAsync(INTERVAL * n);
};

describe('ClipboardWatcher', () => {
  it('does not report what was already on the clipboard when it starts', async () => {
    setClipboard('already here');
    const onChange = vi.fn();
    const w = new ClipboardWatcher(onChange, INTERVAL);
    await w.start();
    await tick(3);
    expect(onChange).not.toHaveBeenCalled();
    w.stop();
  });

  it('reports a change once, not on every tick', async () => {
    const onChange = vi.fn();
    const w = new ClipboardWatcher(onChange, INTERVAL);
    await w.start();
    setClipboard('new text');
    await tick(3);
    expect(onChange).toHaveBeenCalledTimes(1);
    setClipboard('another');
    await tick();
    expect(onChange).toHaveBeenCalledTimes(2);
    w.stop();
  });

  it('ignores empty or whitespace-only clipboard content', async () => {
    const onChange = vi.fn();
    const w = new ClipboardWatcher(onChange, INTERVAL);
    await w.start();
    setClipboard('   \n');
    await tick(2);
    expect(onChange).not.toHaveBeenCalled();
    w.stop();
  });

  const own = (w: ClipboardWatcher, text: string): Promise<void> =>
    w.own(() => {
      setClipboard(text);
      return Promise.resolve();
    });

  it("never collects the app's own write", async () => {
    const onChange = vi.fn();
    const w = new ClipboardWatcher(onChange, INTERVAL);
    await w.start();
    await own(w, 'secret the app just copied');
    await tick(5);
    expect(onChange).not.toHaveBeenCalled();
    w.stop();
  });

  // 예전에는 2.5초 동안 무시해서, 비밀번호를 붙여넣고 바로 다른 것을 복사하면 놓쳤다.
  it('collects what the user copies right after the app wrote', async () => {
    const onChange = vi.fn();
    const w = new ClipboardWatcher(onChange, INTERVAL);
    await w.start();
    await own(w, 'own write');
    setClipboard('user copied this at once');
    await tick();
    expect(onChange).toHaveBeenCalledTimes(1);
    w.stop();
  });

  it('drops a poll that was already reading when the app wrote', async () => {
    const onChange = vi.fn();
    const w = new ClipboardWatcher(onChange, INTERVAL);
    await w.start();
    let release: (v: ClipboardItem[]) => void = () => undefined;
    vi.mocked(clipboard.read).mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r;
        }),
    );
    await tick(); // 읽는 중에 멈춰 있다
    await own(w, 'own write');
    release(await clipboard.read()); // 이제야 앱이 쓴 내용을 읽었다
    await tick(3);
    expect(onChange).not.toHaveBeenCalled();
    w.stop();
  });

  it('starts over from the current content when it cannot read its own write', async () => {
    const onChange = vi.fn();
    const w = new ClipboardWatcher(onChange, INTERVAL);
    await w.start();
    vi.mocked(clipboard.read).mockRejectedValueOnce(new Error('locked'));
    await own(w, 'own write');
    await tick(3);
    expect(onChange).not.toHaveBeenCalled();
    w.stop();
  });

  it('stays off when it is stopped while still starting', async () => {
    const onChange = vi.fn();
    const w = new ClipboardWatcher(onChange, INTERVAL);
    const starting = w.start();
    w.stop();
    await starting;
    expect(w.running).toBe(false);
    setClipboard('after stop');
    await tick(3);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('stop() halts polling and start() is idempotent while running', async () => {
    const onChange = vi.fn();
    const w = new ClipboardWatcher(onChange, INTERVAL);
    await w.start();
    await w.start();
    expect(w.running).toBe(true);
    w.stop();
    expect(w.running).toBe(false);
    setClipboard('after stop');
    await tick(3);
    expect(onChange).not.toHaveBeenCalled();
  });
});
