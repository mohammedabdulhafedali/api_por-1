import { AppLanguage } from '../constants/uiBaseline';

export interface RoleSummary {
  id: string;
  name: string;
  nameEn?: string;
}

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  fullNameEn?: string;
  username?: string;
  email: string;
  isActive: boolean;
  consumerEntityId?: string | null;
  authProvider: string;
  roles: RoleSummary[];
  permissions: string[];
  traceId?: string;
}

const ARABIC_CHARS_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const LATIN_LETTER_REGEX = /[A-Za-z]/;

export function stripArabicChars(value: string): string {
  return value.replace(ARABIC_CHARS_REGEX, '');
}

export function validateEnglishName(value: string, lang: AppLanguage): string | undefined {
  if (ARABIC_CHARS_REGEX.test(value)) {
    ARABIC_CHARS_REGEX.lastIndex = 0;
    return lang === 'ar'
      ? 'هذا الحقل مخصص للغة الإنجليزية فقط ولا يقبل الحروف العربية.'
      : 'This field accepts English characters only (Arabic characters are not allowed).';
  }
  const trimmed = value.trim();
  if (trimmed.length < 2) {
    return lang === 'ar'
      ? 'يرجى إدخال الاسم بالإنجليزية (حرفان على الأقل).'
      : 'English name is required (at least 2 characters).';
  }
  if (!LATIN_LETTER_REGEX.test(trimmed)) {
    return lang === 'ar'
      ? 'يجب أن يحتوي الاسم الإنجليزي على حروف إنجليزية (A-Z).'
      : 'English name must contain English letters (A-Z).';
  }
  return undefined;
}

export function pickLocalized(
  lang: AppLanguage,
  ar?: string | null,
  en?: string | null
): string {
  if (lang === 'en') {
    return (en && en.trim()) || (ar && ar.trim()) || '—';
  }
  return (ar && ar.trim()) || (en && en.trim()) || '—';
}

export interface CsrfTokenPayload {
  token: string;
  headerName: string;
}

export interface BlockingDependencyGroup {
  kindCode: string;
  labelAr: string;
  labelEn: string;
  screenNavId?: string | null;
  screenLabelAr?: string | null;
  screenLabelEn?: string | null;
  totalCount: number;
  items: string[];
}

function extractBlockingDependencies(rawDetails: unknown): BlockingDependencyGroup[] | undefined {
  if (!rawDetails || typeof rawDetails !== 'object') {
    return undefined;
  }
  const candidate = (rawDetails as Record<string, unknown>).blockingDependencies;
  if (!Array.isArray(candidate) || candidate.length === 0) {
    return undefined;
  }
  const valid = candidate
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      kindCode: typeof entry.kindCode === 'string' ? entry.kindCode : 'LINKED',
      labelAr: typeof entry.labelAr === 'string' ? entry.labelAr : 'ارتباطات نشطة',
      labelEn: typeof entry.labelEn === 'string' ? entry.labelEn : 'Active Links',
      screenNavId: typeof entry.screenNavId === 'string' ? entry.screenNavId : null,
      screenLabelAr: typeof entry.screenLabelAr === 'string' ? entry.screenLabelAr : null,
      screenLabelEn: typeof entry.screenLabelEn === 'string' ? entry.screenLabelEn : null,
      totalCount: typeof entry.totalCount === 'number' ? entry.totalCount : 0,
      items: Array.isArray(entry.items)
        ? entry.items.filter((x): x is string => typeof x === 'string')
        : [],
    }))
    .filter((group) => group.totalCount > 0 || group.items.length > 0);

  return valid.length > 0 ? valid : undefined;
}

export class ApiProblemError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly title: string;
  public readonly details?: Record<string, string[] | string>;
  public readonly blockingDependencies?: BlockingDependencyGroup[];
  public readonly traceId?: string;

  constructor(params: {
    status: number;
    code: string;
    title: string;
    message: string;
    details?: Record<string, string[] | string>;
    blockingDependencies?: BlockingDependencyGroup[];
    traceId?: string;
  }) {
    super(params.message);
    this.name = 'ApiProblemError';
    this.status = params.status;
    this.code = params.code;
    this.title = params.title;
    this.details = params.details;
    this.blockingDependencies = params.blockingDependencies;
    this.traceId = params.traceId;
  }
}

export async function parseProblemError(response: Response, lang: AppLanguage): Promise<ApiProblemError> {
  const fallbackTitle = lang === 'ar' ? 'تعذر إتمام العملية' : 'Request Failed';
  const fallbackMsg =
    lang === 'ar'
      ? 'حدث خطأ أثناء التواصل مع الخادم.'
      : 'An error occurred while communicating with the server.';

  try {
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('json')) {
      const body = (await response.json()) as Record<string, unknown>;
      return new ApiProblemError({
        status: response.status,
        code: typeof body.code === 'string' ? body.code : `HTTP_${response.status}`,
        title: typeof body.title === 'string' ? body.title : fallbackTitle,
        message:
          typeof body.message === 'string'
            ? body.message
            : typeof body.detail === 'string'
              ? body.detail
              : fallbackMsg,
        details:
          body.details && typeof body.details === 'object'
            ? (body.details as Record<string, string[] | string>)
            : undefined,
        blockingDependencies: extractBlockingDependencies(body.details),
        traceId: typeof body.traceId === 'string' ? body.traceId : undefined,
      });
    }
  } catch {
    // Ignore malformed error body
  }

  return new ApiProblemError({
    status: response.status,
    code: `HTTP_${response.status}`,
    title: fallbackTitle,
    message: fallbackMsg,
  });
}

export async function fetchCsrfToken(lang: AppLanguage): Promise<CsrfTokenPayload> {
  const response = await fetch('/api/v1/auth/csrf', {
    method: 'GET',
    credentials: 'include',
    headers: {
      'Accept-Language': lang,
    },
  });

  if (!response.ok) {
    throw await parseProblemError(response, lang);
  }

  return (await response.json()) as CsrfTokenPayload;
}

export async function fetchCurrentIdentity(lang: AppLanguage): Promise<AuthenticatedUser | null> {
  const response = await fetch('/api/v1/me', {
    method: 'GET',
    credentials: 'include',
    headers: {
      'Accept-Language': lang,
    },
  });

  if (response.status === 401) {
    return null;
  }

  if (!response.ok) {
    throw await parseProblemError(response, lang);
  }

  return (await response.json()) as AuthenticatedUser;
}

export async function updateOwnProfile(
  payload: { fullName: string; fullNameEn?: string; username: string; email: string },
  lang: AppLanguage
): Promise<AuthenticatedUser> {
  const csrf = await fetchCsrfToken(lang);

  const response = await fetch('/api/v1/me', {
    method: 'PATCH',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'Accept-Language': lang,
      [csrf.headerName]: csrf.token,
    },
    body: JSON.stringify({
      fullName: payload.fullName.trim(),
      fullNameEn: payload.fullNameEn?.trim(),
      username: payload.username.trim(),
      email: payload.email.trim(),
    }),
  });

  if (!response.ok) {
    throw await parseProblemError(response, lang);
  }

  return (await response.json()) as AuthenticatedUser;
}

export async function loginWithLocalIdentity(
  username: string,
  password: string,
  lang: AppLanguage
): Promise<AuthenticatedUser> {
  const csrf = await fetchCsrfToken(lang);

  const response = await fetch('/api/v1/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'Accept-Language': lang,
      [csrf.headerName]: csrf.token,
    },
    body: JSON.stringify({ username: username.trim(), password }),
  });

  if (!response.ok) {
    throw await parseProblemError(response, lang);
  }

  return (await response.json()) as AuthenticatedUser;
}

export async function logoutCurrentSession(lang: AppLanguage): Promise<void> {
  const csrf = await fetchCsrfToken(lang);

  const response = await fetch('/api/v1/auth/logout', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Accept-Language': lang,
      [csrf.headerName]: csrf.token,
    },
  });

  if (!response.ok && response.status !== 401) {
    throw await parseProblemError(response, lang);
  }
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string,
  lang: AppLanguage
): Promise<void> {
  const csrf = await fetchCsrfToken(lang);

  const response = await fetch('/api/v1/auth/password/change', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'Accept-Language': lang,
      [csrf.headerName]: csrf.token,
    },
    body: JSON.stringify({ currentPassword, newPassword }),
  });

  if (!response.ok) {
    throw await parseProblemError(response, lang);
  }
}

export async function completePasswordReset(
  email: string,
  token: string,
  newPassword: string,
  lang: AppLanguage
): Promise<void> {
  const csrf = await fetchCsrfToken(lang);

  const response = await fetch('/api/v1/auth/password/reset/complete', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'Accept-Language': lang,
      [csrf.headerName]: csrf.token,
    },
    body: JSON.stringify({
      email: email.trim(),
      token: token.trim(),
      newPassword,
    }),
  });

  if (!response.ok) {
    throw await parseProblemError(response, lang);
  }
}

