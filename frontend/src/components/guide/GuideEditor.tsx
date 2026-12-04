import { useEffect, useState } from 'react';
import { AppLanguage } from '../../constants/uiBaseline';
import { GuideContent, GuideEditorState, GuideItem, guideEditorRequest } from '../../api/documentationGuideApi';
import { StandaloneFormPage } from '../ui/StandaloneFormPage';

type Group = keyof GuideContent;
export function GuideEditor({ lang, onClose }: { lang: AppLanguage; onClose: () => void }) {
  const ar = lang === 'ar';
  const [state, setState] = useState<GuideEditorState>();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    guideEditorRequest<GuideEditorState>(lang).then(value => { if (active) setState(value); })
      .catch((e: Error) => { if (active) setNotice(e.message); });
    return () => { active = false; };
  }, [lang]);
  function change(group: Group, items: GuideItem[]) {
    setState(s => s && ({ ...s, content: { ...s.content, [group]: items } }));
    setDirty(true);
    setNotice('');
  }
  function patch(group: Group, key: string, fields: Partial<GuideItem>) {
    if (state) change(group, state.content[group].map(item => item.key === key ? { ...item, ...fields } : item));
  }
  async function save(action: string) {
    if (!state || busy) return;
    setBusy(true);
    try {
      setState(await guideEditorRequest<GuideEditorState>(lang, action, {
        revision: state.revision, content: action === 'draft' ? state.content : undefined,
      }));
      setDirty(false);
      setNotice(action === 'draft' ? (ar ? 'تم حفظ المسودة.' : 'Draft saved.') :
        (ar ? 'تم تحديث الدليل المنشور.' : 'Published guide updated.'));
    } catch (e) { setNotice((e as Error).message); }
    finally { setBusy(false); }
  }
  async function upload(key: string, file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const data = new FormData();
      data.append('file', file);
      const result = await guideEditorRequest<{ source: string; status: string }>(lang, 'assets/upload', data);
      patch('templates', key, { source: result.source });
      setNotice(result.status === 'CLEAN' ? file.name : (ar ? 'الملف معلّق بانتظار الفحص.' : 'File pending security scan.'));
    } catch (e) { setNotice((e as Error).message); }
    finally { setBusy(false); }
  }
  return <StandaloneFormPage formTitle={ar ? 'إدارة دليل التوثيق' : 'Manage documentation guide'}
    backButtonLabel={ar ? 'رجوع' : 'Back'} cancelButtonLabel={ar ? 'إغلاق' : 'Close'}
    submitButtonLabel={ar ? 'حفظ المسودة' : 'Save draft'} submitDisabled={!dirty || busy}
    onBack={onClose} onCancel={onClose} onSubmit={() => void save('draft')}>
    <p role="status">{notice}</p>
    {state && <fieldset disabled={busy}>
      <div className="button-row">
        <button type="button" disabled={dirty || !state.hasDraft} onClick={() => void save('publish')}>{ar ? 'نشر المسودة' : 'Publish draft'}</button>
        <button type="button" disabled={dirty || !state.canRollback} onClick={() => void save('rollback')}>{ar ? 'استعادة النسخة المنشورة السابقة' : 'Restore previous publication'}</button>
      </div>
      {(['steps', 'templates'] as const).map(group => {
        const items = state.content[group];
        const title = group === 'steps' ? (ar ? 'خطوات الدليل' : 'Guide steps') : (ar ? 'ملفات القوالب' : 'Template files');
        return <section className="surface-card panel" key={group}><h3>{title}</h3>
          {items.map((item, i) => <details key={item.key} className="slot-stat-box">
            <summary>{i + 1}. {(ar ? item.titleAr : item.titleEn) || (ar ? 'عنصر جديد' : 'New item')}</summary>
            <div className="grid-2">{(['titleAr', 'titleEn', 'bodyAr', 'bodyEn'] as const).map((field, n) =>
              <label key={field}>{(ar ? ['العنوان بالعربية','العنوان بالإنجليزية','الشرح بالعربية','الشرح بالإنجليزية'] :
                ['Arabic title','English title','Arabic description','English description'])[n]}
                <textarea dir={field.endsWith('Ar') ? 'rtl' : 'ltr'} value={item[field]} maxLength={n < 2 ? 250 : 12000}
                  onChange={e => patch(group, item.key, { [field]: e.target.value })} /></label>)}</div>
            <label><input type="checkbox" checked={item.visible} onChange={e => patch(group, item.key, { visible: e.target.checked })} />
              {ar ? 'ظاهر في الدليل' : 'Visible in guide'}</label>
            {group === 'templates' && <label>{ar ? 'رفع ملف Word أو استبداله' : 'Upload or replace Word file'}
              <input type="file" accept=".docx" onChange={e => void upload(item.key, e.target.files?.[0])} /></label>}
            <div className="button-row">{[-1, 1].map(offset => <button type="button" key={offset}
              disabled={!items[i + offset]} onClick={() => {
                const reordered = items.slice();
                reordered.splice(i + offset, 0, ...reordered.splice(i, 1));
                change(group, reordered);
              }}>{offset < 0 ? (ar ? 'لأعلى' : 'Move up') : (ar ? 'لأسفل' : 'Move down')}</button>)}</div>
          </details>)}
          <button type="button" onClick={() => change(group, [...items, { key: crypto.randomUUID(), titleAr: '', titleEn: '',
            bodyAr: '', bodyEn: '', visible: true, ...(group === 'steps' ? { templates: false } : { source: '' }) }])}>
            {group === 'steps' ? (ar ? 'إضافة خطوة' : 'Add step') : (ar ? 'إضافة قالب' : 'Add template')}</button>
        </section>;
      })}
    </fieldset>}
  </StandaloneFormPage>;
}
