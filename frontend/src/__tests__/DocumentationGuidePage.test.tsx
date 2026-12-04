import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentationGuidePage } from '../components/guide/DocumentationGuidePage';
import * as api from '../api/documentationGuideApi';
import * as files from '../api/versionsFilesApi';

vi.mock('../api/documentationGuideApi');
vi.mock('../api/versionsFilesApi');
vi.mock('docx-preview', () => ({ renderAsync: vi.fn().mockResolvedValue(undefined) }));

const templates = ['short', 'structured', 'example', 'blank'].map(key => ({
  key, fileName: `${key}.docx`, titleAr: key, titleEn: key,
  descriptionAr: key, descriptionEn: key, sizeBytes: 100,
}));
const steps = [{ key: 'files', titleAr: 'القوالب', titleEn: 'Templates', bodyAr: '', bodyEn: '', visible: true, templates: true }];
const documents = ['a', 'b'].map(id => ({
  id, derivedTitle: `وثيقة ${id}`, derivedTitleEn: `Document ${id}`,
  apiGroupName: 'مجموعة', apiGroupNameEn: 'Group', state: 'ACTIVE',
}));
function response(id: string) {
  return {
    authorizedDocuments: documents, selectedDocumentId: id, templates, steps, traceId: 'test',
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
    vi.mocked(files.downloadBinaryFileVerified).mockResolvedValue({ filename: "short.docx" });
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
      authorizedDocuments: [], selectedDocumentId: null, documentContext: null, templates, steps, traceId: 'test',
    });
    render(<DocumentationGuidePage lang="en" />);
    expect(screen.queryByText('Manage guide')).toBeNull();
    expect(await screen.findByText(/No API documents are currently visible/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Preview' })).toHaveLength(4);
  });
});

it('saves a manager edit as a draft before publishing', async () => {
  vi.mocked(api.getDocumentationGuide).mockResolvedValue(response('a'));
  const editor = { revision: 1, content: { steps, templates: [] }, hasDraft: false, canRollback: false };
  const changed = { ...steps[0], titleEn: 'Updated instructions' };
  const draft = { ...editor, revision: 2, content: { steps: [changed], templates: [] }, hasDraft: true };
  vi.mocked(api.guideEditorRequest).mockResolvedValueOnce(editor).mockResolvedValueOnce(draft)
    .mockResolvedValueOnce({ ...draft, revision: 3, hasDraft: false, canRollback: true });
  render(<DocumentationGuidePage lang="en" canManage />);
  fireEvent.click(await screen.findByText('Manage guide'));
  fireEvent.click(await screen.findByText('1. Templates'));
  fireEvent.change(screen.getByLabelText('English title'), { target: { value: changed.titleEn } });
  expect(screen.getByText('Publish draft')).toBeDisabled();
  fireEvent.click(screen.getByText('Save draft'));
  await screen.findByText('Draft saved.');
  expect(api.guideEditorRequest).toHaveBeenCalledWith('en', 'draft', { revision: 1, content: draft.content });
  fireEvent.click(screen.getByText('Publish draft'));
  await screen.findByText('Published guide updated.');
  expect(api.guideEditorRequest).toHaveBeenCalledWith('en', 'publish', { revision: 2, content: undefined });
});
