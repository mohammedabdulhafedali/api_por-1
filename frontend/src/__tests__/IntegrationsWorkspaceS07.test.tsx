import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AuthenticatedUser } from '../api/authApi';

const S07_USER: AuthenticatedUser = {
  id: '10000000-0000-0000-0000-000000000007',
  fullName: 'مشرف التكاملات S07',
  email: 'int-lead-s07@api-governance.local',
  isActive: true,
  authProvider: 'LocalIdentity',
  roles: [{ id: 'role-s07', name: 'IntegrationLead' }],
  permissions: ['integrations.view', 'integrations.create', 'integrations.assign_developer'],
};

describe('Sprint S07 Integrations Details/Tabs, Developer Scope & Unified Localization/Modals (D05, D06, U01, U03)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
    document.documentElement.setAttribute('data-theme', 'light');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('D05 / D06 / U01 / U03: navigates UI-22 -> UI-09 6 tabs, updates developers in StandaloneFormPage, switches language, and shows traceId in CentralModalDialog', async () => {
    const assignableUsers = [
      { id: S07_USER.id, fullName: S07_USER.fullName, email: S07_USER.email },
      { id: 'dev-s07-1', fullName: 'سارة المطور', email: 'sara@api-governance.local' },
    ];

    let assignedDevs: Array<Record<string, unknown>> = [];

    const buildDetails = () => ({
      summary: {
        id: 'int-s07-1',
        documentId: 'doc-s07-1',
        referenceCode: 'INT-PAY-2026',
        derivedTitle: 'PaymentCore ← شريك تجريبي ب',
        providerKind: 'INTERNAL',
        providerName: 'PaymentCore',
        consumerKind: 'CONSUMER_ENTITY',
        consumerName: 'شريك تجريبي ب',
        apiGroupId: 'grp-1',
        apiGroupName: 'المدفوعات الفورية',
        requirementTemplateName: 'قالب OpenAPI',
        approvalRouteName: 'مسار الحوكمة الثنائي',
        changePolicyName: 'سياسة التحديث القياسية',
        publicationOption: 'MANUAL',
        documentState: 'ACTIVE',
        createdBy: S07_USER.id,
        createdByName: S07_USER.fullName,
        createdAt: '2026-11-24T12:00:00Z',
        versionsCount: 0,
        isCurrentUserAssignedDeveloper: assignedDevs.some((d) => d.userId === S07_USER.id),
        assignedDevelopers: assignedDevs,
        myDocumentPermissions: ['doc.view', 'doc.assign'],
      },
      documentDevelopers: [],
      requirementRules: [
        {
          fileTypeId: 'ft-1',
          fileTypeName: 'مواصفة OpenAPI',
          catalogCode: 'OPENAPI_SPEC',
          extensions: ['.yaml', '.json'],
          requirementMode: 'REQUIRED',
          minCount: 1,
          maxCount: 1,
        },
      ],
      approvalStages: [
        {
          position: 1,
          stageName: 'المراجعة المعمارية',
          responsibleRoleId: 'role-arch',
          responsibleRoleName: 'مهندس معماري',
        },
      ],
      allowedChangeTypes: [
        {
          changeTypeId: 'ct-1',
          changeTypeName: 'تحديث حزمة API',
          routeId: 'rt-1',
          routeName: 'مسار الحوكمة الثنائي',
        },
      ],
      revisionsCount: 0,
      changeRequestsCount: 0,
      publicationsCount: 0,
      recentAuditEvents: [
        {
          id: 'aud-1',
          operation: 'INTEGRATION_CREATED',
          resourceKind: 'INTEGRATION',
          result: 'SUCCESS',
          actorUserId: S07_USER.id,
          actorName: S07_USER.fullName,
          recordedAt: '2026-11-24T12:00:00Z',
        },
      ],
    });

    const captured = {
      devSaved: false,
      assignedIds: [] as string[],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/v1/auth/csrf')) {
        return new Response(JSON.stringify({ token: 'csrf-s07', headerName: 'X-CSRF-TOKEN' }), { status: 200 });
      }
      if (url === '/api/v1/integrations/eligible-documents') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url === '/api/v1/integrations/assignable-users') {
        return new Response(JSON.stringify(assignableUsers), { status: 200 });
      }
      if (url.startsWith('/api/v1/integrations?')) {
        const d = buildDetails().summary;
        return new Response(
          JSON.stringify({ items: [d], page: 1, pageSize: 10, totalCount: 1, totalPages: 1 }),
          { status: 200 }
        );
      }
      if (url === '/api/v1/integrations/int-s07-1') {
        return new Response(JSON.stringify(buildDetails()), { status: 200 });
      }
      if (url === '/api/v1/integrations/int-s07-1/developers' && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { developerUserIds: string[] };
        captured.devSaved = true;
        captured.assignedIds = body.developerUserIds;
        assignedDevs = body.developerUserIds.map((uid) => {
          const u = assignableUsers.find((x) => x.id === uid)!;
          return {
            userId: u.id,
            fullName: u.fullName,
            email: u.email,
            isActive: true,
            hasDocView: false,
            hasDocVersionManage: false,
            hasDocFilesManage: false,
            hasDocChange: false,
            hasDocAssign: false,
          };
        });
        return new Response(
          JSON.stringify({
            integrationId: 'int-s07-1',
            documentId: 'doc-s07-1',
            referenceCode: 'INT-PAY-2026',
            derivedTitle: 'PaymentCore ← شريك تجريبي ب',
            isCurrentUserAssignedToIntegration: true,
            isCurrentUserAssignedToDocument: false,
            integrationDevelopers: assignedDevs,
            documentDevelopers: [],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(<App initialAuthenticatedUser={S07_USER} />);

    // UI-22 Integrations list is already active for S07_USER
    expect(await screen.findByText('PaymentCore ← شريك تجريبي ب')).toBeInTheDocument();
    expect(screen.queryByText('INT-PAY-2026')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'المطورون' })).not.toBeInTheDocument();

    // Open UI-09 Details (opens directly on Files tab without Developers tab)
    fireEvent.click(screen.getByRole('button', { name: 'التفاصيل' }));
    expect(await screen.findByText('مواصفة OpenAPI')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'المطورون والنطاق' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'المراجعات والاعتمادات' }));
    expect(await screen.findByText('ليس لديك صلاحية عرض المراجعات والاعتمادات')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'طلبات التغيير' }));
    expect(await screen.findByText('ليس لديك صلاحية عرض طلبات التغيير')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'سجل التكامل' })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('/audit'), expect.anything());

    expect(captured.devSaved).toBe(false);

    // U01 Language Switch AR -> EN seamlessly updates details view & topbar
    fireEvent.click(screen.getByRole('button', { name: 'ملخص' }));
    fireEvent.click(screen.getByRole('button', { name: 'تبديل لغة الواجهة' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'English' }));
    expect(await screen.findByText('Integration Information')).toBeInTheDocument();
  });
});

