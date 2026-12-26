// 앱 안에서 업데이트: 사용자가 누르면 내려받고, 한 번 더 누르면 앱을 끈 뒤 설치하고 다시 켠다.
// 새 버전이 있는지는 update.ts 가 알아내고, 여기는 그다음부터 맡는다.
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { NsisUpdater } from 'electron-updater';

/** 실제로 내려받고 설치하는 쪽. 단위 테스트는 가짜를 넣는다. */
export interface UpdateEngine {
  /** 최신 설치 파일을 받아 체크섬까지 확인하고, 받은 버전을 돌려준다. */
  download(onPercent: (percent: number) => void): Promise<string>;
  /** 설치 프로그램을 조용히 띄운다. 앱이 저장을 마치고 꺼지는 마지막 순간에 부른다. */
  install(): void;
}

export class UpdateFlow {
  private state: Seorap.UpdateState | null = null;
  private installOnQuit = false;

  constructor(
    private readonly engine: UpdateEngine | null,
    private readonly onChange: (s: Seorap.UpdateState) => void,
  ) {}

  get(): Seorap.UpdateState | null {
    return this.state;
  }

  /** 새 버전을 찾았다. 받는 중이거나 다 받아 둔 것은 그대로 둔다. */
  found(info: Seorap.UpdateInfo): void {
    if (this.state?.info.version === info.version) return;
    if (this.state?.phase === 'downloading') return;
    if (this.state?.phase === 'ready') return;
    this.set({
      info,
      inApp: this.engine !== null,
      phase: 'idle',
      percent: 0,
    });
  }

  async download(): Promise<void> {
    const s = this.state;
    if (!this.engine || !s || s.phase === 'downloading' || s.phase === 'ready')
      return;
    this.set({ ...s, phase: 'downloading', percent: 0 });
    try {
      const version = await this.engine.download((p) => {
        const percent = Math.min(100, Math.max(0, Math.floor(p)));
        if (percent !== this.state?.percent) this.patch({ percent });
      });
      // 확인한 뒤로 더 새 버전이 나왔으면 그것을 받는다.
      this.patch({
        phase: 'ready',
        percent: 100,
        info: { ...s.info, version },
      });
    } catch (err) {
      console.error('update download failed', err);
      this.patch({ phase: 'failed', percent: 0 });
    }
  }

  /** 다 받았으면 끌 때 설치하도록 표시한다. 부른 쪽이 앱을 끈다. */
  prepareInstall(): boolean {
    if (this.state?.phase !== 'ready') return false;
    this.installOnQuit = true;
    return true;
  }

  /** app 의 quit 이벤트에서 부른다. 사용자가 다시 시작을 누르지 않았으면 아무것도 하지 않는다. */
  onQuit(): void {
    if (this.installOnQuit) this.engine?.install();
  }

  private patch(p: Partial<Seorap.UpdateState>): void {
    if (this.state) this.set({ ...this.state, ...p });
  }
  private set(s: Seorap.UpdateState): void {
    this.state = s;
    this.onChange(s);
  }
}

/** 설치형에서만 쓸 수 있다. 포터블과 개발 모드에서는 null 이고, 받기 페이지를 여는 것으로 대신한다. */
export function createEngine(): UpdateEngine | null {
  if (!app.isPackaged || process.env['PORTABLE_EXECUTABLE_FILE']) return null;
  if (!fs.existsSync(path.join(process.resourcesPath, 'app-update.yml')))
    return null;
  const nsis = new NsisUpdater();
  nsis.autoDownload = false;
  // 꺼질 때 몰래 설치하지 않는다. 설치는 UpdateFlow.onQuit 에서만 한다.
  nsis.autoInstallOnAppQuit = false;
  nsis.disableWebInstaller = true;
  // 듣는 곳이 없으면 error 이벤트가 예외로 터진다. 실패는 아래 프로미스로도 온다.
  nsis.on('error', (err) => console.error('updater', err));
  return {
    download: async (onPercent) => {
      const onProgress = (p: { percent: number }): void => onPercent(p.percent);
      nsis.on('download-progress', onProgress);
      try {
        const r = await nsis.checkForUpdates();
        if (!r?.isUpdateAvailable) throw new Error('no installer to download');
        await nsis.downloadUpdate();
        return r.updateInfo.version;
      } finally {
        nsis.off('download-progress', onProgress);
      }
    },
    // quitAndInstall 은 설치 프로그램을 먼저 띄우고 앱을 끈다. 저장이 늦으면 설치 프로그램이
    // 앱을 강제로 끌 수 있어서, 다 꺼진 뒤에 설치만 시작한다.
    install: () => void nsis.install(true, true),
  };
}
