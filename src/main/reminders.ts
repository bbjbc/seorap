// 일정·할 일 알림. 다음 알림 시각에 타이머를 걸고, 울린 알림은 사용자가 확인할 때까지 들고 있는다.
// 창을 그리는 일은 main.ts 가 한다.
import type { Due, Planner } from './planner';

export const SNOOZE_MS = 10 * 60_000;
/** 이보다 늦게 울리면 "놓친 알림"으로 보여 준다. */
const MISSED_MS = 2 * 60_000;
/** 절전이나 시계 변경으로 타이머가 어긋나도 길어야 1분 안에 바로잡는다. */
const MAX_WAIT_MS = 60_000;

export interface Pending extends Due {
  key: string;
  missed: boolean;
}

export class Reminders {
  private pending: Pending[] = [];
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly planner: Planner,
    private readonly show: (list: Pending[]) => void,
  ) {}

  /** 밀린 알림을 꺼내 띄우고 다음 타이머를 건다. 시작할 때, 절전에서 깰 때, 일정이 바뀔 때마다 부른다. */
  check = (): void => {
    const now = Date.now();
    const due = this.planner.takeDue(now);
    if (due.length) {
      const fresh = due.map((d) => ({
        ...d,
        key: `${d.kind}:${d.id}`,
        missed: now - d.at > MISSED_MS,
      }));
      const keys = new Set(fresh.map((p) => p.key));
      this.set([...this.pending.filter((p) => !keys.has(p.key)), ...fresh]);
    } else if (this.pending.length) {
      // 떠 있는 동안에도 "10분 뒤 시작" 같은 문구를 지금에 맞춘다.
      this.show(this.pending);
    }
    if (this.timer) clearTimeout(this.timer);
    const next = this.planner.nextAt(now);
    this.timer =
      next === null && !this.pending.length
        ? null
        : setTimeout(
            this.check,
            Math.min((next ?? Infinity) - now, MAX_WAIT_MS),
          );
  };

  /** 바꾸기 전에 지금까지의 알림을 처리한다. 이미 지난 시각으로 고친 일정이 곧바로 울리지 않게 한다. */
  change<T>(fn: () => T): T {
    this.check();
    try {
      return fn();
    } finally {
      this.check();
    }
  }

  dismiss(keys: readonly string[]): void {
    const left = this.pending.filter((p) => !keys.includes(p.key));
    if (left.length !== this.pending.length) this.set(left);
  }

  snooze(keys: readonly string[]): void {
    const at = Date.now() + SNOOZE_MS;
    const list = this.pending.filter((p) => keys.includes(p.key));
    this.planner.snooze(list.map(({ kind, id }) => ({ kind, id, at })));
    this.dismiss(keys);
    this.check();
  }

  /** 종료할 때 부른다. 확인하지 않은 알림은 다음 실행 때 다시 보여 준다. */
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.planner.snooze(
      this.pending.map(({ kind, id, at }) => ({ kind, id, at })),
    );
    this.pending = [];
  }

  private set(list: Pending[]): void {
    this.pending = list;
    this.show(list);
  }
}
