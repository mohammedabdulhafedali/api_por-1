import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getGuideIntegrations,
  getGuidePublicationFiles,
  GuideIntegrationItem,
  PortalPublicationFilesResponse,
  PublicationFileItem,
} from '../../api/publishingPortalApi';
import {
  downloadBinaryFileVerified,
  getGuideFileDownloadUrl,
  RevisionFileItem,
} from '../../api/versionsFilesApi';
import { AppLanguage } from '../../constants/uiBaseline';
import { RevisionFilePreviewModal } from '../integrations/RevisionFilePreviewModal';
import { BackIconButton, Button, ErrorState, LoadingState, StatusBadge } from '../ui';

interface IntegrationGuidePageProps {
  lang: AppLanguage;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function toPreviewRevisionFileItem(file: PublicationFileItem): RevisionFileItem {
  return {
    id: file.revisionFileId,
    revisionId: '',
    fileTypeId: file.fileTypeId,
    fileTypeName: file.fileTypeName,
    catalogCode: file.fileTypeCode,
    objectId: '',
    originalName: file.originalName,
    sha256: file.sha256,
    sizeBytes: file.sizeBytes,
    mediaType: file.mediaType,
    scanStatus: 'CLEAN',
    isAvailableForUse: true,
    isQuarantined: false,
    uploadedBy: '',
    uploadedByName: '',
    uploadedAt: '',
  };
}

export function IntegrationGuidePage({ lang }: IntegrationGuidePageProps) {
  const [items, setItems] = useState<GuideIntegrationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [selectedIntegration, setSelectedIntegration] = useState<GuideIntegrationItem | null>(null);
  const [selectedPublicationId, setSelectedPublicationId] = useState<string>('');
  const [filesData, setFilesData] = useState<PortalPublicationFilesResponse | null>(null);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);

  const [previewTargetFile, setPreviewTargetFile] = useState<RevisionFileItem | null>(null);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getGuideIntegrations(lang);
      setItems(res.integrations);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر تحميل دليل الربط.'
            : 'Failed to load integration guide.'
      );
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const fileRequest = useRef(0);
  const loadFiles = useCallback(
    async (publicationId: string) => {
      const request = ++fileRequest.current;
      setFilesData(null);
      setFilesLoading(true);
      setFilesError(null);
      setPreviewTargetFile(null);
      try {
        const res = await getGuidePublicationFiles(publicationId, lang);
        if (request === fileRequest.current) setFilesData(res);
      } catch (err) {
        if (request !== fileRequest.current) return;
        setFilesError(
          err instanceof Error
            ? err.message
            : lang === 'ar'
              ? 'تعذر تحميل الملفات.'
              : 'Failed to load files.'
        );
      } finally {
        if (request === fileRequest.current) setFilesLoading(false);
      }
    },
    [lang]
  );

  const handleOpenIntegration = (item: GuideIntegrationItem) => {
    setSelectedIntegration(item);
    setPreviewTargetFile(null);
    const defaultVer = item.publishedVersions[0];
    if (defaultVer) {
      setSelectedPublicationId(defaultVer.latestPublicationId);
      void loadFiles(defaultVer.latestPublicationId);
    } else {
      setSelectedPublicationId('');
      setFilesData(null);
    }
  };

  const handleDownloadFile = async (publicationId: string, file: PublicationFileItem) => {
    if (downloadingFileId) return;
    setDownloadingFileId(file.revisionFileId);
    try {
      const isDocx = file.originalName.toLowerCase().endsWith('.docx');
      const url = getGuideFileDownloadUrl(publicationId, file.revisionFileId, isDocx);
      await downloadBinaryFileVerified(url, file.originalName, lang);
    } catch (err) {
      setFilesError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر تنزيل الملف.'
            : 'Failed to download file.'
      );
    } finally {
      setDownloadingFileId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.documentTitle.toLowerCase().includes(q) ||
        i.apiGroupName.toLowerCase().includes(q) ||
        i.providerName.toLowerCase().includes(q) ||
        i.consumerName.toLowerCase().includes(q) ||
        i.referenceCode.toLowerCase().includes(q)
    );
  }, [items, search]);

  if (loading) {
    return (
      <LoadingState
        title={lang === 'ar' ? 'جارٍ تحميل دليل الربط...' : 'Loading Integration Guide...'}
      />
    );
  }

  if (error) {
    return (
      <ErrorState
        title={lang === 'ar' ? 'تعذر التحميل' : 'Load Error'}
        message={error}
        retryLabel={lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
        onRetry={() => void loadList()}
      />
    );
  }

  if (selectedIntegration) {
    const activeVer = selectedIntegration.publishedVersions.find(v => v.latestPublicationId === selectedPublicationId);
    return (
      <div className="surface-card" style={{ padding: 20 }}>
        <div className="card-header-row" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <BackIconButton
              label={lang === 'ar' ? 'العودة إلى القائمة' : 'Back to List'}
              onClick={() => {
                setSelectedIntegration(null);
                setFilesData(null);
                setPreviewTargetFile(null);
              }}
            />
            <div>
              <h2 className="card-title heading-font" style={{ margin: 0 }}>
                {selectedIntegration.documentTitle}
              </h2>
              <p className="card-subtitle" style={{ margin: '4px 0 0' }}>
                {selectedIntegration.apiGroupName}
              </p>
            </div>
          </div>
          {activeVer && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                {lang === 'ar' ? 'الإصدار النشط:' : 'Active Version:'}
              </span>
              {selectedIntegration.publishedVersions.length > 1 ? (
                <select className="form-input" aria-label={lang === 'ar' ? 'الإصدار' : 'Version'}
                  value={selectedPublicationId} onChange={event => {
                    setSelectedPublicationId(event.target.value);
                    void loadFiles(event.target.value);
                  }}>
                  {selectedIntegration.publishedVersions.map(v => (
                    <option key={v.latestPublicationId} value={v.latestPublicationId}>{v.versionLabel}</option>
                  ))}
                </select>
              ) : <StatusBadge variant="success"><bdi dir="ltr">{activeVer.versionLabel}</bdi></StatusBadge>}
            </div>
          )}
        </div>

        {filesLoading ? (
          <LoadingState
            title={lang === 'ar' ? 'جارٍ تحميل الملفات...' : 'Loading files...'}
          />
        ) : filesError ? (
          <ErrorState
            title={lang === 'ar' ? 'تعذر تحميل الملفات' : 'Failed to load files'}
            message={filesError}
            retryLabel={lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
            onRetry={() => void loadFiles(selectedPublicationId)}
          />
        ) : !filesData || filesData.files.length === 0 ? (
          <p className="card-subtitle">
            {lang === 'ar' ? 'لا توجد ملفات متاحة لهذا الإصدار.' : 'No files available for this version.'}
          </p>
        ) : (
          <>
            <div className="table-scroll-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{lang === 'ar' ? 'اسم الملف' : 'File Name'}</th>
                    <th>{lang === 'ar' ? 'النوع' : 'Type'}</th>
                    <th>{lang === 'ar' ? 'الحجم' : 'Size'}</th>
                    <th>{lang === 'ar' ? 'الإجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody>
                  {filesData.files.map((file) => {
                    const isPreviewOpen = previewTargetFile?.id === file.revisionFileId;
                    return (
                      <tr key={file.id}>
                        <td>
                          <bdi dir="ltr" style={{ fontWeight: 600 }}>
                            {file.originalName}
                          </bdi>
                        </td>
                        <td>{file.fileTypeName}</td>
                        <td>
                          <code className="ltr-code" dir="ltr">
                            {formatFileSize(file.sizeBytes)}
                          </code>
                        </td>
                        <td>
                          <div style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
                            <Button
                              variant={isPreviewOpen ? 'primary' : 'outline'}
                              size="sm"
                              onClick={() =>
                                setPreviewTargetFile((curr) =>
                                  curr?.id === file.revisionFileId
                                    ? null
                                    : toPreviewRevisionFileItem(file)
                                )
                              }
                            >
                              {isPreviewOpen
                                ? lang === 'ar'
                                  ? 'إخفاء المعاينة'
                                  : 'Hide Preview'
                                : lang === 'ar'
                                  ? 'معاينة'
                                  : 'Preview'}
                            </Button>
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={downloadingFileId === file.revisionFileId}
                              onClick={() =>
                                void handleDownloadFile(filesData.publicationId, file)
                              }
                            >
                              {lang === 'ar' ? 'تنزيل' : 'Download'}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {previewTargetFile &&
              filesData.files.some((f) => f.revisionFileId === previewTargetFile.id) && (
                <RevisionFilePreviewModal
                  file={previewTargetFile}
                  publicationId={filesData.publicationId}
                  canDownload={true}
                  lang={lang}
                  onClose={() => setPreviewTargetFile(null)}
                />
              )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="surface-card" style={{ padding: 20 }}>
      <div className="card-header-row" style={{ marginBottom: 14 }}>
        <div>
          <h2 className="card-title heading-font" style={{ margin: 0 }}>
            {lang === 'ar' ? 'دليل الربط' : 'Integration Guide'}
          </h2>
          <p className="card-subtitle" style={{ margin: '4px 0 0' }}>
            {lang === 'ar'
              ? 'استعراض ومعاينة وتنزيل ملفات التوثيق المعتمدة.'
              : 'Browse, preview, and download published integration documentation.'}
          </p>
        </div>
      </div>

      <div style={{ marginBottom: 14 }}>
        <input
          type="search"
          className="form-control"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            lang === 'ar'
              ? 'ابحث باسم الخدمة أو التكامل...'
              : 'Search by service or integration...'
          }
          aria-label={lang === 'ar' ? 'بحث في دليل الربط' : 'Search integration guide'}
          style={{ maxWidth: 360 }}
        />
      </div>

      {filteredItems.length === 0 ? (
        <p className="card-subtitle">
          {lang === 'ar'
            ? 'لا توجد تكاملات نشطة متاحة لك حاليًا.'
            : 'No active published integrations are currently available for your account.'}
        </p>
      ) : (
        <div className="table-scroll-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>{lang === 'ar' ? 'الخدمة / التكامل' : 'Integration'}</th>
                <th>{lang === 'ar' ? 'الإصدارات النشطة' : 'Active Versions'}</th>
                <th>{lang === 'ar' ? 'آخر تحديث' : 'Last Updated'}</th>
                <th>{lang === 'ar' ? 'الإجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((item) => {
                const latestDate = item.publishedVersions[0]?.latestPublishedAt;
                return (
                  <tr key={item.integrationId}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.documentTitle}</div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                        {item.apiGroupName}
                      </div>
                    </td>
                    <td>
                      <div className="badge-wrap-list">
                        {item.activeVersionLabels.length > 0 ? (
                          item.activeVersionLabels.map((lbl) => (
                            <StatusBadge key={lbl} variant="success">
                              <bdi dir="ltr">{lbl}</bdi>
                            </StatusBadge>
                          ))
                        ) : (
                          <StatusBadge variant="neutral">
                            {item.publishedVersions[0]?.versionLabel ?? '—'}
                          </StatusBadge>
                        )}
                      </div>
                    </td>
                    <td>
                      {latestDate ? (
                        <code className="ltr-code" dir="ltr">
                          {new Date(latestDate).toISOString().slice(0, 10)}
                        </code>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleOpenIntegration(item)}
                      >
                        {lang === 'ar' ? 'عرض' : 'View'}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
