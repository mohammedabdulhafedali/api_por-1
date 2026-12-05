import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntegrationsPage } from '../components/integrations/IntegrationsPage';

const REVIEWER_PERMS = [
  'integrations.view',
  'versions.view',
  'revisions.view',
  'files.view',
  'changes.view',
  'changes.create',
  'changes.edit',
  'changes.submit',
  'workflows.view',
  'workflows.decide',
];

describe('Structured Change Requests Approval Stages & Inline Decisions', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
    document.documentElement.setAttribute('data-theme', 'dark');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('displays who approved, who has not yet approved, inline Decide button, and collapsible policy reference', async () => {
    const summaryItem = {
      id: 'int-cr-ui-1',
      documentId: 'doc-cr-ui-1',
      referenceCode: 'INT-TAHSEEL-01',
      derivedTitle: 'تحصيل ← الكريمي',
      providerKind: 'INTERNAL',
      providerName: 'تحصيل',
      consumerKind: 'CONSUMER_ENTITY',
      consumerName: 'الكريمي',
      apiGroupId: 'grp-1',
      apiGroupName: 'مجموعة api المؤسسات المالية الدفع',
      requirementTemplateName: 'قالب قياسي',
      approvalRouteName: 'مسار اعتماد توثيق API الرسمي',
      changePolicyName: 'سياسة التحديث',
      publicationOption: 'MANUAL',
      documentState: 'ACTIVE',
      createdBy: 'u-admin',
      createdByName: 'محمد المقطري',
      createdAt: '2026-11-28T10:00:00Z',
      versionsCount: 2,
      isCurrentUserAssignedDeveloper: true,
      assignedDevelopers: [],
      myDocumentPermissions: ['doc.view', 'doc.change', 'doc.review.approve'],
    };

    vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.startsWith('/api/v1/integrations?')) {
        return new Response(
          JSON.stringify({ items: [summaryItem], totalCount: 1, page: 1, pageSize: 10, totalPages: 1 }),
          { status: 200 }
        );
      }
      if (url === '/api/v1/integrations/int-cr-ui-1') {
        return new Response(
          JSON.stringify({
            summary: summaryItem,
            documentDevelopers: [],
            requirementRules: [],
            approvalStages: [],
            allowedChangeTypes: [
              {
                changeTypeId: 'ct-non-breaking',
                changeTypeName: 'إضافة ميزة متوافقة (Non-Breaking Enhancement)',
                routeName: 'مسار اعتماد توثيق API الرسمي',
              },
            ],
            recentAuditEvents: [],
            revisionsCount: 2,
            changeRequestsCount: 2,
            publicationsCount: 1,
          }),
          { status: 200 }
        );
      }
      if (url.startsWith('/api/v1/integrations/int-cr-ui-1/files-workspace')) {
        return new Response(
          JSON.stringify({
            integrationId: 'int-cr-ui-1',
            documentId: 'doc-cr-ui-1',
            referenceCode: 'INT-TAHSEEL-01',
            derivedTitle: 'تحصيل ← الكريمي',
            canCreateDraftRevision: true,
            canUploadFiles: true,
            canDeleteFiles: true,
            canDownloadFiles: true,
            isCurrentUserAssignedDeveloper: true,
            scannerConfigured: true,
            scannerSummaryAr: 'نشط',
            scannerSummaryEn: 'Active',
            versions: [],
            selectedVersionId: null,
            revisions: [],
            selectedRevision: null,
            files: [],
            approvedChangeRequests: [],
            wordDerivatives: [],
          }),
          { status: 200 }
        );
      }
      if (url === '/api/v1/integrations/int-cr-ui-1/change-requests' && method === 'GET') {
        return new Response(
          JSON.stringify({
            integrationId: 'int-cr-ui-1',
            documentId: 'doc-cr-ui-1',
            referenceCode: 'INT-TAHSEEL-01',
            derivedTitle: 'تحصيل ← الكريمي',
            canCreate: true,
            canEdit: true,
            canSubmit: true,
            eligibleRevisions: [
              {
                revisionId: 'rev-1',
                apiVersionId: 'ver-1',
                versionLabel: 'v1.0.0',
                revisionNumber: 1,
                availableFiles: [
                  {
                    revisionFileId: 'rf-1',
                    originalName: 'Tahseel_FI_API_v1.0.0_Fixed_Documentation.docx',
                    fileTypeName: 'Word',
                    sha256: 'a'.repeat(64),
                    sizeBytes: 1024,
                  },
                ],
              },
            ],
            allowedChangeTypes: [
              {
                changeTypeId: 'ct-non-breaking',
                name: 'إضافة ميزة متوافقة (Non-Breaking Enhancement)',
                routeId: 'route-1',
                routeName: 'مسار اعتماد توثيق API الرسمي',
              },
            ],
            items: [
              {
                id: 'cr-in-review',
                integrationId: 'int-cr-ui-1',
                documentId: 'doc-cr-ui-1',
                referenceCode: 'INT-TAHSEEL-01',
                sourceRevisionId: 'rev-1',
                sourceApiVersionId: 'ver-1',
                sourceRevisionNumber: 1,
                versionLabel: 'v1.0.0',
                changeTypeId: 'ct-non-breaking',
                changeTypeName: 'إضافة ميزة متوافقة (Non-Breaking Enhancement)',
                approvalRouteId: 'route-1',
                approvalRouteName: 'مسار اعتماد توثيق API الرسمي',
                reason: 'توحيد حجم الصفحة الفعلي per_page=80 وتوثيق عقد إشعار Callback.',
                consumerImpact: 'يتطلب تمرير رمز الفرع.',
                status: 'IN_REVIEW',
                isEditable: false,
                requestedBy: 'u-dev',
                requestedByName: 'أحمد المطوّر',
                createdAt: '2026-12-01T01:10:00Z',
                latestWorkflowRunId: 'run-cr-1',
                latestWorkflowRunStatus: 'IN_PROGRESS',
                latestDecisionNotes: 'تمت المراجعة الفنية بنجاح.',
                canOpenWorkingCopy: false,
                approvalStages: [
                  {
                    stageId: 'st-1',
                    runId: 'run-cr-1',
                    position: 1,
                    stageName: 'مراجعة تكامل الأنظمة',
                    responsibleRoleId: 'role-arch',
                    responsibleRoleName: 'مراجع البنية والتكامل',
                    status: 'APPROVED',
                    actorUserId: 'u-rev-1',
                    actorUserName: 'خالد السعيد',
                    decision: 'APPROVE',
                    notes: 'تمت المراجعة الفنية بنجاح.',
                    decidedAt: '2026-12-01T01:14:00Z',
                    canCurrentUserDecide: false,
                  },
                  {
                    stageId: 'st-2',
                    runId: 'run-cr-1',
                    position: 2,
                    stageName: 'مراجعة أمن المعلومات',
                    responsibleRoleId: 'role-sec',
                    responsibleRoleName: 'مراجع أمن المعلومات',
                    status: 'ACTIVE',
                    actorUserId: null,
                    actorUserName: null,
                    decision: null,
                    notes: null,
                    decidedAt: null,
                    canCurrentUserDecide: true,
                  },
                ],
                affectedFiles: [
                  {
                    revisionFileId: 'rf-1',
                    originalName: 'Tahseel_FI_API_v1.0.0_Fixed_Documentation.docx',
                    fileTypeName: 'Word',
                    sha256: 'a'.repeat(64),
                    sizeBytes: 1024,
                  },
                ],
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(<IntegrationsPage lang="ar" permissions={REVIEWER_PERMS} onSessionExpired={vi.fn()} />);

    // Open Integration details
    fireEvent.click(await screen.findByRole('button', { name: 'التفاصيل' }));

    // Open Change Requests tab
    fireEvent.click(await screen.findByRole('button', { name: /طلبات التغيير/ }));

    // Verify structured card header & requester
    expect(await screen.findByText('● قيد المراجعة')).toBeInTheDocument();
    expect(screen.getByText('أحمد المطوّر')).toBeInTheDocument();
    expect(screen.getByText('v1.0.0')).toBeInTheDocument();
    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText('يتطلب تمرير رمز الفرع.')).toBeInTheDocument();

    // Verify inline approval stages table shows BOTH who approved and who hasn't yet
    const stageTable = screen.getAllByRole('table')[0];
    expect(within(stageTable).getByText('خالد السعيد')).toBeInTheDocument();
    expect(within(stageTable).getByText('✓ اعتمد')).toBeInTheDocument();
    expect(within(stageTable).getByText('لم يعتمد بعد (بانتظار الدور)')).toBeInTheDocument();
    expect(within(stageTable).getByText('● نشطة الآن')).toBeInTheDocument();

    // Verify inline "اتخاذ قرار" button is rendered directly in the stage row
    expect(within(stageTable).getByRole('button', { name: 'اتخاذ قرار' })).toBeInTheDocument();

    // Verify allowed change types reference is tucked neatly into a collapsible <details> summary
    expect(
      screen.getByText(/مرجع سياسة التغيير المطبّقة على الوثيقة وأنواع التغيير المسموحة/)
    ).toBeInTheDocument();
  });
});
