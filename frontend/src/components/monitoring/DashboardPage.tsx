import { useCallback, useEffect, useState } from 'react';
import { ApiProblemError } from '../../api/authApi';
import {
  IntegrationItem,
  listApiDocuments,
  listIntegrations,
} from '../../api/documentsAndIntegrationsApi';
import {
  CompanySystemItem,
  listCompanySystems,
  listConsumerCategories,
  listConsumers,
  listExternalProviders,
  listInternalProviders,
} from '../../api/masterDataApi';
import { getDashboardSummary } from '../../api/monitoringApi';
import { getIntegrationPublications } from '../../api/publishingPortalApi';
import { listIntegrationVersions } from '../../api/versionsFilesApi';
import {
  getWorkflowInbox,
  submitWorkflowStageDecision,
  WorkflowDecisionKind,
  WorkflowInboxItem,
} from '../../api/workflowsApi';
import { AppLanguage } from '../../constants/uiBaseline';
import { Button, ErrorState, LoadingState, StatusBadge } from '../ui';

interface DashboardPageProps {
  lang: AppLanguage;
  userName: string;
  onSessionExpired: () => void;
  onNavigateToScreen: (navId: string) => void;
}

interface SystemCardViewModel {
  id: string;
  name: string;
  providerEntities: string[];
  consumerEntities: string[];
}

export function DashboardPage({
  lang,
  onSessionExpired,
  onNavigateToScreen,
}: DashboardPageProps) {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [systemsCount, setSystemsCount] = useState(0);
  const [sectorsCount, setSectorsCount] = useState(0);
  const [consumersCount, setConsumersCount] = useState(0);
  const [providersCount, setProvidersCount] = useState(0);
  const [apiRoutesCount, setApiRoutesCount] = useState(0);
  const [systemCards, setSystemCards] = useState<SystemCardViewModel[]>([]);
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});
  const [pendingTasks, setPendingTasks] = useState<WorkflowInboxItem[]>([]);
  const [activeTask, setActiveTask] = useState<WorkflowInboxItem | null>(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [
        systemsRes,
        categoriesRes,
        consumersRes,
        internalProvRes,
        externalProvRes,
        docsRes,
        integrationsRes,
        summaryRes,
      ] = await Promise.allSettled([
        listCompanySystems({ page: 1, pageSize: 50, lang }),
        listConsumerCategories({ page: 1, pageSize: 50, lang }),
        listConsumers({ page: 1, pageSize: 50, lang }),
        listInternalProviders({ page: 1, pageSize: 50, lang }),
        listExternalProviders({ page: 1, pageSize: 50, lang }),
        listApiDocuments({ page: 1, pageSize: 100 }, lang),
        listIntegrations({ page: 1, pageSize: 100 }, lang),
        getDashboardSummary(lang),
      ]);

      const allResults = [
        systemsRes,
        categoriesRes,
        consumersRes,
        internalProvRes,
        externalProvRes,
        docsRes,
        integrationsRes,
        summaryRes,
      ];
      for (const r of allResults) {
        if (r.status === 'rejected' && (r.reason as ApiProblemError)?.status === 401) {
          onSessionExpired();
          return;
        }
      }

      const systems: CompanySystemItem[] =
        systemsRes.status === 'fulfilled' ? systemsRes.value.items : [];
      const totalSystems =
        systemsRes.status === 'fulfilled' ? systemsRes.value.totalCount : 0;

      const totalCategories =
        categoriesRes.status === 'fulfilled' ? categoriesRes.value.totalCount : 0;

      const totalConsumers =
        consumersRes.status === 'fulfilled' ? consumersRes.value.totalCount : 0;

      const totalProviders =
        (internalProvRes.status === 'fulfilled' ? internalProvRes.value.totalCount : 0) +
        (externalProvRes.status === 'fulfilled' ? externalProvRes.value.totalCount : 0);

      const totalDocs =
        docsRes.status === 'fulfilled'
          ? docsRes.value.totalCount
          : summaryRes.status === 'fulfilled'
            ? summaryRes.value.visibleDocumentsCount
            : 0;

      setSystemsCount(totalSystems);
      setSectorsCount(totalCategories);
      setConsumersCount(totalConsumers);
      setProvidersCount(totalProviders);
      setApiRoutesCount(totalDocs);

      const integrations: IntegrationItem[] =
        integrationsRes.status === 'fulfilled' ? integrationsRes.value.items : [];

      // Verify which integrations have actually passed all stages (APPROVED revision or PUBLISHED publication)
      const candidateIntegrations = integrations.filter(
        (integ) => integ.documentState !== 'ARCHIVED' && integ.versionsCount > 0
      );

      const stageChecks = await Promise.all(
        candidateIntegrations.map(async (integ) => {
          const [versRes, pubsRes] = await Promise.allSettled([
            listIntegrationVersions(integ.id, lang),
            getIntegrationPublications(integ.id, lang),
          ]);

          const hasApprovedVersion =
            versRes.status === 'fulfilled' &&
            versRes.value.versions.some(
              (v) => !v.isArchived && v.latestRevisionStatus?.toUpperCase() === 'APPROVED'
            );

          const hasPublishedPackage =
            pubsRes.status === 'fulfilled' &&
            (Boolean(pubsRes.value.activeConsumerVersion) ||
              pubsRes.value.publications.some((p) => p.state?.toUpperCase() === 'PUBLISHED'));

          return {
            integ,
            isFullyIntegrated: hasApprovedVersion || hasPublishedPackage,
          };
        })
      );

      const completedIntegrations = stageChecks
        .filter((entry) => entry.isFullyIntegrated)
        .map((entry) => entry.integ);

      const cards: SystemCardViewModel[] = systems.map((sys) => {
        const providersSet = new Set<string>();
        const consumersSet = new Set<string>();

        for (const integ of completedIntegrations) {
          // If this system is the CONSUMER in the completed integration, the other side is a PROVIDER to this system
          if (
            integ.consumerName === sys.name &&
            integ.providerName &&
            integ.providerName !== sys.name
          ) {
            providersSet.add(integ.providerName);
          }
          // If this system is the PROVIDER in the completed integration, the other side is a CONSUMER of this system
          if (
            integ.providerName === sys.name &&
            integ.consumerName &&
            integ.consumerName !== sys.name
          ) {
            consumersSet.add(integ.consumerName);
          }
        }

        return {
          id: sys.id,
          name: sys.name,
          providerEntities: Array.from(providersSet),
          consumerEntities: Array.from(consumersSet),
        };
      });

      setSystemCards(cards);

      try {
        const inboxRes = await getWorkflowInbox(lang);
        setPendingTasks(inboxRes.items ?? []);
      } catch {
        setPendingTasks([]);
      }
    } catch (err) {
      if ((err as ApiProblemError)?.status === 401) {
        onSessionExpired();
        return;
      }
      setErrorMsg((err as Error).message || 'Error');
    } finally {
      setLoading(false);
    }
  }, [lang, onSessionExpired]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  const toggleCardDrawer = (id: string) => {
    setCollapsedMap((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleQuickDecision = async (decision: WorkflowDecisionKind) => {
    if (!activeTask) return;
    if ((decision === 'RETURN' || decision === 'REJECT') && !decisionNotes.trim()) {
      setDecisionError(
        lang === 'ar'
          ? 'يرجى كتابة سبب الإرجاع أو الرفض في حقل الملاحظات.'
          : 'Notes are required when returning or rejecting.'
      );
      return;
    }
    setDecisionBusy(true);
    setDecisionError(null);
    try {
      await submitWorkflowStageDecision(
        activeTask.runId,
        activeTask.stageId,
        { decision, notes: decisionNotes.trim() || null },
        lang
      );
      setActiveTask(null);
      setDecisionNotes('');
      await loadDashboardData();
    } catch (err) {
      const apiErr = err as ApiProblemError;
      setDecisionError(apiErr?.message ?? (lang === 'ar' ? 'تعذر حفظ القرار.' : 'Failed to submit decision.'));
    } finally {
      setDecisionBusy(false);
    }
  };

  if (loading && systemCards.length === 0) {
    return (
      <div className="content-card">
        <LoadingState
          title={lang === 'ar' ? 'جارٍ تحميل لوحة الداشبورد...' : 'Loading dashboard...'}
        />
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="content-card">
        <ErrorState
          title={lang === 'ar' ? 'تعذر تحميل لوحة الداشبورد' : 'Unable to Load Dashboard'}
          message={errorMsg}
          retryLabel={lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
          onRetry={() => void loadDashboardData()}
        />
      </div>
    );
  }

  return (
    <div className="ref-dashboard-page" data-testid="dashboard-page">
      <div className="ref-dashboard-stats-bar">
        <button
          type="button"
          className="ref-stat-pill"
          onClick={() => onNavigateToScreen('UI-01')}
        >
          <span className="ref-stat-label">
            {lang === 'ar' ? 'الأنظمة:' : 'Systems:'}
          </span>
          <strong className="ref-stat-num">{systemsCount}</strong>
        </button>

        <button
          type="button"
          className="ref-stat-pill"
          onClick={() => onNavigateToScreen('UI-02')}
        >
          <span className="ref-stat-label">
            {lang === 'ar' ? 'القطاعات:' : 'Sectors:'}
          </span>
          <strong className="ref-stat-num">{sectorsCount}</strong>
        </button>

        <button
          type="button"
          className="ref-stat-pill"
          onClick={() => onNavigateToScreen('UI-02')}
        >
          <span className="ref-stat-label">
            {lang === 'ar' ? 'جهات مستهلكة:' : 'Consumers:'}
          </span>
          <strong className="ref-stat-num cyan">{consumersCount}</strong>
        </button>

        <button
          type="button"
          className="ref-stat-pill"
          onClick={() => onNavigateToScreen('UI-03')}
        >
          <span className="ref-stat-label">
            {lang === 'ar' ? 'جهات مزوّدة:' : 'Providers:'}
          </span>
          <strong className="ref-stat-num purple">{providersCount}</strong>
        </button>

        <button
          type="button"
          className="ref-stat-pill"
          onClick={() => onNavigateToScreen('UI-21')}
        >
          <span className="ref-stat-label">
            {lang === 'ar' ? 'مسارات الـ API:' : 'API Routes:'}
          </span>
          <strong className="ref-stat-num">{apiRoutesCount}</strong>
        </button>
      </div>

      {pendingTasks.length > 0 && (
        <section className="card" style={{ marginBottom: 18 }}>
          <div className="card-header-row" style={{ marginBottom: 10 }}>
            <h3 className="card-title heading-font">
              {lang === 'ar' ? `المهام المعلقة بانتظار قرارك (${pendingTasks.length})` : `Pending Review Tasks (${pendingTasks.length})`}
            </h3>
          </div>
          <div className="table-scroll-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{lang === 'ar' ? 'التكامل والوثيقة' : 'Integration & Document'}</th>
                  <th>{lang === 'ar' ? 'النوع' : 'Type'}</th>
                  <th>{lang === 'ar' ? 'المرحلة والدور' : 'Stage & Role'}</th>
                  <th>{lang === 'ar' ? 'الإجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody>
                {pendingTasks.map((task) => (
                  <tr key={task.stageId}>
                    <td>
                      <strong>{task.derivedTitle}</strong>
                      <div className="muted-cell-text">
                        <code className="ltr-code">{task.referenceCode}</code>
                      </div>
                    </td>
                    <td>
                      <StatusBadge variant={task.changeRequestId ? 'info' : 'warning'}>
                        {task.changeRequestId
                          ? lang === 'ar' ? 'طلب تغيير' : 'Change Request'
                          : lang === 'ar'
                            ? `نسخة توثيق #${task.revisionNumber ?? 1}`
                            : `Revision #${task.revisionNumber ?? 1}`}
                      </StatusBadge>
                    </td>
                    <td>
                      <div>{task.stageNameSnapshot}</div>
                      <div className="muted-cell-text">{task.responsibleRoleName}</div>
                    </td>
                    <td>
                      <div className="button-row">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setActiveTask(task);
                            setDecisionNotes('');
                            setDecisionError(null);
                          }}
                        >
                          {lang === 'ar' ? 'اتخاذ قرار' : 'Decide'}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onNavigateToScreen('UI-22')}
                        >
                          {lang === 'ar' ? 'فتح التكاملات' : 'Open'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {activeTask && (
            <div style={{ marginTop: 14, padding: 14, border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
              <div style={{ marginBottom: 8 }}>
                <strong>
                  {lang === 'ar' ? 'اتخاذ قرار على: ' : 'Decision for: '}
                  {activeTask.derivedTitle} — {activeTask.stageNameSnapshot}
                </strong>
              </div>
              <textarea
                className="text-input"
                rows={2}
                placeholder={lang === 'ar' ? 'اكتب ملاحظاتك هنا (إلزامية عند الإرجاع أو الرفض)...' : 'Enter notes (required for Return/Reject)...'}
                value={decisionNotes}
                onChange={(e) => setDecisionNotes(e.target.value)}
                style={{ width: '100%', marginBottom: 8 }}
              />
              {decisionError && (
                <p style={{ color: 'var(--danger-color, #ef4444)', marginBottom: 8, fontSize: 13 }}>
                  {decisionError}
                </p>
              )}
              <div className="button-row">
                <Button variant="primary" size="sm" disabled={decisionBusy} onClick={() => void handleQuickDecision('APPROVE')}>
                  {lang === 'ar' ? 'موافقة (APPROVE)' : 'Approve'}
                </Button>
                <Button variant="secondary" size="sm" disabled={decisionBusy} onClick={() => void handleQuickDecision('RETURN')}>
                  {lang === 'ar' ? 'إرجاع (RETURN)' : 'Return'}
                </Button>
                <Button variant="danger" size="sm" disabled={decisionBusy} onClick={() => void handleQuickDecision('REJECT')}>
                  {lang === 'ar' ? 'رفض (REJECT)' : 'Reject'}
                </Button>
                <Button variant="outline" size="sm" disabled={decisionBusy} onClick={() => setActiveTask(null)}>
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </Button>
              </div>
            </div>
          )}
        </section>
      )}

      <div className="ref-systems-grid">
        {systemCards.map((card) => {
          const isProvidersCollapsed = Boolean(collapsedMap[`${card.id}:providers`]);
          const isConsumersCollapsed = Boolean(collapsedMap[`${card.id}:consumers`]);
          const hasProviders = card.providerEntities.length > 0;
          const hasConsumers = card.consumerEntities.length > 0;

          return (
            <article key={card.id} className="ref-system-card">
              <div className="ref-system-card-head">
                <h2 className="ref-system-title heading-font">{card.name}</h2>
              </div>

              {hasProviders && (
                <div className="ref-system-providers-box">
                  <button
                    type="button"
                    className="ref-system-providers-toggle"
                    aria-expanded={!isProvidersCollapsed}
                    onClick={() => toggleCardDrawer(`${card.id}:providers`)}
                  >
                    <span>{lang === 'ar' ? 'جهات مزوّدة' : 'Provider Entities'}</span>
                    <span className={`ref-chevron ${isProvidersCollapsed ? 'collapsed' : ''}`}>
                      ⌄
                    </span>
                  </button>

                  {!isProvidersCollapsed && (
                    <div className="ref-system-chips-wrap">
                      {card.providerEntities.map((ent) => (
                        <span key={ent} className="ref-entity-chip">
                          {ent}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {hasConsumers && (
                <div className="ref-system-providers-box">
                  <button
                    type="button"
                    className="ref-system-providers-toggle"
                    aria-expanded={!isConsumersCollapsed}
                    onClick={() => toggleCardDrawer(`${card.id}:consumers`)}
                  >
                    <span>{lang === 'ar' ? 'جهات مستهلكة' : 'Consumer Entities'}</span>
                    <span className={`ref-chevron ${isConsumersCollapsed ? 'collapsed' : ''}`}>
                      ⌄
                    </span>
                  </button>

                  {!isConsumersCollapsed && (
                    <div className="ref-system-chips-wrap">
                      {card.consumerEntities.map((ent) => (
                        <span key={ent} className="ref-entity-chip">
                          {ent}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {!hasProviders && !hasConsumers && (
                <div className="ref-system-providers-box">
                  <div className="ref-system-chips-wrap">
                    <span className="ref-entity-chip muted">
                      {lang === 'ar' ? 'لا توجد جهات مرتبطة' : 'No linked entities'}
                    </span>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
