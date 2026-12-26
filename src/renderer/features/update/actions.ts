// 새 버전 알림과 업데이트 버튼. 상태는 메인이 정본이고, 렌더러는 레일 버튼과 설정에 표시한다.
import type { LocaleKey } from '../../../shared/locales';
import { api } from '../../lib/api';
import { useUiStore } from '../../stores/ui';

type T = (key: LocaleKey, vars?: Record<string, string | number>) => string;

export function showUpdate(s: Seorap.UpdateState): void {
  useUiStore.getState().setUpdate(s);
}

/** 받기 → 다시 시작해서 설치. 앱 안에서 설치할 수 없으면 받기 페이지를 연다. */
export function advanceUpdate(): void {
  void api.advanceUpdate();
}

export function openReleasePage(): void {
  const u = useUiStore.getState().update;
  if (u) void api.openExternal(u.info.url);
}

export async function checkUpdateNow(): Promise<Seorap.UpdateCheckResult> {
  return api.checkUpdate();
}

/** 레일 버튼 아래의 짧은 글자 */
export function updateLabel(s: Seorap.UpdateState, t: T): string {
  if (s.phase === 'downloading') return `${s.percent}%`;
  if (s.phase === 'ready') return t('rail.update_ready');
  return `v${s.info.version}`;
}

export function updateTitle(s: Seorap.UpdateState, t: T): string {
  if (s.phase === 'downloading')
    return t('rail.update_title_downloading', { p: s.percent });
  if (s.phase === 'ready') return t('rail.update_title_ready');
  return t(s.inApp ? 'rail.update_title_inapp' : 'rail.update_title', {
    v: s.info.version,
  });
}

export function updateStatusText(s: Seorap.UpdateState, t: T): string {
  switch (s.phase) {
    case 'downloading':
      return t('settings.update_downloading', { p: s.percent });
    case 'ready':
      return t('settings.update_ready');
    case 'failed':
      return t('settings.update_dl_failed');
    case 'idle':
      return t('settings.update_available', { v: s.info.version });
  }
}
