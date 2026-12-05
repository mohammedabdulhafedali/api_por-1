import { useCallback, useEffect, useRef, useState } from 'react';
import { GuideEditor } from './GuideEditor';
import { renderAsync } from 'docx-preview';
import { AppLanguage } from '../../constants/uiBaseline';
import {
  DocumentationGuideResponse,
  DocumentationGuideTemplate,
  fetchDocumentationGuideTemplateBuffer,
  getDocumentationGuide,
  getDocumentationGuideTemplateDownloadUrl,
} from '../../api/documentationGuideApi';
import { downloadBinaryFileVerified } from '../../api/versionsFilesApi';
import { Button, ErrorState, LoadingState, SelectInput, StatusBadge } from '../ui';

function formatSize(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentationGuidePage({ lang, canManage = false }: { lang: AppLanguage; canManage?: boolean }) {
  const [editing, setEditing] = useState(false);
  const ar = lang === 'ar';
  const [data, setData] = useState<DocumentationGuideResponse | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<DocumentationGuideTemplate | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const docxContainerRef = useRef<HTMLDivElement | null>(null);
  const guideRequestRef = useRef(0);
  const previewRequestRef = useRef(0);

  const loadGuide = useCallback(
    async (docId?: string) => {
      const requestId = ++guideRequestRef.current;
      setLoading(true);
      setError(null);
      try {
        const res = await getDocumentationGuide(docId, lang);
        if (requestId !== guideRequestRef.current) return;
        setData(res);
        setSelectedDocId(res.selectedDocumentId ?? '');
      } catch (err) {
        if (requestId !== guideRequestRef.current) return;
        setError(err instanceof Error ? err.message : ar ? 'تعذر تحميل دليل التوثيق.' : 'Failed to load documentation guide.');
      } finally {
        if (requestId === guideRequestRef.current) setLoading(false);
      }
    },
    [lang, ar]
  );

  useEffect(() => {
    void loadGuide();
  }, [loadGuide]);

  const handleDocumentChange = (newDocId: string) => {
    setSelectedDocId(newDocId);
    void loadGuide(newDocId);
  };

  const handlePreviewTemplate = async (tpl: DocumentationGuideTemplate) => {
    const requestId = ++previewRequestRef.current;
    setPreviewTemplate(tpl);
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const buffer = await fetchDocumentationGuideTemplateBuffer(tpl.key, lang);
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (requestId !== previewRequestRef.current) return;
      const container = docxContainerRef.current;
      if (container) {
        container.innerHTML = '';
        await renderAsync(buffer, container, undefined, {
          inWrapper: true, ignoreWidth: false, ignoreHeight: false, breakPages: true,
        });
      }
    } catch (err) {
      if (requestId === previewRequestRef.current) {
        setPreviewError(err instanceof Error ? err.message : ar ? 'تعذر معاينة القالب.' : 'Failed to preview template.');
      }
    } finally {
      if (requestId === previewRequestRef.current) setPreviewLoading(false);
    }
  };

  const handleDownloadTemplate = async (tpl: DocumentationGuideTemplate) => {
    try {
      await downloadBinaryFileVerified(
        getDocumentationGuideTemplateDownloadUrl(tpl.key),
        tpl.fileName,
        lang
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : ar ? 'تعذر تنزيل القالب.' : 'Failed to download template.');
    }
  };

  if (editing && canManage) return <GuideEditor lang={lang} onClose={() => { setEditing(false); void loadGuide(selectedDocId); }} />;

  if (loading && !data) {
    return <LoadingState title={ar ? 'جارٍ تحميل دليل التوثيق…' : 'Loading documentation guide…'} />;
  }

  if (error && !data) {
    return (
      <ErrorState
        title={ar ? 'تعذر تحميل دليل التوثيق' : 'Unable to load documentation guide'}
        message={error}
        retryLabel={ar ? 'إعادة المحاولة' : 'Retry'}
        onRetry={() => void loadGuide(selectedDocId || undefined)}
      />
    );
  }

  const ctx = data?.documentContext ?? null;
  const docs = data?.authorizedDocuments ?? [];

  return (
    <div className="stack" style={{ gap: 18 }}>
      {error && data && <ErrorState title={ar ? 'تعذر إتمام العملية' : 'Unable to complete action'} message={error} retryLabel={ar ? 'إعادة المحاولة' : 'Retry'} onRetry={() => void loadGuide(selectedDocId || undefined)} />}
      {/* Header & Authorized Document Selector */}
      <section className="surface-card panel">
        <div className="row between wrap" style={{ gap: 16, alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 320px' }}>
            <h2 className="card-title heading-font" style={{ marginBottom: 6 }}>
              {ar ? 'دليل التوثيق للمطورين' : 'Developer Documentation Guide'}
            </h2>
            <p className="card-subtitle" style={{ margin: 0 }}>
              {ar
                ? 'مرجع ديناميكي يعرض متطلبات الملفات ومسار الاعتماد وسياسات التغيير الخاصة بالوثائق المتاحة لك، مع القوالب الرسمية المعتمدة.'
                : 'Dynamic authoring guide reflecting live file requirements, approval routes, and change policies for your authorized documents.'}
            </p>
          </div>

          <div className="row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
            {docs.length > 0 && (
              <div style={{ minWidth: 260, flex: '0 1 340px' }}>
                <label
                  htmlFor="doc-guide-select"
                  style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 6 }}
                >
                  {ar ? 'الوثيقة المختارة' : 'Selected API Document'}
                </label>
                <SelectInput
                  id="doc-guide-select"
                  value={selectedDocId}
                  disabled={loading}
                  onChange={(e) => handleDocumentChange(e.target.value)}
                  options={docs.map((d) => ({
                    value: d.id,
                    label: ar ? `${d.derivedTitle} (${d.apiGroupName})` : `${d.derivedTitleEn} (${d.apiGroupNameEn})`,
                  }))}
                />
              </div>
            )}
            {canManage && (
              <Button variant="primary" size="sm" onClick={() => setEditing(true)}>
                {ar ? 'إدارة الدليل' : 'Manage guide'}
              </Button>
            )}
          </div>
        </div>

        {docs.length === 0 && (
          <div className="slot-stat-box" style={{ marginTop: 14 }}>
            {ar
              ? 'لا توجد وثائق API متاحة ضمن صلاحياتك حالياً لعرض إعداداتها الخاصة، يمكنك استخدام القوالب الرسمية أدناه.'
              : 'No API documents are currently visible within your permissions; you can still download the official templates below.'}
          </div>
        )}
      </section>

      {data?.steps?.map((step, index) => (
        <section className="surface-card panel" key={step.key}>
          <h3 className="card-title heading-font">{index + 1}. {ar ? step.titleAr : step.titleEn}</h3>
          <p style={{ whiteSpace: 'pre-line' }}>{ar ? step.bodyAr : step.bodyEn}</p>
          {step.templates && (
        <div className="grid-2" style={{ gap: 12 }}>
          {data?.templates.map((tpl) => (
            <div key={tpl.key} className="slot-stat-box">
              <div className="row between wrap" style={{ gap: 8, alignItems: 'flex-start' }}>
                <div style={{ flex: '1 1 200px' }}>
                  <strong>{ar ? tpl.titleAr : tpl.titleEn}</strong>
                  <div className="muted-cell-text" style={{ marginTop: 4 }}>
                    {ar ? tpl.descriptionAr : tpl.descriptionEn}
                  </div>
                  <div className="muted-cell-text" style={{ marginTop: 4 }}>
                    <code className="ltr-code">{`${tpl.fileName} (${formatSize(tpl.sizeBytes)})`}</code>
                  </div>
                </div>
                <div className="button-row">
                  <Button variant="secondary" size="sm" onClick={() => void handlePreviewTemplate(tpl)}>
                    {ar ? 'معاينة' : 'Preview'}
                  </Button>
                  <Button variant="primary" size="sm" onClick={() => void handleDownloadTemplate(tpl)}>
                    {ar ? 'تنزيل' : 'Download'}
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
          )}
        </section>
      ))}
      {/* Dynamic Document Context (What to upload, Approval Route, Change Policy) */}
      {ctx && (
        <>
          {/* 1. What to Upload (File Requirement Template) */}
          <section className="surface-card panel">
            <div className="row between wrap" style={{ marginBottom: 12, gap: 8 }}>
              <h3 className="card-title heading-font" style={{ margin: 0 }}>
                {ar ? 'الملفات المطلوبة' : 'Required files'}
              </h3>
              <StatusBadge variant="info">
                {ar ? `القالب: ${ctx.requirementTemplateName}` : `Template: ${ctx.requirementTemplateNameEn}`}
              </StatusBadge>
            </div>
            {ctx.fileRules.length === 0 && <p className="card-subtitle">{ar ? 'لا توجد متطلبات ملفات مهيأة.' : 'No file requirements are configured.'}</p>}
            <div className="table-scroll-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{ar ? 'نوع الملف' : 'File Type'}</th>
                    <th>{ar ? 'الإلزام' : 'Requirement'}</th>
                    <th>{ar ? 'العدد' : 'Count'}</th>
                    <th>{ar ? 'الامتدادات المسموحة' : 'Allowed Extensions'}</th>
                    <th>{ar ? 'الحد الأقصى للحجم' : 'Max Size'}</th>
                  </tr>
                </thead>
                <tbody>
                  {ctx.fileRules.map((r) => (
                    <tr key={r.fileTypeId}>
                      <td>
                        <strong>{ar ? r.displayName : r.displayNameEn}</strong>
                      </td>
                      <td>
                        <StatusBadge
                          variant={
                            r.requirementMode === 'REQUIRED'
                              ? 'info'
                              : r.requirementMode === 'OPTIONAL'
                                ? 'neutral'
                                : 'warning'
                          }
                        >
                          {r.requirementMode === 'REQUIRED'
                            ? ar ? 'إلزامي' : 'Required'
                            : r.requirementMode === 'OPTIONAL'
                              ? ar ? 'اختياري' : 'Optional'
                              : ar ? 'مشروط' : 'Conditional'}
                        </StatusBadge>
                      </td>
                      <td>
                        <code className="ltr-code">{`${r.minCount}–${r.maxCount}`}</code>
                      </td>
                      <td>
                        <code className="ltr-code">{r.extensions.join(', ')}</code>
                      </td>
                      <td>
                        <code className="ltr-code">{formatSize(r.maxSizeBytes)}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 2. Approval Route & Change Policy */}
          <div className="grid-2" style={{ gap: 18 }}>
            <section className="surface-card panel" style={{ marginBottom: 0 }}>
              <div className="row between wrap" style={{ marginBottom: 12, gap: 8 }}>
                <h3 className="card-title heading-font" style={{ margin: 0 }}>
                  {ar ? 'مسار الاعتماد' : 'Approval route'}
                </h3>
                <StatusBadge variant="info">
                  {ar ? ctx.approvalRouteName : ctx.approvalRouteNameEn}
                </StatusBadge>
              </div>
              {ctx.approvalStages.length === 0 && <p className="card-subtitle">{ar ? 'لا توجد مراحل اعتماد مهيأة.' : 'No approval stages are configured.'}</p>}
              <div className="stack" style={{ gap: 8 }}>
                {ctx.approvalStages.map((st) => (
                  <div key={st.position} className="slot-stat-box">
                    <div className="row between wrap" style={{ gap: 8, alignItems: 'center' }}>
                      <div>
                        <strong>{`#${st.position} · ${ar ? st.stageName : st.stageNameEn}`}</strong>
                        <div className="muted-cell-text">
                          {ar ? `الدور المسؤول: ${st.roleName}` : `Role: ${st.roleNameEn}`}
                        </div>
                      </div>
                      <StatusBadge variant={st.isFinalStage ? 'success' : 'info'}>
                        {st.isFinalStage
                          ? ar ? 'الاعتماد النهائي' : 'Final Approval'
                          : ar ? 'مراجعة' : 'Review'}
                      </StatusBadge>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="surface-card panel" style={{ marginBottom: 0 }}>
              <div className="row between wrap" style={{ marginBottom: 12, gap: 8 }}>
                <h3 className="card-title heading-font" style={{ margin: 0 }}>
                  {ar ? 'سياسة وأنواع التغيير' : 'Change policy and types'}
                </h3>
                <StatusBadge variant="info">
                  {ar ? ctx.changePolicyName : ctx.changePolicyNameEn}
                </StatusBadge>
              </div>
              {ctx.changeTypes.length === 0 ? (
                <p className="card-subtitle">{ar ? 'لا توجد أنواع تغيير مفعّلة.' : 'No active change types.'}</p>
              ) : (
                <div className="stack" style={{ gap: 8 }}>
                  {ctx.changeTypes.map((ct) => (
                    <div key={ct.id} className="slot-stat-box">
                      <strong>{ar ? ct.name : ct.nameEn}</strong>
                      <div className="muted-cell-text">
                        {ar ? `المسار: ${ct.routeName}` : `Route: ${ct.routeNameEn}`}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* Template Preview Modal */}
      {previewTemplate && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1200,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.25rem',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              previewRequestRef.current++;
              setPreviewTemplate(null);
            }
          }}
        >
          <div
            style={{
              backgroundColor: '#FFFFFF',
              color: '#0F172A',
              borderRadius: 10,
              width: '100%',
              maxWidth: 960,
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.85rem 1.25rem',
                borderBottom: '1px solid #CBD5E1',
                backgroundColor: '#F8FAFC',
              }}
            >
              <strong>{ar ? previewTemplate.titleAr : previewTemplate.titleEn}</strong>
              <div className="button-row">
                <Button variant="primary" size="sm" onClick={() => void handleDownloadTemplate(previewTemplate)}>
                  {ar ? 'تنزيل' : 'Download'}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => { previewRequestRef.current++; setPreviewTemplate(null); }}>
                  {ar ? 'إغلاق' : 'Close'}
                </Button>
              </div>
            </div>
            <div style={{ padding: '1rem', overflowY: 'auto', flex: 1, backgroundColor: '#E2E8F0' }}>
              {previewLoading && <LoadingState title={ar ? 'جارٍ تحميل المعاينة…' : 'Loading preview…'} />}
              {previewError && (
                <ErrorState title={ar ? 'تعذر المعاينة' : 'Preview failed'} message={previewError} />
              )}
              <div ref={docxContainerRef} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
