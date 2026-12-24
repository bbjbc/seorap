// 일정·할 일 입력 창. 새로 만들 때와 고칠 때 같은 창을 쓴다.
import { type SyntheticEvent, useEffect, useRef, useState } from 'react';
import type { LocaleKey } from '../../../shared/locales';
import { COLORS, DAY_MIN } from '../../../shared/plan';
import { Modal } from '../../components/Modal';
import { SegControl } from '../../components/SegControl';
import { useNow } from '../../lib/hooks';
import { useT } from '../../lib/i18n';
import { type PlanForm, useUiStore } from '../../stores/ui';
import { openAny } from '../items/actions';
import { closeForm, confirmRemove, saveDraft } from './actions';
import {
  ALARMS,
  ALL_DAY_ALARMS,
  alarmPassed,
  type Draft,
  type DraftError,
  draftError,
  lengthOf,
  setAllDay,
  setEnd,
  setStart,
} from './draft';
import { LinkPicker } from './LinkPicker';

const ALARM_LABELS: Record<number, LocaleKey> = {
  0: 'plan.alarm_start',
  10: 'plan.alarm_10m',
  60: 'plan.alarm_1h',
  [DAY_MIN]: 'plan.alarm_1d',
  [-540]: 'plan.alarm_day',
  180: 'plan.alarm_eve',
};
const ERRORS: Record<DraftError, LocaleKey> = {
  title: 'plan.err_title',
  date: 'plan.err_date',
  order: 'plan.err_order',
};
const DATE_MAX = '9999-12-31';

export const PlanModal = () => {
  const form = useUiStore((s) => s.planForm);
  // 쓰던 내용이 있을 때 배경을 잘못 눌러 날리지 않게 한다. Esc 와 취소는 그대로 닫는다.
  const [dirty, setDirty] = useState(false);
  return (
    <Modal
      id="planForm"
      open={form !== null}
      onClose={() => {
        if (!dirty) closeForm();
      }}
      cardClassName="plan-card"
    >
      {form && <FormBody key={form.seq} form={form} onDirty={setDirty} />}
    </Modal>
  );
};

const FormBody = ({
  form,
  onDirty,
}: {
  form: PlanForm;
  onDirty: (dirty: boolean) => void;
}) => {
  const t = useT();
  const now = useNow(30_000);
  const [d, setD] = useState<Draft>(form.draft);
  const [error, setError] = useState<DraftError | null>(null);
  const busy = useRef(false);
  const titleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    onDirty(false);
    titleRef.current?.focus();
  }, [onDirty]);

  const update = (next: Draft): void => {
    setD(next);
    setError(null);
    onDirty(true);
  };
  const set = (patch: Partial<Draft>): void => update({ ...d, ...patch });

  const submit = async (): Promise<boolean> => {
    const err = draftError(d);
    setError(err);
    if (err === 'title') titleRef.current?.focus();
    // 저장이 끝나기 전에 Enter 를 또 누르면 같은 일정이 두 개 생긴다.
    if (err || busy.current) return false;
    busy.current = true;
    const ok = await saveDraft(d);
    busy.current = false;
    if (ok) closeForm();
    return ok;
  };
  const onSubmit = (e: SyntheticEvent): void => {
    e.preventDefault();
    void submit();
  };

  const isEvent = d.kind === 'event';
  const length = isEvent ? lengthOf(d) : null;
  const lengthText = length
    ? [
        length.days ? t('plan.len_d', { n: length.days }) : '',
        length.hours ? t('plan.len_h', { n: length.hours }) : '',
        length.minutes ? t('plan.len_m', { n: length.minutes }) : '',
      ]
        .filter(Boolean)
        .join(' ')
    : '';
  const alarms: readonly number[] = d.allDay ? ALL_DAY_ALARMS : ALARMS;

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="pf-head">
        <h3>
          {t(
            d.id
              ? isEvent
                ? 'plan.edit_event'
                : 'plan.edit_task'
              : isEvent
                ? 'plan.new_event'
                : 'plan.new_task',
          )}
        </h3>
        {!d.id && (
          <SegControl
            id="pfKind"
            value={d.kind}
            options={[
              { value: 'event', label: t('plan.event') },
              { value: 'task', label: t('plan.task') },
            ]}
            onChange={(kind) => {
              set({ kind });
              titleRef.current?.focus();
            }}
          />
        )}
      </div>

      <div className="pf-body">
        <input
          id="pfTitle"
          ref={titleRef}
          className="pf-title"
          value={d.title}
          maxLength={200}
          placeholder={t(isEvent ? 'plan.event_ph' : 'plan.task_ph')}
          aria-label={t('plan.title')}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => set({ title: e.target.value })}
        />

        <div className="pf-grid">
          <label htmlFor="pfStart">
            {t(isEvent ? 'plan.start' : 'plan.date')}
          </label>
          <div className="pf-row">
            {(isEvent || !d.undated) && (
              <input
                id="pfStart"
                type="date"
                max={DATE_MAX}
                value={d.start}
                onChange={(e) =>
                  update(
                    isEvent
                      ? setStart(d, { start: e.target.value })
                      : { ...d, start: e.target.value },
                  )
                }
              />
            )}
            {isEvent && !d.allDay && (
              <input
                id="pfStartTime"
                type="time"
                aria-label={t('plan.start_time')}
                value={d.startTime}
                onChange={(e) =>
                  update(setStart(d, { startTime: e.target.value }))
                }
              />
            )}
            <label className="pf-check">
              <input
                id={isEvent ? 'pfAllDay' : 'pfUndated'}
                type="checkbox"
                checked={isEvent ? d.allDay : d.undated}
                onChange={(e) =>
                  update(
                    isEvent
                      ? setAllDay(d, e.target.checked)
                      : { ...d, undated: e.target.checked },
                  )
                }
              />
              {t(isEvent ? 'plan.all_day' : 'plan.undated')}
            </label>
          </div>

          {isEvent && (
            <>
              <label htmlFor="pfEnd">{t('plan.end')}</label>
              <div className="pf-row">
                <input
                  id="pfEnd"
                  type="date"
                  min={d.start}
                  max={DATE_MAX}
                  value={d.end}
                  onChange={(e) => update(setEnd(d, { end: e.target.value }))}
                />
                {!d.allDay && (
                  <input
                    id="pfEndTime"
                    type="time"
                    aria-label={t('plan.end_time')}
                    value={d.endTime}
                    onChange={(e) =>
                      update(setEnd(d, { endTime: e.target.value }))
                    }
                  />
                )}
                <span className="muted">{lengthText}</span>
              </div>
            </>
          )}

          {(isEvent || !d.undated) && (
            <>
              <span>{t('plan.alarm')}</span>
              <div>
                {isEvent ? (
                  <div className="pf-row">
                    {[null, ...alarms].map((a) => (
                      <button
                        key={a ?? 'none'}
                        type="button"
                        className={`pf-opt${d.alarm === a ? ' active' : ''}`}
                        aria-pressed={d.alarm === a}
                        data-alarm={a ?? 'none'}
                        onClick={() => set({ alarm: a })}
                      >
                        {t(
                          a === null
                            ? 'common.none'
                            : (ALARM_LABELS[a] ?? 'plan.alarm_start'),
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="pf-row">
                    <label className="pf-check">
                      <input
                        id="pfTaskAlarm"
                        type="checkbox"
                        checked={d.taskAlarmOn}
                        onChange={(e) => set({ taskAlarmOn: e.target.checked })}
                      />
                      {t('plan.alarm_on')}
                    </label>
                    {d.taskAlarmOn && (
                      <input
                        id="pfTaskAlarmTime"
                        type="time"
                        aria-label={t('plan.alarm')}
                        value={d.taskAlarm}
                        onChange={(e) => set({ taskAlarm: e.target.value })}
                      />
                    )}
                  </div>
                )}
                {(!d.id || d !== form.draft) && alarmPassed(d, now) && (
                  <p className="hint">{t('plan.alarm_passed')}</p>
                )}
              </div>
            </>
          )}

          {isEvent && (
            <>
              <span>{t('plan.color')}</span>
              <div className="pf-row">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`pf-color c-${c}${d.color === c ? ' active' : ''}`}
                    aria-pressed={d.color === c}
                    aria-label={t(`plan.color_${c}`)}
                    title={t(`plan.color_${c}`)}
                    onClick={() => set({ color: c })}
                  />
                ))}
              </div>
            </>
          )}

          <span>{t('plan.link')}</span>
          <div>
            <LinkPicker
              link={d.link}
              onChange={(link) => set({ link })}
              onOpen={(id) =>
                void submit().then((ok) => {
                  if (ok) openAny(id);
                })
              }
            />
          </div>
        </div>
        <p className="hint err" id="pfError" role="alert">
          {error ? t(ERRORS[error]) : ''}
        </p>
      </div>

      <div className="detail-foot">
        {d.id && (
          <button
            type="button"
            className="btn ghost danger"
            id="pfDelete"
            onClick={() => void confirmRemove(d)}
          >
            {t('common.delete')}
          </button>
        )}
        <div className="spacer" />
        <button type="button" className="btn ghost" onClick={closeForm}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn primary" id="pfSave">
          {t('plan.save')}
        </button>
      </div>
    </form>
  );
};
