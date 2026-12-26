import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { isPackaged: false } }));
vi.mock('electron-updater', () => ({ NsisUpdater: class {} }));

import {
  createEngine,
  type UpdateEngine,
  UpdateFlow,
} from '../../../src/main/updater';

const info = (version: string): Seorap.UpdateInfo => ({
  version,
  url: 'https://example.com',
  publishedAt: 0,
});

function setup(download: UpdateEngine['download']) {
  const engine = { download: vi.fn(download), install: vi.fn() };
  const seen: string[] = [];
  const flow = new UpdateFlow(engine, (s) =>
    seen.push(`${s.phase} ${s.percent}`),
  );
  return { engine, flow, seen };
}

describe('UpdateFlow', () => {
  it('downloads only when asked, and installs only after a restart', async () => {
    const { engine, flow, seen } = setup((on) => {
      for (const p of [0.2, 50.1, 50.9, 100]) on(p);
      return Promise.resolve('2.0.0');
    });
    flow.found(info('2.0.0'));
    expect(engine.download).not.toHaveBeenCalled();
    expect(flow.prepareInstall()).toBe(false);
    await flow.download();
    expect(seen).toEqual([
      'idle 0',
      'downloading 0',
      'downloading 50',
      'downloading 100',
      'ready 100',
    ]);
    // 다 받았어도 그냥 끄면 설치하지 않는다.
    flow.onQuit();
    expect(engine.install).not.toHaveBeenCalled();
    expect(flow.prepareInstall()).toBe(true);
    flow.onQuit();
    expect(engine.install).toHaveBeenCalledOnce();
  });

  it('can be retried after a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let n = 0;
    const { flow } = setup(() =>
      n++ ? Promise.resolve('2.0.0') : Promise.reject(new Error('offline')),
    );
    flow.found(info('2.0.0'));
    await flow.download();
    expect(flow.get()?.phase).toBe('failed');
    expect(flow.prepareInstall()).toBe(false);
    await flow.download();
    expect(flow.get()?.phase).toBe('ready');
  });

  it('ignores a second click while downloading', async () => {
    let done: (v: string) => void = () => undefined;
    const { engine, flow } = setup(() => new Promise((r) => (done = r)));
    flow.found(info('2.0.0'));
    const first = flow.download();
    await flow.download();
    // 받는 도중 더 새 버전을 찾아도 진행 중인 것을 버리지 않는다.
    flow.found(info('3.0.0'));
    done('2.0.0');
    await first;
    expect(engine.download).toHaveBeenCalledOnce();
    expect(flow.get()).toMatchObject({
      phase: 'ready',
      info: { version: '2.0.0' },
    });
  });

  it('shows the version that was actually downloaded', async () => {
    const { flow } = setup(() => Promise.resolve('2.1.0'));
    flow.found(info('2.0.0'));
    await flow.download();
    expect(flow.get()?.info.version).toBe('2.1.0');
  });

  it('falls back to the download page without an engine', async () => {
    const flow = new UpdateFlow(null, () => undefined);
    flow.found(info('2.0.0'));
    await flow.download();
    expect(flow.get()).toMatchObject({ inApp: false, phase: 'idle' });
    expect(createEngine()).toBeNull();
  });
});
