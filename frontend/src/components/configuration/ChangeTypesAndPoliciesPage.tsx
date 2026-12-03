import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiProblemError, BlockingDependencyGroup, pickLocalized, validateEnglishName } from '../../api/authApi';
import {
  ApprovalRouteOption,
  ChangePolicyItem,
  ChangeTypeItem,
  createChangePolicy,
  createChangeType,
  deleteChangePolicy,
  deleteChangeType,
  listAssignableRoutesForChangeTypes,
  listChangePolicies,
  listChangeTypes,
  updateChangePolicy,
  updateChangeType,
} from '../../api/governanceConfigApi';
import { AppLanguage, UI_STRINGS } from '../../constants/uiBaseline';
import {
  Button,
  CentralModalDialog,
  DataTable,
  DataTableColumn,
  ErrorState,
  FormField,
  PaginationBar,
  ReferenceIcon,
  RowActionButton,
  SelectInput,
  StandaloneFormPage,
  StatusBadge,
  TextInput,
} from '../ui';

interface ChangeTypesAndPoliciesPageProps {
  lang: AppLanguage;
  permissions: string[];
  section?: 'types' | 'policies';
  onSessionExpired: () => void;
}

type ActiveTab = 'types' | 'policies';
type PageMode = 'list' | 'create' | 'edit';

interface ModalState {
  variant: 'success' | 'error' | 'confirm';
  title: string;
  message: string;
  traceId?: string;
  blockingDependencies?: BlockingDependencyGroup[];
  onConfirmAction?: () => Promise<void>;
}

const COPY = {
  ar: {
    tabTypes: 'أنواع طلبات التغيير',
    tabPolicies: 'سياسات التغيير',
    typesTitle: 'أنواع طلبات التغيير وربطها بمسارات الاعتماد',
    typesDesc: 'تحديد كل نوع طلب تغيير وربطه بمسار اعتماد فعّال يمتلك مرحلة واحدة على الأقل.',
    policiesTitle: 'سياسات التغيير المسموحة لوثائق API',
    policiesDesc: 'تجميع أنواع طلبات التغيير في سياسات قابلة للاختيار عند إنشاء وثيقة API.',
    noViewTitle: 'صلاحية عرض إعدادات التغيير غير متوفرة',
    noViewDesc: 'يتطلب عرض أنواع وسياسات التغيير توفر صلاحية changes.config.view.',
    addTypeBtn: 'إضافة نوع تغيير',
    addPolicyBtn: 'إضافة سياسة تغيير',
    searchPlaceholder: 'ابحث بالاسم...',
    searchAria: 'البحث في إعدادات التغيير',
    filterAria: 'تصفية حسب الحالة',
    filterAll: 'كل الحالات',
    filterActive: 'الفعّالة فقط',
    filterInactive: 'المعطلة فقط',
    colName: 'الاسم',
    colRoute: 'مسار الاعتماد المرتبط',
    colPoliciesCount: 'السياسات',
    colIncludedTypes: 'أنواع التغيير المشمولة',
    colDocsCount: 'الوثائق',
    colStatus: 'الحالة',
    colActions: 'الإجراءات',
    activeBadge: 'فعّال',
    inactiveBadge: 'معطّل',
    editBtn: 'تعديل',
    deactivateBtn: 'تعطيل',
    activateBtn: 'تفعيل',
    deleteBtn: 'حذف',
    deleteTitle: 'تأكيد الحذف',
    deleteConfirmMsg: 'هل أنت متأكد من حذف هذا السجل؟ سيُمنع الحذف إذا كان مرتبطًا بسياسات أو وثائق قائمة.',
    deleteSuccessTitle: 'تم الحذف بنجاح',
    deleteSuccessMsg: 'تم حذف السجل.',
    createTypeBadge: 'إضافة نوع تغيير',
    editTypeBadge: 'تعديل نوع تغيير',
    createPolicyBadge: 'إضافة سياسة تغيير',
    editPolicyBadge: 'تعديل سياسة تغيير',
    createTypeTitle: 'إضافة نوع تغيير',
    editTypeTitle: 'تعديل نوع التغيير',
    createPolicyTitle: 'إضافة سياسة تغيير',
    editPolicyTitle: 'تعديل سياسة التغيير',
    typeFormSub: '',
    policyFormSub: '',
    backBtn: 'العودة',
    saveCreateBtn: 'حفظ',
    saveEditBtn: 'حفظ التعديلات',
    cancelBtn: 'إلغاء',
    typeNameLabel: 'اسم نوع التغيير (عربي)',
    typeNameEnLabel: 'اسم نوع التغيير (إنجليزي)',
    routeLabel: 'مسار الاعتماد',
    selectRoute: '-- اختر مسار الاعتماد --',
    policyNameLabel: 'اسم سياسة التغيير (عربي)',
    policyNameEnLabel: 'اسم سياسة التغيير (إنجليزي)',
    policyTypesLabel: 'أنواع طلبات التغيير المشمولة',
    noRoutesNotice: 'لا توجد مسارات اعتماد نشطة بمراحل؛ يرجى إنشاء مسار اعتماد أولًا.',
    noTypesNotice: 'لا توجد أنواع تغيير نشطة بعد؛ أضف نوع تغيير أولًا.',
    validationName: 'الاسم بالعربية مطلوب ويجب ألا يقل عن حرفين.',
    validationNameEn: 'الاسم بالإنجليزية مطلوب ويجب ألا يقل عن حرفين.',
    validationRoute: 'يجب اختيار مسار اعتماد صالح.',
    validationPolicyTypes: 'يجب اختيار نوع تغيير واحد على الأقل.',
    createdTitle: 'تم الحفظ بنجاح',
    createdMsg: 'تم إنشاء السجل بنجاح.',
    updatedTitle: 'تم تحديث السجل بنجاح',
    updatedMsg: 'تم حفظ التعديلات بنجاح.',
    confirmDeactivateTitle: 'تأكيد التعطيل',
    confirmDeactivateMsg: 'هل تريد تعطيل السجل المحدد؟ ستُحفظ المراجع النشطة ويُمنع التعطيل إذا وُجد ارتباط فعّال.',
    stagesBadge: (n: number) => `${n} مراحل`,
    loadingText: 'جارٍ تحميل البيانات...',
    pageWord: 'صفحة',
    ofWord: 'من',
  },
  en: {
    tabTypes: 'Change Request Types',
    tabPolicies: 'Change Policies',
    typesTitle: 'Change Request Types & Linked Approval Routes',
    typesDesc: 'Define change request types and bind each type to an active approval route with stages.',
    policiesTitle: 'Change Policies for API Documents',
    policiesDesc: 'Group allowed change request types into reusable change policies for API documents.',
    noViewTitle: 'Missing change configuration permission',
    noViewDesc: 'Viewing change types and policies requires changes.config.view permission.',
    addTypeBtn: 'Add Change Type',
    addPolicyBtn: 'Add Change Policy',
    searchPlaceholder: 'Search by name...',
    searchAria: 'Search change configuration',
    filterAria: 'Filter by status',
    filterAll: 'All statuses',
    filterActive: 'Active only',
    filterInactive: 'Inactive only',
    colName: 'Name',
    colRoute: 'Linked Approval Route',
    colPoliciesCount: 'Policies',
    colIncludedTypes: 'Included Change Types',
    colDocsCount: 'Linked Docs',
    colStatus: 'Status',
    colActions: 'Actions',
    activeBadge: 'Active',
    inactiveBadge: 'Inactive',
    editBtn: 'Edit',
    deactivateBtn: 'Deactivate',
    activateBtn: 'Activate',
    deleteBtn: 'Delete',
    deleteTitle: 'Confirm Deletion',
    deleteConfirmMsg: 'Are you sure you want to delete this record? Blocked if referenced by policies or documents.',
    deleteSuccessTitle: 'Deleted Successfully',
    deleteSuccessMsg: 'Record has been deleted.',
    createTypeBadge: 'Create Change Type',
    editTypeBadge: 'Edit Change Type',
    createPolicyBadge: 'Create Change Policy',
    editPolicyBadge: 'Edit Change Policy',
    createTypeTitle: 'Add Change Type',
    editTypeTitle: 'Edit Change Type',
    createPolicyTitle: 'Add Change Policy',
    editPolicyTitle: 'Edit Change Policy',
    typeFormSub: '',
    policyFormSub: '',
    backBtn: 'Back',
    saveCreateBtn: 'Save',
    saveEditBtn: 'Save Changes',
    cancelBtn: 'Cancel',
    typeNameLabel: 'Change Type Name (Arabic)',
    typeNameEnLabel: 'Change Type Name (English)',
    routeLabel: 'Approval Route',
    selectRoute: '-- Select Approval Route --',
    policyNameLabel: 'Change Policy Name (Arabic)',
    policyNameEnLabel: 'Change Policy Name (English)',
    policyTypesLabel: 'Included Change Request Types',
    noRoutesNotice: 'No active approval routes with stages found; please create one first.',
    noTypesNotice: 'No active change types available yet; create a change type first.',
    validationName: 'Arabic name is required (at least 2 characters).',
    validationNameEn: 'English name is required (at least 2 characters).',
    validationRoute: 'Please select a valid approval route.',
    validationPolicyTypes: 'Select at least one change request type.',
    createdTitle: 'Created Successfully',
    createdMsg: 'Record created successfully.',
    updatedTitle: 'Updated Successfully',
    updatedMsg: 'Changes saved successfully.',
    confirmDeactivateTitle: 'Confirm Deactivation',
    confirmDeactivateMsg: 'Deactivate this record? Active downstream references are protected.',
    stagesBadge: (n: number) => `${n} stages`,
    loadingText: 'Loading data...',
    pageWord: 'Page',
    ofWord: 'of',
  },
} as const;

export function ChangeTypesAndPoliciesPage({
  lang,
  permissions,
  section = 'types',
  onSessionExpired,
}: ChangeTypesAndPoliciesPageProps) {
  const c = COPY[lang];
  const commonStrings = UI_STRINGS[lang];
  const permSet = useMemo(() => new Set(permissions.map((p) => p.toLowerCase())), [permissions]);
  const tab: ActiveTab = section;
  const prefix = tab === 'types' ? 'change_types' : 'change_policies';
  const canView = permSet.has(`${prefix}.view`) || permSet.has('changes.config.view');
  const canCreate = permSet.has(`${prefix}.create`) || permSet.has('changes.config.create');
  const canEdit = permSet.has(`${prefix}.edit`) || permSet.has('changes.config.edit');
  const canDelete = permSet.has(`${prefix}.delete`) || permSet.has('changes.config.delete');
  const [mode, setMode] = useState<PageMode>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [changeTypes, setChangeTypes] = useState<ChangeTypeItem[]>([]);
  const [policies, setPolicies] = useState<ChangePolicyItem[]>([]);
  const [routeOptions, setRouteOptions] = useState<ApprovalRouteOption[]>([]);
  const [activeTypeOptions, setActiveTypeOptions] = useState<ChangeTypeItem[]>([]);

  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modal, setModal] = useState<ModalState | null>(null);

  const [editingType, setEditingType] = useState<ChangeTypeItem | null>(null);
  const [editingPolicy, setEditingPolicy] = useState<ChangePolicyItem | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [nameEnInput, setNameEnInput] = useState('');
  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [selectedTypeIds, setSelectedTypeIds] = useState<Set<string>>(new Set());
  const [nameError, setNameError] = useState<string | undefined>();
  const [nameEnError, setNameEnError] = useState<string | undefined>();
  const [relationError, setRelationError] = useState<string | undefined>();

  const handleApiError = useCallback(
    (err: unknown, fallbackTitle: string) => {
      if (err instanceof ApiProblemError && err.status === 401) {
        onSessionExpired();
        return;
      }
      const apiErr = err instanceof ApiProblemError ? err : null;
      const message = err instanceof Error ? err.message : fallbackTitle;
      setModal({
        variant: 'error',
        title: apiErr?.title ?? fallbackTitle,
        message,
        traceId: apiErr?.traceId,
        blockingDependencies: apiErr?.blockingDependencies,
      });
    },
    [onSessionExpired]
  );

  const loadData = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const isActive = statusFilter === 'active' ? true : statusFilter === 'inactive' ? false : null;
      if (tab === 'types') {
        const res = await listChangeTypes({ page, pageSize: 10, search: searchQuery, isActive }, lang);
        setChangeTypes(res.items);
        setTotalCount(res.totalCount);
        setTotalPages(Math.max(1, res.totalPages));
      } else {
        const res = await listChangePolicies({ page, pageSize: 10, search: searchQuery, isActive }, lang);
        setPolicies(res.items);
        setTotalCount(res.totalCount);
        setTotalPages(Math.max(1, res.totalPages));
      }
    } catch (err) {
      if (err instanceof ApiProblemError && err.status === 401) {
        onSessionExpired();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Load error');
    } finally {
      setLoading(false);
    }
  }, [canView, lang, onSessionExpired, page, searchQuery, statusFilter, tab]);

  const loadLookups = useCallback(async () => {
    if (!canView) return;
    try {
      const [routes, activeTypes] = await Promise.all([
        listAssignableRoutesForChangeTypes(lang),
        listChangeTypes({ page: 1, pageSize: 100, isActive: true }, lang),
      ]);
      setRouteOptions(routes);
      setActiveTypeOptions(activeTypes.items);
    } catch {
      // Ignore secondary lookup error until form submission
    }
  }, [canView, lang]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    void loadLookups();
  }, [loadLookups]);

  const openCreate = () => {
    setEditingType(null);
    setEditingPolicy(null);
    setNameInput('');
    setNameEnInput('');
    setSelectedRouteId(routeOptions[0]?.id ?? '');
    setSelectedTypeIds(new Set());
    setNameError(undefined);
    setNameEnError(undefined);
    setRelationError(undefined);
    setMode('create');
  };

  const openEditType = (item: ChangeTypeItem) => {
    setEditingType(item);
    setEditingPolicy(null);
    setNameInput(item.name);
    setNameEnInput(item.nameEn ?? '');
    setSelectedRouteId(item.routeId);
    setNameError(undefined);
    setNameEnError(undefined);
    setRelationError(undefined);
    setMode('edit');
  };

  const openEditPolicy = (item: ChangePolicyItem) => {
    setEditingType(null);
    setEditingPolicy(item);
    setNameInput(item.name);
    setNameEnInput(item.nameEn ?? '');
    setSelectedTypeIds(new Set(item.changeTypes.map((ct) => ct.changeTypeId)));
    setNameError(undefined);
    setNameEnError(undefined);
    setRelationError(undefined);
    setMode('edit');
  };

  const togglePolicyType = (typeId: string) => {
    setSelectedTypeIds((prev) => {
      const next = new Set(prev);
      if (next.has(typeId)) next.delete(typeId);
      else next.add(typeId);
      return next;
    });
  };

  const handleSubmitForm = async () => {
    setNameError(undefined);
    setNameEnError(undefined);
    setRelationError(undefined);

    const trimmedName = nameInput.trim();
    const trimmedNameEn = nameEnInput.trim();
    let hasErr = false;
    if (trimmedName.length < 2) {
      setNameError(c.validationName);
      hasErr = true;
    }
    const enErr = validateEnglishName(nameEnInput, lang);
    if (enErr) {
      setNameEnError(enErr);
      hasErr = true;
    }
    if (hasErr) return;

    if (tab === 'types') {
      if (!selectedRouteId) {
        setRelationError(c.validationRoute);
        return;
      }

      setSubmitting(true);
      try {
        if (mode === 'create') {
          await createChangeType({ name: trimmedName, nameEn: trimmedNameEn, routeId: selectedRouteId }, lang);
          setModal({ variant: 'success', title: c.createdTitle, message: c.createdMsg });
        } else if (editingType) {
          await updateChangeType(
            editingType.id,
            { name: trimmedName, nameEn: trimmedNameEn, routeId: selectedRouteId },
            lang
          );
          setModal({ variant: 'success', title: c.updatedTitle, message: c.updatedMsg });
        }
        setMode('list');
        await Promise.all([loadData(), loadLookups()]);
      } catch (err) {
        handleApiError(err, mode === 'create' ? c.createTypeTitle : c.editTypeTitle);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const typeIds = Array.from(selectedTypeIds);
    if (typeIds.length === 0) {
      setRelationError(c.validationPolicyTypes);
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'create') {
        await createChangePolicy({ name: trimmedName, nameEn: trimmedNameEn, changeTypeIds: typeIds }, lang);
        setModal({ variant: 'success', title: c.createdTitle, message: c.createdMsg });
      } else if (editingPolicy) {
        await updateChangePolicy(
          editingPolicy.id,
          { name: trimmedName, nameEn: trimmedNameEn, changeTypeIds: typeIds },
          lang
        );
        setModal({ variant: 'success', title: c.updatedTitle, message: c.updatedMsg });
      }
      setMode('list');
      await loadData();
    } catch (err) {
      handleApiError(err, mode === 'create' ? c.createPolicyTitle : c.editPolicyTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleTypeStatus = (item: ChangeTypeItem) => {
    const run = async () => {
      setSubmitting(true);
      try {
        await updateChangeType(item.id, { isActive: !item.isActive }, lang);
        setModal({ variant: 'success', title: c.updatedTitle, message: c.updatedMsg });
        await Promise.all([loadData(), loadLookups()]);
      } catch (err) {
        handleApiError(err, c.editTypeTitle);
      } finally {
        setSubmitting(false);
      }
    };

    if (item.isActive) {
      setModal({
        variant: 'confirm',
        title: c.confirmDeactivateTitle,
        message: c.confirmDeactivateMsg,
        onConfirmAction: run,
      });
    } else {
      void run();
    }
  };

  const handleTogglePolicyStatus = (item: ChangePolicyItem) => {
    const run = async () => {
      setSubmitting(true);
      try {
        await updateChangePolicy(item.id, { isActive: !item.isActive }, lang);
        setModal({ variant: 'success', title: c.updatedTitle, message: c.updatedMsg });
        await loadData();
      } catch (err) {
        handleApiError(err, c.editPolicyTitle);
      } finally {
        setSubmitting(false);
      }
    };

    if (item.isActive) {
      setModal({
        variant: 'confirm',
        title: c.confirmDeactivateTitle,
        message: c.confirmDeactivateMsg,
        onConfirmAction: run,
      });
    } else {
      void run();
    }
  };

  const handleDeleteType = (item: ChangeTypeItem) => {
    setModal({
      variant: 'confirm',
      title: c.deleteTitle,
      message: c.deleteConfirmMsg,
      onConfirmAction: async () => {
        setSubmitting(true);
        try {
          await deleteChangeType(item.id, lang);
          setModal({ variant: 'success', title: c.deleteSuccessTitle, message: c.deleteSuccessMsg });
          await Promise.all([loadData(), loadLookups()]);
        } catch (err) {
          handleApiError(err, c.deleteTitle);
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  const handleDeletePolicy = (item: ChangePolicyItem) => {
    setModal({
      variant: 'confirm',
      title: c.deleteTitle,
      message: c.deleteConfirmMsg,
      onConfirmAction: async () => {
        setSubmitting(true);
        try {
          await deleteChangePolicy(item.id, lang);
          setModal({ variant: 'success', title: c.deleteSuccessTitle, message: c.deleteSuccessMsg });
          await loadData();
        } catch (err) {
          handleApiError(err, c.deleteTitle);
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  if (!canView) {
    return (
      <section className="surface-card">
        <ErrorState title={c.noViewTitle} message={c.noViewDesc} />
      </section>
    );
  }

  const typeColumns: DataTableColumn<ChangeTypeItem>[] = [
    {
      key: 'name',
      header: c.colName,
      render: (row) => (
        <div>
          <strong>{pickLocalized(lang, row.name, row.nameEn)}</strong>
          {row.nameEn && (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              {lang === 'ar' ? row.nameEn : row.name}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'route',
      header: c.colRoute,
      render: (row) => (
        <div className="badge-wrap-list">
          <StatusBadge variant={row.routeIsActive ? 'info' : 'warning'}>
            {`${pickLocalized(lang, row.routeName, row.routeNameEn)} (${c.stagesBadge(row.routeStageCount)})`}
          </StatusBadge>
        </div>
      ),
    },
    {
      key: 'status',
      header: c.colStatus,
      render: (row) => (
        <StatusBadge variant={row.isActive ? 'success' : 'danger'}>
          {row.isActive ? c.activeBadge : c.inactiveBadge}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: c.colActions,
      render: (row) => (
        <div className="row-actions">
          {canEdit && (
            <>
              <RowActionButton
                icon="edit"
                label={c.editBtn}
                onClick={() => openEditType(row)}
              />
              <RowActionButton
                icon="power"
                label={row.isActive ? c.deactivateBtn : c.activateBtn}
                variant={row.isActive ? 'warning' : 'success'}
                onClick={() => handleToggleTypeStatus(row)}
              />
            </>
          )}
          {canDelete && (
            <RowActionButton
              icon="trash"
              label={c.deleteBtn}
              variant="danger"
              onClick={() => handleDeleteType(row)}
            />
          )}
        </div>
      ),
    },
  ];

  const policyColumns: DataTableColumn<ChangePolicyItem>[] = [
    {
      key: 'name',
      header: c.colName,
      render: (row) => (
        <div>
          <strong>{pickLocalized(lang, row.name, row.nameEn)}</strong>
          {row.nameEn && (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              {lang === 'ar' ? row.nameEn : row.name}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'types',
      header: c.colIncludedTypes,
      render: (row) => (
        <div className="badge-wrap-list">
          {row.changeTypes.map((ct) => (
            <StatusBadge
              key={ct.changeTypeId}
              variant={ct.changeTypeIsActive ? 'info' : 'warning'}
            >
              {pickLocalized(lang, ct.changeTypeName, ct.changeTypeNameEn)}
            </StatusBadge>
          ))}
        </div>
      ),
    },
    {
      key: 'routes',
      header: lang === 'ar' ? 'مسار الاعتماد' : 'Approval Route',
      render: (row) => {
        const uniqueRoutes = Array.from(
          new Set(row.changeTypes.map((ct) => pickLocalized(lang, ct.routeName, ct.routeNameEn)))
        );
        return (
          <div className="badge-wrap-list">
            {uniqueRoutes.map((routeName) => (
              <StatusBadge key={routeName} variant="neutral">
                {routeName}
              </StatusBadge>
            ))}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: c.colStatus,
      render: (row) => (
        <StatusBadge variant={row.isActive ? 'success' : 'danger'}>
          {row.isActive ? c.activeBadge : c.inactiveBadge}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: c.colActions,
      render: (row) => (
        <div className="row-actions">
          {canEdit && (
            <>
              <RowActionButton
                icon="edit"
                label={c.editBtn}
                onClick={() => openEditPolicy(row)}
              />
              <RowActionButton
                icon="power"
                label={row.isActive ? c.deactivateBtn : c.activateBtn}
                variant={row.isActive ? 'warning' : 'success'}
                onClick={() => handleTogglePolicyStatus(row)}
              />
            </>
          )}
          {canDelete && (
            <RowActionButton
              icon="trash"
              label={c.deleteBtn}
              variant="danger"
              onClick={() => handleDeletePolicy(row)}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      {mode === 'list' ? (
        <section className="surface-card panel clean-table-panel">
          {canCreate && (
            <div className="compact-panel-top-actions">
              <button
                type="button"
                className="compact-add-icon-btn"
                title={tab === 'types' ? c.addTypeBtn : c.addPolicyBtn}
                aria-label={tab === 'types' ? c.addTypeBtn : c.addPolicyBtn}
                disabled={submitting}
                onClick={openCreate}
              >
                <ReferenceIcon name="plus" size={18} />
              </button>
            </div>
          )}

          {errorMsg ? (
            <ErrorState
              title={commonStrings.tableErrorTitle}
              message={errorMsg}
              retryLabel={commonStrings.tableRetryBtn}
              onRetry={() => void loadData()}
            />
          ) : (
            <>
              {tab === 'types' ? (
                <DataTable<ChangeTypeItem>
                  columns={typeColumns}
                  rows={changeTypes}
                  getRowKey={(row) => row.id}
                  isLoading={loading}
                  loadingTitle={c.loadingText}
                  emptyTitle={commonStrings.tableEmptyTitle}
                  emptyDescription={commonStrings.tableEmptyDesc}
                />
              ) : (
                <DataTable<ChangePolicyItem>
                  columns={policyColumns}
                  rows={policies}
                  getRowKey={(row) => row.id}
                  isLoading={loading}
                  loadingTitle={c.loadingText}
                  emptyTitle={commonStrings.tableEmptyTitle}
                  emptyDescription={commonStrings.tableEmptyDesc}
                />
              )}

              {totalCount > 0 && (
                <PaginationBar
                  currentPage={page}
                  totalPages={totalPages}
                  totalItems={totalCount}
                  pageLabel={`${c.pageWord} ${page} ${c.ofWord} ${totalPages}`}
                  previousLabel={commonStrings.paginationPrev}
                  nextLabel={commonStrings.paginationNext}
                  onPageChange={setPage}
                />
              )}
            </>
          )}
        </section>
      ) : (
        <StandaloneFormPage
          modeBadgeLabel={
            tab === 'types'
              ? mode === 'create'
                ? c.createTypeBadge
                : c.editTypeBadge
              : mode === 'create'
                ? c.createPolicyBadge
                : c.editPolicyBadge
          }
          formTitle={
            tab === 'types'
              ? mode === 'create'
                ? c.createTypeTitle
                : c.editTypeTitle
              : mode === 'create'
                ? c.createPolicyTitle
                : c.editPolicyTitle
          }
          formSubtitle={tab === 'types' ? c.typeFormSub : c.policyFormSub}
          backButtonLabel={c.backBtn}
          submitButtonLabel={mode === 'create' ? c.saveCreateBtn : c.saveEditBtn}
          cancelButtonLabel={c.cancelBtn}
          onBack={() => setMode('list')}
          onCancel={() => setMode('list')}
          onSubmit={() => void handleSubmitForm()}
        >
          <div className="form-grid-2">
            <FormField
              id="change-config-name"
              label={tab === 'types' ? c.typeNameLabel : c.policyNameLabel}
              required
              error={nameError}
            >
              <TextInput
                id="change-config-name"
                value={nameInput}
                hasError={Boolean(nameError)}
                onChange={(e) => setNameInput(e.target.value)}
              />
            </FormField>

            <FormField
              id="change-config-name-en"
              label={tab === 'types' ? c.typeNameEnLabel : c.policyNameEnLabel}
              required
              error={nameEnError}
            >
              <TextInput
                id="change-config-name-en"
                ltrCode
                englishOnly
                placeholder={tab === 'types' ? 'e.g. Major Breaking Change' : 'e.g. Standard API Change Policy'}
                value={nameEnInput}
                hasError={Boolean(nameEnError)}
                onChange={(e) => setNameEnInput(e.target.value)}
              />
            </FormField>
          </div>

          {tab === 'types' ? (
            <>
              {routeOptions.length === 0 && (
                <p className="form-error-text">{c.noRoutesNotice}</p>
              )}
              <FormField
                id="change-type-route"
                label={c.routeLabel}
                required
                error={relationError}
              >
                <div style={{ maxWidth: 540 }}>
                  <SelectInput
                    id="change-type-route"
                    value={selectedRouteId}
                    hasError={Boolean(relationError)}
                    onChange={(e) => setSelectedRouteId(e.target.value)}
                    options={[
                      { value: '', label: c.selectRoute },
                      ...routeOptions.map((r) => ({
                        value: r.id,
                        label: `${pickLocalized(lang, r.name, r.nameEn)} (${c.stagesBadge(r.stageCount)})`,
                      })),
                    ]}
                  />
                </div>
              </FormField>
            </>
          ) : (
            <div style={{ marginTop: 14 }}>
              <FormField
                id="change-policy-types"
                label={c.policyTypesLabel}
                required
                error={relationError}
              >
                {activeTypeOptions.length === 0 ? (
                  <p className="form-error-text">{c.noTypesNotice}</p>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                      gap: '10px 14px',
                      maxWidth: 780,
                      marginTop: 6,
                    }}
                  >
                    {activeTypeOptions.map((ct) => {
                      const isSelected = selectedTypeIds.has(ct.id);
                      return (
                        <label
                          key={ct.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            padding: '10px 14px',
                            borderRadius: 8,
                            border: `1px solid ${isSelected ? 'var(--primary, #3b82f6)' : 'var(--border-color, #334155)'}`,
                            backgroundColor: isSelected
                              ? 'color-mix(in srgb, var(--primary, #3b82f6) 12%, var(--bg-card, #1e293b))'
                              : 'var(--bg-card, #1e293b)',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                            userSelect: 'none',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => togglePolicyType(ct.id)}
                            style={{
                              width: 18,
                              height: 18,
                              accentColor: 'var(--primary, #3b82f6)',
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          />
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                            <span style={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--text-main, #f8fafc)' }}>
                              {pickLocalized(lang, ct.name, ct.nameEn)}
                            </span>
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)' }}>
                              {c.routeLabel}: {pickLocalized(lang, ct.routeName, ct.routeNameEn)}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </FormField>
            </div>
          )}
        </StandaloneFormPage>
      )}

      <CentralModalDialog
        isOpen={modal !== null}
        variant={modal?.variant ?? 'info'}
        title={modal?.title ?? ''}
        message={modal?.message ?? ''}
        traceId={modal?.traceId}
        blockingDependencies={modal?.blockingDependencies}
        confirmLabel={commonStrings.modalConfirmBtn}
        cancelLabel={modal?.variant === 'confirm' ? commonStrings.modalCancelBtn : undefined}
        closeAriaLabel={commonStrings.modalCloseAria}
        onConfirm={() => {
          const fn = modal?.onConfirmAction;
          setModal(null);
          if (fn) void fn();
        }}
        onCancel={modal?.variant === 'confirm' ? () => setModal(null) : undefined}
      />
    </>
  );
}
