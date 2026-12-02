import React, { useEffect, useState } from 'react';
import { AppLanguage } from '../../constants/uiBaseline';
import {
  downloadBinaryFileVerified,
  getRevisionGovernanceCertificate,
  getRevisionGovernanceCertificateDocxUrl,
  GovernanceCertificateDto,
} from '../../api/versionsFilesApi';

interface GovernanceCertificateModalProps {
  open: boolean;
  revisionId: string | null;
  lang: AppLanguage;
  onClose: () => void;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function localizeStatus(status: string, isAr: boolean): string {
  const key = (status || '').trim().toUpperCase();
  if (!isAr) {
    switch (key) {
      case 'DRAFT': return 'Draft';
      case 'SUBMITTED':
      case 'IN_REVIEW':
      case 'IN_PROGRESS': return 'In Review';
      case 'PENDING': return 'Pending';
      case 'APPROVED':
      case 'APPROVE': return 'Approved';
      case 'REJECTED':
      case 'REJECT': return 'Rejected';
      case 'RETURNED':
      case 'RETURN': return 'Returned';
      case 'PUBLISHED': return 'Published';
      case 'WITHDRAWN': return 'Withdrawn';
      case 'NOT_PUBLISHED': return 'Not Published';
      case 'CANCELLED': return 'Cancelled';
      default: return status || '—';
    }
  }
  switch (key) {
    case 'DRAFT': return 'مسودة';
    case 'SUBMITTED':
    case 'IN_REVIEW':
    case 'IN_PROGRESS': return 'قيد المراجعة';
    case 'PENDING': return 'بانتظار القرار';
    case 'APPROVED':
    case 'APPROVE': return 'معتمد';
    case 'REJECTED':
    case 'REJECT': return 'مرفوض';
    case 'RETURNED':
    case 'RETURN': return 'مُعاد للتعديل';
    case 'PUBLISHED': return 'منشورة';
    case 'WITHDRAWN': return 'مسحوبة من النشر';
    case 'NOT_PUBLISHED': return 'غير منشورة';
    case 'CANCELLED': return 'ملغاة';
    default: return status || '—';
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function pickCertText(isAr: boolean, ar?: string | null, en?: string | null): string {
  if (!isAr) {
    return (en && en.trim()) || (ar && ar.trim()) || '—';
  }
  return (ar && ar.trim()) || (en && en.trim()) || '—';
}

function buildPrintableHtml(cert: GovernanceCertificateDto, certLang: AppLanguage): string {
  const isAr = certLang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const align = isAr ? 'right' : 'left';
  const dc = cert.documentControl;
  const pub = cert.publicationDetails;
  const titleText = pickCertText(isAr, cert.apiName, cert.apiNameEn);
  const ownerName = pickCertText(isAr, dc.ownerName, dc.ownerNameEn);
  const ownerDisplay = dc.ownerEmail ? `${ownerName} (${dc.ownerEmail})` : ownerName;
  const revDisplay = isAr ? `المراجعة #${dc.revisionNumber}` : `Revision #${dc.revisionNumber}`;

  const docControlRows = [
    [isAr ? 'مزوّد الواجهة' : 'API Provider', pickCertText(isAr, dc.providerName, dc.providerNameEn)],
    [isAr ? 'اسم الواجهة' : 'API Name(s)', pickCertText(isAr, dc.apiName, dc.apiNameEn)],
    [isAr ? 'الجهة المستهلكة' : 'API Consumer(s)', pickCertText(isAr, dc.consumerName, dc.consumerNameEn)],
    [isAr ? 'مجموعة الواجهات' : 'API Group', pickCertText(isAr, dc.apiGroupName, dc.apiGroupNameEn)],
    [isAr ? 'إصدار الواجهة' : 'API Version', dc.apiVersionLabel],
    [isAr ? 'إصدار الوثيقة (المراجعة)' : 'Document Version (Revision)', revDisplay],
    [isAr ? 'حالة الوثيقة' : 'Document Status', localizeStatus(dc.documentStatus, isAr)],
    [isAr ? 'تاريخ الحالة' : 'Status Date', formatDate(dc.statusDate)],
    [isAr ? 'مالك / مُعدّ الوثيقة' : 'Document Owner', ownerDisplay],
    [isAr ? 'آخر مراجعة' : 'Last Reviewed', formatDate(dc.lastReviewedAt)],
  ];

  const pubRows = [
    [isAr ? 'حالة النشر' : 'Publication Status', localizeStatus(pub.publicationState, isAr)],
    [isAr ? 'مسؤول النشر' : 'Publication Owner', pickCertText(isAr, pub.publisherName, pub.publisherNameEn)],
    [isAr ? 'بيانات التواصل' : 'Contact Information', pub.publisherEmail || '—'],
    [isAr ? 'تاريخ النشر' : 'Publication Date', formatDate(pub.publishedAt)],
    [isAr ? 'الإصدار النشط للمستهلك' : 'Active Consumer Version', pub.isActiveConsumerVersion ? (isAr ? 'نعم' : 'Yes') : (isAr ? 'لا' : 'No')],
  ];

  const reqPkg = cert.requiredDeliveryPackage ?? [];
  const delivSectionHtml = reqPkg.length > 0
    ? `<table>
        <thead>
          <tr>
            <th>${escapeHtml(isAr ? 'المخرج' : 'Deliverable')}</th>
            <th>${escapeHtml(isAr ? 'المحتوى المطلوب / الانطباق' : 'Required content / applicability')}</th>
            <th>${escapeHtml(isAr ? 'مرجع الملف أو القسم' : 'File or section reference')}</th>
          </tr>
        </thead>
        <tbody>
          ${reqPkg.map((p) => `
            <tr>
              <td><strong>${escapeHtml(pickCertText(isAr, p.deliverableAr, p.deliverableEn))}</strong></td>
              <td>${escapeHtml(pickCertText(isAr, p.applicabilityAr, p.applicabilityEn))}</td>
              <td>${escapeHtml(pickCertText(isAr, p.fileReferenceAr, p.fileReferenceEn))}</td>
            </tr>`).join('')}
        </tbody>
      </table>`
    : `<table>
        <thead>
          <tr>
            <th>${escapeHtml(isAr ? 'المخرج / النوع' : 'Deliverable')}</th>
            <th>${escapeHtml(isAr ? 'اسم الملف' : 'File Name')}</th>
            <th>${escapeHtml(isAr ? 'الحجم' : 'Size')}</th>
            <th>${escapeHtml(isAr ? 'رُفع بواسطة' : 'Uploaded By')}</th>
            <th>${escapeHtml(isAr ? 'تاريخ الرفع' : 'Upload Date')}</th>
          </tr>
        </thead>
        <tbody>
          ${cert.deliverables.length === 0
            ? `<tr><td colspan="5">${escapeHtml(isAr ? 'لا توجد ملفات مرفوعة' : 'No uploaded files')}</td></tr>`
            : cert.deliverables.map((d) => `
                <tr>
                  <td>${escapeHtml(pickCertText(isAr, d.deliverableType, d.deliverableTypeEn))}</td>
                  <td>${escapeHtml(d.fileName)}</td>
                  <td>${escapeHtml(formatSize(d.sizeBytes))}</td>
                  <td>${escapeHtml(pickCertText(isAr, d.uploadedByName, d.uploadedByNameEn))}</td>
                  <td>${escapeHtml(formatDate(d.uploadedAt))}</td>
                </tr>`).join('')}
        </tbody>
      </table>`;

  const appRowsHtml = cert.approvalMatrix.length === 0
    ? `<tr><td colspan="7">${escapeHtml(isAr ? 'لا توجد مراحل اعتماد' : 'No approval stages')}</td></tr>`
    : cert.approvalMatrix.map((s) => `
        <tr>
          <td>${escapeHtml(pickCertText(isAr, s.stageName, s.stageNameEn))}</td>
          <td>${escapeHtml(pickCertText(isAr, s.roleName, s.roleNameEn))}</td>
          <td>${escapeHtml(pickCertText(isAr, s.approverName, s.approverNameEn))}</td>
          <td>${escapeHtml(s.approverEmail || '—')}</td>
          <td>${escapeHtml(localizeStatus(s.status, isAr))}</td>
          <td>${escapeHtml(formatDate(s.decidedAt))}</td>
          <td>${escapeHtml(s.notes || '—')}</td>
        </tr>`).join('');

  const clRowsHtml = cert.changeLog.length === 0
    ? `<tr><td colspan="7">${escapeHtml(isAr ? 'لا توجد طلبات تغيير مسجلة' : 'No recorded change requests')}</td></tr>`
    : cert.changeLog.map((c) => `
        <tr>
          <td>${escapeHtml(c.documentRevisionNumber != null ? (isAr ? `المراجعة #${c.documentRevisionNumber}` : `Rev #${c.documentRevisionNumber}`) : '—')}</td>
          <td>${escapeHtml(c.apiVersionLabel)}</td>
          <td>${escapeHtml(formatDate(c.date))}</td>
          <td>${escapeHtml(c.summary)}</td>
          <td>${escapeHtml(pickCertText(isAr, c.changeTypeName, c.changeTypeNameEn))}</td>
          <td>${escapeHtml(c.consumerImpact || '—')}</td>
          <td>${escapeHtml((isAr ? c.approvedByName : (c.approvedByNameEn || c.approvedByName)) || localizeStatus(c.status, isAr))}</td>
        </tr>`).join('');

  return `<!DOCTYPE html>
<html lang="${certLang}" dir="${dir}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(titleText)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
      color: #0F172A;
      background: #FFFFFF;
      margin: 0;
      padding: 0;
      direction: ${dir};
      font-size: 11px;
      line-height: 1.5;
    }
    .doc-header {
      border-bottom: 2px solid #1FA64D;
      padding-bottom: 10px;
      margin-bottom: 18px;
    }
    .doc-title {
      margin: 0 0 6px 0;
      font-size: 18px;
      font-weight: 700;
      color: #1FA64D;
    }
    .doc-meta {
      font-size: 11px;
      color: #475569;
    }
    .doc-meta strong {
      color: #0F172A;
    }
    h2 {
      font-size: 13px;
      font-weight: 700;
      color: #1FA64D;
      margin: 18px 0 8px 0;
      page-break-after: avoid;
      break-after: avoid;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      font-size: 10.5px;
    }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th {
      background-color: #1FA64D;
      color: #FFFFFF;
      font-weight: 600;
      text-align: ${align};
      padding: 7px 9px;
      border: 1px solid #1FA64D;
    }
    td {
      text-align: ${align};
      padding: 6px 9px;
      border: 1px solid #BDDCC7;
      vertical-align: middle;
      word-break: break-word;
    }
    tbody tr:nth-child(even) {
      background-color: #EFFAF2;
    }
    .kv-key {
      width: 30%;
      font-weight: 600;
      color: #1E293B;
    }
  </style>
</head>
<body>
  <div class="doc-header">
    <h1 class="doc-title">${escapeHtml(titleText)}</h1>
    <div class="doc-meta">
      <strong>${escapeHtml(isAr ? 'الحالة:' : 'Status:')}</strong> ${escapeHtml(localizeStatus(cert.effectiveStatus, isAr))}
      &nbsp;|&nbsp;
      <strong>${escapeHtml(isAr ? 'التاريخ:' : 'Date:')}</strong> ${escapeHtml(formatDate(cert.generatedAt))}
    </div>
  </div>

  <h2>${escapeHtml(isAr ? '1. ضبط الوثيقة' : '1. Document Control')}</h2>
  <table>
    <thead>
      <tr>
        <th class="kv-key">${escapeHtml(isAr ? 'الحقل' : 'Field')}</th>
        <th>${escapeHtml(isAr ? 'القيمة' : 'Value')}</th>
      </tr>
    </thead>
    <tbody>
      ${docControlRows.map(([k, v]) => `<tr><td class="kv-key">${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join('')}
    </tbody>
  </table>

  <h2>${escapeHtml(isAr ? '2. حزمة التسليم المطلوبة' : '2. Required Delivery Package')}</h2>
  ${delivSectionHtml}

  <h2>${escapeHtml(isAr ? '3. مصفوفة المراجعة والاعتماد' : '3. Review and Approval Matrix')}</h2>
  <table>
    <thead>
      <tr>
        <th>${escapeHtml(isAr ? 'المرحلة' : 'Stage')}</th>
        <th>${escapeHtml(isAr ? 'الدور' : 'Role')}</th>
        <th>${escapeHtml(isAr ? 'الاسم' : 'Name')}</th>
        <th>${escapeHtml(isAr ? 'بيانات التواصل' : 'Contact Information')}</th>
        <th>${escapeHtml(isAr ? 'الحالة' : 'Status')}</th>
        <th>${escapeHtml(isAr ? 'التاريخ' : 'Date')}</th>
        <th>${escapeHtml(isAr ? 'الملاحظات' : 'Notes')}</th>
      </tr>
    </thead>
    <tbody>${appRowsHtml}</tbody>
  </table>

  <h2>${escapeHtml(isAr ? '4. تفاصيل النشر' : '4. Publication Details')}</h2>
  <table>
    <thead>
      <tr>
        <th class="kv-key">${escapeHtml(isAr ? 'الحقل' : 'Field')}</th>
        <th>${escapeHtml(isAr ? 'القيمة' : 'Value')}</th>
      </tr>
    </thead>
    <tbody>
      ${pubRows.map(([k, v]) => `<tr><td class="kv-key">${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join('')}
    </tbody>
  </table>

  <h2>${escapeHtml(isAr ? '5. سجل التغييرات' : '5. Change Log')}</h2>
  <table>
    <thead>
      <tr>
        <th>${escapeHtml(isAr ? 'إصدار الوثيقة' : 'Doc. Ver.')}</th>
        <th>${escapeHtml(isAr ? 'إصدار الواجهة' : 'API Ver.')}</th>
        <th>${escapeHtml(isAr ? 'التاريخ' : 'Date')}</th>
        <th>${escapeHtml(isAr ? 'ملخص التغيير' : 'Change Summary')}</th>
        <th>${escapeHtml(isAr ? 'النوع' : 'Type')}</th>
        <th>${escapeHtml(isAr ? 'الأثر / الإجراء' : 'Partner Action / Impact')}</th>
        <th>${escapeHtml(isAr ? 'المعتمد' : 'Approved By')}</th>
      </tr>
    </thead>
    <tbody>${clRowsHtml}</tbody>
  </table>
</body>
</html>`;
}

export const GovernanceCertificateModal: React.FC<GovernanceCertificateModalProps> = ({
  open,
  revisionId,
  lang,
  onClose,
}) => {
  const [certLang, setCertLang] = useState<AppLanguage>(lang);
  const [data, setData] = useState<GovernanceCertificateDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [exportingWord, setExportingWord] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCertLang(lang);
  }, [lang, open]);

  useEffect(() => {
    if (!open || !revisionId) return;
    let active = true;
    setLoading(true);
    setError(null);
    getRevisionGovernanceCertificate(revisionId, lang)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err: unknown) => {
        if (active) {
          const msg = err instanceof Error ? err.message : (lang === 'ar' ? 'تعذر تحميل سجل الاعتماد.' : 'Failed to load governance record.');
          setError(msg);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, revisionId, lang]);

  if (!open) return null;

  const isAr = certLang === 'ar';
  const uiAr = lang === 'ar';

  const handleExportPdf = () => {
    if (!data) return;
    const html = buildPrintableHtml(data, certLang);
    const printWin = window.open('', '_blank', 'width=980,height=800');
    if (printWin) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      printWin.focus();
      setTimeout(() => {
        printWin.print();
      }, 250);
    } else {
      window.print();
    }
  };

  const handleExportWord = async () => {
    if (!revisionId || !data) return;
    setExportingWord(true);
    try {
      const safeVer = data.documentControl.apiVersionLabel.replace(/[^A-Za-z0-9._-]+/g, '_');
      const fallbackName = `Governance_Record_${safeVer}_Rev${data.documentControl.revisionNumber}_${certLang.toUpperCase()}.docx`;
      await downloadBinaryFileVerified(
        getRevisionGovernanceCertificateDocxUrl(revisionId, certLang),
        fallbackName,
        lang
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (uiAr ? 'تعذر تصدير ملف Word.' : 'Failed to export Word file.');
      setError(msg);
    } finally {
      setExportingWord(false);
    }
  };

  const thStyle: React.CSSProperties = {
    backgroundColor: '#1FA64D',
    color: '#FFFFFF',
    fontWeight: 600,
    textAlign: isAr ? 'right' : 'left',
    padding: '8px 10px',
    border: '1px solid #1FA64D',
    fontSize: '0.82rem',
  };

  const tdStyle: React.CSSProperties = {
    textAlign: isAr ? 'right' : 'left',
    padding: '7px 10px',
    border: '1px solid #BDDCC7',
    color: '#0F172A',
    fontSize: '0.82rem',
    verticalAlign: 'middle',
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.25rem',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '10px',
          width: '100%',
          maxWidth: '960px',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.25)',
          overflow: 'hidden',
        }}
      >
        {/* Top Action Toolbar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            padding: '0.85rem 1.25rem',
            backgroundColor: '#EFFAF2',
            borderBottom: '1px solid #BDDCC7',
          }}
          dir={uiAr ? 'rtl' : 'ltr'}
        >
          <div style={{ display: 'inline-flex', border: '1px solid #BDDCC7', borderRadius: '6px', overflow: 'hidden' }}>
            <button
              type="button"
              onClick={() => setCertLang('ar')}
              style={{
                padding: '0.35rem 0.75rem',
                fontSize: '0.8rem',
                fontWeight: 600,
                border: 'none',
                cursor: 'pointer',
                backgroundColor: certLang === 'ar' ? '#1FA64D' : '#FFFFFF',
                color: certLang === 'ar' ? '#FFFFFF' : '#334155',
              }}
            >
              العربية
            </button>
            <button
              type="button"
              onClick={() => setCertLang('en')}
              style={{
                padding: '0.35rem 0.75rem',
                fontSize: '0.8rem',
                fontWeight: 600,
                border: 'none',
                cursor: 'pointer',
                backgroundColor: certLang === 'en' ? '#1FA64D' : '#FFFFFF',
                color: certLang === 'en' ? '#FFFFFF' : '#334155',
              }}
            >
              English
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={!data || loading}
              onClick={handleExportPdf}
              style={{
                padding: '0.45rem 0.9rem',
                fontSize: '0.82rem',
                fontWeight: 600,
                borderRadius: '6px',
                border: '1px solid #1FA64D',
                backgroundColor: '#1FA64D',
                color: '#FFFFFF',
                cursor: !data || loading ? 'not-allowed' : 'pointer',
                opacity: !data || loading ? 0.6 : 1,
              }}
            >
              {uiAr ? 'تصدير PDF' : 'Export PDF'}
            </button>
            <button
              type="button"
              disabled={!data || loading || exportingWord}
              onClick={() => void handleExportWord()}
              style={{
                padding: '0.45rem 0.9rem',
                fontSize: '0.82rem',
                fontWeight: 600,
                borderRadius: '6px',
                border: '1px solid #1FA64D',
                backgroundColor: '#FFFFFF',
                color: '#1FA64D',
                cursor: !data || loading || exportingWord ? 'not-allowed' : 'pointer',
                opacity: !data || loading || exportingWord ? 0.6 : 1,
              }}
            >
              {exportingWord
                ? (uiAr ? 'جارٍ التصدير...' : 'Exporting...')
                : (uiAr ? 'تصدير Word' : 'Export Word')}
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '0.45rem 0.85rem',
                fontSize: '0.82rem',
                fontWeight: 600,
                borderRadius: '6px',
                border: '1px solid #BDDCC7',
                backgroundColor: '#FFFFFF',
                color: '#334155',
                cursor: 'pointer',
              }}
            >
              {uiAr ? 'إغلاق' : 'Close'}
            </button>
          </div>
        </div>

        {/* Formal A4 Document Body */}
        <div style={{ padding: '1.5rem 1.75rem', overflowY: 'auto', flex: 1 }} dir={isAr ? 'rtl' : 'ltr'}>
          {loading && (
            <div style={{ padding: '2rem', textAlign: 'center', color: '#475569' }}>
              {uiAr ? 'جارٍ تحميل البيانات...' : 'Loading...'}
            </div>
          )}

          {error && !loading && (
            <div style={{ padding: '1rem', borderRadius: '6px', border: '1px solid #DC2626', color: '#991B1B', backgroundColor: '#FEF2F2' }}>
              {error}
            </div>
          )}

          {data && !loading && (
            <div>
              {/* Formal Top Header */}
              <div style={{ borderBottom: '2px solid #1FA64D', paddingBottom: '0.75rem', marginBottom: '1.25rem' }}>
                <h2 style={{ margin: '0 0 0.35rem 0', fontSize: '1.25rem', fontWeight: 700, color: '#1FA64D' }}>
                  {pickCertText(isAr, data.apiName, data.apiNameEn)}
                </h2>
                <div style={{ fontSize: '0.85rem', color: '#475569' }}>
                  <strong style={{ color: '#0F172A' }}>{isAr ? 'الحالة:' : 'Status:'}</strong>{' '}
                  {localizeStatus(data.effectiveStatus, isAr)}
                  {'  |  '}
                  <strong style={{ color: '#0F172A' }}>{isAr ? 'التاريخ:' : 'Date:'}</strong>{' '}
                  {formatDate(data.generatedAt)}
                </div>
              </div>

              {/* 1. Document Control */}
              <h3 style={{ margin: '1rem 0 0.5rem 0', fontSize: '0.98rem', fontWeight: 700, color: '#1FA64D' }}>
                {isAr ? '1. ضبط الوثيقة' : '1. Document Control'}
              </h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '1rem' }}>
                <thead>
                  <tr>
                    <th style={{ ...thStyle, width: '30%' }}>{isAr ? 'الحقل' : 'Field'}</th>
                    <th style={thStyle}>{isAr ? 'القيمة' : 'Value'}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    [isAr ? 'مزوّد الواجهة' : 'API Provider', pickCertText(isAr, data.documentControl.providerName, data.documentControl.providerNameEn)],
                    [isAr ? 'اسم الواجهة' : 'API Name(s)', pickCertText(isAr, data.documentControl.apiName, data.documentControl.apiNameEn)],
                    [isAr ? 'الجهة المستهلكة' : 'API Consumer(s)', pickCertText(isAr, data.documentControl.consumerName, data.documentControl.consumerNameEn)],
                    [isAr ? 'مجموعة الواجهات' : 'API Group', pickCertText(isAr, data.documentControl.apiGroupName, data.documentControl.apiGroupNameEn)],
                    [isAr ? 'إصدار الواجهة' : 'API Version', data.documentControl.apiVersionLabel],
                    [
                      isAr ? 'إصدار الوثيقة (المراجعة)' : 'Document Version (Revision)',
                      isAr ? `المراجعة #${data.documentControl.revisionNumber}` : `Revision #${data.documentControl.revisionNumber}`,
                    ],
                    [isAr ? 'حالة الوثيقة' : 'Document Status', localizeStatus(data.documentControl.documentStatus, isAr)],
                    [isAr ? 'تاريخ الحالة' : 'Status Date', formatDate(data.documentControl.statusDate)],
                    [
                      isAr ? 'مالك / مُعدّ الوثيقة' : 'Document Owner',
                      data.documentControl.ownerEmail
                        ? `${pickCertText(isAr, data.documentControl.ownerName, data.documentControl.ownerNameEn)} (${data.documentControl.ownerEmail})`
                        : pickCertText(isAr, data.documentControl.ownerName, data.documentControl.ownerNameEn),
                    ],
                    [isAr ? 'آخر مراجعة' : 'Last Reviewed', formatDate(data.documentControl.lastReviewedAt)],
                  ].map(([label, val], idx) => (
                    <tr key={label} style={{ backgroundColor: idx % 2 === 1 ? '#EFFAF2' : '#FFFFFF' }}>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{label}</td>
                      <td style={tdStyle}>{val}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* 2. Required Delivery Package */}
              <h3 style={{ margin: '1rem 0 0.5rem 0', fontSize: '0.98rem', fontWeight: 700, color: '#1FA64D' }}>
                {isAr ? '2. حزمة التسليم المطلوبة' : '2. Required Delivery Package'}
              </h3>
              {(data.requiredDeliveryPackage ?? []).length > 0 ? (
                <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '1rem' }}>
                  <thead>
                    <tr>
                      <th style={{ ...thStyle, width: '25%' }}>{isAr ? 'المخرج' : 'Deliverable'}</th>
                      <th style={{ ...thStyle, width: '42%' }}>{isAr ? 'المحتوى المطلوب / الانطباق' : 'Required content / applicability'}</th>
                      <th style={thStyle}>{isAr ? 'مرجع الملف أو القسم' : 'File or section reference'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.requiredDeliveryPackage ?? []).map((p, idx) => (
                      <tr key={`${p.catalogCode}-${idx}`} style={{ backgroundColor: idx % 2 === 1 ? '#EFFAF2' : '#FFFFFF' }}>
                        <td style={{ ...tdStyle, fontWeight: 600 }}>{pickCertText(isAr, p.deliverableAr, p.deliverableEn)}</td>
                        <td style={tdStyle}>{pickCertText(isAr, p.applicabilityAr, p.applicabilityEn)}</td>
                        <td style={tdStyle}>{pickCertText(isAr, p.fileReferenceAr, p.fileReferenceEn)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '1rem' }}>
                  <thead>
                    <tr>
                      <th style={thStyle}>{isAr ? 'المخرج / النوع' : 'Deliverable'}</th>
                      <th style={thStyle}>{isAr ? 'اسم الملف' : 'File Name'}</th>
                      <th style={thStyle}>{isAr ? 'الحجم' : 'Size'}</th>
                      <th style={thStyle}>{isAr ? 'رُفع بواسطة' : 'Uploaded By'}</th>
                      <th style={thStyle}>{isAr ? 'تاريخ الرفع' : 'Upload Date'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.deliverables.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={tdStyle}>{isAr ? 'لا توجد ملفات مرفوعة' : 'No uploaded files'}</td>
                      </tr>
                    ) : (
                      data.deliverables.map((d, idx) => (
                        <tr key={`${d.fileName}-${idx}`} style={{ backgroundColor: idx % 2 === 1 ? '#EFFAF2' : '#FFFFFF' }}>
                          <td style={tdStyle}>{pickCertText(isAr, d.deliverableType, d.deliverableTypeEn)}</td>
                          <td style={tdStyle}>{d.fileName}</td>
                          <td style={tdStyle}>{formatSize(d.sizeBytes)}</td>
                          <td style={tdStyle}>{pickCertText(isAr, d.uploadedByName, d.uploadedByNameEn)}</td>
                          <td style={tdStyle}>{formatDate(d.uploadedAt)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {/* 3. Review & Approval Matrix */}
              <h3 style={{ margin: '1rem 0 0.5rem 0', fontSize: '0.98rem', fontWeight: 700, color: '#1FA64D' }}>
                {isAr ? '3. مصفوفة المراجعة والاعتماد' : '3. Review and Approval Matrix'}
              </h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '1rem' }}>
                <thead>
                  <tr>
                    <th style={thStyle}>{isAr ? 'المرحلة / المسؤولية' : 'Responsibility'}</th>
                    <th style={thStyle}>{isAr ? 'الدور' : 'Role'}</th>
                    <th style={thStyle}>{isAr ? 'الاسم' : 'Name'}</th>
                    <th style={thStyle}>{isAr ? 'بيانات التواصل' : 'Contact Information'}</th>
                    <th style={thStyle}>{isAr ? 'الحالة' : 'Status'}</th>
                    <th style={thStyle}>{isAr ? 'التاريخ' : 'Date'}</th>
                    <th style={thStyle}>{isAr ? 'الملاحظات' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.approvalMatrix.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={tdStyle}>{isAr ? 'لا توجد مراحل اعتماد' : 'No approval stages'}</td>
                    </tr>
                  ) : (
                    data.approvalMatrix.map((s, idx) => (
                      <tr key={`${s.position}-${s.stageName}`} style={{ backgroundColor: idx % 2 === 1 ? '#EFFAF2' : '#FFFFFF' }}>
                        <td style={tdStyle}>{pickCertText(isAr, s.stageName, s.stageNameEn)}</td>
                        <td style={tdStyle}>{pickCertText(isAr, s.roleName, s.roleNameEn)}</td>
                        <td style={tdStyle}>{pickCertText(isAr, s.approverName, s.approverNameEn)}</td>
                        <td style={tdStyle}>{s.approverEmail || '—'}</td>
                        <td style={tdStyle}>{localizeStatus(s.status, isAr)}</td>
                        <td style={tdStyle}>{formatDate(s.decidedAt)}</td>
                        <td style={tdStyle}>{s.notes || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              {/* 4. Publication Details */}
              <h3 style={{ margin: '1rem 0 0.5rem 0', fontSize: '0.98rem', fontWeight: 700, color: '#1FA64D' }}>
                {isAr ? '4. تفاصيل النشر' : '4. Publication Details'}
              </h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '1rem' }}>
                <thead>
                  <tr>
                    <th style={{ ...thStyle, width: '30%' }}>{isAr ? 'الحقل' : 'Field'}</th>
                    <th style={thStyle}>{isAr ? 'القيمة' : 'Value'}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    [isAr ? 'حالة النشر' : 'Publication Status', localizeStatus(data.publicationDetails.publicationState, isAr)],
                    [isAr ? 'مسؤول النشر' : 'Publication Owner', pickCertText(isAr, data.publicationDetails.publisherName, data.publicationDetails.publisherNameEn)],
                    [isAr ? 'بيانات التواصل' : 'Contact Information', data.publicationDetails.publisherEmail || '—'],
                    [isAr ? 'تاريخ النشر' : 'Publication Date', formatDate(data.publicationDetails.publishedAt)],
                    [
                      isAr ? 'الإصدار النشط للمستهلك' : 'Active Consumer Version',
                      data.publicationDetails.isActiveConsumerVersion ? (isAr ? 'نعم' : 'Yes') : (isAr ? 'لا' : 'No'),
                    ],
                  ].map(([label, val], idx) => (
                    <tr key={label} style={{ backgroundColor: idx % 2 === 1 ? '#EFFAF2' : '#FFFFFF' }}>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{label}</td>
                      <td style={tdStyle}>{val}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* 5. Change Log */}
              <h3 style={{ margin: '1rem 0 0.5rem 0', fontSize: '0.98rem', fontWeight: 700, color: '#1FA64D' }}>
                {isAr ? '5. سجل التغييرات' : '5. Change Log'}
              </h3>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={thStyle}>{isAr ? 'إصدار الوثيقة' : 'Doc. Ver.'}</th>
                    <th style={thStyle}>{isAr ? 'إصدار الواجهة' : 'API Ver.'}</th>
                    <th style={thStyle}>{isAr ? 'التاريخ' : 'Date'}</th>
                    <th style={thStyle}>{isAr ? 'ملخص التغيير' : 'Change Summary'}</th>
                    <th style={thStyle}>{isAr ? 'النوع' : 'Type'}</th>
                    <th style={thStyle}>{isAr ? 'الأثر / الإجراء' : 'Partner Action / Impact'}</th>
                    <th style={thStyle}>{isAr ? 'المعتمد' : 'Approved By'}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.changeLog.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={tdStyle}>{isAr ? 'لا توجد طلبات تغيير مسجلة' : 'No recorded change requests'}</td>
                    </tr>
                  ) : (
                    data.changeLog.map((c, idx) => (
                      <tr key={`${c.date}-${idx}`} style={{ backgroundColor: idx % 2 === 1 ? '#EFFAF2' : '#FFFFFF' }}>
                        <td style={tdStyle}>
                          {c.documentRevisionNumber != null
                            ? (isAr ? `المراجعة #${c.documentRevisionNumber}` : `Rev #${c.documentRevisionNumber}`)
                            : '—'}
                        </td>
                        <td style={tdStyle}>{c.apiVersionLabel}</td>
                        <td style={tdStyle}>{formatDate(c.date)}</td>
                        <td style={tdStyle}>{c.summary}</td>
                        <td style={tdStyle}>{pickCertText(isAr, c.changeTypeName, c.changeTypeNameEn)}</td>
                        <td style={tdStyle}>{c.consumerImpact || '—'}</td>
                        <td style={tdStyle}>{(isAr ? c.approvedByName : (c.approvedByNameEn || c.approvedByName)) || localizeStatus(c.status, isAr)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
