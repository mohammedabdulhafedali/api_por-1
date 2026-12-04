import { DOCUMENT_SCREEN_GROUPS, DOCUMENT_SCREEN_SECTIONS } from '../../utils/documentPermissionGroups';
import {
  DOCUMENT_PERMISSION_DEPENDENCIES,
  DOCUMENT_TO_SYSTEM_PREREQUISITES,
  SYSTEM_CODE_LABELS_AR,
  SYSTEM_PERMISSION_DEPENDENCIES,
} from '../../utils/permissionPresets';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiProblemError } from '../../api/authApi';
import {
  getGuideVersionOptions,
  updateGuideVersionOptions,
  GuideVersionOption,
  getPermissionsCatalog,
  getRolePermissions,
  getUserPermissionsMatrix,
  PermissionDictionaryItem,
  PermissionsCatalogResult,
  replaceRolePermissions,
  replaceUserPermissionOverrides,
  UserPermissionsMatrixResult,
} from '../../api/permissionsApi';
import {
  AclDecision,
  getSubjectDocumentPermissions,
  patchSubjectDocumentPermissions,
  PermissionSubjectKind,
  SubjectDocumentChange,
  SubjectDocumentPage,
} from '../../api/subjectDocumentPermissionsApi';
import { AppLanguage, UI_STRINGS } from '../../constants/uiBaseline';
import { resolveBulkColumnLabel } from '../../utils/permissionLabels';
import { Button, CentralModalDialog, ErrorState, LoadingState, StandaloneFormPage } from '../ui';
import { PermissionMatrixCell, PermissionMatrixRow, PermissionMatrixTable } from '../ui/PermissionMatrixTable';

const SIDEBAR_GROUP_META: Record<string, { order: number; ar: string; en: string }> = {
  navigation: { order: 1, ar: 'لوحة الداشبورد', en: 'Dashboard' },
  systems: { order: 2, ar: 'الأنظمة والجهات', en: 'Systems & Entities' },
  settings: { order: 3, ar: 'الإعدادات', en: 'Settings' },
  administration: { order: 4, ar: 'الإدارة', en: 'Administration' },
  documents: { order: 5, ar: 'وثائق API', en: 'API Documents' },
  integrations: { order: 6, ar: 'التكاملات', en: 'Integrations' },
  integration_details: { order: 7, ar: 'بيانات التكامل', en: 'Integration Details' },
};

const SIDEBAR_SCREEN_TITLES: Record<string, { ar: string; en: string; groupId?: string }> = {
  'UI-17': { ar: 'لوحة الداشبورد', en: 'Dashboard' },
  'UI-02': { ar: 'الجهات المستهلكة', en: 'Consumer Entities' },
  'UI-03': { ar: 'الأنظمة المزودة', en: 'Provider Systems' },
  'UI-05': { ar: 'مسارات الاعتماد', en: 'Approval Routes' },
  'UI-25-ROLES': { ar: 'الأدوار والصلاحيات', en: 'Roles & Permissions' },
  'UI-25-PERMS': { ar: 'صلاحيات النظام', en: 'System Permissions', groupId: 'administration' },
  'UI-21A': { ar: 'صلاحيات الوثائق', en: 'Document Permissions', groupId: 'administration' },
  'UI-GROUPS': { ar: 'مجموعة واجهات API', en: 'API Interface Groups', groupId: 'documents' },
  'UI-22': { ar: 'التكاملات', en: 'Integrations', groupId: 'integrations' },
  'UI-10-FILES': { ar: 'الملفات', en: 'Files', groupId: 'integration_details' },
  'UI-10-REV': { ar: 'نسخ التوثيق', en: 'Documentation Revisions', groupId: 'integration_details' },
  'UI-12': { ar: 'الإصدارات', en: 'Versions', groupId: 'integration_details' },
  'UI-13': { ar: 'طلبات التغيير', en: 'Change Requests', groupId: 'integration_details' },
  'UI-11': { ar: 'المراجعات والاعتمادات', en: 'Approval Workflows', groupId: 'integration_details' },
  'UI-14': { ar: 'النشر', en: 'Publication Packages', groupId: 'integration_details' },
  'UI-12-USAGE': { ar: 'الإصدار النشط', en: 'Active Consumer Version', groupId: 'integration_details' },
  'UI-GUIDE': { ar: 'دليل الربط', en: 'Integration Guide', groupId: 'integrations' },
};

const RETIRED_SYSTEM_PERMISSION_CODES = new Set([
  'api_documents.assign_developer',
  'integrations.assign_developer',
  'users.password.reset',
]);

const SOURCE_LABELS: Record<string, [string, string]> = {
  ROLE_INHERITED: ['من الأدوار', 'From roles'],
  ROLE_GRANT: ['من الأدوار', 'From roles'],
  ROLE_REVOKE: ['منع من الدور', 'Denied by role'],
  ROLE_REVOKE_CONFLICT: ['منع بين الأدوار', 'Role deny takes precedence'],
  USER_GRANT: ['منح فردي', 'User grant'],
  USER_REVOKE: ['منع فردي', 'User deny'],
  DENIED_DEFAULT: ['غير ممنوح', 'Not granted'],
};

const cellKey = (documentId: string, code: string) => `${documentId}:${code}`;
type Decision = 'GRANT' | 'REVOKE';
interface Modal {
  variant: 'confirm' | 'success' | 'error';
  title: string;
  message: string;
  action?: () => void;
}
interface GeneralData {
  catalog: PermissionsCatalogResult;
  name: string;
  roles: string[];
  inherited: Record<string, boolean>;
  initial: Record<string, Decision | null>;
}

export interface PermissionsEditorPageProps {
  kind: PermissionSubjectKind;
  subjectId: string;
  subjectName?: string;
  lang: AppLanguage;
  actorPermissions: string[];
  onBack: () => void;
  onSessionExpired: () => void;
  onPermissionsChanged?: () => void;
}

export function PermissionsEditorPage({
  kind,
  subjectId,
  subjectName,
  lang,
  actorPermissions,
  onBack,
  onSessionExpired,
  onPermissionsChanged,
}: PermissionsEditorPageProps) {
  const ar = lang === 'ar';
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const [tab, setTab] = useState<'system' | 'documents'>('system');
  const [section, setSection] = useState('systems');
  const [documentGroup, setDocumentGroup] = useState(DOCUMENT_SCREEN_GROUPS[0].id);
  const [search, setSearch] = useState('');
  const [docSearch, setDocSearch] = useState('');
  const [page, setPage] = useState(1);
  const [general, setGeneral] = useState<GeneralData | null>(null);
  const [draft, setDraft] = useState<Record<string, Decision | null>>({});
  const [documents, setDocuments] = useState<SubjectDocumentPage | null>(null);
  const [changes, setChanges] = useState<Record<string, SubjectDocumentChange>>({});
  const [generalLoading, setGeneralLoading] = useState(true);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [documentError, setDocumentError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [docReload, setDocReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<Modal | null>(null);
  const expired = useRef(onSessionExpired);
  useEffect(() => {
    expired.current = onSessionExpired;
  }, [onSessionExpired]);

  const canManageSystem = actorPermissions.includes('permissions.manage');
  const canViewDocuments = actorPermissions.includes('documents.permissions.view');
  const canManageDocuments = actorPermissions.includes('documents.permissions.manage');

  useEffect(() => {
    let active = true;
    setGeneralLoading(true);
    setGeneralError(null);
    const load = async () => {
      try {
        let data: GeneralData;
        if (kind === 'roles') {
          const [catalog, role] = await Promise.all([
            getPermissionsCatalog(lang),
            getRolePermissions(subjectId, lang),
          ]);
          const granted = new Set(role.permissionIds);
          data = {
            catalog,
            name: role.roleName,
            roles: [],
            inherited: {},
            initial: Object.fromEntries(
              catalog.permissions.map((p) => [p.id, granted.has(p.id) ? 'GRANT' : null])
            ),
          };
        } else {
          const user = await getUserPermissionsMatrix(subjectId, lang);
          data = userData(user);
        }
        if (active) {
          setGeneral(data);
          setDraft(data.initial);
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiProblemError && error.status === 401) expired.current();
        setGeneralError(error instanceof Error ? error.message : 'Unable to load permissions');
      } finally {
        if (active) setGeneralLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
    // Labels are bilingual in the response. A language switch must not discard edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, subjectId, reload]);

  useEffect(() => {
    if (tab !== 'documents' || !canViewDocuments) return;
    const controller = new AbortController();
    setDocumentsLoading(true);
    setDocumentError(null);
    const timer = setTimeout(() => {
      void getSubjectDocumentPermissions(kind, subjectId, page, docSearch, lang, controller.signal)
        .then((result) => {
          if (!controller.signal.aborted) setDocuments(result);
        })
        .catch((error) => {
          if (controller.signal.aborted) return;
          if (error instanceof ApiProblemError && error.status === 401) expired.current();
          setDocumentError(error instanceof Error ? error.message : 'Unable to load document permissions');
        })
        .finally(() => {
          if (!controller.signal.aborted) setDocumentsLoading(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // Preserve drafts when switching display language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, subjectId, tab, page, docSearch, docReload, canViewDocuments]);

  const [guideOptions, setGuideOptions] = useState<GuideVersionOption[]>([]);
  const [guideDraft, setGuideDraft] = useState<Record<string, boolean>>({});
  const [guideError, setGuideError] = useState('');
  useEffect(() => {
    let active = true;
    setGuideOptions([]);
    setGuideDraft({});
    setGuideError('');
    if (kind === 'users' && canManageSystem) {
      getGuideVersionOptions(subjectId, lang).then((options) => {
        if (active) setGuideOptions(options);
      }).catch((error: Error) => { if (active) setGuideError(error.message); });
    }
    return () => { active = false; };
  }, [subjectId, kind, lang, canManageSystem]);
  const guideChanges = guideOptions.filter(o => o.apiVersionId in guideDraft && guideDraft[o.apiVersionId] !== o.selected)
    .map(o => ({ ...o, selected: guideDraft[o.apiVersionId] }));
  const systemChanges = Object.keys(draft).filter((id) => draft[id] !== general?.initial[id]).length;
  const documentChanges = Object.keys(changes).length;
  const totalChanges = systemChanges + guideChanges.length + documentChanges;
  const dirty = totalChanges > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const catalog = general?.catalog;

  const permissionById = useMemo(
    () => new Map((catalog?.permissions ?? []).map((p) => [p.id, p])),
    [catalog]
  );
  const permissionByCode = useMemo(
    () =>
      new Map(
        (catalog?.permissions ?? [])
          .filter((p) => p.resource !== 'document')
          .map((p) => [p.code.toLowerCase(), p])
      ),
    [catalog]
  );

  const normalizedScreens = useMemo(
    () =>
      (catalog?.screens ?? []).map((s) => {
        const mapped = SIDEBAR_SCREEN_TITLES[s.id];
        const groupId = mapped?.groupId ?? s.groupId;
        const groupMeta = SIDEBAR_GROUP_META[groupId];
        return {
          ...s,
          groupId,
          groupLabelAr: groupMeta?.ar ?? s.groupLabelAr,
          groupLabelEn: groupMeta?.en ?? s.groupLabelEn,
          titleAr: mapped?.ar ?? s.titleAr,
          titleEn: mapped?.en ?? s.titleEn,
        };
      }),
    [catalog]
  );

  const screenGroupById = useMemo(
    () => new Map(normalizedScreens.map((s) => [s.id, s.groupId])),
    [normalizedScreens]
  );

  const sections = useMemo(() => {
    if (!catalog) return [];
    const result = normalizedScreens.filter((s) =>
      catalog.permissions.some(
        (p) =>
          p.screenId === s.id &&
          p.resource !== 'document' &&
          !RETIRED_SYSTEM_PERMISSION_CODES.has(p.code)
      )
    );
    return result
      .filter((s, index) => result.findIndex((x) => x.groupId === s.groupId) === index)
      .sort(
        (a, b) =>
          (SIDEBAR_GROUP_META[a.groupId]?.order ?? 99) -
          (SIDEBAR_GROUP_META[b.groupId]?.order ?? 99)
      );
  }, [catalog, normalizedScreens]);

  const activeSection = sections.some((s) => s.groupId === section) ? section : sections[0]?.groupId;
  const systemPermissions = (catalog?.permissions ?? [])
    .filter(
      (p) =>
        (screenGroupById.get(p.screenId) ?? p.groupId) === activeSection &&
        p.resource !== 'document' &&
        !RETIRED_SYSTEM_PERMISSION_CODES.has(p.code)
    )
    .map((p) => (p.columnId === 'manage' ? { ...p, columnId: 'edit' } : p));
  const systemColumns = (catalog?.columns ?? []).filter((c) =>
    systemPermissions.some((p) => p.columnId === c.id)
  );

  const globalChecked = (id: string) =>
    draft[id] === 'GRANT' || (draft[id] == null && !!general?.inherited[id]);

  const sourceLabel = (source: string) =>
    kind === 'roles' && source === 'ROLE_GRANT'
      ? t('منح صريح', 'Explicit grant')
      : kind === 'roles' && source === 'ROLE_REVOKE'
        ? t('منع صريح', 'Explicit deny')
        : SOURCE_LABELS[source]?.[ar ? 0 : 1] ?? t('إعداد الدور', 'Role setting');

  const generalCell = (permission: PermissionDictionaryItem): PermissionMatrixCell => {
    const decision = draft[permission.id];
    return {
      id: permission.id,
      checked: globalChecked(permission.id),
      source:
        kind === 'users'
          ? sourceLabel(
            decision === 'GRANT'
              ? 'USER_GRANT'
              : decision === 'REVOKE'
                ? 'USER_REVOKE'
                : general?.inherited[permission.id]
                  ? 'ROLE_INHERITED'
                  : 'DENIED_DEFAULT'
          )
          : undefined,
    };
  };

  const systemRows: PermissionMatrixRow[] = [];
  for (const screen of normalizedScreens) {
    if (
      screen.groupId !== activeSection ||
      !`${screen.titleAr} ${screen.titleEn}`.toLowerCase().includes(search.toLowerCase().trim())
    ) {
      continue;
    }
    const permissions = systemPermissions.filter((p) => p.screenId === screen.id);
    const screenTitle = ar && permissions.some((p) => p.code.startsWith('revisions.'))
      ? 'نسخ التوثيق'
      : ar ? screen.titleAr : screen.titleEn;
    const cells: Record<string, PermissionMatrixCell> = {};
    for (const permission of permissions) {
      if (!systemColumns.some((c) => c.id === permission.columnId)) continue;
      if (cells[permission.columnId]) {
        systemRows.push({
          id: permission.id,
          title: `${screenTitle} (${t('إضافية', 'additional')})`,
          cells: { [permission.columnId]: generalCell(permission) },
        });
      } else {
        cells[permission.columnId] = generalCell(permission);
      }
    }
    if (Object.keys(cells).length) {
      systemRows.push({ id: screen.id, title: screenTitle, cells });
    }
  }

  const group = DOCUMENT_SCREEN_GROUPS.find((g) => g.id === documentGroup) ?? DOCUMENT_SCREEN_GROUPS[0];
  const docColumns = (documents?.permissions ?? []).filter((p) => group.codes.includes(p.code));
  const documentRows: PermissionMatrixRow[] = (documents?.items ?? []).map((row) => ({
    id: row.documentId,
    title: row.title,
    subtitle: row.groupName,
    cells: Object.fromEntries(
      docColumns.map((permission) => {
        const cell = row.cells[permission.code];
        const id = cellKey(row.documentId, permission.code);
        const decision = changes[id] ? changes[id].decision : cell?.decision;
        return [
          permission.code,
          {
            id,
            checked: decision === 'GRANT' || (decision == null && !!cell?.defaultAllowed),
            disabled: !row.canManage,
            source: sourceLabel(
              changes[id]
                ? decision === null
                  ? cell.defaultAllowed
                    ? 'ROLE_INHERITED'
                    : 'DENIED_DEFAULT'
                  : `${kind === 'users' ? 'USER' : 'ROLE'}_${decision}`
                : cell?.source ?? 'DENIED_DEFAULT'
            ),
          },
        ];
      })
    ),
  }));

  function setSystemPermissionIds(ids: string[], checked: boolean) {
    setDraft((previous) => {
      const next = { ...previous };
      const targetIds = new Set(ids);

      if (checked) {
        for (const id of ids) {
          const perm = permissionById.get(id);
          if (!perm) continue;
          const explicitDeps = SYSTEM_PERMISSION_DEPENDENCIES[perm.code.toLowerCase()] ?? [];
          for (const depCode of explicitDeps) {
            const depPerm = permissionByCode.get(depCode);
            if (depPerm) targetIds.add(depPerm.id);
          }
          if (perm.action !== 'view') {
            const viewPerm = permissionByCode.get(`${perm.resource.toLowerCase()}.view`);
            if (viewPerm) targetIds.add(viewPerm.id);
          }
        }
      }

      for (const id of targetIds) {
        next[id] =
          kind === 'roles'
            ? checked
              ? 'GRANT'
              : null
            : checked
              ? general?.inherited[id]
                ? null
                : 'GRANT'
              : general?.inherited[id]
                ? 'REVOKE'
                : null;
      }
      return next;
    });
  }

  function updateDocuments(ids: string[], checked: boolean | null) {
    setChanges((previous) => {
      const next = { ...previous };
      const expandedIds = new Set(ids);

      if (checked === true) {
        for (const id of ids) {
          const [documentId, permissionCode] = id.split(':');
          const deps = DOCUMENT_PERMISSION_DEPENDENCIES[permissionCode] ?? [];
          for (const depCode of deps) {
            const row = documents?.items.find((r) => r.documentId === documentId);
            const depCell = row?.cells[depCode];
            if (!row?.canManage || !depCell) continue;
            const depKey = cellKey(documentId, depCode);
            const currentDecision = next[depKey] ? next[depKey].decision : depCell.decision;
            const alreadyAllowed =
              currentDecision === 'GRANT' || (currentDecision == null && depCell.defaultAllowed);
            if (!alreadyAllowed) {
              expandedIds.add(depKey);
            }
          }
        }
      }

      for (const id of expandedIds) {
        const [documentId, permissionCode] = id.split(':');
        const row = documents?.items.find((r) => r.documentId === documentId);
        const cell = row?.cells[permissionCode];
        if (!row?.canManage || !cell || !canManageDocuments) continue;
        const decision: AclDecision =
          checked === null
            ? null
            : kind === 'roles'
              ? checked
                ? 'GRANT'
                : null
              : checked
                ? cell.defaultAllowed
                  ? null
                  : 'GRANT'
                : cell.defaultAllowed
                  ? 'REVOKE'
                  : null;
        const expectedDecision = previous[id] ? previous[id].expectedDecision : cell.decision;
        if (decision === expectedDecision) delete next[id];
        else next[id] = { documentId, permissionCode, decision, expectedDecision };
      }
      return next;
    });
  }

  // Live cross-tab diagnostic: detect enabled document permissions missing their required system permissions
  const missingSystemPrereqs = useMemo(() => {
    if (!documents?.items.length || !catalog) return [];
    const neededCodes = new Set<string>();
    for (const row of documents.items) {
      for (const [code, cell] of Object.entries(row.cells)) {
        const key = cellKey(row.documentId, code);
        const decision = changes[key] ? changes[key].decision : cell.decision;
        const effectiveAllowed = decision === 'GRANT' || (decision == null && cell.defaultAllowed);
        if (!effectiveAllowed) continue;
        for (const sysCode of DOCUMENT_TO_SYSTEM_PREREQUISITES[code] ?? []) {
          neededCodes.add(sysCode);
        }
      }
    }
    const missing: PermissionDictionaryItem[] = [];
    for (const code of neededCodes) {
      const perm = permissionByCode.get(code.toLowerCase());
      if (!perm) continue;
      const isEnabled = draft[perm.id] === 'GRANT' || (draft[perm.id] == null && !!general?.inherited[perm.id]);
      if (!isEnabled) {
        missing.push(perm);
      }
    }
    return missing;
  }, [catalog, changes, documents, draft, general?.inherited, permissionByCode]);

  function leave() {
    if (!dirty) {
      onBack();
      return;
    }
    setModal({
      variant: 'confirm',
      title: t('تغييرات غير محفوظة', 'Unsaved changes'),
      message: t(
        'هل تريد المغادرة وتجاهل التغييرات غير المحفوظة؟',
        'Leave and discard unsaved changes?'
      ),
      action: onBack,
    });
  }

  async function save() {
    if (saving) return;
    setModal(null);
    setSaving(true);
    try {
      if (systemChanges > 0 && general && canManageSystem) {
        if (kind === 'roles') {
          const result = await replaceRolePermissions(
            subjectId,
            general.catalog.permissions.filter((p) => draft[p.id] === 'GRANT').map((p) => p.id),
            lang
          );
          const granted = new Set(result.permissionIds);
          const initial = Object.fromEntries(
            general.catalog.permissions.map((p) => [p.id, granted.has(p.id) ? ('GRANT' as const) : null])
          );
          setGeneral({ ...general, initial });
          setDraft(initial);
        } else {
          const overrides = Object.entries(draft)
            .filter((pair): pair is [string, Decision] => pair[1] != null)
            .map(([permissionId, decision]) => ({ permissionId, decision }));
          const result = userData(await replaceUserPermissionOverrides(subjectId, overrides, lang));
          setGeneral(result);
          setDraft(result.initial);
        }
      }
      if (documentChanges > 0 && canManageDocuments) {
        await patchSubjectDocumentPermissions(kind, subjectId, Object.values(changes), lang);
        setChanges({});
        setDocReload((x) => x + 1);
      }
      if (guideChanges.length) {
        await updateGuideVersionOptions(subjectId, guideChanges, lang);
        setGuideOptions(guideOptions.map(o => ({ ...o, selected: guideDraft[o.apiVersionId] ?? o.selected })));
        setGuideDraft({});
      }
      onPermissionsChanged?.();
      setModal({
        variant: 'success',
        title: t('تم الحفظ', 'Saved'),
        message: t('تم حفظ تغييرات الصلاحيات وتطبيقها بنجاح.', 'Permission changes have been saved and applied.'),
      });
    } catch (error) {
      if (error instanceof ApiProblemError && error.status === 401) onSessionExpired();
      setModal({
        variant: 'error',
        title: t('تعذر حفظ الصلاحيات', 'Unable to save permissions'),
        message: error instanceof Error ? error.message : t('حاول مرة أخرى.', 'Please retry.'),
      });
    } finally {
      setSaving(false);
    }
  }

  const canEdit =
    ((systemChanges > 0 || guideChanges.length > 0) && canManageSystem && !generalLoading && !generalError) ||
    (documentChanges > 0 && canManageDocuments && !documentsLoading && !documentError && canViewDocuments);

  const tableLabels = {
    rowAll: t('تحديد الصف المعروض', 'Select visible row'),
    columnAll: t('تحديد العمود في النتائج المعروضة', 'Select column on this page'),
    reset: kind === 'users' ? t('حسب الأدوار', 'Use inherited') : t('إلغاء القرار الصريح', 'Clear explicit decision'),
    empty: t('لا توجد نتائج مطابقة.', 'No matching results.'),
  };

  return (
    <>
      <StandaloneFormPage
        formTitle={`${kind === 'roles' ? t('صلاحيات الدور', 'Role permissions') : t('صلاحيات المستخدم', 'User permissions')}: ${general?.name ?? subjectName ?? '…'}`}
        headerContent={
          <div className="permissions-tabs" role="tablist" aria-label={t('نطاق الصلاحيات', 'Permission scope')}>
            {(['system', 'documents'] as const).map((value) => (
              <button
                type="button"
                key={value}
                id={`permissions-${value}-tab`}
                role="tab"
                aria-selected={tab === value}
                aria-controls={`permissions-${value}-panel`}
                disabled={saving}
                onClick={() => setTab(value)}
              >
                {value === 'system' ? t('النظام', 'System') : t('الوثائق', 'Documents')}
                {(value === 'system' ? systemChanges + guideChanges.length : documentChanges) > 0 && (
                  <span className="permissions-change-dot" aria-label={t('تغييرات غير محفوظة', 'Unsaved changes')}>
                    {' '}•
                  </span>
                )}
              </button>
            ))}
          </div>
        }
        backButtonLabel={t('رجوع', 'Back')}
        cancelButtonLabel={t('إلغاء', 'Cancel')}
        submitButtonLabel={t('حفظ', 'Save')}
        isSubmitting={saving}
        submitDisabled={!canEdit || !totalChanges}
        onBack={leave}
        onCancel={leave}
        onSubmit={() => {
          if (!canEdit || !totalChanges) return;
          setModal({
            variant: 'confirm',
            title: t('حفظ الصلاحيات', 'Save permissions'),
            message: t(
              'سيتم حفظ جميع التغييرات وتطبيقها على الصلاحيات. هل تؤكد؟',
              'Save all changes and apply these permission updates?'
            ),
            action: () => void save(),
          });
        }}
      >
        <div className="permissions-editor" aria-busy={saving}>
          <div role="tabpanel" id="permissions-system-panel" aria-labelledby="permissions-system-tab" hidden={tab !== 'system'}>
            {generalLoading ? (
              <LoadingState title={t('جارٍ تحميل الصلاحيات…', 'Loading permissions…')} />
            ) : generalError ? (
              <ErrorState
                title={t('تعذر تحميل الصلاحيات', 'Unable to load permissions')}
                message={generalError}
                retryLabel={t('إعادة المحاولة', 'Retry')}
                onRetry={() => setReload((x) => x + 1)}
              />
            ) : (
              <>
                <div className="permissions-controls">
                  <div className="permissions-groups" aria-label={t('أقسام النظام', 'System sections')}>
                    {sections.map((s) => (
                      <button
                        type="button"
                        key={s.groupId}
                        aria-pressed={activeSection === s.groupId}
                        disabled={saving}
                        onClick={() => {
                          setSection(s.groupId);
                          setSearch('');
                        }}
                      >
                        {ar ? s.groupLabelAr : s.groupLabelEn}
                      </button>
                    ))}
                  </div>
                  <div className="permissions-toolbar">
                    <input
                      className="form-input"
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={t('ابحث عن شاشة…', 'Search screens…')}
                      aria-label={t('بحث في الشاشات', 'Search screens')}
                    />
                  </div>
                </div>

                <PermissionMatrixTable
                  rows={systemRows}
                  columns={systemColumns.map((c) => ({
                    id: c.id,
                    label: resolveBulkColumnLabel(c.id, ar ? c.labelAr : c.labelEn, lang),
                  }))}
                  rowLabel={t('الشاشة / الخدمة', 'Screen / service')}
                  disabled={!canManageSystem || saving}
                  labels={tableLabels}
                  onChange={setSystemPermissionIds}
                />
                {kind === 'users' && activeSection === 'integrations' && (guideOptions.length > 0 || guideError) && (
                  <fieldset disabled={saving || !canManageSystem}>
                    <legend>{t('الإصدارات المعروضة في دليل الربط', 'Versions visible in the integration guide')}</legend>
                    {guideError && <p role="alert">{guideError}</p>}
                    {guideOptions.map(o => (
                      <label key={o.apiVersionId} style={{ display: 'block' }}>
                        <input type="checkbox" checked={guideDraft[o.apiVersionId] ?? o.selected}
                          onChange={e => setGuideDraft({ ...guideDraft, [o.apiVersionId]: e.target.checked })} />
                        <bdi>{o.referenceCode} · {o.versionLabel}</bdi>
                      </label>
                    ))}
                  </fieldset>
                )}
              </>
            )}
          </div>

          <div role="tabpanel" id="permissions-documents-panel" aria-labelledby="permissions-documents-tab" hidden={tab !== 'documents'}>
            {!canViewDocuments ? (
              <p className="permissions-notice">
                {t('لا تملك صلاحية عرض أذونات الوثائق.', 'You do not have permission to view document access.')}
              </p>
            ) : (
              <>
                {missingSystemPrereqs.length > 0 && (
                  <div
                    className="slot-stat-box"
                    role="alert"
                    style={{
                      marginBottom: 12,
                      borderInlineStart: '4px solid var(--brand-gold, #c68d28)',
                    }}
                  >
                    <div className="row between wrap" style={{ alignItems: 'center', gap: 10 }}>
                      <div style={{ fontSize: '0.88rem' }}>
                        <strong>
                          {t(
                            'تنبيه: هذه الصلاحيات على الوثائق تحتاج أيضاً تفعيل الصلاحيات العامة التالية في (صلاحيات النظام): ',
                            'Notice: Enabled document permissions also require these System permissions: '
                          )}
                        </strong>
                        {missingSystemPrereqs
                          .map((p) => (ar ? SYSTEM_CODE_LABELS_AR[p.code] ?? p.code : p.code))
                          .join('، ')}
                      </div>
                      {canManageSystem && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={saving}
                          onClick={() =>
                            setSystemPermissionIds(
                              missingSystemPrereqs.map((p) => p.id),
                              true
                            )
                          }
                        >
                          {t('تفعيلها تلقائياً في النظام', 'Enable in System automatically')}
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                <nav className="permissions-document-nav" aria-label={t('مجموعات إجراءات الوثائق', 'Document action groups')}>
                  {DOCUMENT_SCREEN_SECTIONS.map((section) => (
                    <div className="permissions-document-section" role="group"
                      aria-labelledby={`permissions-section-${section.id}`} key={section.id}>
                      <h3 id={`permissions-section-${section.id}`}>{ar ? section.ar : section.en}</h3>
                      <div className="permissions-groups">
                        {DOCUMENT_SCREEN_GROUPS.filter((g) => g.section === section.id).map((g) => (
                          <button
                            type="button"
                            key={g.id}
                            aria-pressed={g.id === group.id}
                            disabled={saving}
                            onClick={() => setDocumentGroup(g.id)}
                          >
                            {ar ? g.ar : g.en}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </nav>

                <div className="permissions-controls permissions-document-toolbar">
                  <h3>{ar ? group.ar : group.en}</h3>
                  <div className="permissions-toolbar">
                    <input
                      className="form-input"
                      type="search"
                      value={docSearch}
                      disabled={saving}
                      onChange={(e) => {
                        setDocSearch(e.target.value);
                        setPage(1);
                      }}
                      placeholder={t('ابحث عن وثيقة…', 'Search documents…')}
                      aria-label={t('بحث في الوثائق', 'Search documents')}
                    />
                    <span className="permissions-result-count">
                      {documents?.totalCount ?? 0} {t('وثيقة', 'documents')}
                    </span>
                  </div>
                </div>

                {documentsLoading ? (
                  <LoadingState title={t('جارٍ تحميل الوثائق…', 'Loading documents…')} />
                ) : documentError ? (
                  <ErrorState
                    title={t('تعذر تحميل الوثائق', 'Unable to load documents')}
                    message={documentError}
                    retryLabel={t('إعادة المحاولة', 'Retry')}
                    onRetry={() => setDocReload((x) => x + 1)}
                  />
                ) : (
                  <PermissionMatrixTable
                    rows={documentRows}
                    columns={docColumns.map((p) => ({
                      id: p.code,
                      label: ar
                        ? ({
                            'doc.manage_integration': 'إنشاء تكامل',
                            'doc.revisions.create': 'إنشاء مسودة توثيق',
                            'doc.revisions.submit': 'إرسال التوثيق للاعتماد',
                          } as Record<string, string>)[p.code] ?? p.labelAr
                        : ({
                            'doc.manage_integration': 'Create Integration',
                          } as Record<string, string>)[p.code] ?? p.labelEn,
                    }))}
                    rowLabel={t('الوثيقة / مجموعة API', 'Document / API group')}
                    disabled={!canManageDocuments || saving}
                    labels={tableLabels}
                    onChange={updateDocuments}
                  />
                )}

                {documents && documents.totalPages > 1 && (
                  <div className="permissions-pagination">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={page <= 1 || documentsLoading || saving}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      {t('السابق', 'Previous')}
                    </Button>
                    <span>
                      {documents.page} / {documents.totalPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={page >= documents.totalPages || documentsLoading || saving}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      {t('التالي', 'Next')}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>

          <p className="permissions-save-status" role="status">
            {totalChanges
              ? `${totalChanges} ${t('تغيير غير محفوظ', 'unsaved changes')}`
              : t('لا توجد تغييرات', 'No changes')}
            {!canManageSystem && !canManageDocuments && !generalLoading && !documentsLoading
              ? ` · ${t('للقراءة فقط', 'Read only')}`
              : ''}
          </p>
        </div>
      </StandaloneFormPage>

      <CentralModalDialog
        isOpen={modal !== null}
        variant={modal?.variant ?? 'info'}
        title={modal?.title ?? ''}
        message={modal?.message ?? ''}
        confirmLabel={UI_STRINGS[lang].modalConfirmBtn}
        cancelLabel={modal?.variant === 'confirm' ? UI_STRINGS[lang].modalCancelBtn : undefined}
        closeAriaLabel={UI_STRINGS[lang].modalCloseAria}
        onConfirm={() => {
          const action = modal?.action;
          setModal(null);
          action?.();
        }}
        onCancel={modal?.variant === 'confirm' ? () => setModal(null) : undefined}
      />
    </>
  );
}

function userData(user: UserPermissionsMatrixResult): GeneralData {
  return {
    name: user.fullName,
    roles: user.activeRoles.map((r) => r.name),
    catalog: { ...user, permissions: user.permissions.map((p) => ({ ...p, id: p.permissionId })) },
    inherited: Object.fromEntries(user.permissions.map((p) => [p.permissionId, p.isInherited])),
    initial: Object.fromEntries(user.permissions.map((p) => [p.permissionId, p.overrideDecision ?? null])),
  };
}
