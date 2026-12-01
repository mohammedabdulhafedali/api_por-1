import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as workflows from '../api/workflowsApi';
import { DecisionAttachmentHistory, DecisionAttachmentList, DecisionAttachmentPicker } from '../components/integrations/DecisionAttachments';

const types = [{ id: 'type-md', name: 'ملاحظات المراجعة', maxSizeBytes: 10000, extensions: ['md'] }];
function Picker({ error = vi.fn() }: { error?: (message: string) => void }) {
  const [value, setValue] = useState<workflows.DecisionUpload[]>([]);
  return <DecisionAttachmentPicker runId="run-1" lang="ar" value={value} onChange={setValue} disabled={false} onError={error} />;
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Optional decision attachments', () => {
  it('does not require attachments or load file types until the reviewer chooses to attach files', async () => {
    const get = vi.spyOn(workflows, 'getDecisionAttachmentTypes').mockResolvedValue(types);
    render(<Picker />);
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'إرفاق ملفات — اختياري' }));
    expect(await screen.findByRole('option', { name: 'ملاحظات المراجعة' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('اختر ملفات'), { target: { files: [new File(['# Review'], 'notes.md')] } });
    expect(screen.getByText('notes.md')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'إزالة المرفق: notes.md' }));
    expect(screen.queryByText('notes.md')).not.toBeInTheDocument();
  });

  it('rejects empty or oversized selections before adding them and allows retry after type loading fails', async () => {
    const error = vi.fn();
    vi.spyOn(workflows, 'getDecisionAttachmentTypes').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(types);
    render(<Picker error={error} />);
    fireEvent.click(screen.getByRole('button', { name: 'إرفاق ملفات — اختياري' }));
    fireEvent.click(await screen.findByRole('button', { name: 'إعادة المحاولة' }));
    await screen.findByRole('option', { name: 'ملاحظات المراجعة' });
    fireEvent.change(screen.getByLabelText('اختر ملفات'), { target: { files: [new File([], 'empty.md')] } });
    expect(error).toHaveBeenCalled();
    expect(screen.queryByText('empty.md')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('اختر ملفات'), { target: { files: Array.from({ length: 11 }, (_, i) => new File(['note'], `note${i}.md`)) } });
    expect(error).toHaveBeenLastCalledWith('أقصى عدد للمرفقات 10 وبإجمالي 100 ميجابايت.');
  });

  it('keeps the JSON decision contract when no files are selected', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ token: 'csrf-test', headerName: 'X-CSRF-TOKEN' })));
    vi.stubGlobal('fetch', fetch);
    await workflows.submitWorkflowStageDecision('run', 'stage', { decision: 'APPROVE', notes: 'reviewed', attachments: [] }, 'ar');
    const [url, request] = fetch.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/workflows/run/stages/stage/decisions');
    expect(JSON.parse(String(request.body))).toEqual({ decision: 'APPROVE', notes: 'reviewed' });
    expect((request.headers as Record<string, string>)['X-CSRF-TOKEN']).toBe('csrf-test');
  });

  it.each(['APPROVE', 'RETURN', 'REJECT'] as const)('sends %s, notes, types and file bytes in one authenticated multipart request', async decision => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ token: 'csrf-test', headerName: 'X-CSRF-TOKEN' })));
    vi.stubGlobal('fetch', fetch);
    await workflows.submitWorkflowStageDecision('run', 'stage', { decision, notes: 'notes',
      attachments: [{ fileTypeId: 'type-md', file: new File(['review'], 'review.md') }] }, 'en');
    const [url, request] = fetch.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toContain('/decisions-with-files');
    const form = request.body as FormData;
    expect(form.get('decision')).toBe(decision);
    expect(form.get('notes')).toBe('notes');
    expect(form.get('fileTypeIds')).toBe('type-md');
    expect((form.get('files') as File).name).toBe('review.md');
    expect((request.headers as Record<string, string>)['Content-Type']).toBeUndefined();
    expect(request.credentials).toBe('include');
  });

  it('shows pending files without a download action and refreshes their decision after rescan', async () => {
    const refresh = vi.fn();
    vi.spyOn(workflows, 'rescanDecisionAttachment').mockResolvedValue({ id: 'file', fileTypeId: 'md', fileTypeName: 'Markdown',
      originalName: 'review.md', sizeBytes: 10, sha256: 'abc', scanStatus: 'CLEAN', canDownload: true, canRescan: false });
    render(<DecisionAttachmentList runId="run" decisionId="decision" lang="ar" onError={vi.fn()} onRescanned={refresh}
      attachments={[{ id: 'file', fileTypeId: 'md', fileTypeName: 'Markdown', originalName: 'review.md',
        sizeBytes: 10, sha256: 'abc', scanStatus: 'PENDING_SCAN', canDownload: false, canRescan: true }]} />);
    expect(screen.queryByRole('button', { name: 'تنزيل' })).not.toBeInTheDocument();
    expect(screen.getByText(/بانتظار الفحص الأمني/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'إعادة الفحص' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(workflows.rescanDecisionAttachment).toHaveBeenCalledWith('run', 'decision', 'file', 'ar');
  });

  it('loads historical attachments for the correct run only when the history section is expanded', async () => {
    const history = vi.spyOn(workflows, 'getWorkflowHistory').mockResolvedValue({ runId: 'run', entries: [{ runId: 'previous-run', stageId: 'stage',
      stagePosition: 1, stageNameSnapshot: 'مراجعة تجريبية', responsibleRoleName: 'مراجع', runStatus: 'RETURNED', runStartedAt: '',
      decision: { id: 'decision', runStageId: 'stage', actorUserId: 'reviewer', actorUserName: 'مراجع تجريبي', decision: 'RETURN', decidedAt: '',
        attachments: [{ id: 'attachment', fileTypeId: 'md', fileTypeName: 'Markdown', originalName: 'feedback.md', sizeBytes: 10,
          sha256: 'abc', scanStatus: 'CLEAN', canDownload: false, canRescan: false }] } }] });
    render(<DecisionAttachmentHistory runId="run" lang="ar" onError={vi.fn()} />);
    expect(history).not.toHaveBeenCalled();
    const disclosure = screen.getByText('مرفقات قرارات المراجعة').closest('details')!;
    disclosure.open = true; fireEvent(disclosure, new Event('toggle'));
    expect(await screen.findByText('feedback.md')).toBeInTheDocument();
    expect(history).toHaveBeenCalledWith('run', 'ar');
  });
});
