import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentationGuidePage } from '../components/guide/DocumentationGuidePage';
import * as api from '../api/documentationGuideApi';
import * as files from '../api/versionsFilesApi';

vi.mock('../api/documentationGuideApi');
vi.mock('../api/versionsFilesApi');
vi.mock('docx-preview', () => ({ renderAsync: vi.fn().mockResolvedValue(undefined) }));

const templates = ['blank', 'example', 'structured', 'short'].map(key => ({
  key, fileName: `${key}.docx`, titleAr: key, titleEn: key,
  descriptionAr: key, descriptionEn: key, sizeBytes: 100,
}));
const documents = ['a', 'b'].map(id => ({
  id, derivedTitle: `وثيقة ${id}`, derivedTitleEn: `Document ${id}`,
  apiGroupName: 'مجموعة', apiGroupNameEn: 'Group', state: 'ACTIVE',
}));
function response(id: string) {
  return {
    authorizedDocuments: documents, selectedDocumentId: id, templates, traceId: 'test',
    documentContext: {
      documentId: id, derivedTitle: id, derivedTitleEn: id,
      requirementTemplateName: 'قالب', requirementTemplateNameEn: 'Template',
      fileRules: [{ fileTypeId: id, catalogCode: id, displayName: `ملف ${id}`,
        displayNameEn: `File ${id}`, requirementMode: 'REQUIRED', minCount: 1,
        maxCount: 1, maxSizeBytes: 1024, extensions: ['.docx'] }],
      approvalRouteName: 'المسار', approvalRouteNameEn: 'Route',
      approvalStages: [{ position: 1, stageName: `مراجعة ${id}`, stageNameEn: id,
        roleName: 'مراجع', roleNameEn: 'Reviewer', isFinalStage: true }],
      changePolicyName: 'السياسة', changePolicyNameEn: 'Policy', changeTypes: [],
    },
  };
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe('Documentation guide', () => {
  it('shows four files, changes document context, and previews and downloads a template', async () => {
    vi.mocked(api.getDocumentationGuide).mockImplementation(async id => response(id || 'a'));
    vi.mocked(api.fetchDocumentationGuideTemplateBuffer).mockResolvedValue(new ArrayBuffer(0));
    vi.mocked(api.getDocumentationGuideTemplateDownloadUrl).mockReturnValue('/template');
    vi.mocked(files.downloadBinaryFileVerified).mockResolvedValue(undefined);
    render(<DocumentationGuidePage lang="ar" />);
    expect(await screen.findByText('ملف a')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'معاينة' })).toHaveLength(4);
    fireEvent.change(screen.getByLabelText('الوثيقة المختارة'), { target: { value: 'b' } });
    expect(await screen.findByText('ملف b')).toBeInTheDocument();
    expect(screen.getByText('مراجعة b', { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'معاينة' })[0]);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(api.fetchDocumentationGuideTemplateBuffer).toHaveBeenCalledWith('short', 'ar'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'تنزيل' }));
    await waitFor(() => expect(files.downloadBinaryFileVerified).toHaveBeenCalledWith('/template', 'short.docx', 'ar'));
  });

  it('keeps the guide available when there are no accessible documents', async () => {
    vi.mocked(api.getDocumentationGuide).mockResolvedValue({
      authorizedDocuments: [], selectedDocumentId: null, documentContext: null, templates, traceId: 'test',
    });
    render(<DocumentationGuidePage lang="en" />);
    expect(await screen.findByText(/No API documents are currently visible/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Preview' })).toHaveLength(4);
  });
});
