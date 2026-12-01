import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiDocumentsPage } from '../components/documents/ApiDocumentsPage';
import * as api from '../api/documentsAndIntegrationsApi';

vi.mock('../api/documentsAndIntegrationsApi');

const document: api.ApiDocumentItem = {
  id: 'doc-access', derivedTitle: 'وثيقة تجريبية', providerKind: 'INTERNAL',
  providerName: 'مزود تجريبي', consumerKind: 'CONSUMER_ENTITY', consumerName: 'مستهلك تجريبي',
  apiGroupId: 'group', apiGroupName: 'مجموعة تجريبية',
  requirementTemplateId: 'template', requirementTemplateName: 'قالب',
  approvalRouteId: 'route', approvalRouteName: 'مسار',
  changePolicyId: 'policy', changePolicyName: 'سياسة',
  publicationOption: 'MANUAL', state: 'ACTIVE', createdBy: 'creator',
  createdByName: 'منشئ تجريبي', createdAt: '2026-12-01T00:00:00Z',
  hasIntegration: false, assignedDevelopers: [], myDocumentPermissions: ['doc.view', 'doc.access.manage'],
};
const matrix: api.DocumentAccessMatrixResponse = {
  documentId: document.id, derivedTitle: document.derivedTitle, apiGroupName: document.apiGroupName,
  createdBy: 'creator', createdByName: 'منشئ تجريبي',
  permissions: [{ id: 'permission', code: 'doc.view', actionKey: 'view', labelAr: 'عرض الوثيقة', labelEn: 'View document' }],
  roles: [{ roleId: 'role', roleName: 'دور تجريبي', isActive: true, decisions: { 'doc.view': 'GRANT' } }],
  users: [],
};
const general = ['api_documents.view', 'documents.permissions.view', 'documents.permissions.manage'];
const expired = vi.fn();
function mount(permissions = general) {
  render(<ApiDocumentsPage lang="ar" permissions={permissions} onSessionExpired={expired} />);
}

describe('Document ACL entry from the API documents list', () => {
  beforeEach(() => {
    vi.mocked(api.listApiDocuments).mockResolvedValue({ items: [document], totalCount: 1, page: 1, pageSize: 10, totalPages: 1 });
    vi.mocked(api.getDocumentLookups).mockResolvedValue({
      internalProviders: [], externalProviders: [], consumerCompanySystems: [], consumerEntities: [],
      apiGroups: [], requirementTemplates: [], approvalRoutes: [], changePolicies: [], activeUsers: [],
    });
    vi.mocked(api.getDocumentAccessMatrix).mockResolvedValue(matrix);
    vi.mocked(api.replaceDocumentAccessMatrix).mockResolvedValue(matrix);
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('opens the selected document ACL, saves through confirmation and returns to the list', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'إدارة الوصول' }));
    expect(await screen.findByRole('heading', { name: /صلاحيات الوصول للوثيقة: وثيقة تجريبية/ })).toBeVisible();
    expect(api.getDocumentAccessMatrix).toHaveBeenCalledWith('doc-access', 'ar');
    expect(screen.getByLabelText('دور تجريبي — عرض الوثيقة')).toBeChecked();
    fireEvent.click(screen.getByLabelText('دور تجريبي — عرض الوثيقة'));
    fireEvent.click(screen.getByRole('button', { name: 'حفظ صلاحيات الوثيقة' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'إغلاق نافذة الرسالة' }));
    await waitFor(() => expect(api.replaceDocumentAccessMatrix).toHaveBeenCalledWith(
      'doc-access', { rolePermissions: [{ roleId: 'role', permissionCode: 'doc.view', decision: 'REVOKE' }], userPermissions: [] }, 'ar'
    ));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'إغلاق نافذة الرسالة' }));
    fireEvent.click(screen.getByRole('button', { name: 'العودة إلى قائمة الوثائق' }));
    expect(await screen.findByRole('button', { name: 'إدارة الوصول' })).toBeVisible();
  });

  it('opens as read only without the general management permission', async () => {
    mount(['api_documents.view', 'documents.permissions.view']);
    fireEvent.click(await screen.findByRole('button', { name: 'إدارة الوصول' }));
    expect(await screen.findByLabelText('دور تجريبي — عرض الوثيقة')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'حفظ صلاحيات الوثيقة' })).not.toBeInTheDocument();
  });

  it('hides the entry without the document access-management permission', async () => {
    vi.mocked(api.listApiDocuments).mockResolvedValue({ items: [{ ...document, myDocumentPermissions: ['doc.view'] }], totalCount: 1, page: 1, pageSize: 10, totalPages: 1 });
    mount();
    await screen.findByText('وثيقة تجريبية');
    expect(screen.queryByRole('button', { name: 'إدارة الوصول' })).not.toBeInTheDocument();
  });

  it('hides the entry without the general ACL-view permission', async () => {
    mount(['api_documents.view']);
    await screen.findByText('وثيقة تجريبية');
    expect(screen.queryByRole('button', { name: 'إدارة الوصول' })).not.toBeInTheDocument();
  });
});
