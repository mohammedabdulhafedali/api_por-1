import { useEffect, useState } from 'react';
import { AppLanguage } from '../../constants/uiBaseline';
import { GuideContent, GuideEditorState, GuideItem, guideEditorRequest } from '../../api/documentationGuideApi';
import { Button, TextInput } from '../ui';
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
    {notice && (
      <p role="status" className="card-subtitle" style={{ marginBottom: '12px', fontWeight: 600 }}>
        {notice}
      </p>
    )}
    {state && <fieldset disabled={busy} style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div className="button-row" style={{ gap: '10px', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary btn-sm" disabled={dirty || !state.hasDraft} onClick={() => void save('publish')}>
          {ar ? 'نشر المسودة' : 'Publish draft'}
        </button>
        <button type="button" className="btn btn-outline btn-sm" disabled={dirty || !state.canRollback} onClick={() => void save('rollback')}>
          {ar ? 'استعادة النسخة المنشورة السابقة' : 'Restore previous publication'}
        </button>
      </div>
      {(['steps', 'templates'] as const).map(group => {
        const items = state.content[group];
        const title = group === 'steps' ? (ar ? 'خطوات الدليل' : 'Guide steps') : (ar ? 'ملفات القوالب' : 'Template files');
        return <section className="surface-card panel" key={group} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ margin: 0 }}>{title}</h3>
          {items.map((item, i) => <details key={item.key} className="slot-stat-box" style={{ padding: '14px 16px' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: '0.96rem' }}>
              {i + 1}. {(ar ? item.titleAr : item.titleEn) || (ar ? 'عنصر جديد' : 'New item')}
            </summary>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px', marginTop: '14px' }}>
              {(['titleAr', 'titleEn'] as const).map((field, n) => (
                <label key={field} style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.88rem', fontWeight: 600 }}>
                  <span>{(ar ? ['العنوان بالعربية', 'العنوان بالإنجليزية'] : ['Arabic title', 'English title'])[n]}</span>
                  <TextInput
                    dir={field.endsWith('Ar') ? 'rtl' : 'ltr'}
                    value={item[field]}
                    maxLength={250}
                    style={{ width: '100%' }}
                    onChange={e => patch(group, item.key, { [field]: e.target.value })}
                  />
                </label>
              ))}
              {(['bodyAr', 'bodyEn'] as const).map((field, n) => (
                <label key={field} style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.88rem', fontWeight: 600 }}>
                  <span>{(ar ? ['الشرح بالعربية', 'الشرح بالإنجليزية'] : ['Arabic description', 'English description'])[n]}</span>
                  <textarea
                    className="form-input"
                    rows={4}
                    dir={field.endsWith('Ar') ? 'rtl' : 'ltr'}
                    value={item[field]}
                    maxLength={12000}
                    style={{ width: '100%', minHeight: '96px', resize: 'vertical', lineHeight: 1.6 }}
                    onChange={e => patch(group, item.key, { [field]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginTop: '14px', paddingTop: '12px', borderTop: '1px solid rgba(148, 163, 184, 0.16)' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.9rem' }}>
                  <input type="checkbox" checked={item.visible} onChange={e => patch(group, item.key, { visible: e.target.checked })} />
                  <span>{ar ? 'ظاهر في الدليل' : 'Visible in guide'}</span>
                </label>
                {group === 'templates' && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem' }}>
                    <span>{ar ? 'رفع ملف Word أو استبداله:' : 'Upload or replace Word file:'}</span>
                    <input type="file" accept=".docx" onChange={e => void upload(item.key, e.target.files?.[0])} />
                  </label>
                )}
              </div>
              <div className="button-row" style={{ gap: '8px' }}>
                {[-1, 1].map(offset => (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    key={offset}
                    disabled={!items[i + offset]}
                    onClick={() => {
                      const reordered = items.slice();
                      reordered.splice(i + offset, 0, ...reordered.splice(i, 1));
                      change(group, reordered);
                    }}
                  >
                    {offset < 0 ? (ar ? '▲ لأعلى' : '▲ Move up') : (ar ? '▼ لأسفل' : '▼ Move down')}
                  </Button>
                ))}
              </div>
            </div>
          </details>)}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => change(group, [...items, { key: crypto.randomUUID(), titleAr: '', titleEn: '',
                bodyAr: '', bodyEn: '', visible: true, ...(group === 'steps' ? { templates: false } : { source: '' }) }])}
            >
              {group === 'steps' ? (ar ? '+ إضافة خطوة' : '+ Add step') : (ar ? '+ إضافة قالب' : '+ Add template')}
            </Button>
          </div>
        </section>;
      })}
    </fieldset>}
  </StandaloneFormPage>;
}
