import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiDocumentsPage } from '../components/documents/ApiDocumentsPage';
import { IntegrationsPage } from '../components/integrations/IntegrationsPage';

describe('Permission Unification (Admin-only ACL + no assigned-developer gates)', () => {
  beforeEach(() => {
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('ApiDocumentsPage hides Access Control (الصلاحيات) and Developers (المطورون) controls', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/api-documents/lookups')) {
        return new Response(
          JSON.stringify({
            internalProviders: [{ id: 'sys-1', name: 'Billing', subtitle: null }],
            externalProviders: [],
            consumerCompanySystems: [],
            consumerEntities: [{ id: 'ent-1', name: 'Partner', subtitle: null }],
            apiGroups: [{ id: 'grp-1', name: 'Payments', subtitle: null }],
            requirementTemplates: [{ id: 'tpl-1', name: 'OpenAPI', subtitle: null }],
            approvalRoutes: [{ id: 'rt-1', name: 'Default Route', subtitle: null }],
            changePolicies: [{ id: 'cp-1', name: 'Standard Policy', subtitle: null }],
            activeUsers: [{ id: 'u-1', name: 'Ali Dev', subtitle: 'ali@example.test' }],
          }),
          { status: 200 }
        );
      }
      if (url.startsWith('/api/v1/api-documents?')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'doc-1',
                derivedTitle: 'Billing ← Partner',
                providerKind: 'INTERNAL',
                providerInternalSystemId: 'sys-1',
                providerExternalSystemId: null,
                providerName: 'Billing',
                consumerKind: 'CONSUMER_ENTITY',
                consumerCompanySystemId: null,
                consumerEntityId: 'ent-1',
                consumerName: 'Partner',
                apiGroupId: 'grp-1',
                apiGroupName: 'Payments',
                requirementTemplateId: 'tpl-1',
                requirementTemplateName: 'OpenAPI',
                approvalRouteId: 'rt-1',
                approvalRouteName: 'Default Route',
                changePolicyId: 'cp-1',
                changePolicyName: 'Standard Policy',
                publicationOption: 'MANUAL',
                state: 'ACTIVE',
                createdBy: 'u-1',
                createdByName: 'Admin',
                createdAt: '2026-11-28T10:00:00Z',
                hasIntegration: false,
                integrationId: null,
                integrationReferenceCode: null,
                assignedDevelopers: [],
                myDocumentPermissions: ['doc.view', 'doc.edit', 'doc.delete', 'doc.access.manage', 'doc.assign'],
              },
            ],
            page: 1,
            pageSize: 10,
            totalCount: 1,
            totalPages: 1,
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(
      <ApiDocumentsPage
        lang="ar"
        permissions={[
          'api_documents.view',
          'api_documents.create',
          'api_documents.edit',
          'api_documents.delete',
          'api_documents.assign_developer',
          'documents.permissions.view',
          'documents.permissions.manage',
        ]}
        onSessionExpired={vi.fn()}
      />
    );

    expect(await screen.findByText('Billing ← Partner')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'المطورون' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'الصلاحيات' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'المطورون' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'إضافة وثيقة API' }));
    expect(await screen.findByText(/عنوان الوثيقة/)).toBeInTheDocument();
    expect(screen.queryByText('المطورون المكلّفون')).not.toBeInTheDocument();
  });

  it('IntegrationsPage removes developer scope filter, column, button, and opens details on Files tab', async () => {
    const summary = {
      id: 'int-1',
      documentId: 'doc-1',
      referenceCode: 'INT-001',
      derivedTitle: 'Billing ← Partner',
      providerKind: 'INTERNAL',
      providerName: 'Billing',
      consumerKind: 'CONSUMER_ENTITY',
      consumerName: 'Partner',
      apiGroupId: 'grp-1',
      apiGroupName: 'Payments',
      requirementTemplateName: 'OpenAPI',
      approvalRouteName: 'Default Route',
      changePolicyName: 'Standard Policy',
      publicationOption: 'MANUAL',
      documentState: 'ACTIVE',
      createdBy: 'u-1',
      createdByName: 'Admin',
      createdAt: '2026-11-28T10:00:00Z',
      versionsCount: 0,
      isCurrentUserAssignedDeveloper: false,
      assignedDevelopers: [],
      myDocumentPermissions: ['doc.view', 'doc.assign', 'doc.manage_integration'],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/integrations/eligible-documents')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.startsWith('/api/v1/integrations?')) {
        return new Response(
          JSON.stringify({ items: [summary], page: 1, pageSize: 10, totalCount: 1, totalPages: 1 }),
          { status: 200 }
        );
      }
      if (url === '/api/v1/integrations/int-1') {
        return new Response(
          JSON.stringify({
            summary,
            documentDevelopers: [],
            requirementRules: [
              {
                fileTypeId: 'ft-1',
                fileTypeName: 'مواصفة OpenAPI',
                catalogCode: 'OPENAPI',
                extensions: ['.yaml'],
                requirementMode: 'REQUIRED',
                minCount: 1,
                maxCount: 1,
              },
            ],
            approvalStages: [],
            allowedChangeTypes: [],
            revisionsCount: 0,
            changeRequestsCount: 0,
            publicationsCount: 0,
            recentAuditEvents: [],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/files-workspace')) {
        return new Response(
          JSON.stringify({
            integrationId: 'int-1',
            documentId: 'doc-1',
            referenceCode: 'INT-001',
            derivedTitle: 'Billing ← Partner',
            canCreateDraftRevision: true,
            canUploadFiles: true,
            canDeleteFiles: true,
            canDownloadFiles: true,
            isCurrentUserAssignedDeveloper: false,
            scannerConfigured: false,
            scannerSummaryAr: '',
            scannerSummaryEn: '',
            versions: [],
            selectedVersionId: null,
            revisions: [],
            selectedRevision: null,
            files: [],
            approvedChangeRequests: [],
            wordDerivatives: [],
            canSubmitRevision: false,
            canCreateWorkingCopy: false,
            canRescanFiles: false,
            canGenerateWordDerivatives: false,
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(
      <IntegrationsPage
        lang="ar"
        permissions={[
          'integrations.view',
          'integrations.create',
          'integrations.assign_developer',
          'files.view',
        ]}
        onSessionExpired={vi.fn()}
      />
    );

    expect(await screen.findByText('Billing ← Partner')).toBeInTheDocument();
    expect(screen.queryByText('INT-001')).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'الرمز المرجعي' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'المطورون' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'المطورون' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('تصفية حسب نطاق التكليف')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'التفاصيل' }));
    expect(await screen.findByText('مواصفة OpenAPI')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'المطورون والنطاق' })).not.toBeInTheDocument();
    expect(screen.queryByText('عرض فقط')).not.toBeInTheDocument();
    expect(screen.queryByText('مكلّف كمطوّر')).not.toBeInTheDocument();
  });
});
