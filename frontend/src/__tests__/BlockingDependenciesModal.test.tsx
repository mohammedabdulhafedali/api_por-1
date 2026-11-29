import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AuthenticatedUser, parseProblemError } from '../api/authApi';

const TEST_ADMIN: AuthenticatedUser = {
  id: '10000000-0000-0000-0000-000000000099',
  fullName: 'مدير النظام',
  email: 'admin@api-governance.local',
  isActive: true,
  authProvider: 'LocalIdentity',
  roles: [{ id: '20000000-0000-0000-0000-000000000001', name: 'مدير النظام' }],
  permissions: [
    'company_systems.view',
    'company_systems.delete',
    'api_documents.view',
    'providers.view',
  ],
};

describe('Blocking Dependencies Display on Delete / Deactivate', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
    document.documentElement.setAttribute('data-theme', 'light');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses blockingDependencies from RFC 9457 ProblemDetails response', async () => {
    const response = new Response(
      JSON.stringify({
        status: 422,
        code: 'UNPROCESSABLE_ENTITY',
        title: 'تعذر معالجة البيانات',
        message: 'لا يمكن حذف نظام الشركة لأنه مرتبط بسجلات قائمة.',
        details: {
          blockingDependencies: [
            {
              kindCode: 'INTERNAL_PROVIDER',
              labelAr: 'سجل مزوّد داخلي',
              labelEn: 'Internal Provider Record',
              screenNavId: 'UI-03',
              screenLabelAr: 'الأنظمة المزودة',
              screenLabelEn: 'Providers',
              totalCount: 1,
              items: ['تحصيل'],
            },
            {
              kindCode: 'API_DOCUMENTS',
              labelAr: 'وثائق API مرتبطة',
              labelEn: 'Linked API Documents',
              screenNavId: 'UI-21',
              screenLabelAr: 'وثائق API',
              screenLabelEn: 'API Documents',
              totalCount: 2,
              items: ['تحصيل ← الكريمي (مجموعة البنوك)', 'تحصيل ← التضامن (مجموعة البنوك)'],
            },
          ],
        },
        traceId: 'trace-dep-001',
      }),
      { status: 422, headers: { 'Content-Type': 'application/problem+json' } }
    );

    const parsed = await parseProblemError(response, 'ar');
    expect(parsed.status).toBe(422);
    expect(parsed.blockingDependencies).toHaveLength(2);
    expect(parsed.blockingDependencies?.[0].screenNavId).toBe('UI-03');
    expect(parsed.blockingDependencies?.[1].items).toContain('تحصيل ← الكريمي (مجموعة البنوك)');
  });

  it('renders blocking dependencies inside CentralModalDialog on delete failure and navigates directly to the linked screen', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/v1/auth/csrf')) {
        return new Response(JSON.stringify({ token: 'csrf-dep', headerName: 'X-CSRF-TOKEN' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/v1/company-systems?')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'sys-tahseel',
                name: 'تحصيل',
                description: 'نظام التحصيل المركزي',
                isActive: true,
                computedUsageType: 'PROVIDER',
                isRegisteredInternalProvider: true,
                documentsAsProviderCount: 1,
                documentsAsConsumerCount: 0,
              },
            ],
            page: 1,
            pageSize: 10,
            totalCount: 1,
            totalPages: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/v1/company-systems/sys-tahseel' && init?.method === 'DELETE') {
        return new Response(
          JSON.stringify({
            status: 422,
            code: 'UNPROCESSABLE_ENTITY',
            title: 'تعذر معالجة البيانات',
            message: 'لا يمكن حذف نظام الشركة لأنه مسجل كمزوّد داخلي أو مرتبط بوثائق API قائمة.',
            details: {
              blockingDependencies: [
                {
                  kindCode: 'API_DOCUMENTS_AS_PROVIDER',
                  labelAr: 'وثائق API كمزوّد خدمة',
                  labelEn: 'API Documents (as Provider)',
                  screenNavId: 'UI-21',
                  screenLabelAr: 'وثائق API',
                  screenLabelEn: 'API Documents',
                  totalCount: 1,
                  items: ['تحصيل ← الكريمي (مجموعة api البنوك)'],
                },
              ],
            },
            traceId: 'trace-del-422',
          }),
          { status: 422, headers: { 'Content-Type': 'application/problem+json' } }
        );
      }
      if (url.startsWith('/api/v1/api-documents?')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'doc-1',
                derivedTitle: 'تحصيل ← الكريمي (مجموعة api البنوك)',
                providerKind: 'INTERNAL',
                providerId: 'prov-1',
                providerName: 'تحصيل',
                consumerKind: 'CONSUMER_ENTITY',
                consumerId: 'cons-1',
                consumerName: 'الكريمي',
                apiGroupId: 'grp-1',
                apiGroupName: 'مجموعة api البنوك',
                requirementTemplateId: 'tpl-1',
                requirementTemplateName: 'قالب قياسي',
                approvalRouteId: 'rt-1',
                approvalRouteName: 'مسار اعتماد',
                changePolicyId: 'pol-1',
                changePolicyName: 'سياسة تغيير',
                publicationOption: 'MANUAL',
                state: 'ACTIVE',
                hasIntegration: false,
                developers: [],
                myDocumentPermissions: ['doc.view'],
                createdAt: '2026-01-01T00:00:00Z',
              },
            ],
            page: 1,
            pageSize: 10,
            totalCount: 1,
            totalPages: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('/api/v1/api-documents/lookups')) {
        return new Response(
          JSON.stringify({
            internalProviders: [],
            externalProviders: [],
            companySystems: [],
            consumerEntities: [],
            apiGroups: [],
            requirementTemplates: [],
            approvalRoutes: [],
            changePolicies: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(<App initialAuthenticatedUser={TEST_ADMIN} />);

    // Open Company Systems (UI-01)
    expect(await screen.findByText('تحصيل')).toBeInTheDocument();

    // Click Delete row action
    fireEvent.click(screen.getByRole('button', { name: 'حذف' }));

    // Confirm modal appears
    const confirmModal = await screen.findByRole('dialog');
    expect(within(confirmModal).getByText('تأكيد الحذف')).toBeInTheDocument();
    fireEvent.click(within(confirmModal).getByRole('button', { name: 'إغلاق نافذة الرسالة' }));

    // Error modal with Blocking Dependencies panel appears
    const depPanel = await screen.findByTestId('blocking-dependencies-panel');
    expect(within(depPanel).getByText('وثائق API كمزوّد خدمة')).toBeInTheDocument();
    expect(within(depPanel).getByText('تحصيل ← الكريمي (مجموعة api البنوك)')).toBeInTheDocument();

    // Click direct navigation button to open UI-21 (API Documents)
    const openScreenBtn = within(depPanel).getByRole('button', { name: /فتح شاشة وثائق API/ });
    fireEvent.click(openScreenBtn);

    // Modal closes and API Documents screen loads automatically
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('تحصيل ← الكريمي (مجموعة api البنوك)')).toBeInTheDocument();
  });
});
