import { useT } from '../../../lib/i18n';
import { saveSettings } from '../../../stores/settings';
import { useCalendarMarks } from '../../plan/useDayLabels';
import { CheckRow, Section } from '../rows';

export const CalendarSection = () => {
  const t = useT();
  const { holidays, observances } = useCalendarMarks();
  return (
    <Section title={t('settings.calendar')}>
      <CheckRow
        id="optHolidays"
        checked={holidays}
        onChange={(v) => void saveSettings({ calendar: { holidays: v } })}
        label={t('settings.holidays')}
        hint={t('settings.holidays_hint')}
      />
      <CheckRow
        id="optObservances"
        checked={observances}
        onChange={(v) => void saveSettings({ calendar: { observances: v } })}
        label={t('settings.observances')}
        hint={t('settings.observances_hint')}
      />
    </Section>
  );
};
