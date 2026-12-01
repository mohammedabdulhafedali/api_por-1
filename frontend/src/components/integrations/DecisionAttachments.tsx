import { useEffect, useState } from 'react';
import { AppLanguage } from '../../constants/uiBaseline';
import { DecisionAttachmentItem, DecisionAttachmentType, DecisionUpload, WorkflowDecisionHistoryEntry, decisionAttachmentDownloadUrl,
  getDecisionAttachmentTypes, getWorkflowHistory, rescanDecisionAttachment } from '../../api/workflowsApi';
import { downloadBinaryFileVerified } from '../../api/versionsFilesApi';
import { Button } from '../ui';

export function DecisionAttachmentPicker({ runId, lang, value, onChange, disabled, onError }: {
  runId: string; lang: AppLanguage; value: DecisionUpload[]; onChange: (files: DecisionUpload[]) => void;
  disabled: boolean; onError: (message: string) => void;
}) {
  const ar = lang === 'ar';
  const [expanded, setExpanded] = useState(false);
  const [types, setTypes] = useState<DecisionAttachmentType[]>([]);
  const [typeId, setTypeId] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!expanded) return;
    let active = true;
    setLoading(true); setLoadError(false);
    void getDecisionAttachmentTypes(runId, lang).then(result => {
      if (active) { setTypes(result); setTypeId(result[0]?.id ?? ''); }
    }).catch(() => { if (active) setLoadError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [runId, lang, expanded, retry]);
  const selected = types.find(t => t.id === typeId);
  return <section className="decision-attachments" aria-label={ar ? 'مرفقات القرار' : 'Decision attachments'}>
    <Button type="button" variant="outline" disabled={disabled} onClick={() => setExpanded(v => !v)}>
      {ar ? 'إرفاق ملفات — اختياري' : 'Attach files — optional'}{value.length ? ` (${value.length})` : ''}
    </Button>
    {expanded && <div className="decision-attachments-editor">
      <p className="card-subtitle">{ar ? 'تُحفظ المرفقات مع القرار. الملفات المعلقة بالفحص لا تتاح للتنزيل.' : 'Attachments are saved with the decision. Files awaiting security scanning cannot be downloaded.'}</p>
      {loading ? <p role="status">{ar ? 'جارٍ تحميل أنواع الملفات…' : 'Loading file types…'}</p>
        : loadError ? <div><p>{ar ? 'تعذر تحميل أنواع الملفات. يمكنك تسجيل القرار بدون مرفقات أو إعادة المحاولة.' : 'Unable to load file types. You can submit without attachments or retry.'}</p>
          <Button type="button" variant="outline" disabled={disabled} onClick={() => setRetry(v => v + 1)}>{ar ? 'إعادة المحاولة' : 'Retry'}</Button></div>
        : !types.length ? <p>{ar ? 'لا توجد أنواع ملفات متاحة لهذه الوثيقة.' : 'No file types are available for this document.'}</p>
        : <div className="decision-attachment-fields">
          <label>{ar ? 'نوع الملف' : 'File type'}<select className="form-control" value={typeId} disabled={disabled} onChange={e => setTypeId(e.target.value)}>
            {types.map(type => <option key={type.id} value={type.id}>{type.name}</option>)}
          </select></label>
          <label>{ar ? 'اختر ملفات' : 'Choose files'}<input type="file" multiple disabled={disabled || !selected}
            accept={selected?.extensions.map(e => e.startsWith('.') ? e : `.${e}`).join(',')}
            onChange={e => {
              const files = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = '';
              if (!selected) return;
              if (value.length + files.length > 10 || [...value.map(v => v.file), ...files].reduce((n, f) => n + f.size, 0) > 100 * 1024 * 1024) {
                onError(ar ? 'أقصى عدد للمرفقات 10 وبإجمالي 100 ميجابايت.' : 'Up to 10 attachments and 100 MB in total.'); return;
              }
              if (files.some(f => f.size <= 0 || f.size > selected.maxSizeBytes)) {
                onError(ar ? 'يوجد ملف فارغ أو يتجاوز الحجم المسموح لنوعه.' : 'A file is empty or exceeds the size limit.'); return;
              }
              onChange([...value, ...files.map(file => ({ fileTypeId: selected.id, file }))]);
            }} /></label>
        </div>}
    </div>}
    {value.length > 0 && <ul className="decision-attachment-list">{value.map((item, index) => <li key={`${index}-${item.file.name}`}>
      <span>{item.file.name} <small>({types.find(t => t.id === item.fileTypeId)?.name ?? ''} · {Math.ceil(item.file.size / 1024)} KB)</small></span>
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onChange(value.filter((_, i) => i !== index))}
        aria-label={`${ar ? 'إزالة المرفق' : 'Remove attachment'}: ${item.file.name}`}>{ar ? 'إزالة' : 'Remove'}</Button>
    </li>)}</ul>}
  </section>;
}

export function DecisionAttachmentList({ runId, decisionId, attachments, lang, onError, onRescanned }: {
  runId: string; decisionId: string; attachments?: DecisionAttachmentItem[]; lang: AppLanguage;
  onError: (error: unknown) => void; onRescanned: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const ar = lang === 'ar';
  if (!attachments?.length) return null;
  const status = (value: string) => value === 'CLEAN' ? (ar ? 'سليم' : 'Clean') : value === 'PENDING_SCAN'
    ? (ar ? 'بانتظار الفحص الأمني' : 'Awaiting security scan') : (ar ? 'محظور أمنيًا' : 'Security blocked');
  return <ul className="decision-attachment-list" aria-label={ar ? 'مرفقات القرار' : 'Decision attachments'}>
    {attachments.map(file => <li key={file.id}><span>{file.originalName}<small>{file.fileTypeName} · {status(file.scanStatus)}</small></span>
      <span className="button-row">
        {file.canDownload && <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={async () => {
          setBusy(file.id); try { await downloadBinaryFileVerified(decisionAttachmentDownloadUrl(runId, decisionId, file.id), file.originalName, lang); }
          catch (error) { onError(error); } finally { setBusy(null); }
        }}>{ar ? 'تنزيل' : 'Download'}</Button>}
        {file.canRescan && <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={async () => {
          setBusy(file.id); try { await rescanDecisionAttachment(runId, decisionId, file.id, lang); onRescanned(); }
          catch (error) { onError(error); } finally { setBusy(null); }
        }}>{ar ? 'إعادة الفحص' : 'Rescan'}</Button>}
      </span></li>)}
  </ul>;
}

export function DecisionAttachmentHistory({ runId, lang, onError }: {
  runId: string; lang: AppLanguage; onError: (error: unknown) => void;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [entries, setEntries] = useState<WorkflowDecisionHistoryEntry[]>([]);
  const [failed, setFailed] = useState<'forbidden' | 'error' | null>(null);
  const [reload, setReload] = useState(0);
  const ar = lang === 'ar';
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true); setFailed(null);
    void getWorkflowHistory(runId, lang).then(history => {
      if (active) setEntries(history.entries.filter(e => e.decision.attachments?.length));
    }).catch((err: unknown) => {
      if (active) {
        const status = (err as { status?: number })?.status;
        setFailed(status === 403 ? 'forbidden' : 'error');
      }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [runId, lang, open, reload]);
  return <details className="revision-disclosure" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{ar ? 'مرفقات قرارات المراجعة' : 'Review decision attachments'}</summary>
    {open && (loading ? <p role="status">{ar ? 'جارٍ التحميل…' : 'Loading…'}</p>
      : failed === 'forbidden' ? <p className="card-subtitle">{ar ? 'ليس لديك صلاحية عرض مرفقات قرارات المراجعة.' : 'You do not have permission to view review decision attachments.'}</p>
      : failed ? <Button type="button" variant="outline" onClick={() => setReload(v => v + 1)}>{ar ? 'تعذر التحميل — إعادة المحاولة' : 'Unable to load — retry'}</Button>
      : entries.length ? entries.map(entry => <section key={entry.decision.id}>
        <strong>{entry.stageNameSnapshot} · {entry.decision.actorUserName}</strong>
        <DecisionAttachmentList runId={entry.runId} decisionId={entry.decision.id} attachments={entry.decision.attachments} lang={lang}
          onError={onError} onRescanned={() => setReload(v => v + 1)} />
      </section>) : <p>{ar ? 'لا توجد مرفقات مسجلة مع القرارات.' : 'No attachments have been recorded with decisions.'}</p>)}
  </details>;
}
