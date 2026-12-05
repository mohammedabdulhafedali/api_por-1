import { fetchCsrfToken } from './authApi';
import { AppLanguage } from '../constants/uiBaseline';

async function ensureOk<T>(res: Response, lang: AppLanguage): Promise<T> {
  if (!res.ok) {
    let detail = lang === 'ar' ? 'تعذر تحميل دليل التوثيق.' : 'Failed to load documentation guide.';
    try {
      const problem = await res.json();
      if (problem && typeof problem.detail === 'string' && problem.detail.trim()) {
        detail = problem.detail;
      } else if (problem && typeof problem.title === 'string' && problem.title.trim()) {
        detail = problem.title;
      }
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export interface DocumentationGuideDocumentOption {
  id: string;
  derivedTitle: string;
  derivedTitleEn: string;
  apiGroupName: string;
  apiGroupNameEn: string;
  state: string;
}

export interface DocumentationGuideFileRule {
  fileTypeId: string;
  catalogCode: string;
  displayName: string;
  displayNameEn: string;
  requirementMode: string;
  minCount: number;
  maxCount: number;
  maxSizeBytes: number;
  extensions: string[];
}

export interface DocumentationGuideRouteStage {
  position: number;
  stageName: string;
  stageNameEn: string;
  roleName: string;
  roleNameEn: string;
  isFinalStage: boolean;
}

export interface DocumentationGuideChangeType {
  id: string;
  name: string;
  nameEn: string;
  routeName: string;
  routeNameEn: string;
}

export interface DocumentationGuideDocumentContext {
  documentId: string;
  derivedTitle: string;
  derivedTitleEn: string;
  requirementTemplateName: string;
  requirementTemplateNameEn: string;
  fileRules: DocumentationGuideFileRule[];
  approvalRouteName: string;
  approvalRouteNameEn: string;
  approvalStages: DocumentationGuideRouteStage[];
  changePolicyName: string;
  changePolicyNameEn: string;
  changeTypes: DocumentationGuideChangeType[];
}

export interface DocumentationGuideTemplate {
  key: string;
  fileName: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  sizeBytes: number;
}

export interface DocumentationGuideResponse {
  steps: GuideItem[];
  authorizedDocuments: DocumentationGuideDocumentOption[];
  selectedDocumentId?: string | null;
  documentContext?: DocumentationGuideDocumentContext | null;
  templates: DocumentationGuideTemplate[];
  traceId: string;
}

export async function getDocumentationGuide(
  documentId: string | null | undefined,
  lang: AppLanguage
): Promise<DocumentationGuideResponse> {
  const qs = documentId ? `?documentId=${encodeURIComponent(documentId)}` : '';
  const res = await fetch(`/api/v1/documentation-guide${qs}`, {
    method: 'GET',
    credentials: 'include',
    headers: { 'Accept-Language': lang },
  });
  return ensureOk<DocumentationGuideResponse>(res, lang);
}

export function getDocumentationGuideTemplateDownloadUrl(templateKey: string): string {
  return `/api/v1/documentation-guide/templates/${encodeURIComponent(templateKey)}/download`;
}

export async function fetchDocumentationGuideTemplateBuffer(
  templateKey: string,
  lang: AppLanguage
): Promise<ArrayBuffer> {
  const res = await fetch(
    `/api/v1/documentation-guide/templates/${encodeURIComponent(templateKey)}/download?preview=true`,
    {
      method: 'GET',
      credentials: 'include',
      headers: { 'Accept-Language': lang },
    }
  );
  if (!res.ok) {
    await ensureOk<unknown>(res, lang);
  }
  return res.arrayBuffer();
}

export interface GuideItem {
  key: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  visible: boolean;
  templates?: boolean;
  source?: string;
}
export interface GuideContent { steps: GuideItem[]; templates: GuideItem[] }
export interface GuideEditorState { revision: number; content: GuideContent; hasDraft: boolean; canRollback: boolean }

export async function guideEditorRequest<T>(lang: AppLanguage, action = '', payload?: object): Promise<T> {
  const headers: Record<string, string> = { 'Accept-Language': lang };
  let body: BodyInit | undefined;
  if (payload) {
    const csrf = await fetchCsrfToken(lang);
    headers[csrf.headerName] = csrf.token;
    if (payload instanceof FormData) body = payload;
    else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(payload);
    }
  }
  const res = await fetch('/api/v1/documentation-guide/editor/' + action, {
    method: payload ? 'POST' : 'GET', credentials: 'include', headers, body,
  });
  return ensureOk<T>(res, lang);
}
