import { AppLanguage } from '../constants/uiBaseline';
import { ApiProblemError, fetchCsrfToken, parseProblemError } from './authApi';

export type WorkflowDecisionKind = 'APPROVE' | 'RETURN' | 'REJECT';

export interface WorkflowDecisionItem {
  id: string;
  runStageId: string;
  actorUserId: string;
  actorUserName: string;
  decision: WorkflowDecisionKind | string;
  notes?: string | null;
  decidedAt: string;
  attachments?: DecisionAttachmentItem[];
}

export interface DecisionAttachmentItem {
  id: string; fileTypeId: string; fileTypeName: string; originalName: string;
  sizeBytes: number; sha256: string; scanStatus: string; canDownload: boolean; canRescan: boolean;
}
export interface DecisionAttachmentType {
  id: string; name: string; maxSizeBytes: number; extensions: string[];
}
export interface DecisionUpload { fileTypeId: string; file: File; }

export async function getDecisionAttachmentTypes(runId: string, lang: AppLanguage): Promise<DecisionAttachmentType[]> {
  const res = await fetch(`/api/v1/workflows/${runId}/attachment-types`, {
    credentials: 'include', headers: { 'Accept-Language': lang },
  });
  return ensureOk<DecisionAttachmentType[]>(res, lang);
}

export async function rescanDecisionAttachment(runId: string, decisionId: string, attachmentId: string, lang: AppLanguage): Promise<DecisionAttachmentItem> {
  const csrf = await fetchCsrfToken(lang);
  const res = await fetch(`/api/v1/workflows/${runId}/decisions/${decisionId}/attachments/${attachmentId}/rescan`, {
    method: 'POST', credentials: 'include', headers: { [csrf.headerName]: csrf.token, 'Accept-Language': lang },
  });
  return ensureOk<DecisionAttachmentItem>(res, lang);
}

export function decisionAttachmentDownloadUrl(runId: string, decisionId: string, attachmentId: string): string {
  return `/api/v1/workflows/${runId}/decisions/${decisionId}/attachments/${attachmentId}/download`;
}

export interface WorkflowRunStageItem {
  id: string;
  runId: string;
  position: number;
  stageNameSnapshot: string;
  responsibleRoleIdSnapshot: string;
  responsibleRoleName: string;
  status: string;
  decision?: WorkflowDecisionItem | null;
}

export interface WorkflowRunDetails {
  id: string;
  routeId: string;
  routeName: string;
  revisionId?: string | null;
  changeRequestId?: string | null;
  integrationId: string;
  documentId: string;
  referenceCode: string;
  derivedTitle: string;
  versionLabel?: string | null;
  revisionNumber?: number | null;
  revisionStatus?: string | null;
  status: string;
  submittedBy: string;
  submittedByName: string;
  startedAt: string;
  endedAt?: string | null;
  activeStageId?: string | null;
  activeStageName?: string | null;
  activeStageRoleName?: string | null;
  canCurrentUserDecideActiveStage: boolean;
  allowedDecisions?: WorkflowDecisionKind[];
  stages: WorkflowRunStageItem[];
  traceId?: string;
}

export interface WorkflowInboxItem {
  runId: string;
  stageId: string;
  stagePosition: number;
  stageNameSnapshot: string;
  responsibleRoleIdSnapshot: string;
  responsibleRoleName: string;
  integrationId: string;
  documentId: string;
  referenceCode: string;
  derivedTitle: string;
  revisionId?: string | null;
  changeRequestId?: string | null;
  versionLabel?: string | null;
  revisionNumber?: number | null;
  revisionStatus: string;
  submittedBy: string;
  submittedByName: string;
  startedAt: string;
  canDecide: boolean;
}

export interface WorkflowInboxResponse {
  items: WorkflowInboxItem[];
  traceId?: string;
}

export interface IntegrationWorkflowRunItem {
  runId: string;
  targetKind: 'DOCUMENT_REVISION' | 'CHANGE_REQUEST' | string;
  targetId: string;
  targetLabelAr: string;
  targetLabelEn: string;
  versionLabel?: string | null;
  revisionNumber?: number | null;
  routeId: string;
  routeName: string;
  status: string;
  submittedBy: string;
  submittedByName: string;
  startedAt: string;
  endedAt?: string | null;
  completedStagesCount: number;
  totalStagesCount: number;
  activeStageId?: string | null;
  activeStageName?: string | null;
  activeStageRoleName?: string | null;
  canCurrentUserDecide: boolean;
}

export interface IntegrationWorkflowRunsResponse {
  integrationId: string;
  items: IntegrationWorkflowRunItem[];
  traceId?: string;
}

export interface WorkflowDecisionHistoryEntry {
  runId: string;
  stageId: string;
  stagePosition: number;
  stageNameSnapshot: string;
  responsibleRoleName: string;
  runStatus: string;
  revisionId?: string | null;
  revisionNumber?: number | null;
  runStartedAt: string;
  runEndedAt?: string | null;
  decision: WorkflowDecisionItem;
}

export interface WorkflowHistoryResponse {
  runId: string;
  revisionId?: string | null;
  changeRequestId?: string | null;
  entries: WorkflowDecisionHistoryEntry[];
  traceId?: string;
}

export interface SubmitStageDecisionResponse {
  run: WorkflowRunDetails;
  decision: WorkflowDecisionItem;
  outcomeStatus: string;
  traceId?: string;
}

async function ensureOk<T>(res: Response, lang: AppLanguage): Promise<T> {
  if (!res.ok) {
    throw await parseProblemError(res, lang);
  }
  return (await res.json()) as T;
}

export async function getWorkflowInbox(lang: AppLanguage): Promise<WorkflowInboxResponse> {
  const res = await fetch('/api/v1/workflows/inbox', {
    method: 'GET',
    credentials: 'include',
    headers: { 'Accept-Language': lang },
  });
  return ensureOk<WorkflowInboxResponse>(res, lang);
}

export async function getIntegrationWorkflowRuns(
  integrationId: string,
  lang: AppLanguage
): Promise<IntegrationWorkflowRunsResponse> {
  const res = await fetch(`/api/v1/integrations/${integrationId}/workflows`, {
    method: 'GET',
    credentials: 'include',
    headers: { 'Accept-Language': lang },
  });
  return ensureOk<IntegrationWorkflowRunsResponse>(res, lang);
}

export async function getWorkflowRunDetails(runId: string, lang: AppLanguage): Promise<WorkflowRunDetails> {
  const res = await fetch(`/api/v1/workflows/${runId}`, {
    method: 'GET',
    credentials: 'include',
    headers: { 'Accept-Language': lang },
  });
  return ensureOk<WorkflowRunDetails>(res, lang);
}

export async function getWorkflowHistory(runId: string, lang: AppLanguage): Promise<WorkflowHistoryResponse> {
  const res = await fetch(`/api/v1/workflows/${runId}/history`, {
    method: 'GET',
    credentials: 'include',
    headers: { 'Accept-Language': lang },
  });
  return ensureOk<WorkflowHistoryResponse>(res, lang);
}

export async function submitWorkflowStageDecision(
  runId: string,
  stageId: string,
  payload: { decision: WorkflowDecisionKind; notes?: string | null; attachments?: DecisionUpload[] },
  lang: AppLanguage
): Promise<SubmitStageDecisionResponse> {
  const csrf = await fetchCsrfToken(lang);
  const hasFiles = !!payload.attachments?.length;
  const form = new FormData();
  if (hasFiles) {
    form.append('decision', payload.decision);
    form.append('notes', payload.notes ?? '');
    for (const attachment of payload.attachments ?? []) {
      form.append('fileTypeIds', attachment.fileTypeId);
      form.append('files', attachment.file);
    }
  }
  const res = await fetch(`/api/v1/workflows/${runId}/stages/${stageId}/${hasFiles ? 'decisions-with-files' : 'decisions'}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      ...(!hasFiles ? { 'Content-Type': 'application/json' } : {}),
      [csrf.headerName]: csrf.token,
      'Accept-Language': lang,
    },
    body: hasFiles ? form : JSON.stringify({
      decision: payload.decision,
      notes: payload.notes ?? null,
    }),
  });
  return ensureOk<SubmitStageDecisionResponse>(res, lang);
}

export type { ApiProblemError };
