import React, { useEffect, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import { AppLanguage } from '../../constants/uiBaseline';
import {
  downloadBinaryFileVerified,
  fetchGuideFilePreviewBlobUrl,
  fetchGuideFileRawBuffer,
  fetchRevisionFilePreviewBlobUrl,
  fetchRevisionFileRawBuffer,
  getGuideFileDownloadUrl,
  getGuideFilePreview,
  getRevisionFileDownloadUrl,
  getRevisionFilePreview,
  RevisionFileItem,
  RevisionFilePreviewDto,
} from '../../api/versionsFilesApi';
import { Button, StatusBadge } from '../ui';

interface RevisionFilePreviewPanelProps {
  file: RevisionFileItem | null;
  publicationId?: string;
  canDownload: boolean;
  lang: AppLanguage;
  onClose: () => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Splits oversized docx-preview <section> elements into authentic separate A4 pages
 * (including splitting multi-page tables cleanly across page boundaries like Microsoft Word).
 */
function paginateDocxIntoA4Pages(rootContainer: HTMLElement, isAr: boolean): number {
  const wrapper = rootContainer.querySelector('.apigov-docx-viewer-wrapper') as HTMLElement | null;
  if (!wrapper) return 0;

  const originalSections = Array.from(
    wrapper.querySelectorAll(':scope > section.apigov-docx-viewer')
  ) as HTMLElement[];

  for (const section of originalSections) {
    const article = section.querySelector(':scope > article') as HTMLElement | null;
    if (!article) continue;

    const computed = window.getComputedStyle(section);
    const minHeightPx = parseFloat(computed.minHeight) || 1122;
    const padTop = parseFloat(computed.paddingTop) || 72;
    const padBottom = parseFloat(computed.paddingBottom) || 72;
    const headerEl = section.querySelector(':scope > header') as HTMLElement | null;
    const footerEl = section.querySelector(':scope > footer') as HTMLElement | null;
    const headerH = headerEl ? headerEl.offsetHeight : 0;
    const footerH = footerEl ? footerEl.offsetHeight : 0;
    const maxContentHeight = Math.max(420, minHeightPx - padTop - padBottom - headerH - footerH - 28);

    if (article.scrollHeight <= maxContentHeight + 12) {
      continue;
    }

    const blocks = Array.from(article.children) as HTMLElement[];
    if (blocks.length === 0) continue;

    // Clear article so we can build clean A4 pages incrementally
    article.innerHTML = '';
    const emptySectionTemplate = section.cloneNode(true) as HTMLElement;

    let currentSection = section;
    let currentArticle = article;

    const openNextPage = () => {
      const nextSec = emptySectionTemplate.cloneNode(true) as HTMLElement;
      currentSection.insertAdjacentElement('afterend', nextSec);
      currentSection = nextSec;
      currentArticle = (nextSec.querySelector(':scope > article') as HTMLElement) ?? nextSec;
    };

    for (const block of blocks) {
      currentArticle.appendChild(block);

      if (currentArticle.scrollHeight <= maxContentHeight) {
        continue;
      }

      // Case A: Table exceeds remaining height on current page -> split table row-by-row across pages
      if (block.tagName === 'TABLE') {
        const tbody = (block.querySelector(':scope > tbody') as HTMLElement | null) ?? block;
        const rows = Array.from(tbody.querySelectorAll(':scope > tr')) as HTMLElement[];

        if (rows.length > 1) {
          currentArticle.removeChild(block);

          const createEmptyTableShell = () => {
            const tblClone = block.cloneNode(false) as HTMLElement;
            for (const child of Array.from(block.children)) {
              if (child.tagName !== 'TBODY' && child.tagName !== 'TR') {
                tblClone.appendChild(child.cloneNode(true));
              }
            }
            const tbClone = document.createElement('tbody');
            tblClone.appendChild(tbClone);
            return { tblClone, tbClone };
          };

          const hasThead = Boolean(block.querySelector(':scope > thead'));
          const firstRowTemplate = !hasThead ? (rows[0].cloneNode(true) as HTMLElement) : null;

          let { tblClone, tbClone } = createEmptyTableShell();
          currentArticle.appendChild(tblClone);
          let rowsInCurrentSlice = 0;

          for (let rIdx = 0; rIdx < rows.length; rIdx++) {
            const row = rows[rIdx];
            tbClone.appendChild(row);
            rowsInCurrentSlice++;

            if (currentArticle.scrollHeight > maxContentHeight) {
              if (rowsInCurrentSlice === 1 && currentArticle.children.length > 1) {
                // Table started near bottom of a non-empty page -> move entire table start to a fresh page
                tbClone.removeChild(row);
                currentArticle.removeChild(tblClone);
                openNextPage();
                ({ tblClone, tbClone } = createEmptyTableShell());
                currentArticle.appendChild(tblClone);
                if (rIdx > 0 && firstRowTemplate) {
                  tbClone.appendChild(firstRowTemplate.cloneNode(true));
                }
                tbClone.appendChild(row);
                rowsInCurrentSlice = 1;
              } else if (rowsInCurrentSlice > 1) {
                // Move overflowing row onto a fresh A4 page with repeated table header
                tbClone.removeChild(row);
                openNextPage();
                ({ tblClone, tbClone } = createEmptyTableShell());
                currentArticle.appendChild(tblClone);
                if (firstRowTemplate) {
                  tbClone.appendChild(firstRowTemplate.cloneNode(true));
                }
                tbClone.appendChild(row);
                rowsInCurrentSlice = 1;
              }
            }
          }
          continue;
        }
      }

      // Case B: Regular paragraph/heading/div overflows and current page already has content -> move to next A4 page
      if (currentArticle.children.length > 1) {
        currentArticle.removeChild(block);
        openNextPage();
        currentArticle.appendChild(block);
      }
    }
  }

  // Number all resulting A4 pages and attach Word-style page badges
  const finalPages = Array.from(
    wrapper.querySelectorAll(':scope > section.apigov-docx-viewer')
  ) as HTMLElement[];

  finalPages.forEach((pageEl, idx) => {
    pageEl.dataset.pageNumber = String(idx + 1);
    pageEl.style.position = 'relative';

    const existingBadge = pageEl.querySelector('.apigov-word-page-num');
    if (existingBadge) existingBadge.remove();

    const badge = document.createElement('div');
    badge.className = 'apigov-word-page-num';
    badge.textContent = isAr
      ? `صفحة ${idx + 1} من ${finalPages.length}`
      : `Page ${idx + 1} of ${finalPages.length}`;
    pageEl.appendChild(badge);
  });

  return finalPages.length;
}

export const RevisionFilePreviewModal: React.FC<RevisionFilePreviewPanelProps> = ({
  file,
  publicationId,
  canDownload,
  lang,
  onClose,
}) => {
  const isAr = lang === 'ar';
  const panelRef = useRef<HTMLElement | null>(null);
  const docxScrollViewportRef = useRef<HTMLDivElement | null>(null);
  const docxContainerRef = useRef<HTMLDivElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<RevisionFilePreviewDto | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [docxBuffer, setDocxBuffer] = useState<ArrayBuffer | null>(null);
  const [docxRenderFailed, setDocxRenderFailed] = useState(false);
  const [docxPageCount, setDocxPageCount] = useState(0);
  const [docxCurrentPage, setDocxCurrentPage] = useState(1);
  const [docxZoom, setDocxZoom] = useState(100);
  const [docxMode, setDocxMode] = useState<'governed' | 'raw'>('governed');
  const [docxModeLoading, setDocxModeLoading] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);

  useEffect(() => {
    if (loading || isExpanded || !file) return;
    const timer = setTimeout(() => {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
    return () => clearTimeout(timer);
  }, [loading, isExpanded, file]);

  // Allow Esc key to exit app-viewport expanded mode cleanly
  useEffect(() => {
    if (!isExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded]);

  // Prevent background page scroll while expanded to fill app viewport
  useEffect(() => {
    if (!isExpanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isExpanded]);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      setError(null);
      setDocxBuffer(null);
      setDocxRenderFailed(false);
      setDocxPageCount(0);
      setDocxCurrentPage(1);
      setDocxMode('governed');
      setDocxModeLoading(false);
      setIsExpanded(false);
      setCopied(false);
      setActiveSheetIdx(0);
      setPdfBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;

    const load = async () => {
      setLoading(true);
      setError(null);
      setPreview(null);
      setDocxBuffer(null);
      setDocxRenderFailed(false);
      setDocxPageCount(0);
      setDocxCurrentPage(1);
      setDocxMode('governed');
      setDocxModeLoading(false);
      setCopied(false);
      setActiveSheetIdx(0);
      setPdfBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });

      try {
        const dto = publicationId
          ? await getGuideFilePreview(publicationId, file.id, lang)
          : await getRevisionFilePreview(file.revisionId, file.id, lang);
        if (cancelled) return;
        setPreview(dto);

        if (dto.previewKind === 'PDF') {
          const url = publicationId
            ? await fetchGuideFilePreviewBlobUrl(publicationId, file.id, lang)
            : await fetchRevisionFilePreviewBlobUrl(file.revisionId, file.id, lang);
          if (cancelled) {
            URL.revokeObjectURL(url);
            return;
          }
          createdObjectUrl = url;
          setPdfBlobUrl(url);
        } else if (dto.previewKind === 'DOCX') {
          const buf = publicationId
            ? await fetchGuideFileRawBuffer(publicationId, file.id, lang, false)
            : await fetchRevisionFileRawBuffer(file.revisionId, file.id, lang, false);
          if (cancelled) return;
          setDocxBuffer(buf);
        }
      } catch (err: unknown) {
        if (cancelled) return;
        const msg =
          (err as { message?: string })?.message ||
          (isAr ? 'تعذر تحميل معاينة الملف.' : 'Failed to load file preview.');
        setError(msg);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [file, publicationId, lang, isAr]);

  useEffect(() => {
    if (!docxBuffer || !docxContainerRef.current || preview?.previewKind !== 'DOCX') {
      return;
    }

    let cancelled = false;
    const container = docxContainerRef.current;
    container.innerHTML = '';

    renderAsync(docxBuffer, container, undefined, {
      className: 'apigov-docx-viewer',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreLastRenderedPageBreak: false,
      breakPages: true,
      useBase64URL: true,
    })
      .then(() => {
        if (cancelled) return;
        requestAnimationFrame(() => {
          if (cancelled || !docxContainerRef.current) return;
          const total = paginateDocxIntoA4Pages(docxContainerRef.current, isAr);
          setDocxPageCount(total);
          setDocxCurrentPage(1);
        });
      })
      .catch(() => {
        if (!cancelled) {
          setDocxRenderFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [docxBuffer, preview?.previewKind, isAr]);

  if (!file) return null;

  const jumpToDocxPage = (targetPage: number) => {
    if (!docxContainerRef.current || docxPageCount === 0) return;
    const clamped = Math.max(1, Math.min(docxPageCount, targetPage));
    const pageEl = docxContainerRef.current.querySelector(
      `section.apigov-docx-viewer[data-page-number="${clamped}"]`
    ) as HTMLElement | null;
    if (pageEl) {
      pageEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setDocxCurrentPage(clamped);
    }
  };

  const handleDocxScroll = () => {
    const viewport = docxScrollViewportRef.current;
    const container = docxContainerRef.current;
    if (!viewport || !container || docxPageCount <= 1) return;

    const viewportRect = viewport.getBoundingClientRect();
    const midY = viewportRect.top + viewportRect.height * 0.35;
    const pages = Array.from(
      container.querySelectorAll('section.apigov-docx-viewer')
    ) as HTMLElement[];

    for (let i = 0; i < pages.length; i++) {
      const rect = pages[i].getBoundingClientRect();
      if (rect.bottom >= midY) {
        if (docxCurrentPage !== i + 1) {
          setDocxCurrentPage(i + 1);
        }
        break;
      }
    }
  };

  const handleSwitchDocxMode = async (mode: 'governed' | 'raw') => {
    if (!file || mode === docxMode || docxModeLoading) return;
    setDocxModeLoading(true);
    try {
      const buf = publicationId
        ? await fetchGuideFileRawBuffer(publicationId, file.id, lang, mode === 'raw')
        : await fetchRevisionFileRawBuffer(file.revisionId, file.id, lang, mode === 'raw');
      setDocxMode(mode);
      setDocxCurrentPage(1);
      setDocxRenderFailed(false);
      setDocxBuffer(buf);
    } catch {
      // Keep current view if switch fails
    } finally {
      setDocxModeLoading(false);
    }
  };

  const handleCopyText = async () => {
    if (!preview?.textContent || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(preview.textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownload = async () => {
    try {
      const isDocx = preview?.previewKind === 'DOCX' || file.originalName.toLowerCase().endsWith('.docx');
      const downloadGoverned = isDocx && docxMode === 'governed';
      const downloadUrl = publicationId
        ? getGuideFileDownloadUrl(publicationId, file.id, downloadGoverned)
        : getRevisionFileDownloadUrl(file.revisionId, file.id, downloadGoverned);
      await downloadBinaryFileVerified(
        downloadUrl,
        file.originalName,
        lang
      );
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      const msg =
        status === 403
          ? isAr
            ? 'ليس لديك صلاحية تنزيل هذا الملف.'
            : 'You do not have permission to download this file.'
          : (err as { message?: string })?.message ||
            (isAr ? 'تعذر تنزيل الملف.' : 'Failed to download file.');
      setError(msg);
    }
  };

  const lines = preview?.textContent ? preview.textContent.split(/\r?\n/) : [];
  const docxBlocks = preview?.docxBlocks ?? [];

  const viewerMaxHeight = isExpanded ? 'calc(100vh - 118px)' : '720px';

  return (
    <section
      ref={panelRef}
      aria-label={isAr ? `معاينة الملف: ${file.originalName}` : `File Preview: ${file.originalName}`}
      dir={isAr ? 'rtl' : 'ltr'}
      style={
        isExpanded
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 1050,
              width: '100vw',
              height: '100vh',
              margin: 0,
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-primary)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }
          : {
              marginTop: 16,
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-card, 12px)',
              boxShadow: 'var(--shadow-card)',
              overflow: 'hidden',
            }
      }
    >
      {/* Top Preview Header Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '0.7rem 1.1rem',
          borderBottom: '1px solid var(--border-color)',
          backgroundColor: 'var(--bg-subtle)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: 13.5 }}>
            {isAr ? 'معاينة الملف:' : 'File Preview:'}
          </span>
          <strong dir="ltr" className="ltr-code" style={{ fontSize: 13.5 }}>
            {file.originalName}
          </strong>
          <StatusBadge variant="success">CLEAN</StatusBadge>
          <span className="muted-cell-text" style={{ fontSize: 12.5 }}>
            · {file.fileTypeName} · <span className="ltr-code">{formatSize(file.sizeBytes)}</span>
          </span>
        </div>

        <div className="button-row" style={{ gap: 8, alignItems: 'center' }}>
          {preview?.previewKind === 'TEXT' && preview.textContent && (
            <Button variant="outline" size="sm" onClick={() => void handleCopyText()}>
              {copied
                ? isAr
                  ? 'تم النسخ ✓'
                  : 'Copied ✓'
                : isAr
                  ? 'نسخ النص'
                  : 'Copy Text'}
            </Button>
          )}

          {/* Maximize / Restore App-Viewport Toggle Icon Button */}
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setIsExpanded((prev) => !prev)}
            title={
              isExpanded
                ? isAr
                  ? 'استعادة الحجم داخل الصفحة (Esc)'
                  : 'Restore inline size (Esc)'
                : isAr
                  ? 'تكبير المعاينة لملء مساحة الموقع'
                  : 'Expand preview to fill app window'
            }
            aria-label={
              isExpanded
                ? isAr
                  ? 'استعادة الحجم'
                  : 'Restore size'
                : isAr
                  ? 'تكبير المعاينة'
                  : 'Maximize preview'
            }
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            {isExpanded ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="4 14 10 14 10 20" />
                <polyline points="20 10 14 10 14 4" />
                <line x1="14" y1="10" x2="21" y2="3" />
                <line x1="3" y1="21" x2="10" y2="14" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="15 3 21 3 21 9" />
                <polyline points="9 21 3 21 3 15" />
                <line x1="21" y1="3" x2="14" y2="10" />
                <line x1="3" y1="21" x2="10" y2="14" />
              </svg>
            )}
            <span>
              {isExpanded
                ? isAr
                  ? 'تصغير العرض'
                  : 'Restore'
                : isAr
                  ? 'تكبير العرض'
                  : 'Expand'}
            </span>
          </button>

          {canDownload && (
            <Button variant="primary" size="sm" onClick={() => void handleDownload()}>
              {isAr ? 'تنزيل الملف' : 'Download'}
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setIsExpanded(false);
              onClose();
            }}
          >
            {isAr ? 'إخفاء المعاينة' : 'Hide Preview'}
          </Button>
        </div>
      </div>

      {/* Preview Body */}
      <div
        style={{
          padding:
            preview?.previewKind === 'PDF' || preview?.previewKind === 'DOCX'
              ? '0'
              : '1.1rem 1.25rem',
          flex: isExpanded ? 1 : undefined,
          overflow: isExpanded ? 'auto' : undefined,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
        }}
      >
        {loading && (
          <div style={{ padding: '2.5rem 1rem', textAlign: 'center' }} className="muted-cell-text">
            {isAr ? 'جارٍ تحضير صفحات المستند للمعاينة...' : 'Loading document preview...'}
          </div>
        )}

        {!loading && error && (
          <div
            style={{
              margin: '1rem',
              padding: '1rem',
              borderRadius: 10,
              border: '1px solid var(--status-danger)',
              color: 'var(--status-danger)',
            }}
          >
            {error}
          </div>
        )}

        {!loading && !error && preview && (
          <>
            {/* 1. PDF Embedded Viewer */}
            {preview.previewKind === 'PDF' && pdfBlobUrl && (
              <iframe
                title={preview.fileName}
                src={pdfBlobUrl}
                style={{
                  width: '100%',
                  height: isExpanded ? 'calc(100vh - 58px)' : '700px',
                  border: 'none',
                  backgroundColor: '#525659',
                  flex: isExpanded ? 1 : undefined,
                }}
              />
            )}

            {/* 2. Text / Code Viewer (JSON, YAML, Markdown) */}
            {preview.previewKind === 'TEXT' && (
              <div style={{ flex: isExpanded ? 1 : undefined, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                {preview.isTruncated && (
                  <div style={{ marginBottom: 8 }}>
                    <StatusBadge variant="warning">
                      {isAr
                        ? 'تم عرض أول 512 كيلوبايت من الملف لكبر حجمه.'
                        : 'Showing first 512 KB of large text file.'}
                    </StatusBadge>
                  </div>
                )}
                <pre
                  dir="ltr"
                  style={{
                    margin: 0,
                    padding: '0.9rem 1rem',
                    maxHeight: isExpanded ? 'calc(100vh - 96px)' : '560px',
                    flex: isExpanded ? 1 : undefined,
                    overflow: 'auto',
                    borderRadius: 10,
                    backgroundColor: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    fontFamily: "'JetBrains Mono', Consolas, monospace",
                    fontSize: 12.5,
                    lineHeight: 1.65,
                    color: 'var(--text-primary)',
                  }}
                >
                  {lines.map((line, i) => (
                    <div key={i} style={{ display: 'flex', gap: 14 }}>
                      <span
                        style={{
                          userSelect: 'none',
                          color: 'var(--text-muted)',
                          minWidth: 32,
                          textAlign: 'right',
                        }}
                      >
                        {i + 1}
                      </span>
                      <span style={{ whiteSpace: 'pre' }}>{line || ' '}</span>
                    </div>
                  ))}
                </pre>
              </div>
            )}

            {/* 3. Word Document (.docx) — Authentic Microsoft Word Multi-Page A4 Workspace */}
            {preview.previewKind === 'DOCX' && (
              <div style={{ display: 'flex', flexDirection: 'column', flex: isExpanded ? 1 : undefined, minHeight: 0 }}>
                {!docxRenderFailed ? (
                  <>
                    {/* Word Viewer Top Ribbon Toolbar (Pages & Zoom) */}
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '0.45rem 1rem',
                        backgroundColor: '#323639',
                        color: '#f1f5f9',
                        borderBottom: '1px solid #1e293b',
                        fontSize: 12.5,
                        flexShrink: 0,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontWeight: 600 }}>
                          {docxPageCount > 0
                            ? isAr
                              ? `صفحة ${docxCurrentPage} من ${docxPageCount}`
                              : `Page ${docxCurrentPage} of ${docxPageCount}`
                            : isAr
                              ? 'مستعرض صفحات Word (A4)'
                              : 'Word A4 Page Viewer'}
                        </span>
                        {docxPageCount > 1 && (
                          <div style={{ display: 'inline-flex', gap: 4 }}>
                            <button
                              type="button"
                              disabled={docxCurrentPage <= 1}
                              onClick={() => jumpToDocxPage(docxCurrentPage - 1)}
                              style={{
                                padding: '2px 8px',
                                borderRadius: 4,
                                border: '1px solid #475569',
                                background: '#1e293b',
                                color: '#f8fafc',
                                cursor: docxCurrentPage <= 1 ? 'not-allowed' : 'pointer',
                                opacity: docxCurrentPage <= 1 ? 0.45 : 1,
                                fontSize: 12,
                              }}
                            >
                              {isAr ? '▲ السابقة' : '▲ Prev'}
                            </button>
                            <button
                              type="button"
                              disabled={docxCurrentPage >= docxPageCount}
                              onClick={() => jumpToDocxPage(docxCurrentPage + 1)}
                              style={{
                                padding: '2px 8px',
                                borderRadius: 4,
                                border: '1px solid #475569',
                                background: '#1e293b',
                                color: '#f8fafc',
                                cursor: docxCurrentPage >= docxPageCount ? 'not-allowed' : 'pointer',
                                opacity: docxCurrentPage >= docxPageCount ? 0.45 : 1,
                                fontSize: 12,
                              }}
                            >
                              {isAr ? '▼ التالية' : '▼ Next'}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Governed vs Raw Original Toggle */}
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          borderRadius: 6,
                          border: '1px solid #475569',
                          overflow: 'hidden',
                          background: '#1e293b',
                        }}
                      >
                        <button
                          type="button"
                          disabled={docxModeLoading}
                          onClick={() => handleSwitchDocxMode('governed')}
                          style={{
                            padding: '3px 10px',
                            border: 'none',
                            cursor: docxModeLoading ? 'wait' : 'pointer',
                            fontSize: 12,
                            fontWeight: 600,
                            background: docxMode === 'governed' ? '#1FA64D' : 'transparent',
                            color: docxMode === 'governed' ? '#ffffff' : '#cbd5e1',
                          }}
                        >
                          {isAr ? 'النسخة المحدّثة بالحوكمة' : 'Live Governance View'}
                        </button>
                        <button
                          type="button"
                          disabled={docxModeLoading}
                          onClick={() => handleSwitchDocxMode('raw')}
                          style={{
                            padding: '3px 10px',
                            border: 'none',
                            cursor: docxModeLoading ? 'wait' : 'pointer',
                            fontSize: 12,
                            fontWeight: 600,
                            background: docxMode === 'raw' ? '#475569' : 'transparent',
                            color: docxMode === 'raw' ? '#ffffff' : '#cbd5e1',
                          }}
                        >
                          {isAr ? 'الأصل المرفوع' : 'Uploaded Original'}
                        </button>
                      </div>

                      {/* Word Zoom Controls */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} dir="ltr">
                        <button
                          type="button"
                          onClick={() => setDocxZoom((z) => Math.max(60, z - 10))}
                          title={isAr ? 'تصغير الورقة' : 'Zoom out'}
                          style={{
                            width: 26,
                            height: 24,
                            borderRadius: 4,
                            border: '1px solid #475569',
                            background: '#1e293b',
                            color: '#f8fafc',
                            cursor: 'pointer',
                            fontWeight: 700,
                          }}
                        >
                          −
                        </button>
                        <span style={{ minWidth: 44, textAlign: 'center', fontFamily: 'monospace', fontSize: 12 }}>
                          {docxZoom}%
                        </span>
                        <button
                          type="button"
                          onClick={() => setDocxZoom((z) => Math.min(160, z + 10))}
                          title={isAr ? 'تكبير الورقة' : 'Zoom in'}
                          style={{
                            width: 26,
                            height: 24,
                            borderRadius: 4,
                            border: '1px solid #475569',
                            background: '#1e293b',
                            color: '#f8fafc',
                            cursor: 'pointer',
                            fontWeight: 700,
                          }}
                        >
                          +
                        </button>
                        {docxZoom !== 100 && (
                          <button
                            type="button"
                            onClick={() => setDocxZoom(100)}
                            style={{
                              padding: '2px 8px',
                              borderRadius: 4,
                              border: '1px solid #475569',
                              background: '#1e293b',
                              color: '#cbd5e1',
                              cursor: 'pointer',
                              fontSize: 11.5,
                            }}
                          >
                            100%
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Gray Word Desktop Canvas with Separate White A4 Paper Sheets */}
                    <div
                      ref={docxScrollViewportRef}
                      onScroll={handleDocxScroll}
                      dir="ltr"
                      style={{
                        height: viewerMaxHeight,
                        flex: isExpanded ? 1 : undefined,
                        overflow: 'auto',
                        backgroundColor: '#525659',
                      }}
                    >
                      <style>{`
                        .apigov-docx-viewer-wrapper {
                          background: #525659 !important;
                          padding: 28px 18px 36px !important;
                          display: flex !important;
                          flex-direction: column !important;
                          align-items: center !important;
                          gap: 26px !important;
                          zoom: ${docxZoom / 100};
                        }
                        .apigov-docx-viewer-wrapper > section.apigov-docx-viewer {
                          background: #ffffff !important;
                          color: #0f172a !important;
                          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45), 0 1px 3px rgba(0, 0, 0, 0.25) !important;
                          border: 1px solid #d1d5db !important;
                          border-radius: 2px !important;
                          margin: 0 !important;
                          box-sizing: border-box !important;
                          overflow: hidden !important;
                        }
                        .apigov-word-page-num {
                          position: absolute;
                          bottom: 12px;
                          left: 0;
                          right: 0;
                          text-align: center;
                          font-size: 11px;
                          color: #64748b;
                          font-family: 'Segoe UI', Tahoma, sans-serif;
                          pointer-events: none;
                          user-select: none;
                        }
                      `}</style>
                      <div ref={docxContainerRef} />
                    </div>
                  </>
                ) : (
                  <div
                    style={{
                      margin: '1rem',
                      maxHeight: viewerMaxHeight,
                      overflowY: 'auto',
                      padding: '1.25rem 1.5rem',
                      borderRadius: 10,
                      backgroundColor: '#ffffff',
                      color: '#0f172a',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    {docxBlocks.map((block, idx) => {
                      if (block.kind === 'HEADING' && block.text) {
                        return (
                          <h4 key={idx} dir="auto" style={{ margin: '6px 0 2px', color: '#0f172a' }}>
                            {block.text}
                          </h4>
                        );
                      }
                      if (block.kind === 'PARAGRAPH' && block.text) {
                        return (
                          <p key={idx} dir="auto" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.75, color: '#1e293b' }}>
                            {block.isListItem ? `• ${block.text}` : block.text}
                          </p>
                        );
                      }
                      if (block.kind === 'TABLE' && block.tableRows) {
                        return (
                          <div key={idx} className="table-scroll-container">
                            <table className="data-table">
                              <tbody>
                                {block.tableRows.map((row, rIdx) => (
                                  <tr key={rIdx}>
                                    {row.map((cell, cIdx) => (
                                      <td key={cIdx} dir="auto">{cell}</td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      }
                      return null;
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 4. Excel Workbook (.xlsx) */}
            {preview.previewKind === 'XLSX' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: isExpanded ? 1 : undefined }}>
                {preview.tables.length === 0 ? (
                  <p className="muted-cell-text" style={{ margin: 0 }}>
                    {isAr ? 'لا توجد أوراق عمل قابلة للعرض داخل ملف Excel.' : 'No worksheets found in Excel file.'}
                  </p>
                ) : (
                  <>
                    {preview.tables.length > 1 && (
                      <div className="button-row" style={{ gap: 6 }}>
                        {preview.tables.map((sheet, idx) => (
                          <Button
                            key={idx}
                            variant={idx === activeSheetIdx ? 'primary' : 'outline'}
                            size="sm"
                            onClick={() => setActiveSheetIdx(idx)}
                          >
                            {sheet.title || `Sheet ${idx + 1}`}
                          </Button>
                        ))}
                      </div>
                    )}
                    {preview.tables[activeSheetIdx] && (
                      <div
                        className="table-scroll-container"
                        style={{ maxHeight: isExpanded ? 'calc(100vh - 120px)' : '520px', overflow: 'auto' }}
                      >
                        <table className="data-table">
                          <tbody>
                            {preview.tables[activeSheetIdx].rows.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {row.map((cell, cIdx) =>
                                  rIdx === 0 ? (
                                    <th key={cIdx} dir="auto">{cell}</th>
                                  ) : (
                                    <td key={cIdx} dir="auto">{cell}</td>
                                  )
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* 5. ZIP Archive Contents */}
            {preview.previewKind === 'ZIP' && (
              <div
                className="table-scroll-container"
                style={{ maxHeight: isExpanded ? 'calc(100vh - 100px)' : '520px', overflow: 'auto' }}
              >
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'مسار الملف داخل الحزمة' : 'File Path in Archive'}</th>
                      <th>{isAr ? 'الامتداد' : 'Extension'}</th>
                      <th>{isAr ? 'الحجم الأصلي' : 'Original Size'}</th>
                      <th>{isAr ? 'الحجم المضغوط' : 'Compressed'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.zipEntries.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="muted-cell-text">
                          {isAr ? 'الحزمة المضغوطة فارغة.' : 'Archive is empty.'}
                        </td>
                      </tr>
                    ) : (
                      preview.zipEntries.map((entry, idx) => (
                        <tr key={idx}>
                          <td>
                            <code className="ltr-code">{entry.path}</code>
                          </td>
                          <td>
                            <code className="ltr-code">{entry.extension || '—'}</code>
                          </td>
                          <td>
                            <span className="ltr-code">{formatSize(entry.sizeBytes)}</span>
                          </td>
                          <td>
                            <span className="ltr-code">{formatSize(entry.compressedBytes)}</span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
