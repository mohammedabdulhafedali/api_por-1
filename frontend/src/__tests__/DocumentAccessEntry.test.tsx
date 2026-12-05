import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiDocumentsPage } from '../components/documents/ApiDocumentsPage';
import * as api from '../api/documentsAndIntegrationsApi';

vi.mock('../api/documentsAndIntegrationsApi');
beforeEach(() => {
  vi.mocked(api.listApiDocuments).mockResolvedValue({ items: [{ id: 'doc-demo', derivedTitle: 'وثيقة تجريبية', providerKind: 'INTERNAL', providerName: 'مزود تجريبي', consumerKind: 'CONSUMER_ENTITY', consumerName: 'مستهلك تجريبي', apiGroupId: 'group', apiGroupName: 'مجموعة', requirementTemplateId: 'template', requirementTemplateName: 'قالب', approvalRouteId: 'route', approvalRouteName: 'مسار', changePolicyId: 'policy', changePolicyName: 'سياسة', publicationOption: 'MANUAL', state: 'ACTIVE', createdBy: 'demo', createdByName: 'مستخدم تجريبي', createdAt: '2026-12-01T00:00:00Z', hasIntegration: false, assignedDevelopers: [], myDocumentPermissions: ['doc.view', 'doc.manage_permissions'] }], totalCount: 1, page: 1, pageSize: 10, totalPages: 1 });
  vi.mocked(api.getDocumentLookups).mockResolvedValue({ internalProviders: [], externalProviders: [], consumerCompanySystems: [], consumerEntities: [], apiGroups: [], requirementTemplates: [], approvalRoutes: [], changePolicies: [], activeUsers: [] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it.each([
  ['api_documents.view'],
  ['api_documents.view', 'documents.permissions.view', 'documents.permissions.manage'],
])('keeps document ACL editing in the unified permissions editor for %j', async (...permissions) => {
  render(<ApiDocumentsPage lang="ar" permissions={permissions} onSessionExpired={vi.fn()} />);
  expect(await screen.findByText('وثيقة تجريبية')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'إدارة الوصول' })).not.toBeInTheDocument();
  expect(api.getDocumentAccessMatrix).not.toHaveBeenCalled();
  expect(api.replaceDocumentAccessMatrix).not.toHaveBeenCalled();
});
