// 마크다운: "편집기로 열기"가 띄울 프로그램.
import { useT } from '../../../lib/i18n';
import { saveSettings } from '../../../stores/settings';
import { pickEditor } from '../../docs/actions';
import { Row, Section } from '../rows';

const BUILT_IN = ['vscode', 'notepad'];
const PICK = 'pick';

export const MarkdownSection = ({
  settings: s,
}: {
  settings: Seorap.Settings;
}) => {
  const t = useT();
  const { editor } = s.docs;
  const custom = !BUILT_IN.includes(editor);
  return (
    <Section title={t('rail.docs')}>
      <Row label={t('settings.editor')} htmlFor="optEditor">
        <select
          id="optEditor"
          value={editor}
          title={custom ? editor : undefined}
          onChange={(e) => {
            // 고르기를 취소하면 값이 그대로라 선택도 원래대로 돌아온다.
            if (e.target.value === PICK) void pickEditor();
            else void saveSettings({ docs: { editor: e.target.value } });
          }}
        >
          <option value="vscode">{t('settings.editor_vscode')}</option>
          <option value="notepad">{t('settings.editor_notepad')}</option>
          {custom && (
            <option value={editor}>
              {editor.replace(/^.*[\\/]/, '').replace(/\.exe$/i, '')}
            </option>
          )}
          <option value={PICK}>{t('settings.editor_pick')}</option>
        </select>
      </Row>
      <p className="hint">{t('settings.editor_hint')}</p>
    </Section>
  );
};
