import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { ApiProblemError, BlockingDependencyGroup, pickLocalized } from '../../api/authApi';
import {
  EligibleIntegrationDocument,
  IntegrationDetailsResponse,
  IntegrationItem,
  createIntegration,
  deleteIntegration,
  getIntegrationDetails,
  listEligibleIntegrationDocuments,
  listIntegrations,
} from '../../api/documentsAndIntegrationsApi';
import {
  archiveApiVersion,
  createDraftDocumentRevision,
  createIntegrationVersion,
  createWorkingCopyRevision,
  deleteDraftRevisionFile,
  downloadBinaryFileVerified,
  getIntegrationFilesWorkspace,
  getRevisionDetails,
  getRevisionFileDownloadUrl,
  getRevisionPackageDownloadUrl,
  IntegrationFilesWorkspaceResponse,
  IntegrationVersionsResponse,
  listIntegrationVersions,
  rescanRevisionFile,
  RevisionFileItem,
  RevisionRequirementProgress,
  submitDocumentRevision,
  uploadRevisionFile,
} from '../../api/versionsFilesApi';
import { GovernanceCertificateModal } from './GovernanceCertificateModal';
import { RevisionFilePreviewModal } from './RevisionFilePreviewModal';
import { DecisionAttachmentPicker, DecisionAttachmentList, DecisionAttachmentHistory } from './DecisionAttachments';
import {
  getIntegrationWorkflowRuns,
  getWorkflowHistory,
  getWorkflowInbox,
  getWorkflowRunDetails,
  IntegrationWorkflowRunItem,
  submitWorkflowStageDecision,
  WorkflowDecisionHistoryEntry,
  WorkflowDecisionKind,
  WorkflowInboxItem,
  WorkflowRunDetails,
  WorkflowRunStageItem,
  DecisionUpload,
} from '../../api/workflowsApi';
import {
  ChangeRequestItem,
  createChangeRequest,
  getChangeRequestDetails,
  getIntegrationChangeRequests,
  getMyNotifications,
  IntegrationChangeRequestsWorkspaceResponse,
  markNotificationAsRead,
  NotificationsListResponse,
  submitChangeRequest,
  updateChangeRequest,
} from '../../api/changesAndNotificationsApi';
import {
  activateIntegrationConsumerVersion,
  ConsumerVersionResponse,
  deactivateIntegrationConsumerVersion,
  getIntegrationConsumerVersion,
  getIntegrationPublications,
  IntegrationPublicationsResponse,
  publishApprovedRevision,
  withdrawPublication,
} from '../../api/publishingPortalApi';
import { AppLanguage, UI_STRINGS } from '../../constants/uiBaseline';
import {
  formatLocalDateTime,
  getAuditOperationLabel,
  getAuditResultLabel,
} from '../../utils/auditLabels';
import {
  BackIconButton,
  Button,
  CentralModalDialog,
  DataTable,
  DataTableColumn,
  ErrorState,
  FormField,
  LoadingState,
  PaginationBar,
  ReferenceIcon,
  RowActionButton,
  SearchFilterBar,
  SelectInput,
  StandaloneFormPage,
  StatusBadge,
  TextInput,
} from '../ui';

interface IntegrationsPageProps {
  lang: AppLanguage;
  permissions: string[];
  initialMode?: 'list' | 'create';
  notificationTarget?: {
    resourceKind: string;
    resourceId: string;
    nonce: number;
  } | null;
  onSessionExpired: () => void;
}

type PageMode =
  | 'list'
  | 'create'
  | 'details'
  | 'create-version'
  | 'upload-file'
  | 'create-working-copy'
  | 'workflow-inbox'
  | 'decide-stage'
  | 'create-change-request'
  | 'edit-change-request'
  | 'notifications'
  | 'publish-revision';
type DetailsTab =
  | 'overview'
  | 'files'
  | 'revisions'
  | 'versions'
  | 'changes'
  | 'workflows'
  | 'publishing'
  | 'consumer-version';

interface ModalState {
  variant: 'success' | 'warning' | 'error' | 'confirm';
  title: string;
  message: string;
  traceId?: string;
  blockingDependencies?: BlockingDependencyGroup[];
  requiresReason?: boolean;
  onConfirmAction?: (reason: string) => void;
}

function fileRequirementState(req: RevisionRequirementProgress) {
  if (req.exceedsMaxCount ?? (req.uploadedCleanCount > req.maxCount)) return 'excess';
  const satisfied = req.isSatisfied ??
    (req.requirementMode.toUpperCase() !== 'REQUIRED' || req.uploadedCleanCount >= req.minCount);
  return satisfied ? 'complete' : 'missing';
}

const revisionLabels: Record<string, [string, string]> = {
  DRAFT: ['مسودة', 'Draft'],
  SUBMITTED: ['مقدمة للاعتماد', 'Submitted'],
  IN_REVIEW: ['قيد المراجعة', 'In review'],
  APPROVED: ['معتمدة', 'Approved'],
  RETURNED: ['مُعادة للتعديل', 'Returned'],
  REJECTED: ['مرفوضة', 'Rejected'],
  ACTIVE: ['قيد المراجعة', 'Active'],
  PENDING: ['بانتظار المراجعة', 'Pending'],
  SKIPPED: ['أُغلقت تلقائيًا', 'Closed Automatically'],
  CANCELLED: ['ملغاة', 'Cancelled'],
  APPROVE: ['موافقة', 'Approve'],
  RETURN: ['إعادة للتعديل', 'Return'],
  REJECT: ['رفض', 'Reject'],
  SUPERSEDED: ['مستبدلة', 'Superseded'],
};

function formatUsageDate(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} · ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const COPY = {
  ar: {
    pageTitle: 'التكاملات',
    pageDesc: '',
    noViewTitle: 'صلاحية عرض التكاملات غير متوفرة',
    noViewDesc: 'يتطلب عرض قائمة التكاملات توفر صلاحية integrations.view.',
    noCreateTitle: 'صلاحية إنشاء التكامل غير متوفرة',
    noCreateDesc: 'يتطلب إنشاء تكامل جديد توفر صلاحية integrations.create.',
    addBtn: 'إضافة تكامل',
    searchPlaceholder: 'ابحث بعنوان الوثيقة أو مجموعة API...',
    searchAria: 'البحث في التكاملات',
    scopeFilterAria: 'تصفية حسب نطاق التكليف',
    scopeAll: 'كل التكاملات المصرح بعرضها',
    scopeAssigned: 'التكاملات المكلّف بها أنا فقط',
    colRef: 'الرمز المرجعي',
    colDoc: 'الوثيقة والأطراف',
    colGroup: 'مجموعة API',
    colDevs: 'المطورون',
    colVersions: 'الإصدارات',
    colState: 'الحالة',
    colActions: 'الإجراءات',
    detailsBtn: 'التفاصيل',
    assignDevsBtn: 'المطورون',
    deleteBtn: 'حذف',
    deleteConfirmTitle: 'تأكيد حذف التكامل',
    deleteConfirmMsg: 'هل أنت متأكد من حذف هذا التكامل؟ سيُمنع الحذف إذا كان يحتوي على إصدارات أو طلبات تغيير.',
    deleteSuccessTitle: 'تم حذف التكامل',
    deleteSuccessMsg: 'تم حذف التكامل بنجاح.',
    scopeAssignedBadge: 'مكلّف كمطوّر',
    scopeViewOnlyBadge: 'عرض فقط',
    createBadge: 'إضافة تكامل',
    detailsBadge: 'تفاصيل التكامل',
    assignBadge: 'تعيين مطوري التكامل',
    createTitle: 'إنشاء تكامل مرتبط بوثيقة API',
    detailsTitle: 'تفاصيل التكامل وملخص الأطراف',
    assignTitle: 'إدارة مطوري التكامل',
    formSub:
      'تظهر فقط وثائق API غير المرتبطة بتكامل سابق والمخولة لك.',
    assignFormSub:
      'يحدد هذا التعيين نطاق مسؤولية المطور على التكامل فقط، ولا يمنحه تلقائيًا أي صلاحية على الوثيقة.',
    backBtn: 'العودة إلى قائمة التكاملات',
    backDetailsBtn: 'العودة إلى تفاصيل التكامل',
    saveCreateBtn: 'حفظ وإنشاء التكامل',
    saveDevsBtn: 'حفظ مطوري التكامل',
    cancelBtn: 'إلغاء',
    docSelectLabel: 'وثيقة API غير المرتبطة',
    selectDocPrompt: '-- اختر وثيقة API --',
    noEligibleDocsNotice:
      'لا توجد وثائق API غير مرتبطة ومخوّلة لك بإنشاء تكامل حاليًا.',
    refCodeLabel: 'الرمز المرجعي للتكامل (اختياري — يُولّد تلقائيًا عند تركه فارغًا)',
    refCodePlaceholder: 'INT-PAYMENTS-001',
    partiesPreviewLabel: 'ملخص الأطراف ومجموعة API:',
    initialDevsLabel: 'مطورو التكامل',
    noDevsLabel: 'بدون مطورين',
    providerLabel: 'المزوّد',
    consumerLabel: 'المستهلك',
    groupLabel: 'مجموعة API',
    reqTemplateLabel: 'قالب المتطلبات',
    routeLabel: 'مسار الاعتماد',
    policyLabel: 'سياسة التغيير',
    stateLabel: 'حالة الوثيقة',
    stateActive: 'فعّالة',
    stateDraft: 'مسودة',
    stateArchived: 'مؤرشفة',
    tabOverview: 'ملخص',
    tabDevelopers: 'المطورون والنطاق',
    tabFiles: 'الملفات',
    tabRevisions: 'نسخ التوثيق',
    tabVersions: 'الإصدارات',
    tabChanges: 'طلبات التغيير',
    tabWorkflows: 'المراجعات والاعتمادات',
    tabConsumerVersion: 'الإصدار النشط',
    tabAudit: 'سجل التكامل',
    intDevsTitle: 'المطورون المكلّفون على هذا التكامل',
    docDevsTitle: 'المطورون المكلّفون على الوثيقة الأم',
    aclSeparationNote:
      'عرض الشارات يوضّح الصلاحيات الفعلية لكل مطور في مصفوفة الوثيقة.',
    aclView: 'عرض',
    aclFiles: 'إدارة الملفات',
    aclVersions: 'إدارة الإصدارات',
    aclChange: 'طلبات التغيير',
    filesTabDesc: 'قواعد متطلبات الملفات المعتمدة لهذا التكامل:',
    revisionsTabDesc: 'مراحل مسار الاعتماد المرتبط بالوثيقة:',
    versionsTabDesc: 'إدارة إصدارات API:',
    changesTabDesc: 'أنواع طلبات التغيير المسموحة حسب السياسة المرتبطة:',
    auditTabDesc: 'سجل الأحداث الإلحاقي للتكامل والوثيقة:',
    colFileType: 'نوع الملف',
    colExtensions: 'الامتدادات',
    colMode: 'الإلزامية',
    colCounts: 'الحد الأدنى – الأقصى',
    colStageOrder: 'الترتيب',
    colStageName: 'المرحلة',
    colStageRole: 'الدور المسؤول',
    colChangeType: 'نوع التغيير',
    colChangeRoute: 'مسار الاعتماد',
    colAuditOp: 'العملية',
    colAuditActor: 'المنفّذ',
    colAuditTime: 'التوقيت (UTC)',
    colAuditRes: 'النتيجة',
    modeRequired: 'إلزامي',
    modeOptional: 'اختياري',
    modeConditional: 'مشروط',
    countsSummary: (v: number, r: number, cr: number, pub: number) =>
      `إصدارات: ${v} · نسخ التوثيق: ${r} · طلبات تغيير: ${cr} · منشورات: ${pub}`,
    emptyRules: 'لا توجد قواعد ملفات مسجلة في القالب المرتبط.',
    emptyStages: 'لا توجد مراحل اعتماد مسجلة في المسار المرتبط.',
    emptyChangeTypes: 'لا توجد أنواع تغيير مرتبطة بالسياسة.',
    emptyAudit: 'لا توجد أحداث مسجلة بعد.',
    validationDoc: 'يرجى اختيار وثيقة API غير مرتبطة لإنشاء التكامل.',
    createdTitle: 'تم إنشاء التكامل بنجاح',
    createdMsg: 'تم ربط التكامل بالوثيقة وحفظ السجل.',
    devsUpdatedTitle: 'تم تحديث مطوري التكامل',
    devsUpdatedMsg: 'تم حفظ قائمة مطوري التكامل وتسجيل العملية.',
    loadingText: 'جارٍ تحميل التكاملات...',
    pageWord: 'صفحة',
    ofWord: 'من',
    // S08 V01-V04 Strings (AR)
    versionsListTitle: 'إصدارات API المسجلة',
    versionsCreateBtn: 'إنشاء إصدار API',
    versionsCreateBadge: 'إضافة إصدار API',
    versionsCreateTitle: 'إنشاء إصدار API جديد',
    versionsCreateSub:
      'أدخل رقم أو تسمية الإصدار بالنص الحر حسب فريق التطوير.',
    versionsLabelField: 'رقم / تسمية إصدار API',
    versionsLabelPlaceholder: 'مثال: V2026-Q4 أو 1.1 أو pilot-beta',
    versionsSaveBtn: 'حفظ وإنشاء الإصدار',
    versionsCreatedTitle: 'تم إنشاء إصدار API',
    versionsCreatedMsg: 'تم حفظ رقم الإصدار بنجاح ويمكنك الآن تجهيز مسودة التوثيق ورفع الملفات له.',
    versionsValidationEmpty: 'يرجى إدخال رقم أو تسمية إصدار API.',
    versionsNoPermNote: 'لا تملك صلاحية عرض أو إنشاء إصدارات لهذا التكامل.',
    colVerLabel: 'رقم الإصدار',
    colVerCreated: 'تاريخ الإنشاء',
    colVerRevCount: 'عدد نسخ التوثيق',
    colVerLatestRev: 'حالة أحدث نسخة توثيق',
    openFilesForVersionBtn: 'ملفات هذا الإصدار',
    emptyVersions: 'لا توجد إصدارات API مسجلة لهذا التكامل بعد.',
    filesWorkspaceTitle: 'حزمة ملفات التكامل والفحص الأمني',
    filesSelectVersionLabel: 'الإصدار',
    filesInitDraftBtn: 'إنشاء مسودة توثيق (#1)',
    filesUploadBtn: 'رفع ملف جديد',
    filesUploadBadge: 'رفع ملف وفحصه',
    filesUploadTitle: 'رفع ملف توثيقي داخل مسودة التوثيق',
    filesUploadSub:
      'يُحفظ الملف بأمان مع التحقق من الامتداد والحجم وبنية المحتوى وفحصه أمنيًا قبل إتاحته.',
    filesTypeSelectLabel: 'نوع الملف المعتمد',
    filesInputFileLabel: 'اختيار الملف من جهازك',
    filesSubmitUploadBtn: 'رفع وفحص وحفظ الملف',
    filesValidationMissing: 'يرجى اختيار نوع الملف وإرفاق الملف قبل الإرسال.',
    filesNoDraftNote: 'لا توجد مسودة توثيق نشطة لهذا الإصدار بعد. أنشئ مسودة توثيق (#1) للبدء برفع الملفات.',
    filesDraftInfoBadge: (num: number, status: string) => `نسخة التوثيق #${num} · ${status}`,
    filesEmptyList: 'لم تُرفع ملفات لهذه النسخة بعد.',
    colFileName: 'اسم الملف',
    colFileSizeSha: 'الحجم',
    colScanStatus: 'حالة الفحص والتخزين',
    scanClean: 'سليم ومتاح (CLEAN)',
    scanPending: 'محجور — بانتظار الفحص (PENDING_SCAN)',
    scanInfected: 'مرفوض — مصاب (INFECTED)',
    scanInvalid: 'مرفوض — غير صالح (INVALID)',
    tierPrivate: 'تخزين خاص ثابت',
    tierQuarantine: 'حجر أمني معزول',
    rescanBtn: 'إعادة الفحص',
    downloadBtn: 'تنزيل',
    removeBtn: 'إزالة',
    removeConfirmTitle: 'تأكيد إزالة الملف من المسودة',
    removeConfirmMsg: (name: string) => `هل تريد إزالة الملف (${name}) من مسودة التوثيق الحالية؟`,
    uploadCleanTitle: 'تم رفع الملف واجتياز الفحص',
    uploadCleanMsg: (name: string) =>
      `تم فحص الملف (${name}) وحفظه بنجاح.`,
    uploadPendingTitle: 'تم الحجز بانتظار الفحص الأمني',
    uploadPendingMsg: (name: string) =>
      `تم التحقق من سلامة بنية (${name}) وعزله في الحجر الأمني بحالة PENDING_SCAN لعدم توفر محرك فحص فعلي حاليًا.`,
    rescanStillPendingTitle: 'لا يزال الملف في الحجر (PENDING_SCAN)',
    rescanStillPendingMsg: 'محرك الفحص الأمني الفعلي غير متصل بعد؛ تم إبقاء الملف معزولًا.',
    fileRemovedTitle: 'تمت إزالة الملف',
    fileRemovedMsg: 'تم حذف ارتباط الملف من مسودة التوثيق وتسجيل الحدث.',
    draftCreatedTitle: 'تمت تهيئة مسودة التوثيق',
    draftCreatedMsg: 'تم فتح مسودة توثيق (#1) لرفع الملفات.',
    // S09 V05-V08 Strings (AR)
    submitRevisionBtn: 'إرسال التوثيق للاعتماد',
    submitRevisionConfirmTitle: 'تأكيد إرسال التوثيق للاعتماد',
    submitRevisionConfirmMsg: (revNum: number) =>
      `سيتم التحقق من اكتمال جميع الملفات الإلزامية وحالة الفحص ثم قفل نسخة التوثيق #${revNum} بحالة SUBMITTED وإحالتها لمسار المراجعة. هل تريد المتابعة؟`,
    submitRevisionSuccessTitle: 'تم إرسال التوثيق للاعتماد بنجاح',
    submitRevisionSuccessMsg: (revNum: number, cleanCount: number) =>
      `تم تقديم حزمة التوثيق #${revNum} بحالة SUBMITTED مع ${cleanCount} ملفًا سليمًا.`,
    requirementsChecklistTitle: 'متطلبات الملفات',
    reqSatisfiedBadge: 'مكتمل',
    reqMissingBadge: 'ناقص',
    reqExceedsBadge: 'تجاوز الحد الأقصى',
    createWorkingCopyBtn: 'إنشاء مسودة توثيق جديدة',
    workingCopyBadge: 'مسودة توثيق من نسخة معتمدة',
    workingCopyTitle: 'إنشاء مسودة توثيق جديدة من نسخة معتمدة',
    workingCopySub:
      'تُفتح مسودة التوثيق استنادًا إلى نسخة معتمدة وطلب تغيير معتمد، مع نسخ الملفات السليمة غير المشمولة بالتغيير.',
    workingCopyBaseLabel: 'نسخة التوثيق المرجعية المعتمدة',
    workingCopyCrLabel: 'طلب التغيير المعتمد',
    workingCopyNoApprovedBase: 'لا توجد نسخة توثيق معتمدة لهذا الإصدار بعد.',
    workingCopyNoApprovedCr: 'لا توجد طلبات تغيير معتمدة مرتبطة بنسخة توثيق معتمدة لهذا الإصدار بعد.',
    workingCopySubmitBtn: 'فتح المسودة',
    workingCopyCreatedTitle: 'تم فتح المسودة بنجاح',
    workingCopyCreatedMsg: (revNum: number) =>
      `تم إنشاء مسودة التوثيق #${revNum} مع نسخ الملفات الموروثة من نسخة التوثيق المعتمدة.`,
    workingCopyValidationMissing: 'يرجى اختيار نسخة التوثيق المعتمدة وطلب التغيير المعتمد قبل الإرسال.',
    revisionsHistoryTitle: 'سجل نسخ التوثيق لهذا الإصدار',
    colRevNumber: 'رقم نسخة التوثيق',
    colRevStatus: 'الحالة والحماية',
    colRevLineage: 'الأساس وطلب التغيير',
    colRevFiles: 'الملفات السليمة / قيد الفحص',
    selectRevisionBtn: 'فتح الحزمة',
    selectedRevisionTag: 'المعروضة حاليًا',
    protectedTag: 'محمية (قراءة فقط)',
    editableDraftTag: 'مسودة قابلة للتعديل',
    verifiedDownloadNotice: (name: string) =>
      `تم التحقق من الصلاحية وتدقيق تنزيل (${name}).`,
    wordUpdateBtn: 'تحديث حقول Word',
    wordDerivativesTitle: 'نتائج تحديث حقول Word',
    wordDerivativesNote:
      'يتم تعديل نسخة مشتقة مستقلة مع بقاء الملف الأصلي سليمًا دون أي مساس.',
    wordStatusVerified: 'مشتق متحقق وقابل للتنزيل (VERIFIED)',
    wordStatusNoFields: 'لا توجد حقول معرّفة (NO_RECOGNIZED_FIELDS)',
    wordStatusPending: 'بانتظار الفحص الأمني (PENDING_SCAN)',
    wordStatusFailed: 'فشل التوليد أو التحقق البنيوي (FAILED)',
    wordStrategyLabel: 'الآلية المكتشفة',
    wordFieldsCountLabel: 'عدد الحقول المحدّثة',
    wordDownloadDerivedBtn: 'تنزيل المشتق المتحقق',
    wordBlockedDownloadTag: 'محجوب من النشر والتنزيل',
    wordGeneratedTitle: 'نتيجة معالجة مشتق Word',
    wordGeneratedVerifiedMsg: (count: number, kind: string) =>
      `تم توليد مشتق .docx متحقق دون تعديل الملف الأصلي.\nالآلية: ${kind} · الحقول المحدّثة: ${count}`,
    wordGeneratedBlockedMsg: (status: string, detail: string) =>
      `حُفظ سجل الفحص بحالة ${status} ومُنع نشر المشتق أو تنزيله.\nالتفصيل: ${detail}`,
    // S10 W01-W04 Workflow Strings (AR)
    workflowInboxBtn: 'صندوق المراجعات',
    workflowInboxBadge: 'صندوق سير العمل',
    workflowInboxTitle: 'المراجعات بانتظار القرار',
    workflowInboxSub:
      'يعرض فقط المراحل النشطة المسندة لأي دور نشط تملكه ضمن الوثائق المصرح لك بالوصول إليها.',
    workflowInboxEmpty: 'لا توجد حاليًا مراحل اعتماد نشطة بانتظار قرار من أدوارك.',
    colWfIntegration: 'التكامل والوثيقة',
    colWfRevision: 'الإصدار / نسخة التوثيق',
    colWfStage: 'المرحلة النشطة والدور',
    colWfSubmittedBy: 'مُقدَّمة من',
    openReviewDetailsBtn: 'فتح التبويب',
    decideStageBtn: 'اتخاذ قرار المرحلة',
    workflowRunTitle: 'مسار الاعتماد التنفيذي',
    workflowSnapshotNote:
      'نسخة المراحل هنا مجمدة لحظة التقديم، ولا تتأثر بأي تعديل لاحق في إعدادات مسار الاعتماد.',
    workflowActiveStageTag: 'المرحلة النشطة حاليًا',
    workflowReworkAlertTitle: 'إعادة للعمل (RETURNED)',
    workflowRejectedAlertTitle: 'مرفوضة نهائيًا (REJECTED)',
    workflowReworkInstruction:
      'يمكنك تعديل ملفات هذه النسخة أو استبدالها ثم إعادة التقديم لتشغيل دورة مراجعة جديدة.',
    workflowDecisionBadge: 'تسجيل قرار مرحلة الاعتماد',
    workflowDecisionTitle: 'اتخاذ قرار على المرحلة النشطة',
    workflowDecisionSub:
      'قرار واحد لكل مرحلة. اختيار الإعادة للعمل أو الرفض يتطلب كتابة ملاحظات إلزامية.',
    decisionChoiceLabel: 'القرار المطلوب',
    decisionApproveOpt: 'اعتماد المرحلة والانتقال / الإكمال (APPROVE)',
    decisionReturnOpt: 'إعادة للعمل بملاحظات إلزامية (RETURN)',
    decisionRejectOpt: 'رفض نهائي بملاحظات إلزامية (REJECT)',
    decisionNotesLabel: 'ملاحظات المراجع (إلزامية عند الإعادة أو الرفض)',
    decisionNotesPlaceholder: 'اذكر التعديلات المطلوبة أو أسباب الرفض بوضوح...',
    decisionSubmitBtn: 'تأكيد وتسجيل القرار',
    decisionNotesRequiredErr: 'الملاحظات إلزامية عند اختيار الإعادة للعمل أو الرفض.',
    decisionRecordedTitle: 'تم تسجيل قرار المرحلة بنجاح',
    decisionRecordedMsg: (outcome: string) =>
      `تم تسجيل القرار للمرحلة وتحديث حالة التشغيل ونسخة التوثيق إلى: ${outcome}`,
    workflowHistoryTitle: 'سجل قرارات المراحل ومحاولات المراجعة',
    workflowHistoryEmpty: 'لم تُسجل قرارات مراحل على هذه النسخة بعد.',
    // S11 W05-W07 Change Requests & Notifications Strings (AR)
    crWorkspaceTitle: 'طلبات التغيير المقيدة بالملفات المتأثرة',
    crCreateBtn: 'إنشاء طلب تغيير',
    crEditBtn: 'تعديل الطلب',
    crSubmitBtn: 'إرسال للاعتماد',
    crCreateBadge: 'إنشاء طلب تغيير',
    crEditBadge: 'تعديل طلب تغيير',
    crCreateTitle: 'إضافة طلب تغيير',
    crEditTitle: 'تعديل طلب التغيير',
    crFormSub:
      'يُربط الطلب حصرًا بنسخة توثيق معتمدة وبملفات متأثرة تنتمي لتلك النسخة ونوع تغيير مصرح في سياسة الوثيقة.',
    crSourceRevLabel: 'نسخة التوثيق المعتمدة المستهدفة',
    crChangeTypeLabel: 'نوع التغيير ومسار الاعتماد المستقل',
    crReasonLabel: 'سبب طلب التغيير',
    crReasonPlaceholder: 'اشرح الحاجة الفنية للتغيير...',
    crImpactLabel: 'الأثر على الجهة المستهلكة (اختياري)',
    crImpactPlaceholder: 'لا يوجد أثر كاسر / إضافة حقل اختياري...',
    crAffectedFilesLabel: 'الملفات المتأثرة ضمن نسخة التوثيق المعتمدة (ملف واحد على الأقل)',
    crSaveCreateBtn: 'حفظ الطلب',
    crSaveEditBtn: 'حفظ تعديلات الطلب',
    crValidationMissing: 'يرجى اختيار نسخة التوثيق ونوع التغيير والسبب وتحديد ملف متأثر واحد على الأقل.',
    crEmptyList: 'لا توجد طلبات تغيير مسجلة لهذا التكامل بعد.',
    crNoEligibleNotice: 'لا توجد نسخة توثيق معتمدة تحتوي ملفات سليمة لإنشاء طلب تغيير حاليًا.',
    crCreatedTitle: 'تم إنشاء طلب التغيير',
    crCreatedMsg: 'حُفظ طلب التغيير بحالة DRAFT ومقيدًا بالملفات المختارة.',
    crUpdatedTitle: 'تم تحديث طلب التغيير',
    crUpdatedMsg: 'تم حفظ التعديلات على طلب التغيير بنجاح.',
    crSubmittedTitle: 'تم إرسال طلب التغيير للاعتماد المستقل',
    crSubmittedMsg: 'انطلق مسار اعتماد مستقل لطلب التغيير وفق مسار نوع التغيير المعتمد.',
    notificationsBtn: 'الإشعارات الداخلية',
    notificationsBadge: 'مركز الإشعارات الداخلية',
    notificationsTitle: 'الإشعارات الداخلية',
    notificationsSub: 'إشعارات داخلية خاصة بحسابك الحالي.',
    notificationsUnreadBadge: (count: number) => `غير مقروء: ${count}`,
    notificationsEmpty: 'لا توجد إشعارات مسجلة لحسابك حاليًا.',
    markReadBtn: 'تحديد كمقروء',
    readTag: 'مقروء',
    unreadTag: 'جديد (غير مقروء)',
    // S12 P01-P03 Publishing & Consumer Version Usage (AR)
    tabPublishing: 'النشر',
    publishingWorkspaceTitle: 'النشر للجهة المستهلكة',
    publishRevisionBtn: 'نشر',
    publishBadge: 'نشر انتقائي لنسخة توثيق معتمدة',
    publishTitle: 'نشر حزمة التوثيق',
    publishSub:
      'يُشترط أن تكون نسخة التوثيق معتمدة وجميع الملفات المختارة سليمة.',
    publishRevLabel: 'نسخة التوثيق المعتمدة المستهدفة',
    publishFilesLabel: 'الملفات السليمة المتاحة للنشر الانتقائي',
    publishSubmitBtn: 'نشر الحزمة',
    publishValidationMissing: 'يرجى اختيار نسخة توثيق معتمدة وملف سليم واحد على الأقل.',
    publishSuccessTitle: 'تم نشر الحزمة بنجاح',
    publishSuccessMsg: (verLabel: string, count: number) =>
      `تم نشر حزمة الإصدار (${verLabel}) مع ${count} ملفًا مختارًا وبحالة منشور.`,
    withdrawBtn: 'إيقاف النشر',
    withdrawConfirmTitle: 'تأكيد إيقاف النشر',
    withdrawConfirmMsg: (verLabel: string, revNum: number) =>
      `سيتم تحويل حزمة الإصدار (${verLabel} · نسخة التوثيق #${revNum}) إلى مسحوب من النشر وحجبها عن بوابة المستهلك.`,
    withdrawSuccessTitle: 'تم إيقاف النشر',
    withdrawSuccessMsg: 'تم تحويل حالة الحزمة إلى مسحوب من النشر وحجبها عن بوابة المستهلك.',
    consumerVersionTitle: 'الإصدار النشط للمستهلك',
    consumerVersionCurrentLabel: 'الإصدار الحالي',
    consumerVersionUnset: 'غير محدد',
    consumerVersionSelectLabel: 'تعيين الإصدار النشط',
    consumerVersionSaveBtn: 'اعتماد الإصدار النشط',
    consumerVersionSavedTitle: 'تم تحديث إصدار الاستخدام الحالي',
    consumerVersionSavedMsg: (verLabel: string) =>
      `أصبح (${verLabel}) هو الإصدار الوحيد النشط للاستخدام الحالي لدى المستهلك.`,
    emptyPublications: 'لا توجد حزم منشورة مسجلة لهذا التكامل بعد.',
    colPubVersion: 'الإصدار ونسخة التوثيق',
    colPubState: 'حالة النشر',
    colPubFiles: 'الملفات المنشورة',
    colPubActorDate: 'الناشر والتاريخ',
  },
  en: {
    pageTitle: 'Integrations',
    pageDesc: '',
    noViewTitle: 'Missing integrations view permission',
    noViewDesc: 'Viewing integrations requires integrations.view permission.',
    noCreateTitle: 'Missing integration create permission',
    noCreateDesc: 'Creating an integration requires integrations.create permission.',
    addBtn: 'Create Integration',
    searchPlaceholder: 'Search by document title or API group...',
    searchAria: 'Search integrations',
    scopeFilterAria: 'Filter by developer scope',
    scopeAll: 'All visible integrations',
    scopeAssigned: 'Assigned to me only',
    colRef: 'Reference Code',
    colDoc: 'Document & Parties',
    colGroup: 'API Group',
    colDevs: 'Developers',
    colVersions: 'Versions',
    colState: 'State',
    colActions: 'Actions',
    detailsBtn: 'Details',
    assignDevsBtn: 'Developers',
    deleteBtn: 'Delete',
    deleteConfirmTitle: 'Confirm Integration Deletion',
    deleteConfirmMsg: 'Are you sure you want to delete this integration? Blocked if versions or change requests exist.',
    deleteSuccessTitle: 'Integration Deleted',
    deleteSuccessMsg: 'Integration has been deleted.',
    scopeAssignedBadge: 'Assigned Dev',
    scopeViewOnlyBadge: 'View Access',
    createBadge: 'Create Integration',
    detailsBadge: 'Integration Details',
    assignBadge: 'Assign Integration Developers',
    createTitle: 'Create Integration from API Document',
    detailsTitle: 'Integration Summary & Parties',
    assignTitle: 'Manage Integration Developers',
    formSub:
      'Lists only unlinked API documents where you hold view and integration permissions.',
    assignFormSub:
      'Assigning a user here sets integration developer scope only and does not grant Document ACL permissions.',
    backBtn: 'Back to Integrations',
    backDetailsBtn: 'Back to Integration Details',
    saveCreateBtn: 'Save & Create Integration',
    saveDevsBtn: 'Save Integration Developers',
    cancelBtn: 'Cancel',
    docSelectLabel: 'Unlinked API Document',
    selectDocPrompt: '-- Select API Document --',
    noEligibleDocsNotice:
      'No unlinked authorized API documents found.',
    refCodeLabel: 'Integration Reference Code (optional — auto-generated if blank)',
    refCodePlaceholder: 'INT-PAYMENTS-001',
    partiesPreviewLabel: 'Parties & API Group Summary:',
    initialDevsLabel: 'Integration Developers',
    noDevsLabel: 'None assigned',
    providerLabel: 'Provider',
    consumerLabel: 'Consumer',
    groupLabel: 'API Group',
    reqTemplateLabel: 'Requirement Template',
    routeLabel: 'Approval Route',
    policyLabel: 'Change Policy',
    stateLabel: 'Document State',
    stateActive: 'Active',
    stateDraft: 'Draft',
    stateArchived: 'Archived',
    tabOverview: 'Overview',
    tabDevelopers: 'Developers & Scope',
    tabFiles: 'Files',
    tabRevisions: 'Revisions',
    tabVersions: 'Versions',
    tabChanges: 'Change Requests',
    tabWorkflows: 'Approval Workflows',
    tabConsumerVersion: 'Active Consumer Version',
    tabAudit: 'Integration Audit History',
    intDevsTitle: 'Assigned Integration Developers',
    docDevsTitle: 'Assigned Document Developers',
    aclSeparationNote:
      'Badges reflect each developer’s actual Document ACL state.',
    aclView: 'View',
    aclFiles: 'Manage Files',
    aclVersions: 'Manage Versions',
    aclChange: 'Change Requests',
    filesTabDesc: 'Linked file requirement rules:',
    revisionsTabDesc: 'Linked approval route stages:',
    versionsTabDesc: 'API versioning workspace:',
    changesTabDesc: 'Allowed change request types per linked policy:',
    auditTabDesc: 'Audit trail for this integration/document:',
    colFileType: 'File Type',
    colExtensions: 'Extensions',
    colMode: 'Requirement Mode',
    colCounts: 'Min – Max',
    colStageOrder: 'Order',
    colStageName: 'Stage Name',
    colStageRole: 'Responsible Role',
    colChangeType: 'Change Type',
    colChangeRoute: 'Approval Route',
    colAuditOp: 'Operation',
    colAuditActor: 'Actor',
    colAuditTime: 'Timestamp (UTC)',
    colAuditRes: 'Result',
    modeRequired: 'Required',
    modeOptional: 'Optional',
    modeConditional: 'Conditional',
    countsSummary: (v: number, r: number, cr: number, pub: number) =>
      `Versions: ${v} · Revisions: ${r} · Changes: ${cr} · Publications: ${pub}`,
    emptyRules: 'No file requirement rules configured on linked template.',
    emptyStages: 'No approval stages configured on linked route.',
    emptyChangeTypes: 'No change types linked to policy.',
    emptyAudit: 'No audit events recorded yet.',
    validationDoc: 'Please select an unlinked API document to create the integration.',
    createdTitle: 'Integration Created',
    createdMsg: 'Integration linked to API document successfully.',
    devsUpdatedTitle: 'Integration Developers Updated',
    devsUpdatedMsg: 'Assigned integration developers updated.',
    loadingText: 'Loading integrations...',
    pageWord: 'Page',
    ofWord: 'of',
    // S08 V01-V04 Strings (EN)
    versionsListTitle: 'API Versions',
    versionsCreateBtn: 'Create API Version',
    versionsCreateBadge: 'Create API Version',
    versionsCreateTitle: 'Create API Version',
    versionsCreateSub:
      'Enter any developer-defined free-text version label.',
    versionsLabelField: 'API Version Label',
    versionsLabelPlaceholder: 'e.g. V2026-Q4, 1.1, or pilot-beta',
    versionsSaveBtn: 'Save & Create Version',
    versionsCreatedTitle: 'API Version Created',
    versionsCreatedMsg: 'API version saved cleanly. You can now initialize a draft package and upload files.',
    versionsValidationEmpty: 'Please enter an API version label.',
    versionsNoPermNote: 'Missing versions.view permission or read-only version scope.',
    colVerLabel: 'Version Label',
    colVerCreated: 'Created At',
    colVerRevCount: 'Revisions',
    colVerLatestRev: 'Latest Revision Status',
    openFilesForVersionBtn: 'Open Version Files',
    emptyVersions: 'No API versions recorded for this integration yet.',
    filesWorkspaceTitle: 'Integration Files & Security Scan',
    filesSelectVersionLabel: 'Version',
    filesInitDraftBtn: 'Initialize Draft Package (#1)',
    filesUploadBtn: 'Upload File',
    filesUploadBadge: 'Upload & Scan File',
    filesUploadTitle: 'Upload Documentation File to Draft Revision',
    filesUploadSub:
      'Stored securely in private storage with extension, size, content structure verification, and malware scanning.',
    filesTypeSelectLabel: 'Approved File Type',
    filesInputFileLabel: 'Select File from Computer',
    filesSubmitUploadBtn: 'Upload, Scan & Store',
    filesValidationMissing: 'Please select both a file type and a local file.',
    filesNoDraftNote: 'No active DRAFT revision exists for this version yet. Initialize Draft Package (#1) to upload files.',
    filesDraftInfoBadge: (num: number, status: string) => `Revision #${num} · ${status}`,
    filesEmptyList: 'No files uploaded to this revision yet.',
    colFileName: 'File Name',
    colFileSizeSha: 'Size',
    colScanStatus: 'Scan & Storage State',
    scanClean: 'Clean & Available (CLEAN)',
    scanPending: 'Quarantined — Pending Scan (PENDING_SCAN)',
    scanInfected: 'Rejected — Infected (INFECTED)',
    scanInvalid: 'Rejected — Invalid (INVALID)',
    tierPrivate: 'Private Immutable Store',
    tierQuarantine: 'Isolated Quarantine',
    rescanBtn: 'Re-scan',
    downloadBtn: 'Download',
    removeBtn: 'Remove',
    removeConfirmTitle: 'Confirm File Removal from Draft',
    removeConfirmMsg: (name: string) => `Remove file (${name}) from the current draft revision?`,
    uploadCleanTitle: 'File Uploaded & Verified Clean',
    uploadCleanMsg: (name: string) =>
      `File (${name}) passed security scan and was saved successfully.`,
    uploadPendingTitle: 'File Quarantined Pending Scan',
    uploadPendingMsg: (name: string) =>
      `File (${name}) passed structural checks and is held in quarantine as PENDING_SCAN.`,
    rescanStillPendingTitle: 'Still Pending Security Scan',
    rescanStillPendingMsg: 'No active AV scanner responded cleanly; file remains quarantined.',
    fileRemovedTitle: 'File Removed from Draft',
    fileRemovedMsg: 'File link removed from the draft revision and audited.',
    draftCreatedTitle: 'Draft Revision Initialized',
    draftCreatedMsg: 'Initialized Documentation Revision (#1) for uploading files.',
    // S09 V05-V08 Strings (EN)
    submitRevisionBtn: 'Submit Revision',
    submitRevisionConfirmTitle: 'Confirm Revision Submission',
    submitRevisionConfirmMsg: (revNum: number) =>
      `All mandatory files and security scan states will be verified, and Revision #${revNum} will be locked as SUBMITTED. Proceed?`,
    submitRevisionSuccessTitle: 'Revision Submitted',
    submitRevisionSuccessMsg: (revNum: number, cleanCount: number) =>
      `Documentation package Revision #${revNum} submitted cleanly (${cleanCount} clean file(s)).`,
    requirementsChecklistTitle: 'File requirements',
    reqSatisfiedBadge: 'Complete',
    reqMissingBadge: 'Missing',
    reqExceedsBadge: 'Exceeds Max',
    createWorkingCopyBtn: 'Create Working Copy',
    workingCopyBadge: 'Working Copy from Approved Revision',
    workingCopyTitle: 'Create Working Copy from Approved Revision',
    workingCopySub:
      'Opens the next draft working copy (#N) branched from an APPROVED revision and an APPROVED change request.',
    workingCopyBaseLabel: 'Approved Base Revision',
    workingCopyCrLabel: 'Approved Change Request',
    workingCopyNoApprovedBase: 'No APPROVED revision exists for this API version yet.',
    workingCopyNoApprovedCr: 'No APPROVED change request exists for an approved revision on this version yet.',
    workingCopySubmitBtn: 'Open Working Copy',
    workingCopyCreatedTitle: 'Working Copy Opened',
    workingCopyCreatedMsg: (revNum: number) =>
      `Opened draft Working Copy Revision #${revNum} carrying forward unaffected approved files.`,
    workingCopyValidationMissing: 'Please select both an approved base revision and an approved change request.',
    revisionsHistoryTitle: 'Documentation Revisions Package History',
    colRevNumber: 'Revision #',
    colRevStatus: 'Status & Protection',
    colRevLineage: 'Base & Change Request',
    colRevFiles: 'Clean / Pending Files',
    selectRevisionBtn: 'Open Package',
    selectedRevisionTag: 'Active View',
    protectedTag: 'Protected (Read-Only)',
    editableDraftTag: 'Editable Draft',
    verifiedDownloadNotice: (name: string) =>
      `Verified permissions and audit log for (${name}).`,
    wordUpdateBtn: 'Update Word Fields',
    wordDerivativesTitle: 'Word Governance Derivative',
    wordDerivativesNote:
      'Updates are written strictly to a separate derivative while keeping the original file untouched.',
    wordStatusVerified: 'Verified & Publishable (VERIFIED)',
    wordStatusNoFields: 'No Recognized Fields (NO_RECOGNIZED_FIELDS)',
    wordStatusPending: 'Pending Security Scan (PENDING_SCAN)',
    wordStatusFailed: 'Generation or Validation Failed (FAILED)',
    wordStrategyLabel: 'Strategy Detected',
    wordFieldsCountLabel: 'Fields Updated',
    wordDownloadDerivedBtn: 'Download Verified Derivative',
    wordBlockedDownloadTag: 'Publish / Download Blocked',
    wordGeneratedTitle: 'Word Derivative Result',
    wordGeneratedVerifiedMsg: (count: number, kind: string) =>
      `Generated verified .docx derivative without modifying the original file.\nStrategy: ${kind} · Fields updated: ${count}`,
    wordGeneratedBlockedMsg: (status: string, detail: string) =>
      `Diagnostic recorded as ${status}; derivative publish & download remain blocked.\nDetails: ${detail}`,
    // S10 W01-W04 Workflow Strings (EN)
    workflowInboxBtn: 'Pending Reviews',
    workflowInboxBadge: 'Workflow Inbox',
    workflowInboxTitle: 'Pending Review Stages',
    workflowInboxSub:
      'Lists only ACTIVE workflow stages matching any of your active roles on authorized API documents.',
    workflowInboxEmpty: 'No active workflow stages currently await a decision from your roles.',
    colWfIntegration: 'Integration & Document',
    colWfRevision: 'Version / Revision',
    colWfStage: 'Active Stage & Role',
    colWfSubmittedBy: 'Submitted By',
    openReviewDetailsBtn: 'Open Tab',
    decideStageBtn: 'Record Stage Decision',
    workflowRunTitle: 'Approval Workflow Execution',
    workflowSnapshotNote:
      'Stage order & assigned roles were frozen upon submission.',
    workflowActiveStageTag: 'Currently Active Stage',
    workflowReworkAlertTitle: 'Returned for Rework (RETURNED)',
    workflowRejectedAlertTitle: 'Workflow Rejected (REJECTED)',
    workflowReworkInstruction:
      'You may update/replace files on this returned revision and re-submit to initiate a new review run.',
    workflowDecisionBadge: 'Record Stage Decision',
    workflowDecisionTitle: 'Stage Decision',
    workflowDecisionSub:
      'Returning for rework (RETURN) or rejecting (REJECT) requires mandatory reviewer notes.',
    decisionChoiceLabel: 'Stage Decision',
    decisionApproveOpt: 'Approve & Advance / Complete (APPROVE)',
    decisionReturnOpt: 'Return for Rework with Mandatory Notes (RETURN)',
    decisionRejectOpt: 'Reject with Mandatory Notes (REJECT)',
    decisionNotesLabel: 'Reviewer Notes (Mandatory for RETURN or REJECT)',
    decisionNotesPlaceholder: 'Specify required fixes or rejection rationale...',
    decisionSubmitBtn: 'Confirm & Submit Decision',
    decisionNotesRequiredErr: 'Reviewer notes are mandatory when returning for rework or rejecting.',
    decisionRecordedTitle: 'Stage Decision Recorded',
    decisionRecordedMsg: (outcome: string) =>
      `Stage decision saved cleanly. Current workflow / revision outcome: ${outcome}`,
    workflowHistoryTitle: 'Stage Decisions & Rework Attempts History',
    workflowHistoryEmpty: 'No stage decisions have been recorded for this revision yet.',
    // S11 W05-W07 Change Requests & Notifications Strings (EN)
    crWorkspaceTitle: 'File-Scoped Change Requests',
    crCreateBtn: 'Create Change Request',
    crEditBtn: 'Edit Request',
    crSubmitBtn: 'Submit for Approval',
    crCreateBadge: 'Create Change Request',
    crEditBadge: 'Edit Change Request',
    crCreateTitle: 'Create Change Request',
    crEditTitle: 'Edit Change Request',
    crFormSub:
      'Strictly scoped to an APPROVED source revision, policy-allowed change type, and affected files belonging to that revision.',
    crSourceRevLabel: 'Approved Source Revision',
    crChangeTypeLabel: 'Allowed Change Type & Independent Route',
    crReasonLabel: 'Change Reason',
    crReasonPlaceholder: 'Describe technical justification...',
    crImpactLabel: 'Consumer Impact (optional)',
    crImpactPlaceholder: 'Non-breaking optional field addition...',
    crAffectedFilesLabel: 'Affected Source Files in Approved Revision (select at least one)',
    crSaveCreateBtn: 'Save Request',
    crSaveEditBtn: 'Save Changes',
    crValidationMissing: 'Please select a revision, change type, reason, and at least one affected file.',
    crEmptyList: 'No change requests recorded for this integration yet.',
    crNoEligibleNotice: 'No approved revision with clean files is available for change requests yet.',
    crCreatedTitle: 'Change Request Created',
    crCreatedMsg: 'Saved change request as DRAFT restricted to selected source files.',
    crUpdatedTitle: 'Change Request Updated',
    crUpdatedMsg: 'Saved edits to change request cleanly.',
    crSubmittedTitle: 'Change Request Submitted to Independent Workflow',
    crSubmittedMsg: 'Started independent approval workflow using the change type route.',
    notificationsBtn: 'Internal Notifications',
    notificationsBadge: 'Internal Notifications Center',
    notificationsTitle: 'Internal Notifications',
    notificationsSub: 'User-scoped internal notifications.',
    notificationsUnreadBadge: (count: number) => `Unread: ${count}`,
    notificationsEmpty: 'No internal notifications recorded for your account.',
    markReadBtn: 'Mark as Read',
    readTag: 'Read',
    unreadTag: 'Unread',
    // S12 P01-P03 Publishing & Consumer Version Usage (EN)
    tabPublishing: 'Publication Packages',
    publishingWorkspaceTitle: 'Consumer Publication Packages',
    publishRevisionBtn: 'Publish',
    publishBadge: 'Publish Approved Revision',
    publishTitle: 'Publish Documentation Package',
    publishSub:
      'Target revision must be APPROVED and every selected file must have CLEAN scan status.',
    publishRevLabel: 'Target Approved Revision',
    publishFilesLabel: 'Select CLEAN Files to Publish',
    publishSubmitBtn: 'Publish Package',
    publishValidationMissing: 'Select an approved revision and at least one CLEAN file.',
    publishSuccessTitle: 'Package Published',
    publishSuccessMsg: (verLabel: string, count: number) =>
      `Published version (${verLabel}) with ${count} selected files in PUBLISHED state.`,
    withdrawBtn: 'Withdraw',
    withdrawConfirmTitle: 'Confirm Publication Withdrawal',
    withdrawConfirmMsg: (verLabel: string, revNum: number) =>
      `Publication (${verLabel} · Rev #${revNum}) will transition to WITHDRAWN and disappear from the consumer portal.`,
    withdrawSuccessTitle: 'Publication Withdrawn',
    withdrawSuccessMsg: 'Publication marked as WITHDRAWN and hidden from the consumer portal.',
    consumerVersionTitle: 'Current Consumer API Version Usage',
    consumerVersionCurrentLabel: 'Active Version',
    consumerVersionUnset: 'Not assigned yet',
    consumerVersionSelectLabel: 'Set Active Version (Published versions only)',
    consumerVersionSaveBtn: 'Save Active Consumer Version',
    consumerVersionSavedTitle: 'Active Consumer Version Updated',
    consumerVersionSavedMsg: (verLabel: string) =>
      `Set (${verLabel}) as the single active consumer version.`,
    emptyPublications: 'No publications recorded for this integration yet.',
    colPubVersion: 'Version & Revision',
    colPubState: 'State',
    colPubFiles: 'Published Files',
    colPubActorDate: 'Publisher & Timestamp',
  },
} as const;

export function IntegrationsPage({
  lang,
  permissions,
  initialMode = 'list',
  notificationTarget = null,
  onSessionExpired,
}: IntegrationsPageProps) {
  const c = COPY[lang];
  const commonStrings = UI_STRINGS[lang];
  const permSet = useMemo(() => new Set(permissions), [permissions]);
  const canViewGlobal = permSet.has('integrations.view');
  const canCreateGlobal = permSet.has('integrations.create');
  const canDeleteGlobal = permSet.has('integrations.delete');
  const canViewVersionsGlobal = permSet.has('versions.view');
  const canArchiveVersionsGlobal = permSet.has('versions.archive');
  const canViewFilesGlobal = permSet.has('files.view');
  const canViewRevisionsGlobal = permSet.has('revisions.view');
  const canViewWorkflowsGlobal = permSet.has('workflows.view');
  const canDecideWorkflowsGlobal = permSet.has('workflows.decide');
  const canViewChangesGlobal = permSet.has('changes.view');
  const canViewPublicationsGlobal = permSet.has('publications.view');
  const canViewConsumerUsageGlobal = permSet.has('versions.usage.view');

  const [mode, setMode] = useState<PageMode>(initialMode);
  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const [activeTab, setActiveTab] = useState<DetailsTab>('files');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<IntegrationItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [usageReason, setUsageReason] = useState('');
  const [modal, setModal] = useState<ModalState | null>(null);

  const [eligibleDocs, setEligibleDocs] = useState<EligibleIntegrationDocument[]>([]);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [details, setDetails] = useState<IntegrationDetailsResponse | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // S08 / S09 Versions, Revisions & Files workspace state
  const [versionsData, setVersionsData] = useState<IntegrationVersionsResponse | null>(null);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [expandedVersionId, setExpandedVersionId] = useState<string | null>(null);
  const [expandedVersionRevisions, setExpandedVersionRevisions] = useState<DocumentRevisionItem[]>([]);
  const [expandedRevisionsLoading, setExpandedRevisionsLoading] = useState(false);
  const [filesWorkspace, setFilesWorkspace] = useState<IntegrationFilesWorkspaceResponse | null>(null);
  const fileRevision = filesWorkspace?.selectedRevision;
  const fileStatusLabel = (status: string) => revisionLabels[status]?.[lang === 'ar' ? 0 : 1] ?? status;
  const readOnlyFiles = fileRevision && (fileRevision.isProtected ??
    (fileRevision.status !== 'DRAFT' && fileRevision.status !== 'RETURNED'));

  const [filesLoading, setFilesLoading] = useState(false);
  const [selectedWorkspaceVersionId, setSelectedWorkspaceVersionId] = useState('');
  const [selectedWorkspaceRevisionId, setSelectedWorkspaceRevisionId] = useState('');
  const [newVersionLabel, setNewVersionLabel] = useState('');
  const [selectedUploadFileTypeId, setSelectedUploadFileTypeId] = useState('');
  const [selectedLocalFile, setSelectedLocalFile] = useState<File | null>(null);
  const [fileInputResetKey, setFileInputResetKey] = useState(0);
  const [workingCopyBaseRevisionId, setWorkingCopyBaseRevisionId] = useState('');
  const [workingCopyChangeRequestId, setWorkingCopyChangeRequestId] = useState('');
  const [verifiedDownloadNotice, setVerifiedDownloadNotice] = useState<string | null>(null);
  // S10 W01-W04 Workflow Engine state
  const [workflowInbox, setWorkflowInbox] = useState<WorkflowInboxItem[]>([]);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [integrationWorkflowRuns, setIntegrationWorkflowRuns] = useState<IntegrationWorkflowRunItem[]>([]);
  const [integrationWorkflowsLoading, setIntegrationWorkflowsLoading] = useState(false);
  const [selectedIntegrationRunId, setSelectedIntegrationRunId] = useState('');
  const [selectedWorkflowRun, setSelectedWorkflowRun] = useState<WorkflowRunDetails | null>(null);
  const [workflowHistory, setWorkflowHistory] = useState<WorkflowDecisionHistoryEntry[]>([]);
  const [workflowLoading, setWorkflowLoading] = useState(false);
  const [decisionRunId, setDecisionRunId] = useState('');
  const [decisionStage, setDecisionStage] = useState<WorkflowRunStageItem | null>(null);
  const [decisionTitleContext, setDecisionTitleContext] = useState('');
  const [decisionKind, setDecisionKind] = useState<WorkflowDecisionKind>('APPROVE');
  const [allowedDecisions, setAllowedDecisions] = useState<WorkflowDecisionKind[]>(['APPROVE', 'RETURN', 'REJECT']);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [decisionUploads, setDecisionUploads] = useState<DecisionUpload[]>([]);
  const [decisionReturnTarget, setDecisionReturnTarget] = useState<'details' | 'details-changes' | 'details-workflows' | 'workflow-inbox'>('details');
  // S11 W05-W07 Change Requests & Notifications state
  const [changesWorkspace, setChangesWorkspace] = useState<IntegrationChangeRequestsWorkspaceResponse | null>(null);
  const [changesLoading, setChangesLoading] = useState(false);
  const [editingCrId, setEditingCrId] = useState('');
  const [crSourceRevisionId, setCrSourceRevisionId] = useState('');
  const [crChangeTypeId, setCrChangeTypeId] = useState('');
  const [crReason, setCrReason] = useState('');
  const [crConsumerImpact, setCrConsumerImpact] = useState('');
  const [crRequiresNewApiVersion, setCrRequiresNewApiVersion] = useState(false);
  const [crTargetVersionLabel, setCrTargetVersionLabel] = useState('');
  const [crSelectedFileIds, setCrSelectedFileIds] = useState<Set<string>>(new Set());
  const [expandedCrIds, setExpandedCrIds] = useState<Record<string, boolean>>({});
  const [notificationsData, setNotificationsData] = useState<NotificationsListResponse | null>(null);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  // S12 P01-P03 Publishing & Consumer Version Usage state
  const [publicationsData, setPublicationsData] = useState<IntegrationPublicationsResponse | null>(null);
  const [expandedPubId, setExpandedPubId] = useState<string | null>(null);
  const [consumerVersionData, setConsumerVersionData] = useState<ConsumerVersionResponse | null>(null);
  const activeConsumerVersionIds = useMemo(() => {
    const usages =
      consumerVersionData?.activeUsages ??
      (consumerVersionData?.activeUsage ? [consumerVersionData.activeUsage] : []);
    return new Set(usages.map((u) => u.apiVersionId));
  }, [consumerVersionData]);
  const [publishingLoading, setPublishingLoading] = useState(false);
  const [consumerVersionLoading, setConsumerVersionLoading] = useState(false);
  const [publishRevisionsPool, setPublishRevisionsPool] = useState<
    Array<{
      revisionId: string;
      versionLabel: string;
      revisionNumber: number;
      files: RevisionFileItem[];
    }>
  >([]);
  const [publishRevisionId, setPublishRevisionId] = useState('');
  const [publishSelectedFileIds, setPublishSelectedFileIds] = useState<Set<string>>(new Set());
  const [certificateRevisionId, setCertificateRevisionId] = useState<string | null>(null);
  const [previewTargetFile, setPreviewTargetFile] = useState<RevisionFileItem | null>(null);
  const [createLookupsError, setCreateLookupsError] = useState<string | null>(null);
  const [versionsTabError, setVersionsTabError] = useState<{ message: string; isForbidden: boolean } | null>(null);
  const [filesTabError, setFilesTabError] = useState<{ message: string; isForbidden: boolean } | null>(null);
  const [workflowTabError, setWorkflowTabError] = useState<{ message: string; isForbidden: boolean } | null>(null);
  const [changesTabError, setChangesTabError] = useState<{ message: string; isForbidden: boolean } | null>(null);
  const [publishingTabError, setPublishingTabError] = useState<{ message: string; isForbidden: boolean } | null>(null);
  const [consumerVersionTabError, setConsumerVersionTabError] = useState<{ message: string; isForbidden: boolean } | null>(null);

  const handleApiError = useCallback(
    (err: unknown, fallbackTitle: string) => {
      if (err instanceof ApiProblemError && err.status === 401) {
        onSessionExpired();
        return;
      }
      const apiErr = err instanceof ApiProblemError ? err : null;
      setModal({
        variant: 'error',
        title: apiErr?.title ?? fallbackTitle,
        message: err instanceof Error ? err.message : fallbackTitle,
        traceId: apiErr?.traceId,
        blockingDependencies: apiErr?.blockingDependencies,
      });
    },
    [onSessionExpired]
  );

  const loadIntegrations = useCallback(async () => {
    if (!canViewGlobal) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await listIntegrations(
        { page, pageSize: 10, search: searchQuery, assignedToMe: null },
        lang
      );
      setItems(res.items);
      setTotalCount(res.totalCount);
      setTotalPages(Math.max(1, res.totalPages));
    } catch (err) {
      if (err instanceof ApiProblemError && err.status === 401) {
        onSessionExpired();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Load error');
    } finally {
      setLoading(false);
    }
  }, [canViewGlobal, lang, onSessionExpired, page, searchQuery]);

  const loadCreateLookups = useCallback(async () => {
    if (!canCreateGlobal) return;
    setCreateLookupsError(null);
    try {
      const docs = await listEligibleIntegrationDocuments(lang);
      setEligibleDocs(docs);
      setSelectedDocId((prev) => prev || docs[0]?.documentId || '');
    } catch (err) {
      if (err instanceof ApiProblemError && err.status === 401) {
        onSessionExpired();
        return;
      }
      if (err instanceof ApiProblemError && err.status === 403) {
        setCreateLookupsError(
          lang === 'ar'
            ? 'ليس لديك صلاحية استعراض وثائق API المتاحة لإنشاء تكامل.'
            : 'You do not have permission to view eligible API documents.'
        );
        return;
      }
      setCreateLookupsError(err instanceof Error ? err.message : null);
    }
  }, [canCreateGlobal, lang, onSessionExpired]);

  useEffect(() => {
    void loadIntegrations();
  }, [loadIntegrations]);

  useEffect(() => {
    void loadCreateLookups();
  }, [loadCreateLookups]);

  const openCreate = () => {
    setFormError(null);
    void loadCreateLookups();
    setMode('create');
  };

  const toTabErrorState = useCallback(
    (err: unknown, forbiddenAr: string, forbiddenEn: string): { message: string; isForbidden: boolean } | null => {
      if (err instanceof ApiProblemError && err.status === 401) {
        onSessionExpired();
        return null;
      }
      if (err instanceof ApiProblemError && err.status === 403) {
        return {
          message: err.message || (lang === 'ar' ? forbiddenAr : forbiddenEn),
          isForbidden: true,
        };
      }
      return {
        message: err instanceof Error ? err.message : lang === 'ar' ? 'تعذر تحميل البيانات.' : 'Failed to load data.',
        isForbidden: false,
      };
    },
    [lang, onSessionExpired]
  );

  const loadVersionsTab = useCallback(
    async (integrationId: string) => {
      if (!canViewVersionsGlobal) {
        setVersionsData(null);
        setVersionsTabError(null);
        return;
      }
      setVersionsLoading(true);
      setVersionsTabError(null);
      try {
        const [res, publications, usage] = await Promise.all([
          listIntegrationVersions(integrationId, lang),
          canViewPublicationsGlobal
            ? getIntegrationPublications(integrationId, lang).catch(() => null)
            : Promise.resolve(null),
          canViewConsumerUsageGlobal
            ? getIntegrationConsumerVersion(integrationId, lang).catch(() => null)
            : Promise.resolve(null),
        ]);
        setVersionsData(res);
        setPublicationsData(publications);
        if (usage) {
          setConsumerVersionData(usage);
        }
      } catch (err) {
        setVersionsData(null);
        setVersionsTabError(
          toTabErrorState(
            err,
            'حسابك لا يملك صلاحية استعراض إصدارات هذا التكامل.',
            'Your account does not have permission to view versions for this integration.'
          )
        );
      } finally {
        setVersionsLoading(false);
      }
    },
    [canViewConsumerUsageGlobal, canViewVersionsGlobal, canViewPublicationsGlobal, lang, toTabErrorState]
  );

  const loadWorkflowForRun = useCallback(
    async (runId?: string | null) => {
      if (!canViewWorkflowsGlobal || !runId) {
        setSelectedWorkflowRun(null);
        setWorkflowHistory([]);
        setWorkflowTabError(null);
        return;
      }
      setWorkflowLoading(true);
      setWorkflowTabError(null);
      try {
        const [runDetails, historyRes] = await Promise.all([
          getWorkflowRunDetails(runId, lang),
          getWorkflowHistory(runId, lang),
        ]);
        setSelectedWorkflowRun(runDetails);
        setWorkflowHistory(historyRes.entries);
      } catch (err) {
        setSelectedWorkflowRun(null);
        setWorkflowHistory([]);
        setWorkflowTabError(
          toTabErrorState(
            err,
            'حسابك لا يملك صلاحية استعراض مسار المراجعة والاعتماد لهذه النسخة.',
            'Your account does not have permission to view the workflow stages for this revision.'
          )
        );
      } finally {
        setWorkflowLoading(false);
      }
    },
    [canViewWorkflowsGlobal, lang, toTabErrorState]
  );

  const loadFilesWorkspaceTab = useCallback(
    async (integrationId: string, versionId?: string, revisionId?: string) => {
      if (!canViewFilesGlobal) {
        setFilesWorkspace(null);
        setSelectedWorkflowRun(null);
        setWorkflowHistory([]);
        setFilesTabError(null);
        return;
      }
      setFilesLoading(true);
      setFilesTabError(null);
      try {
        const res = await getIntegrationFilesWorkspace(
          integrationId,
          { versionId, revisionId },
          lang
        );
        setFilesWorkspace(res);
        setSelectedWorkspaceVersionId(res.selectedVersionId ?? '');
        setSelectedWorkspaceRevisionId(res.selectedRevision?.id ?? '');
        await loadWorkflowForRun(res.selectedRevision?.latestWorkflowRunId);
      } catch (err) {
        setFilesWorkspace(null);
        setSelectedWorkflowRun(null);
        setWorkflowHistory([]);
        setFilesTabError(
          toTabErrorState(
            err,
            'حسابك لا يملك صلاحية استعراض ملفات ونسخ التوثيق لهذا التكامل.',
            'Your account does not have permission to view files and revisions for this integration.'
          )
        );
      } finally {
        setFilesLoading(false);
      }
    },
    [canViewFilesGlobal, lang, loadWorkflowForRun, toTabErrorState]
  );

  const loadChangesTab = useCallback(
    async (integrationId: string) => {
      if (!canViewChangesGlobal) {
        setChangesWorkspace(null);
        setChangesTabError(null);
        return;
      }
      setChangesLoading(true);
      setChangesTabError(null);
      try {
        const res = await getIntegrationChangeRequests(integrationId, lang);
        setChangesWorkspace(res);
      } catch (err) {
        setChangesWorkspace(null);
        setChangesTabError(
          toTabErrorState(
            err,
            'حسابك لا يملك صلاحية استعراض طلبات التغيير لهذا التكامل.',
            'Your account does not have permission to view change requests for this integration.'
          )
        );
      } finally {
        setChangesLoading(false);
      }
    },
    [canViewChangesGlobal, lang, toTabErrorState]
  );

  const loadWorkflowsTab = useCallback(
    async (integrationId: string, preferredRunId?: string) => {
      if (!canViewWorkflowsGlobal) {
        setIntegrationWorkflowRuns([]);
        setSelectedWorkflowRun(null);
        setWorkflowHistory([]);
        setWorkflowTabError(null);
        return;
      }
      setIntegrationWorkflowsLoading(true);
      setWorkflowTabError(null);
      try {
        const res = await getIntegrationWorkflowRuns(integrationId, lang);
        setIntegrationWorkflowRuns(res.items);
        const chosenRunId =
          (preferredRunId && res.items.some((r) => r.runId === preferredRunId)
            ? preferredRunId
            : res.items[0]?.runId) ?? '';
        setSelectedIntegrationRunId(chosenRunId);
        await loadWorkflowForRun(chosenRunId || null);
      } catch (err) {
        setIntegrationWorkflowRuns([]);
        setSelectedWorkflowRun(null);
        setWorkflowHistory([]);
        setWorkflowTabError(
          toTabErrorState(
            err,
            'حسابك لا يملك صلاحية استعراض المراجعات والاعتمادات لهذا التكامل.',
            'Your account does not have permission to view approval workflows for this integration.'
          )
        );
      } finally {
        setIntegrationWorkflowsLoading(false);
      }
    },
    [canViewWorkflowsGlobal, lang, loadWorkflowForRun, toTabErrorState]
  );

  const loadPublishingTab = useCallback(
    async (integrationId: string) => {
      if (!canViewPublicationsGlobal) {
        setPublicationsData(null);
        setPublishingTabError(null);
        return;
      }
      setPublishingLoading(true);
      setPublishingTabError(null);
      try {
        const [pubsRes, usageRes, versRes] = await Promise.all([
          getIntegrationPublications(integrationId, lang),
          canViewConsumerUsageGlobal
            ? getIntegrationConsumerVersion(integrationId, lang).catch(() => null)
            : Promise.resolve(null),
          canViewVersionsGlobal
            ? listIntegrationVersions(integrationId, lang).catch(() => null)
            : Promise.resolve(null),
        ]);
        setPublicationsData(pubsRes);
        if (usageRes) {
          setConsumerVersionData(usageRes);
        }
        if (versRes) {
          setVersionsData(versRes);
        }
      } catch (err) {
        setPublicationsData(null);
        setPublishingTabError(
          toTabErrorState(
            err,
            'حسابك لا يملك صلاحية استعراض النشر لهذا التكامل.',
            'Your account does not have permission to view publication packages for this integration.'
          )
        );
      } finally {
        setPublishingLoading(false);
      }
    },
    [canViewConsumerUsageGlobal, canViewPublicationsGlobal, canViewVersionsGlobal, lang, toTabErrorState]
  );

  const loadConsumerVersionTab = useCallback(
    async (integrationId: string) => {
      if (!canViewConsumerUsageGlobal) {
        setConsumerVersionData(null);
        setConsumerVersionTabError(null);
        return;
      }
      setConsumerVersionLoading(true);
      setConsumerVersionTabError(null);
      try {
        const [usageRes, pubsRes] = await Promise.all([
          getIntegrationConsumerVersion(integrationId, lang),
          canViewPublicationsGlobal
            ? getIntegrationPublications(integrationId, lang).catch(() => null)
            : Promise.resolve(null),
        ]);
        setConsumerVersionData(usageRes);
        if (pubsRes) {
          setPublicationsData(pubsRes);
        }
      } catch (err) {
        setConsumerVersionData(null);
        setConsumerVersionTabError(
          toTabErrorState(
            err,
            'حسابك لا يملك صلاحية استعراض أو تعيين الإصدار النشط للمستهلك.',
            'Your account does not have permission to view active consumer version usage.'
          )
        );
      } finally {
        setConsumerVersionLoading(false);
      }
    },
    [canViewConsumerUsageGlobal, canViewPublicationsGlobal, lang, toTabErrorState]
  );

  useEffect(() => {
    if (mode !== 'details' || !details?.summary.id) return;
    if (activeTab === 'versions') {
      void loadVersionsTab(details.summary.id);
    } else if (activeTab === 'files' || activeTab === 'revisions') {
      void loadFilesWorkspaceTab(
        details.summary.id,
        selectedWorkspaceVersionId || undefined,
        selectedWorkspaceRevisionId || undefined
      );
    } else if (activeTab === 'changes') {
      void loadChangesTab(details.summary.id);
    } else if (activeTab === 'workflows') {
      void loadWorkflowsTab(details.summary.id, selectedIntegrationRunId || undefined);
    } else if (activeTab === 'publishing') {
      void loadPublishingTab(details.summary.id);
    } else if (activeTab === 'consumer-version') {
      void loadConsumerVersionTab(details.summary.id);
    }
  }, [
    activeTab,
    details?.summary.id,
    loadChangesTab,
    loadConsumerVersionTab,
    loadFilesWorkspaceTab,
    loadPublishingTab,
    loadVersionsTab,
    loadWorkflowsTab,
    mode,
    selectedIntegrationRunId,
    selectedWorkspaceRevisionId,
    selectedWorkspaceVersionId,
  ]);

  useEffect(() => {
    if (!notificationTarget || !canViewGlobal) return;
    let cancelled = false;
    void (async () => {
      try {
        const kind = notificationTarget.resourceKind.toUpperCase();
        if (kind === 'DOCUMENT_REVISION') {
          const revDetails = await getRevisionDetails(notificationTarget.resourceId, lang);
          if (cancelled) return;
          await openDetails(
            revDetails.integrationId,
            'revisions',
            revDetails.revision.apiVersionId,
            revDetails.revision.id
          );
        } else if (kind === 'CHANGE_REQUEST') {
          const cr = await getChangeRequestDetails(notificationTarget.resourceId, lang);
          if (cancelled) return;
          await openDetails(cr.integrationId, 'changes');
        } else if (kind === 'INTEGRATION') {
          await openDetails(notificationTarget.resourceId, 'files');
        }
      } catch (err) {
        if (!cancelled) {
          handleApiError(err, c.notificationsTitle);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notificationTarget?.nonce]);

  const openDetails = async (
    integrationId: string,
    initialTab: DetailsTab = 'files',
    targetVersionId = '',
    targetRevisionId = ''
  ) => {
    setMode('details');
    setActiveTab(initialTab);
    setVersionsData(null);
    setPublicationsData(null);
    setConsumerVersionData(null);
    setFilesWorkspace(null);
    setChangesWorkspace(null);
    setIntegrationWorkflowRuns([]);
    setSelectedIntegrationRunId('');
    setVersionsTabError(null);
    setFilesTabError(null);
    setWorkflowTabError(null);
    setChangesTabError(null);
    setPublishingTabError(null);
    setConsumerVersionTabError(null);
    setSelectedWorkspaceVersionId(targetVersionId);
    setSelectedWorkspaceRevisionId(targetRevisionId);
    setVerifiedDownloadNotice(null);
    setDetailsLoading(true);
    try {
      const full = await getIntegrationDetails(integrationId, lang);
      setDetails(full);
    } catch (err) {
      setMode('list');
      handleApiError(err, c.detailsTitle);
    } finally {
      setDetailsLoading(false);
    }
  };

  const selectedEligibleDoc = useMemo(
    () => eligibleDocs.find((d) => d.documentId === selectedDocId) ?? null,
    [eligibleDocs, selectedDocId]
  );

  const handleCreateSubmit = async () => {
    setFormError(null);
    if (!selectedDocId) {
      setFormError(c.validationDoc);
      return;
    }

    setSubmitting(true);
    try {
      await createIntegration(
        {
          documentId: selectedDocId,
          referenceCode: null,
        },
        lang
      );
      setModal({ variant: 'success', title: c.createdTitle, message: c.createdMsg });
      setMode('list');
      await Promise.all([loadIntegrations(), loadCreateLookups()]);
    } catch (err) {
      handleApiError(err, c.createTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const openCreateVersion = () => {
    setFormError(null);
    setNewVersionLabel('');
    setMode('create-version');
  };

  const handleCreateVersionSubmit = async () => {
    if (!details) return;
    setFormError(null);
    if (!newVersionLabel.trim()) {
      setFormError(c.versionsValidationEmpty);
      return;
    }

    setSubmitting(true);
    try {
      const created = await createIntegrationVersion(details.summary.id, newVersionLabel.trim(), lang);
      setSelectedWorkspaceVersionId(created.id);
      setModal({ variant: 'success', title: c.versionsCreatedTitle, message: c.versionsCreatedMsg });
      const refreshed = await getIntegrationDetails(details.summary.id, lang);
      setDetails(refreshed);
      setMode('details');
      setActiveTab('versions');
      await Promise.all([loadVersionsTab(details.summary.id), loadIntegrations()]);
    } catch (err) {
      handleApiError(err, c.versionsCreateTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleInitializeDraftRevision = async (versionId: string) => {
    if (!details) return;
    setSubmitting(true);
    try {
      await createDraftDocumentRevision(versionId, lang);
      setModal({ variant: 'success', title: c.draftCreatedTitle, message: c.draftCreatedMsg });
      const refreshed = await getIntegrationDetails(details.summary.id, lang);
      setDetails(refreshed);
      await loadFilesWorkspaceTab(details.summary.id, versionId);
    } catch (err) {
      handleApiError(err, c.filesInitDraftBtn);
    } finally {
      setSubmitting(false);
    }
  };

  const openUploadFile = (preferredFileTypeId?: string) => {
    setFormError(null);
    setSelectedLocalFile(null);
    setFileInputResetKey((k) => k + 1);
    const firstTypeId =
      preferredFileTypeId ??
      filesWorkspace?.selectedRevision?.requirements[0]?.fileTypeId ??
      details?.requirementRules[0]?.fileTypeId ??
      '';
    setSelectedUploadFileTypeId(firstTypeId);
    setMode('upload-file');
  };

  const handleUploadFileSubmit = async () => {
    if (!details || !filesWorkspace?.selectedRevision) return;
    setFormError(null);
    if (!selectedUploadFileTypeId || !selectedLocalFile) {
      setFormError(c.filesValidationMissing);
      return;
    }

    setSubmitting(true);
    try {
      const result = await uploadRevisionFile(
        filesWorkspace.selectedRevision.id,
        selectedUploadFileTypeId,
        selectedLocalFile,
        lang
      );

      if (result.statusCode === 202 || result.file.scanStatus === 'PENDING_SCAN') {
        setModal({
          variant: 'warning',
          title: c.uploadPendingTitle,
          message: c.uploadPendingMsg(result.file.originalName),
        });
      } else {
        setModal({
          variant: 'success',
          title: c.uploadCleanTitle,
          message: c.uploadCleanMsg(result.file.originalName),
        });
      }

      setMode('details');
      setActiveTab('files');
      await loadFilesWorkspaceTab(details.summary.id, selectedWorkspaceVersionId || undefined);
    } catch (err) {
      handleApiError(err, c.filesUploadTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRescanFile = async (file: RevisionFileItem) => {
    if (!details) return;
    setSubmitting(true);
    try {
      const result = await rescanRevisionFile(file.revisionId, file.id, lang);
      if (result.statusCode === 202 || result.file.scanStatus === 'PENDING_SCAN') {
        setModal({
          variant: 'warning',
          title: c.rescanStillPendingTitle,
          message: c.rescanStillPendingMsg,
        });
      } else {
        setModal({
          variant: 'success',
          title: c.uploadCleanTitle,
          message: c.uploadCleanMsg(result.file.originalName),
        });
      }
      await loadFilesWorkspaceTab(details.summary.id, selectedWorkspaceVersionId || undefined);
    } catch (err) {
      handleApiError(err, c.rescanBtn);
      await loadFilesWorkspaceTab(details.summary.id, selectedWorkspaceVersionId || undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const promptRemoveFile = (file: RevisionFileItem) => {
    if (!details) return;
    setModal({
      variant: 'confirm',
      title: c.removeConfirmTitle,
      message: c.removeConfirmMsg(file.originalName),
      onConfirmAction: () => {
        void (async () => {
          setSubmitting(true);
          try {
            await deleteDraftRevisionFile(file.revisionId, file.id, lang);
            setModal({ variant: 'success', title: c.fileRemovedTitle, message: c.fileRemovedMsg });
            await loadFilesWorkspaceTab(details.summary.id, selectedWorkspaceVersionId || undefined);
          } catch (err) {
            handleApiError(err, c.removeConfirmTitle);
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const promptSubmitRevision = (revisionId: string, revisionNumber: number) => {
    if (!details) return;
    setModal({
      variant: 'confirm',
      title: c.submitRevisionConfirmTitle,
      message: c.submitRevisionConfirmMsg(revisionNumber),
      onConfirmAction: () => {
        void (async () => {
          setSubmitting(true);
          try {
            const result = await submitDocumentRevision(revisionId, lang);
            setModal({
              variant: 'success',
              title: c.submitRevisionSuccessTitle,
              message: c.submitRevisionSuccessMsg(result.revision.revisionNumber, result.cleanFilesCount),
            });
            const refreshed = await getIntegrationDetails(details.summary.id, lang);
            setDetails(refreshed);
            await loadFilesWorkspaceTab(details.summary.id, selectedWorkspaceVersionId || undefined, result.revision.id);
          } catch (err) {
            handleApiError(err, c.submitRevisionConfirmTitle);
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const isRevisionInFlightStatus = (status: string): boolean =>
    status === 'DRAFT' ||
    status === 'RETURNED' ||
    status === 'SUBMITTED' ||
    status === 'IN_REVIEW';

  const getEligibleWorkingCopyBaseRevisions = (
    revisions: DocumentRevisionItem[]
  ): DocumentRevisionItem[] => {
    if (revisions.some((r) => isRevisionInFlightStatus(r.status))) {
      return [];
    }
    const approvedSorted = revisions
      .filter((r) => r.status === 'APPROVED')
      .sort((a, b) => b.revisionNumber - a.revisionNumber);
    const latestApproved = approvedSorted[0];
    if (!latestApproved) {
      return [];
    }
    const alreadyHasSuccessor = revisions.some(
      (child) => child.baseRevisionId === latestApproved.id && child.status !== 'REJECTED'
    );
    return alreadyHasSuccessor ? [] : [latestApproved];
  };

  const canRevisionOpenWorkingCopy = (
    revisions: DocumentRevisionItem[],
    revisionId: string
  ): boolean =>
    getEligibleWorkingCopyBaseRevisions(revisions).some((r) => r.id === revisionId);

  const openCreateWorkingCopy = (preferredBaseId?: string) => {
    setFormError(null);
    const allRevs = filesWorkspace?.revisions ?? [];
    const approvedRevs = getEligibleWorkingCopyBaseRevisions(allRevs);
    const chosenBaseId =
      preferredBaseId && approvedRevs.some((r) => r.id === preferredBaseId)
        ? preferredBaseId
        : approvedRevs[0]?.id ?? '';
    setWorkingCopyBaseRevisionId(chosenBaseId);

    const usedCrIds = new Set(
      allRevs.map((r) => r.changeRequestId).filter((id): id is string => Boolean(id))
    );
    const matchingCrs = (filesWorkspace?.approvedChangeRequests ?? []).filter(
      (cr) =>
        !usedCrIds.has(cr.id) &&
        (!chosenBaseId || cr.sourceRevisionId === chosenBaseId)
    );
    setWorkingCopyChangeRequestId(matchingCrs[0]?.id ?? '');
    setMode('create-working-copy');
  };

  const openWorkingCopyFromChangeRequest = async (cr: ChangeRequestItem) => {
    if (!details) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const ws = await getIntegrationFilesWorkspace(
        details.summary.id,
        { revisionId: cr.sourceRevisionId },
        lang
      );
      setFilesWorkspace(ws);
      setSelectedWorkspaceVersionId(ws.selectedVersionId ?? cr.sourceApiVersionId ?? '');
      setSelectedWorkspaceRevisionId(ws.selectedRevision?.id ?? cr.sourceRevisionId);
      setWorkingCopyBaseRevisionId(cr.sourceRevisionId);
      setWorkingCopyChangeRequestId(cr.id);
      setMode('create-working-copy');
    } catch (err) {
      handleApiError(err, c.workingCopyTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateWorkingCopySubmit = async () => {
    if (!details || !selectedWorkspaceVersionId) return;
    setFormError(null);
    if (!workingCopyBaseRevisionId || !workingCopyChangeRequestId) {
      setFormError(c.workingCopyValidationMissing);
      return;
    }

    setSubmitting(true);
    try {
      const created = await createWorkingCopyRevision(
        selectedWorkspaceVersionId,
        workingCopyBaseRevisionId,
        workingCopyChangeRequestId,
        lang
      );
      setSelectedWorkspaceRevisionId(created.id);
      setModal({
        variant: 'success',
        title: c.workingCopyCreatedTitle,
        message: c.workingCopyCreatedMsg(created.revisionNumber),
      });
      const refreshed = await getIntegrationDetails(details.summary.id, lang);
      setDetails(refreshed);
      setMode('details');
      setActiveTab('files');
      await loadFilesWorkspaceTab(details.summary.id, selectedWorkspaceVersionId, created.id);
    } catch (err) {
      handleApiError(err, c.workingCopyTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadRevisionFile = async (file: RevisionFileItem) => {
    try {
      const result = await downloadBinaryFileVerified(
        getRevisionFileDownloadUrl(file.revisionId, file.id),
        file.originalName,
        lang
      );
      setVerifiedDownloadNotice(
        c.verifiedDownloadNotice(result.filename || file.originalName)
      );
    } catch (err) {
      handleApiError(err, c.downloadBtn);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
  };

  const loadWorkflowInbox = useCallback(async () => {
    if (!canViewWorkflowsGlobal) return;
    setInboxLoading(true);
    try {
      const res = await getWorkflowInbox(lang);
      setWorkflowInbox(res.items);
    } catch (err) {
      handleApiError(err, c.workflowInboxTitle);
    } finally {
      setInboxLoading(false);
    }
  }, [canViewWorkflowsGlobal, c.workflowInboxTitle, handleApiError, lang]);

  const openWorkflowInbox = () => {
    setMode('workflow-inbox');
    void loadWorkflowInbox();
  };

  const openDecideStage = async (
    runId: string,
    stage: WorkflowRunStageItem,
    titleContext: string,
    returnTarget: 'details' | 'details-changes' | 'details-workflows' | 'workflow-inbox'
  ) => {
    setFormError(null);
    setDecisionRunId(runId);
    setDecisionStage(stage);
    setDecisionTitleContext(titleContext);
    setSubmitting(true);
    try {
      const run = await getWorkflowRunDetails(runId, lang);
      const allowed = run.allowedDecisions ?? ['APPROVE', 'RETURN', 'REJECT'];
      setAllowedDecisions(allowed);
      setDecisionKind(allowed[0] ?? 'APPROVE');
    } catch (error) {
      handleApiError(error, c.workflowDecisionTitle);
      return;
    } finally { setSubmitting(false); }
    setDecisionNotes('');
    setDecisionUploads([]);
    setDecisionReturnTarget(returnTarget);
    setMode('decide-stage');
  };

  const handleSubmitStageDecision = async () => {
    if (!decisionRunId || !decisionStage) return;
    setFormError(null);
    const trimmed = decisionNotes.trim();
    if ((decisionKind === 'RETURN' || decisionKind === 'REJECT') && !trimmed) {
      setFormError(c.decisionNotesRequiredErr);
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitWorkflowStageDecision(
        decisionRunId,
        decisionStage.id,
        { decision: decisionKind, notes: trimmed || null, attachments: decisionUploads },
        lang
      );
      setModal({
        variant: 'success',
        title: c.decisionRecordedTitle,
        message: c.decisionRecordedMsg(res.outcomeStatus),
      });

      if (decisionReturnTarget === 'workflow-inbox') {
        setMode('workflow-inbox');
        await loadWorkflowInbox();
      } else if (decisionReturnTarget === 'details-workflows' && details) {
        const refreshed = await getIntegrationDetails(details.summary.id, lang);
        setDetails(refreshed);
        setMode('details');
        setActiveTab('workflows');
        await loadWorkflowsTab(details.summary.id, decisionRunId);
      } else if (decisionReturnTarget === 'details-changes' && details) {
        const refreshed = await getIntegrationDetails(details.summary.id, lang);
        setDetails(refreshed);
        setMode('details');
        setActiveTab('changes');
        await loadChangesTab(details.summary.id);
      } else if (details) {
        const refreshed = await getIntegrationDetails(details.summary.id, lang);
        setDetails(refreshed);
        setMode('details');
        setActiveTab('revisions');
        await loadFilesWorkspaceTab(
          details.summary.id,
          selectedWorkspaceVersionId || undefined,
          selectedWorkspaceRevisionId || undefined
        );
      } else {
        setMode('list');
      }
    } catch (err) {
      handleApiError(err, c.workflowDecisionTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const openCreateChangeRequest = () => {
    if (!changesWorkspace) return;
    setFormError(null);
    setEditingCrId('');
    const firstRev = changesWorkspace.eligibleRevisions[0];
    setCrSourceRevisionId(firstRev?.revisionId ?? '');
    setCrChangeTypeId(changesWorkspace.allowedChangeTypes[0]?.changeTypeId ?? '');
    setCrReason('');
    setCrConsumerImpact('');
    setCrRequiresNewApiVersion(false);
    setCrTargetVersionLabel('');
    setCrSelectedFileIds(new Set());
    setMode('create-change-request');
  };

  const openEditChangeRequest = (cr: ChangeRequestItem) => {
    setFormError(null);
    setEditingCrId(cr.id);
    setCrSourceRevisionId(cr.sourceRevisionId);
    setCrChangeTypeId(cr.changeTypeId);
    setCrReason(cr.reason);
    setCrConsumerImpact(cr.consumerImpact ?? '');
    setCrRequiresNewApiVersion(Boolean(cr.requiresNewApiVersion));
    setCrTargetVersionLabel(cr.targetVersionLabel ?? '');
    setCrSelectedFileIds(new Set(cr.affectedFiles.map((f) => f.revisionFileId)));
    setMode('edit-change-request');
  };

  const handleSaveChangeRequestSubmit = async () => {
    if (!details) return;
    setFormError(null);
    const affectedIds = Array.from(crSelectedFileIds);
    if (!crSourceRevisionId || !crChangeTypeId || !crReason.trim() || affectedIds.length === 0) {
      setFormError(c.crValidationMissing);
      return;
    }
    if (crRequiresNewApiVersion && !crTargetVersionLabel.trim()) {
      setFormError(
        lang === 'ar'
          ? 'يرجى تحديد رقم/تسمية الإصدار الجديد المقترح عند اختيار فتح إصدار API جديد.'
          : 'Please specify the proposed new API version label when requesting a new API version.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'edit-change-request' && editingCrId) {
        await updateChangeRequest(
          editingCrId,
          {
            changeTypeId: crChangeTypeId,
            reason: crReason.trim(),
            consumerImpact: crConsumerImpact.trim() || null,
            requiresNewApiVersion: crRequiresNewApiVersion,
            targetVersionLabel: crRequiresNewApiVersion ? crTargetVersionLabel.trim() : null,
            affectedSourceFileIds: affectedIds,
          },
          lang
        );
        setModal({ variant: 'success', title: c.crUpdatedTitle, message: c.crUpdatedMsg });
      } else {
        await createChangeRequest(
          details.summary.id,
          {
            sourceRevisionId: crSourceRevisionId,
            changeTypeId: crChangeTypeId,
            reason: crReason.trim(),
            consumerImpact: crConsumerImpact.trim() || null,
            requiresNewApiVersion: crRequiresNewApiVersion,
            targetVersionLabel: crRequiresNewApiVersion ? crTargetVersionLabel.trim() : null,
            affectedSourceFileIds: affectedIds,
          },
          lang
        );
        setModal({ variant: 'success', title: c.crCreatedTitle, message: c.crCreatedMsg });
      }

      const refreshed = await getIntegrationDetails(details.summary.id, lang);
      setDetails(refreshed);
      setMode('details');
      setActiveTab('changes');
      await loadChangesTab(details.summary.id);
    } catch (err) {
      handleApiError(err, mode === 'edit-change-request' ? c.crEditTitle : c.crCreateTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateNewVersionFromChangeRequest = async (cr: ChangeRequestItem) => {
    if (!details) return;
    setSubmitting(true);
    try {
      const createdVersion = await createIntegrationVersion(
        details.summary.id,
        cr.targetVersionLabel ?? '',
        lang,
        cr.id
      );
      setSelectedWorkspaceVersionId(createdVersion.id);
      setSelectedWorkspaceRevisionId(createdVersion.createdRevisionId ?? '');
      setModal({
        variant: 'success',
        title: lang === 'ar' ? 'تم إنشاء الإصدار الجديد وفتح مسودة التنفيذ' : 'New API Version & Working Copy Created',
        message:
          lang === 'ar'
            ? `تم إنشاء الإصدار (${createdVersion.versionLabel}) بناءً على طلب التغيير المعتمد وفتح مسودة التوثيق (#1) مع ترحيل الملفات المعتمدة غير المتأثرة.`
            : `Created API version (${createdVersion.versionLabel}) from the approved change request and initialized working copy (#1) with carried-forward unaffected files.`,
      });
      const refreshed = await getIntegrationDetails(details.summary.id, lang);
      setDetails(refreshed);
      setMode('details');
      setActiveTab('files');
      await Promise.all([
        loadVersionsTab(details.summary.id),
        loadChangesTab(details.summary.id),
        loadFilesWorkspaceTab(
          details.summary.id,
          createdVersion.id,
          createdVersion.createdRevisionId ?? undefined
        ),
        loadIntegrations(),
      ]);
    } catch (err) {
      handleApiError(err, c.versionsCreateTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitChangeRequest = async (crId: string) => {
    if (!details) return;
    setSubmitting(true);
    try {
      await submitChangeRequest(crId, lang);
      setModal({ variant: 'success', title: c.crSubmittedTitle, message: c.crSubmittedMsg });
      const refreshed = await getIntegrationDetails(details.summary.id, lang);
      setDetails(refreshed);
      await loadChangesTab(details.summary.id);
    } catch (err) {
      handleApiError(err, c.crSubmitBtn);
    } finally {
      setSubmitting(false);
    }
  };

  const loadNotificationsCenter = useCallback(async () => {
    setNotificationsLoading(true);
    try {
      const res = await getMyNotifications(false, lang);
      setNotificationsData(res);
    } catch (err) {
      handleApiError(err, c.notificationsTitle);
    } finally {
      setNotificationsLoading(false);
    }
  }, [c.notificationsTitle, handleApiError, lang]);

  const openNotificationsCenter = () => {
    setMode('notifications');
    void loadNotificationsCenter();
  };

  const handleMarkNotificationRead = async (notificationId: string) => {
    setSubmitting(true);
    try {
      await markNotificationAsRead(notificationId, lang);
      await loadNotificationsCenter();
    } catch (err) {
      handleApiError(err, c.notificationsTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const openPublishRevisionForm = async () => {
    if (!details) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const vers = versionsData ?? (await listIntegrationVersions(details.summary.id, lang));
      const pool: Array<{
        revisionId: string;
        versionLabel: string;
        revisionNumber: number;
        files: RevisionFileItem[];
      }> = [];

      const activePubRevIds = new Set(
        (publicationsData?.publications ?? [])
          .filter((p) => p.state === 'PUBLISHED')
          .map((p) => p.revisionId)
      );

      for (const ver of vers.versions) {
        if (ver.isArchived) continue;
        const ws = await getIntegrationFilesWorkspace(details.summary.id, { versionId: ver.id }, lang);
        for (const rev of ws.revisions) {
          if (rev.status === 'APPROVED' && !activePubRevIds.has(rev.id)) {
            const revWs =
              ws.selectedRevision?.id === rev.id
                ? ws
                : await getIntegrationFilesWorkspace(
                    details.summary.id,
                    { versionId: ver.id, revisionId: rev.id },
                    lang
                  );
            const cleanFiles = revWs.files.filter((f) => f.scanStatus === 'CLEAN');
            if (cleanFiles.length > 0) {
              pool.push({
                revisionId: rev.id,
                versionLabel: ver.versionLabel,
                revisionNumber: rev.revisionNumber,
                files: cleanFiles,
              });
            }
          }
        }
      }

      if (pool.length === 0) {
        setModal({
          variant: 'info',
          title: c.publishTitle,
          message:
            lang === 'ar'
              ? 'جميع النسخ المعتمدة الحالية إما منشورة بالفعل حاليًا أو تابعة لإصدارات مؤرشفة (الإصدار المؤرشف لا يمكن إعادة نشره).'
              : 'All currently approved revisions are either already published or belong to archived versions (archived versions cannot be republished).',
        });
        return;
      }

      setPublishRevisionsPool(pool);
      const first = pool[0];
      setPublishRevisionId(first?.revisionId ?? '');
      setPublishSelectedFileIds(new Set(first ? first.files.map((f) => f.id) : []));
      setMode('publish-revision');
    } catch (err) {
      handleApiError(err, c.publishTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitPublishRevision = async () => {
    if (!details) return;
    if (!publishRevisionId || publishSelectedFileIds.size === 0) {
      setFormError(c.publishValidationMissing);
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const created = await publishApprovedRevision(
        publishRevisionId,
        Array.from(publishSelectedFileIds),
        lang
      );
      setModal({
        variant: 'success',
        title: c.publishSuccessTitle,
        message: c.publishSuccessMsg(created.versionLabel, created.files.length),
      });
      const refreshed = await getIntegrationDetails(details.summary.id, lang);
      setDetails(refreshed);
      setMode('details');
      setActiveTab('publishing');
      await loadPublishingTab(details.summary.id);
    } catch (err) {
      handleApiError(err, c.publishTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestWithdrawPublication = (
    pubId: string,
    versionLabel: string,
    revisionNumber: number,
    apiVersionId?: string
  ) => {
    if (!details) return;
    const integrationId = details.summary.id;
    const publishedList = (publicationsData?.publications ?? []).filter((p) => p.state === 'PUBLISHED');
    const isSolePublished = publishedList.length <= 1;
    const isActiveConsumerVer =
      Boolean(apiVersionId) && activeConsumerVersionIds.has(apiVersionId!);
    const activeWarning = isSolePublished
      ? lang === 'ar'
        ? '\n\nتنبيه هام: هذا هو الإصدار الوحيد المنشور حاليًا لهذا التكامل. إيقاف نشره سيحجب الملفات عن الجهة المستهلكة ويُنهي حالة الإصدار النشط تلقائيًا (ويمكنك إعادة نشره لاحقًا ما لم تقم بأرشفته).'
        : '\n\nWarning: This is the only published package for this integration. Withdrawing it will revoke consumer access and automatically clear the active consumer version (you can republish it later unless archived).'
      : isActiveConsumerVer
        ? lang === 'ar'
          ? '\n\nتنبيه: هذا الإصدار هو الإصدار النشط حاليًا لدى المستهلك؛ إيقاف نشره سيُلغي حالة الإصدار النشط تلقائيًا.'
          : '\n\nWarning: This version is currently set as the active consumer version; withdrawing it will automatically clear the active consumer version.'
        : '';
    setModal({
      variant: 'confirm',
      title: c.withdrawConfirmTitle,
      message: `${c.withdrawConfirmMsg(versionLabel, revisionNumber)}${activeWarning}`,
      onConfirmAction: () => {
        void (async () => {
          setSubmitting(true);
          try {
            await withdrawPublication(pubId, lang);
            setModal({
              variant: 'success',
              title: c.withdrawSuccessTitle,
              message: c.withdrawSuccessMsg,
            });
            const refreshed = await getIntegrationDetails(integrationId, lang);
            setDetails(refreshed);
            await loadPublishingTab(integrationId);
          } catch (err) {
            handleApiError(err, c.withdrawBtn);
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const handleToggleVersionRevisions = async (versionId: string) => {
    if (!details) return;
    if (expandedVersionId === versionId) {
      setExpandedVersionId(null);
      return;
    }
    setExpandedVersionId(versionId);
    setExpandedRevisionsLoading(true);
    try {
      const ws = await getIntegrationFilesWorkspace(details.summary.id, { versionId }, lang);
      setExpandedVersionRevisions(ws.revisions);
    } catch (err) {
      handleApiError(err, c.revisionsHistoryTitle);
      setExpandedVersionId(null);
    } finally {
      setExpandedRevisionsLoading(false);
    }
  };

  const handleRequestArchiveVersion = (versionId: string, versionLabel: string) => {
    if (!details) return;
    const integrationId = details.summary.id;
    setModal({
      variant: 'confirm',
      title: lang === 'ar' ? `تأكيد أرشفة الإصدار ${versionLabel}` : `Confirm Archive Version ${versionLabel}`,
      message:
        lang === 'ar'
          ? `سيصبح الإصدار (${versionLabel}) مؤرشفًا وللقراءة فقط نهائيًا: لن يمكن إنشاء مراجعات جديدة أو طلبات تغيير أو نشر هذا الإصدار مستقبلًا، مع بقاء ملفاته وسجله للتدقيق.`
          : `Version (${versionLabel}) will become permanently archived (read-only): no new revisions, change requests, or publications will be allowed, while history remains intact for audit.`,
      onConfirmAction: () => {
        void (async () => {
          setSubmitting(true);
          try {
            await archiveApiVersion(versionId, lang);
            setModal({
              variant: 'success',
              title: lang === 'ar' ? 'تمت أرشفة الإصدار' : 'Version Archived',
              message:
                lang === 'ar'
                  ? `تمت أرشفة الإصدار (${versionLabel}) بنجاح وأصبح للقراءة فقط.`
                  : `Version (${versionLabel}) has been archived and is now read-only.`,
            });
            await Promise.all([
              loadVersionsTab(integrationId),
              loadPublishingTab(integrationId),
            ]);
          } catch (err) {
            handleApiError(err, lang === 'ar' ? 'أرشفة الإصدار' : 'Archive Version');
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const handleActivateConsumerVersion = (apiVersionId: string, versionLabel: string) => {
    if (!details || submitting) return;
    const integrationId = details.summary.id;
    setUsageReason('');
    setModal({
      requiresReason: true,
      variant: 'confirm',
      title: lang === 'ar' ? `تأكيد تفعيل الإصدار ${versionLabel}` : `Confirm Activate Version ${versionLabel}`,
      message:
        lang === 'ar'
          ? `سيتم تفعيل الإصدار (${versionLabel}) كإصدار نشط للمستهلك مع بقاء أي إصدارات نشطة أخرى مفعّلة كما هي.`
          : `Version (${versionLabel}) will be activated for the consumer while keeping any other currently active versions active.`,
      onConfirmAction: (reason) => {
        void (async () => {
          setSubmitting(true);
          try {
            const updated = await activateIntegrationConsumerVersion(integrationId, apiVersionId, reason, lang);
            setConsumerVersionData(updated);
            setModal({
              variant: 'success',
              title: lang === 'ar' ? 'تم تفعيل الإصدار' : 'Version Activated',
              message:
                lang === 'ar'
                  ? `تم تفعيل الإصدار (${versionLabel}) كإصدار نشط للمستهلك بنجاح.`
                  : `Version (${versionLabel}) is now active for the consumer.`,
            });
            await loadPublishingTab(integrationId);
          } catch (err) {
            handleApiError(err, c.consumerVersionTitle);
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const handleDeactivateConsumerVersion = (apiVersionId: string, versionLabel: string) => {
    if (!details || submitting) return;
    const integrationId = details.summary.id;
    setUsageReason('');
    setModal({
      requiresReason: true,
      variant: 'confirm',
      title: lang === 'ar' ? `تأكيد إيقاف تفعيل الإصدار ${versionLabel}` : `Confirm Deactivate Version ${versionLabel}`,
      message:
        lang === 'ar'
          ? `سيتم إنهاء فترة التفعيل الحالية للإصدار (${versionLabel}) للمستهلك، مع بقاء سجل الفترة محفوظًا للتدقيق.`
          : `The current active period for version (${versionLabel}) will be ended while preserving its audit history.`,
      onConfirmAction: (reason) => {
        void (async () => {
          setSubmitting(true);
          try {
            const updated = await deactivateIntegrationConsumerVersion(integrationId, apiVersionId, reason, lang);
            setConsumerVersionData(updated);
            setModal({
              variant: 'success',
              title: lang === 'ar' ? 'تم إيقاف تفعيل الإصدار' : 'Version Deactivated',
              message:
                lang === 'ar'
                  ? `تم إيقاف تفعيل الإصدار (${versionLabel}) للمستهلك بنجاح.`
                  : `Version (${versionLabel}) has been deactivated for the consumer.`,
            });
            await loadPublishingTab(integrationId);
          } catch (err) {
            handleApiError(err, c.consumerVersionTitle);
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const hasSelectedWorkflowAction = !!(
    canDecideWorkflowsGlobal &&
    selectedWorkflowRun?.canCurrentUserDecideActiveStage &&
    selectedWorkflowRun.stages.some((stage) =>
      stage.status === 'ACTIVE' && stage.id === selectedWorkflowRun.activeStageId)
  );

  const renderScanStatusBadge = (status: string) => {
    switch (status) {
      case 'CLEAN':
        return <StatusBadge variant="success">{c.scanClean}</StatusBadge>;
      case 'PENDING_SCAN':
        return <StatusBadge variant="warning">{c.scanPending}</StatusBadge>;
      case 'INFECTED':
        return <StatusBadge variant="danger">{c.scanInfected}</StatusBadge>;
      default:
        return <StatusBadge variant="danger">{c.scanInvalid}</StatusBadge>;
    }
  };
  const formatStateBadge = (rawState: string) => {
    switch (rawState.toUpperCase()) {
      case 'ACTIVE':
        return { variant: 'success' as const, label: c.stateActive };
      case 'DRAFT':
        return { variant: 'warning' as const, label: c.stateDraft };
      default:
        return { variant: 'danger' as const, label: c.stateArchived };
    }
  };

  const formatModeLabel = (rawMode: string) => {
    switch (rawMode.toUpperCase()) {
      case 'REQUIRED':
        return c.modeRequired;
      case 'OPTIONAL':
        return c.modeOptional;
      default:
        return c.modeConditional;
    }
  };

  if (mode === 'create' && !canCreateGlobal) {
    return (
      <section className="surface-card">
        <ErrorState title={c.noCreateTitle} message={c.noCreateDesc} />
      </section>
    );
  }

  if (mode !== 'create' && !canViewGlobal) {
    return (
      <section className="surface-card">
        <ErrorState title={c.noViewTitle} message={c.noViewDesc} />
      </section>
    );
  }

  const handleDeleteIntegration = (row: IntegrationItem) => {
    setModal({
      variant: 'confirm',
      title: c.deleteConfirmTitle,
      message: c.deleteConfirmMsg,
      onConfirmAction: () => {
        void (async () => {
          setSubmitting(true);
          try {
            await deleteIntegration(row.id, lang);
            setModal({ variant: 'success', title: c.deleteSuccessTitle, message: c.deleteSuccessMsg });
            await loadIntegrations();
          } catch (err) {
            handleApiError(err, c.deleteConfirmTitle);
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const integrationColumns: DataTableColumn<IntegrationItem>[] = [
    {
      key: 'doc',
      header: c.colDoc,
      render: (row) => (
        <div>
          <strong>{pickLocalized(lang, row.derivedTitle, row.derivedTitleEn)}</strong>
          {row.derivedTitleEn && row.derivedTitleEn !== row.derivedTitle && (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              {lang === 'ar' ? row.derivedTitleEn : row.derivedTitle}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'group',
      header: c.colGroup,
      render: (row) => <span>{pickLocalized(lang, row.apiGroupName, row.apiGroupNameEn)}</span>,
    },
    {
      key: 'versions',
      header: c.colVersions,
      render: (row) => <code className="ltr-code">{row.versionsCount}</code>,
    },
    {
      key: 'state',
      header: c.colState,
      render: (row) => {
        const st = formatStateBadge(row.documentState);
        return <StatusBadge variant={st.variant}>{st.label}</StatusBadge>;
      },
    },
    {
      key: 'actions',
      header: c.colActions,
      render: (row) => {
        const myDocPerms = new Set(row.myDocumentPermissions ?? []);
        return (
          <div className="row-actions">
            <RowActionButton
              icon="eye"
              label={c.detailsBtn}
              onClick={() => void openDetails(row.id)}
            />
            {canDeleteGlobal && myDocPerms.has('doc.manage_integration') && (
              <RowActionButton
                icon="trash"
                label={c.deleteBtn}
                variant="danger"
                disabled={submitting}
                onClick={() => handleDeleteIntegration(row)}
              />
            )}
          </div>
        );
      },
    },
  ];

  return (
    <>
      {mode === 'create-version' && details ? (
        <StandaloneFormPage
          modeBadgeLabel={c.versionsCreateBadge}
          formTitle={`${c.versionsCreateTitle}: ${pickLocalized(lang, details.summary.derivedTitle, details.summary.derivedTitleEn)}`}
          formSubtitle={c.versionsCreateSub}
          backButtonLabel={c.backDetailsBtn}
          submitButtonLabel={c.versionsSaveBtn}
          cancelButtonLabel={c.cancelBtn}
          isSubmitting={submitting}
          onBack={() => {
            setMode('details');
            setActiveTab('versions');
          }}
          onCancel={() => {
            setMode('details');
            setActiveTab('versions');
          }}
          onSubmit={() => void handleCreateVersionSubmit()}
        >
          {formError && (
            <p className="form-error-text" role="alert">
              {formError}
            </p>
          )}
          <div className="slot-stat-box" style={{ marginBottom: 14 }}>
            <div className="slot-stat-label">{c.partiesPreviewLabel}</div>
            <div className="slot-stat-value">
              {pickLocalized(lang, details.summary.providerName, details.summary.providerNameEn)} → {pickLocalized(lang, details.summary.consumerName, details.summary.consumerNameEn)} ({pickLocalized(lang, details.summary.apiGroupName, details.summary.apiGroupNameEn)})
            </div>
          </div>
          <FormField id="ver-free-text-label" label={c.versionsLabelField} required>
            <TextInput
              id="ver-free-text-label"
              ltrCode
              value={newVersionLabel}
              placeholder={c.versionsLabelPlaceholder}
              onChange={(e) => setNewVersionLabel(e.target.value)}
            />
          </FormField>
        </StandaloneFormPage>
      ) : mode === 'upload-file' && details && filesWorkspace?.selectedRevision ? (
        <StandaloneFormPage
          modeBadgeLabel={c.filesUploadBadge}
          formTitle={`${c.filesUploadTitle}: ${details.summary.derivedTitle} (${filesWorkspace.selectedRevision.versionLabel} · #${filesWorkspace.selectedRevision.revisionNumber})`}
          formSubtitle={c.filesUploadSub}
          backButtonLabel={c.backDetailsBtn}
          submitButtonLabel={c.filesSubmitUploadBtn}
          cancelButtonLabel={c.cancelBtn}
          isSubmitting={submitting}
          onBack={() => {
            setMode('details');
            setActiveTab('files');
          }}
          onCancel={() => {
            setMode('details');
            setActiveTab('files');
          }}
          onSubmit={() => void handleUploadFileSubmit()}
        >
          {formError && (
            <p className="form-error-text" role="alert">
              {formError}
            </p>
          )}
          <FormField id="upload-file-type" label={c.filesTypeSelectLabel} required>
            <SelectInput
              id="upload-file-type"
              value={selectedUploadFileTypeId}
              onChange={(e) => setSelectedUploadFileTypeId(e.target.value)}
              options={filesWorkspace.selectedRevision.requirements.map((req) => ({
                value: req.fileTypeId,
                label: `${req.fileTypeName} (${req.extensions.join(', ')} · ≤ ${formatFileSize(req.maxSizeBytes)})`,
              }))}
            />
          </FormField>
          <div style={{ marginTop: 14 }}>
            <FormField id="upload-local-file" label={c.filesInputFileLabel} required>
              <input
                key={fileInputResetKey}
                id="upload-local-file"
                type="file"
                onChange={(e) => setSelectedLocalFile(e.target.files?.[0] ?? null)}
              />
            </FormField>
          </div>
        </StandaloneFormPage>
      ) : mode === 'create-working-copy' && details && filesWorkspace ? (
        <StandaloneFormPage
          modeBadgeLabel={c.workingCopyBadge}
          formTitle={`${c.workingCopyTitle}: ${details.summary.derivedTitle}`}
          formSubtitle={c.workingCopySub}
          backButtonLabel={c.backDetailsBtn}
          submitButtonLabel={c.workingCopySubmitBtn}
          cancelButtonLabel={c.cancelBtn}
          isSubmitting={submitting}
          onBack={() => setMode('details')}
          onCancel={() => setMode('details')}
          onSubmit={() => void handleCreateWorkingCopySubmit()}
        >
          {(() => {
            const approvedRevs = getEligibleWorkingCopyBaseRevisions(filesWorkspace.revisions);
            const usedCrIds = new Set(
              filesWorkspace.revisions
                .map((r) => r.changeRequestId)
                .filter((id): id is string => Boolean(id))
            );
            const matchingCrs = (filesWorkspace.approvedChangeRequests ?? []).filter(
              (cr) =>
                !usedCrIds.has(cr.id) &&
                (!workingCopyBaseRevisionId || cr.sourceRevisionId === workingCopyBaseRevisionId)
            );
            const selectedCr = matchingCrs.find((cr) => cr.id === workingCopyChangeRequestId) ?? null;

            return (
              <div style={{ display: 'grid', gap: 14 }}>
                {formError && (
                  <p className="form-error-text" role="alert">
                    {formError}
                  </p>
                )}
                <FormField id="wc-base-rev" label={c.workingCopyBaseLabel} required>
                  {approvedRevs.length === 0 ? (
                    <p className="card-subtitle">{c.workingCopyNoApprovedBase}</p>
                  ) : (
                    <SelectInput
                      id="wc-base-rev"
                      value={workingCopyBaseRevisionId}
                      onChange={(e) => {
                        const nextBase = e.target.value;
                        setWorkingCopyBaseRevisionId(nextBase);
                        const nextCrs = (filesWorkspace.approvedChangeRequests ?? []).filter(
                          (cr) => cr.sourceRevisionId === nextBase
                        );
                        setWorkingCopyChangeRequestId(nextCrs[0]?.id ?? '');
                      }}
                      options={approvedRevs.map((r) => ({
                        value: r.id,
                        label: `#${r.revisionNumber} · ${r.versionLabel} (${r.filesCount} files)`,
                      }))}
                    />
                  )}
                </FormField>

                <FormField id="wc-change-req" label={c.workingCopyCrLabel} required>
                  {matchingCrs.length === 0 ? (
                    <p className="card-subtitle">{c.workingCopyNoApprovedCr}</p>
                  ) : (
                    <SelectInput
                      id="wc-change-req"
                      value={workingCopyChangeRequestId}
                      onChange={(e) => setWorkingCopyChangeRequestId(e.target.value)}
                      options={matchingCrs.map((cr) => ({
                        value: cr.id,
                        label: `${cr.changeTypeName} — ${cr.reason.slice(0, 70)}`,
                      }))}
                    />
                  )}
                </FormField>

                {selectedCr && (
                  <div className="slot-stat-box">
                    <div className="slot-stat-label">{selectedCr.changeTypeName}</div>
                    <div className="slot-stat-value" style={{ fontSize: '0.92rem' }}>
                      {selectedCr.reason}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </StandaloneFormPage>
      ) : mode === 'decide-stage' && decisionStage ? (
        <StandaloneFormPage
          modeBadgeLabel={c.workflowDecisionBadge}
          formTitle={`${c.workflowDecisionTitle}: ${decisionTitleContext}`}
          formSubtitle={c.workflowDecisionSub}
          backButtonLabel={c.backBtn}
          submitButtonLabel={c.decisionSubmitBtn}
          cancelButtonLabel={c.cancelBtn}
          isSubmitting={submitting}
          onBack={() => {
            if (decisionReturnTarget === 'details-workflows') {
              setMode('details');
              setActiveTab('workflows');
            } else if (decisionReturnTarget === 'details-changes') {
              setMode('details');
              setActiveTab('changes');
            } else {
              setMode(decisionReturnTarget);
            }
          }}
          onCancel={() => {
            if (decisionReturnTarget === 'details-workflows') {
              setMode('details');
              setActiveTab('workflows');
            } else if (decisionReturnTarget === 'details-changes') {
              setMode('details');
              setActiveTab('changes');
            } else {
              setMode(decisionReturnTarget);
            }
          }}
          onSubmit={() => void handleSubmitStageDecision()}
        >
          {formError && (
            <p className="form-error-text" role="alert">
              {formError}
            </p>
          )}
          <div style={{ display: 'grid', gap: 14 }}>
            <div className="slot-stat-box">
              <div className="slot-stat-label">{c.colWfStage}</div>
              <div className="slot-stat-value">
                {`#${decisionStage.position} · ${decisionStage.stageNameSnapshot} (${decisionStage.responsibleRoleName})`}
              </div>
            </div>

            {selectedWorkflowRun &&
              selectedWorkflowRun.id === decisionRunId &&
              selectedWorkflowRun.stages.some((s) => s.status === 'RETURNED') && (
                <div
                  className="slot-stat-box"
                  role="alert"
                  style={{
                    borderInlineStart: '4px solid #B45309',
                    backgroundColor: '#FFFBEB',
                  }}
                >
                  <div className="slot-stat-label" style={{ color: '#92400E', fontWeight: 700, marginBottom: 6 }}>
                    {lang === 'ar'
                      ? 'تنبيه: تم تسجيل طلب إرجاع للتعديل من مراجع آخر في هذه الدورة'
                      : 'Notice: Another reviewer has already requested rework in this cycle'}
                  </div>
                  <div style={{ display: 'grid', gap: 4, fontSize: '0.86rem', color: '#78350F', marginBottom: 8 }}>
                    {selectedWorkflowRun.stages
                      .filter((s) => s.status === 'RETURNED')
                      .map((rs) => (
                        <div key={rs.id}>
                          <strong>{rs.stageNameSnapshot}</strong>
                          {rs.decision?.actorUserName ? ` (${rs.decision.actorUserName})` : ''}
                          {rs.decision?.notes ? `: ${rs.decision.notes}` : ''}
                        </div>
                      ))}
                  </div>
                  {allowedDecisions.includes('RETURN') && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setDecisionKind('RETURN');
                        setDecisionNotes(
                          lang === 'ar'
                            ? 'تم تأكيد الإرجاع للتعديل بناءً على الملاحظات المسجلة مسبقاً.'
                            : 'Confirmed return for rework based on prior reviewer feedback.'
                        );
                      }}
                    >
                      {lang === 'ar'
                        ? 'تأكيد الإرجاع (دون إكمال المراجعة)'
                        : 'Confirm Return (Skip Full Review)'}
                    </Button>
                  )}
                </div>
              )}

            <FormField id="wf-decision-choice" label={c.decisionChoiceLabel} required>
              <SelectInput
                id="wf-decision-choice"
                value={decisionKind}
                onChange={(e) => setDecisionKind(e.target.value as WorkflowDecisionKind)}
                options={[
                  { value: 'APPROVE', label: c.decisionApproveOpt },
                  { value: 'RETURN', label: c.decisionReturnOpt },
                  { value: 'REJECT', label: c.decisionRejectOpt },
                ].filter(option => allowedDecisions.includes(option.value as WorkflowDecisionKind))}
              />
            </FormField>

            <FormField
              id="wf-decision-notes"
              label={c.decisionNotesLabel}
              required={decisionKind === 'RETURN' || decisionKind === 'REJECT'}
            >
              <textarea
                id="wf-decision-notes"
                className="form-control"
                rows={4}
                style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-subtle)' }}
                value={decisionNotes}
                placeholder={c.decisionNotesPlaceholder}
                onChange={(e) => setDecisionNotes(e.target.value)}
              />
            </FormField>
            <DecisionAttachmentPicker key={`${decisionRunId}:${decisionStage.id}`} runId={decisionRunId} lang={lang}
              value={decisionUploads} onChange={setDecisionUploads} disabled={submitting} onError={setFormError} />
            {canViewWorkflowsGlobal && <DecisionAttachmentHistory runId={decisionRunId} lang={lang}
              onError={error => handleApiError(error, c.workflowDecisionTitle)} />}
          </div>
        </StandaloneFormPage>
      ) : mode === 'workflow-inbox' ? (
        <section className="surface-card">
          <div className="card-header-row">
            <div>
              <h2 className="card-title heading-font">
                {c.workflowInboxTitle}
              </h2>
            </div>
            <BackIconButton label={c.backBtn} onClick={() => setMode('list')} />
          </div>

          {!canViewWorkflowsGlobal ? (
            <ErrorState
              title={lang === 'ar' ? 'ليس لديك صلاحية عرض صندوق المراجعات' : 'No Permission to View Workflow Inbox'}
              message={
                lang === 'ar'
                  ? 'حسابك لا يملك صلاحية استعراض صندوق المراجعات وسير العمل.'
                  : 'Your account does not have permission to view the workflow inbox.'
              }
            />
          ) : inboxLoading ? (
            <LoadingState title={commonStrings.tableLoadingTitle} />
          ) : workflowInbox.length === 0 ? (
            <p className="card-subtitle">{c.workflowInboxEmpty}</p>
          ) : (
            <div className="table-scroll-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{c.colWfIntegration}</th>
                    <th>{c.colWfRevision}</th>
                    <th>{c.colWfStage}</th>
                    <th>{c.colWfSubmittedBy}</th>
                    <th>{c.colActions}</th>
                  </tr>
                </thead>
                <tbody>
                  {workflowInbox.map((item) => (
                    <tr key={item.stageId}>
                      <td>
                        <strong>{item.derivedTitle}</strong>
                      </td>
                      <td>
                        <code className="ltr-code">
                          {`${item.versionLabel ?? '-'} · #${item.revisionNumber ?? '-'}`}
                        </code>
                      </td>
                      <td>
                        <div>
                          <strong>{`#${item.stagePosition} · ${item.stageNameSnapshot}`}</strong>
                        </div>
                        <StatusBadge variant="info">{item.responsibleRoleName}</StatusBadge>
                      </td>
                      <td>{item.submittedByName}</td>
                      <td>
                        <div className="button-row">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void openDetails(item.integrationId, 'revisions')}
                          >
                            {c.openReviewDetailsBtn}
                          </Button>
                          {item.canDecide && (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={submitting}
                              onClick={() =>
                                openDecideStage(
                                  item.runId,
                                  {
                                    id: item.stageId,
                                    runId: item.runId,
                                    position: item.stagePosition,
                                    stageNameSnapshot: item.stageNameSnapshot,
                                    responsibleRoleIdSnapshot: item.responsibleRoleIdSnapshot,
                                    responsibleRoleName: item.responsibleRoleName,
                                    status: 'ACTIVE',
                                  },
                                  `${item.derivedTitle} (#${item.revisionNumber ?? ''})`,
                                  'workflow-inbox'
                                )
                              }
                            >
                              {c.decideStageBtn}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (mode === 'create-change-request' || mode === 'edit-change-request') && details && changesWorkspace ? (
        <StandaloneFormPage
          modeBadgeLabel={mode === 'edit-change-request' ? c.crEditBadge : c.crCreateBadge}
          formTitle={mode === 'edit-change-request' ? c.crEditTitle : c.crCreateTitle}
          formSubtitle={c.crFormSub}
          backButtonLabel={c.backDetailsBtn}
          submitButtonLabel={mode === 'edit-change-request' ? c.crSaveEditBtn : c.crSaveCreateBtn}
          cancelButtonLabel={c.cancelBtn}
          isSubmitting={submitting}
          onBack={() => {
            setMode('details');
            setActiveTab('changes');
          }}
          onCancel={() => {
            setMode('details');
            setActiveTab('changes');
          }}
          onSubmit={() => void handleSaveChangeRequestSubmit()}
        >
          {formError && (
            <p className="form-error-text" role="alert">
              {formError}
            </p>
          )}
          {(() => {
            const selectedEligibleRev =
              changesWorkspace.eligibleRevisions.find((r) => r.revisionId === crSourceRevisionId) ?? null;

            return (
              <div style={{ display: 'grid', gap: 14 }}>
                <FormField id="cr-source-rev" label={c.crSourceRevLabel} required>
                  <SelectInput
                    id="cr-source-rev"
                    value={crSourceRevisionId}
                    disabled={mode === 'edit-change-request'}
                    onChange={(e) => {
                      setCrSourceRevisionId(e.target.value);
                      setCrSelectedFileIds(new Set());
                    }}
                    options={changesWorkspace.eligibleRevisions.map((r) => ({
                      value: r.revisionId,
                      label: `${r.versionLabel} · #${r.revisionNumber} (${r.availableFiles.length} files)`,
                    }))}
                  />
                </FormField>

                <FormField id="cr-change-type" label={c.crChangeTypeLabel} required>
                  <SelectInput
                    id="cr-change-type"
                    value={crChangeTypeId}
                    onChange={(e) => setCrChangeTypeId(e.target.value)}
                    options={changesWorkspace.allowedChangeTypes.map((ct) => ({
                      value: ct.changeTypeId,
                      label: `${ct.name} (${ct.routeName})`,
                    }))}
                  />
                </FormField>

                <FormField
                  id="cr-version-scope"
                  label={lang === 'ar' ? 'نطاق التنفيذ على الإصدارات بعد الاعتماد' : 'Version Execution Scope After Approval'}
                  required
                >
                  <div style={{ display: 'grid', gap: 8 }}>
                    <label
                      className="slot-stat-box"
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                        cursor: 'pointer',
                        margin: 0,
                        borderColor: !crRequiresNewApiVersion ? 'var(--brand-primary, #6366f1)' : undefined,
                      }}
                    >
                      <input
                        type="radio"
                        name="cr-version-scope"
                        checked={!crRequiresNewApiVersion}
                        onChange={() => {
                          setCrRequiresNewApiVersion(false);
                          setCrTargetVersionLabel('');
                        }}
                        style={{ marginTop: 4 }}
                      />
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          {lang === 'ar'
                            ? 'تحديث التوثيق على نفس الإصدار الحالي (دون فتح إصدار API جديد)'
                            : 'Update documentation on the same API version (no new API version)'}
                        </div>
                        <div className="card-subtitle" style={{ marginTop: 2, marginBottom: 0 }}>
                          {lang === 'ar'
                            ? 'يُستخدم لتحديثات التوثيق أو التعديلات المتوافقة التي لا تستدعي تغيير رقم إصدار الـ API.'
                            : 'Use for documentation refinements or compatible updates that keep the current API version label.'}
                        </div>
                      </div>
                    </label>

                    <label
                      className="slot-stat-box"
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                        cursor: 'pointer',
                        margin: 0,
                        borderColor: crRequiresNewApiVersion ? 'var(--brand-primary, #6366f1)' : undefined,
                      }}
                    >
                      <input
                        type="radio"
                        name="cr-version-scope"
                        checked={crRequiresNewApiVersion}
                        onChange={() => setCrRequiresNewApiVersion(true)}
                        style={{ marginTop: 4 }}
                      />
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          {lang === 'ar'
                            ? 'فتح إصدار API جديد بعد اعتماد هذا الطلب'
                            : 'Open a new API version upon approval of this request'}
                        </div>
                        <div className="card-subtitle" style={{ marginTop: 2, marginBottom: 0 }}>
                          {lang === 'ar'
                            ? 'يُستخدم عند وجود تغيير يتطلب تأسيس رقم إصدار API جديد ومستقل مع ترحيل الملفات غير المتأثرة.'
                            : 'Use when changes require establishing a new API version number carrying forward unaffected files.'}
                        </div>
                      </div>
                    </label>
                  </div>
                </FormField>

                {crRequiresNewApiVersion && (
                  <FormField
                    id="cr-target-version-label"
                    label={lang === 'ar' ? 'رقم / تسمية الإصدار الجديد المقترح' : 'Proposed New API Version Label'}
                    required
                  >
                    <TextInput
                      id="cr-target-version-label"
                      ltrCode
                      value={crTargetVersionLabel}
                      placeholder={lang === 'ar' ? 'مثال: 1.2.0 أو 2.0.0' : 'e.g. 1.2.0 or v2.0'}
                      onChange={(e) => setCrTargetVersionLabel(e.target.value)}
                    />
                  </FormField>
                )}

                <FormField id="cr-reason" label={c.crReasonLabel} required>
                  <TextInput
                    id="cr-reason"
                    value={crReason}
                    placeholder={c.crReasonPlaceholder}
                    onChange={(e) => setCrReason(e.target.value)}
                  />
                </FormField>

                <FormField id="cr-impact" label={c.crImpactLabel}>
                  <TextInput
                    id="cr-impact"
                    value={crConsumerImpact}
                    placeholder={c.crImpactPlaceholder}
                    onChange={(e) => setCrConsumerImpact(e.target.value)}
                  />
                </FormField>

                <FormField id="cr-affected-files" label={c.crAffectedFilesLabel} required>
                  <div className="badge-wrap-list" style={{ gap: 10 }}>
                    {(selectedEligibleRev?.availableFiles ?? []).map((af) => (
                      <label key={af.revisionFileId} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <input
                          type="checkbox"
                          checked={crSelectedFileIds.has(af.revisionFileId)}
                          onChange={() =>
                            setCrSelectedFileIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(af.revisionFileId)) next.delete(af.revisionFileId);
                              else next.add(af.revisionFileId);
                              return next;
                            })
                          }
                        />
                        <span>{`${af.originalName} (${af.fileTypeName})`}</span>
                      </label>
                    ))}
                  </div>
                </FormField>
              </div>
            );
          })()}
        </StandaloneFormPage>
      ) : mode === 'notifications' ? (
        <section className="surface-card">
          <div className="card-header-row">
            <div>
              <h2 className="card-title heading-font">
                {c.notificationsTitle}
              </h2>
            </div>
            <div className="button-row" style={{ alignItems: 'center' }}>
              {notificationsData && (
                <StatusBadge variant={notificationsData.unreadCount > 0 ? 'warning' : 'neutral'}>
                  {c.notificationsUnreadBadge(notificationsData.unreadCount)}
                </StatusBadge>
              )}
              <BackIconButton label={c.backBtn} onClick={() => setMode('list')} />
            </div>
          </div>

          {notificationsLoading ? (
            <LoadingState title={commonStrings.tableLoadingTitle} />
          ) : !notificationsData || notificationsData.items.length === 0 ? (
            <p className="card-subtitle">{c.notificationsEmpty}</p>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {notificationsData.items.map((n) => (
                <div key={n.id} className="slot-stat-box">
                  <div className="card-header-row">
                    <div>
                      <div className="badge-wrap-list" style={{ marginBottom: 4 }}>
                        <StatusBadge variant={n.isRead ? 'neutral' : 'info'}>
                          {n.isRead ? c.readTag : c.unreadTag}
                        </StatusBadge>
                      </div>
                      <div className="slot-stat-value" style={{ fontSize: '0.94rem' }}>
                        {lang === 'ar' ? n.summaryAr : n.summaryEn}
                      </div>
                    </div>
                    {!n.isRead && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={submitting}
                        onClick={() => void handleMarkNotificationRead(n.id)}
                      >
                        {c.markReadBtn}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : mode === 'publish-revision' && details ? (
        <StandaloneFormPage
          modeBadgeLabel={c.publishBadge}
          formTitle={`${c.publishTitle}: ${details.summary.derivedTitle}`}
          formSubtitle={c.publishSub}
          backButtonLabel={c.backDetailsBtn}
          submitButtonLabel={c.publishSubmitBtn}
          cancelButtonLabel={c.cancelBtn}
          isSubmitting={submitting}
          onBack={() => {
            setMode('details');
            setActiveTab('publishing');
          }}
          onCancel={() => {
            setMode('details');
            setActiveTab('publishing');
          }}
          onSubmit={() => void handleSubmitPublishRevision()}
        >
          {formError && (
            <p className="form-error-text" role="alert">
              {formError}
            </p>
          )}
          {(() => {
            const selectedPoolItem =
              publishRevisionsPool.find((r) => r.revisionId === publishRevisionId) ?? null;

            return (
              <>
                <FormField id="publish-revision-select" label={c.publishRevLabel} required>
                  <SelectInput
                    id="publish-revision-select"
                    value={publishRevisionId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setPublishRevisionId(nextId);
                      const nextPool = publishRevisionsPool.find((r) => r.revisionId === nextId);
                      setPublishSelectedFileIds(new Set(nextPool ? nextPool.files.map((f) => f.id) : []));
                    }}
                    options={publishRevisionsPool.map((r) => ({
                      value: r.revisionId,
                      label: `${r.versionLabel} · ${lang === 'ar' ? 'نسخة #' : 'Rev #'}${r.revisionNumber} (${r.files.length} ${lang === 'ar' ? 'ملف سليم' : 'clean files'})`,
                    }))}
                  />
                </FormField>

                {selectedPoolItem && (
                  <div style={{ marginTop: 14 }}>
                    <div className="field-label" style={{ marginBottom: 8 }}>
                      {c.publishFilesLabel}
                    </div>
                    <div className="table-scroll">
                      <table className="data-table publish-files-table" aria-label={c.publishFilesLabel}>
                        <thead>
                          <tr>
                            <th scope="col" className="publish-file-selection">{lang === 'ar' ? 'اختيار' : 'Select'}</th>
                            <th scope="col">{lang === 'ar' ? 'اسم الملف' : 'File name'}</th>
                            <th scope="col">{c.colFileType}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedPoolItem.files.map((file) => (
                            <tr key={file.id}>
                              <td className="publish-file-selection">
                                <input
                                  id={`publish-file-${file.id}`}
                                  type="checkbox"
                                  checked={publishSelectedFileIds.has(file.id)}
                                  disabled={submitting}
                                  onChange={() =>
                                    setPublishSelectedFileIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(file.id)) next.delete(file.id);
                                      else next.add(file.id);
                                      return next;
                                    })
                                  }
                                />
                              </td>
                              <td>
                                <label htmlFor={`publish-file-${file.id}`}>
                                  <bdi dir="ltr">{file.originalName}</bdi>
                                </label>
                              </td>
                              <td>{file.fileTypeName}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </StandaloneFormPage>
      ) : mode === 'details' ? (
        <div>
          {detailsLoading || !details ? (
            <section className="surface-card panel">
              <LoadingState title={commonStrings.tableLoadingTitle} />
            </section>
          ) : (
            <>
              <div className="panel integration-detail-header">
                <div className="integration-heading">
                  <div className="integration-title">{pickLocalized(lang, details.summary.derivedTitle, details.summary.derivedTitleEn)}</div>
                  <StatusBadge variant={formatStateBadge(details.summary.documentState).variant}>
                    {formatStateBadge(details.summary.documentState).label}
                  </StatusBadge>
                  <BackIconButton label={c.backBtn} onClick={() => setMode('list')} />
                </div>
                <div className="item-sub">
                  {`${pickLocalized(lang, details.summary.apiGroupName, details.summary.apiGroupNameEn)} · ${pickLocalized(lang, details.summary.approvalRouteName, details.summary.approvalRouteNameEn)}`}
                </div>

                {/* UI-09 Tab Navigation inside intHeader */}
                <div className="tabs">
                  {(
                    [
                      ['overview', c.tabOverview, null],
                      ['files', c.tabFiles, null],
                      ['revisions', c.tabRevisions, details.revisionsCount],
                      ['versions', c.tabVersions, details.summary.versionsCount],
                      ['changes', c.tabChanges, details.changeRequestsCount],
                      ['workflows', c.tabWorkflows, details.workflowRunsCount ?? integrationWorkflowRuns.length],
                      ['publishing', c.tabPublishing, details.publicationsCount],
                      ['consumer-version', c.tabConsumerVersion, null],
                    ] as Array<[DetailsTab, string, number | null]>
                  ).map(([tabKey, label, count]) => {
                    const cleanLabel = label.replace(/\s*\(UI-\d+[A-Z]?\)/g, '');
                    return (
                      <button
                        key={tabKey}
                        type="button"
                        aria-label={label}
                        className={`tab ${activeTab === tabKey ? 'active' : ''}`}
                        onClick={() => setActiveTab(tabKey)}
                      >
                        {count !== null ? `${cleanLabel} (${count})` : cleanLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <section className="surface-card panel integration-detail-content">

              {/* Tab Content */}
              {activeTab === 'overview' && (
                <div className="panel" style={{ marginBottom: 0 }}>
                  <div className="panel-title" style={{ marginBottom: 12 }}>
                    {lang === 'ar' ? 'بيانات التكامل' : 'Integration Information'}
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: '14px 20px',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)', marginBottom: 3 }}>
                        {c.providerLabel}
                      </div>
                      <div className="bold">{pickLocalized(lang, details.summary.providerName, details.summary.providerNameEn)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)', marginBottom: 3 }}>
                        {c.consumerLabel}
                      </div>
                      <div className="bold">{pickLocalized(lang, details.summary.consumerName, details.summary.consumerNameEn)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)', marginBottom: 3 }}>
                        {c.groupLabel}
                      </div>
                      <div className="bold">{pickLocalized(lang, details.summary.apiGroupName, details.summary.apiGroupNameEn)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)', marginBottom: 3 }}>
                        {c.routeLabel}
                      </div>
                      <div className="bold">{pickLocalized(lang, details.summary.approvalRouteName, details.summary.approvalRouteNameEn)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)', marginBottom: 3 }}>
                        {lang === 'ar' ? 'قالب متطلبات الملفات' : 'File Requirement Template'}
                      </div>
                      <div className="bold">{pickLocalized(lang, details.summary.requirementTemplateName, details.summary.requirementTemplateNameEn) || '—'}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)', marginBottom: 3 }}>
                        {lang === 'ar' ? 'سياسة التغيير' : 'Change Policy'}
                      </div>
                      <div className="bold">{pickLocalized(lang, details.summary.changePolicyName, details.summary.changePolicyNameEn) || '—'}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)', marginBottom: 3 }}>
                        {lang === 'ar' ? 'خيار النشر' : 'Publication Mode'}
                      </div>
                      <div className="bold">
                        {details.summary.publicationOption === 'POST_APPROVAL'
                          ? (lang === 'ar' ? 'تلقائي بعد الاعتماد' : 'Auto Post-Approval')
                          : (lang === 'ar' ? 'يدوي بعد الاعتماد' : 'Manual After Approval')}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)', marginBottom: 3 }}>
                        {lang === 'ar' ? 'تاريخ الإنشاء' : 'Created'}
                      </div>
                      <div className="bold">
                        {`${pickLocalized(lang, details.summary.createdByName, details.summary.createdByNameEn) || '—'} · ${details.summary.createdAt ? details.summary.createdAt.slice(0, 10) : '—'}`}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'files' && (
                <div>
                  {canViewFilesGlobal ? (
                    filesLoading ? (
                      <LoadingState title={commonStrings.tableLoadingTitle} />
                    ) : filesWorkspace ? (
                      filesWorkspace.versions.length === 0 ? (
                        <>
                          {details.requirementRules.length > 0 && (
                            <details className="file-requirements">
                              <summary>{c.requirementsChecklistTitle}</summary>
                              <div className="badge-wrap-list">
                                {details.requirementRules.map((r) => (
                                  <StatusBadge
                                    key={r.fileTypeId}
                                    variant={
                                      r.requirementMode.toUpperCase() === 'REQUIRED'
                                        ? 'info'
                                        : r.requirementMode.toUpperCase() === 'OPTIONAL'
                                          ? 'neutral'
                                          : 'warning'
                                    }
                                  >
                                    <strong>{r.fileTypeName}</strong>
                                    {` (${formatModeLabel(r.requirementMode)} · ${r.minCount}–${r.maxCount}) · ${r.extensions.join(', ')}`}
                                  </StatusBadge>
                                ))}
                              </div>
                            </details>
                          )}
                          <p className="card-subtitle">{c.emptyVersions}</p>
                        </>
                      ) : (
                        <>
                          {/* 1. Unified single-row toolbar: Version/Revision selectors + Action buttons */}
                          <div className="files-workspace-toolbar">
                            <div className="files-workspace-selectors">
                              <div>
                                <FormField id="ws-version-select" label={c.filesSelectVersionLabel}>
                                  <SelectInput
                                    id="ws-version-select"
                                    value={selectedWorkspaceVersionId}
                                    onChange={(e) => {
                                      const verId = e.target.value;
                                      setSelectedWorkspaceVersionId(verId);
                                      setSelectedWorkspaceRevisionId('');
                                      if (details) {
                                        void loadFilesWorkspaceTab(details.summary.id, verId);
                                      }
                                    }}
                                    options={filesWorkspace.versions.map((v) => ({
                                      value: v.id,
                                      label: v.versionLabel,
                                    }))}
                                  />
                                </FormField>
                              </div>

                              {filesWorkspace.revisions.length > 1 && filesWorkspace.selectedRevision && (
                                <div>
                                  <FormField id="ws-revision-select" label={c.colRevNumber}>
                                    <SelectInput
                                      id="ws-revision-select"
                                      value={filesWorkspace.selectedRevision.id}
                                      onChange={(e) => {
                                        const revId = e.target.value;
                                        setSelectedWorkspaceRevisionId(revId);
                                        if (details) {
                                          void loadFilesWorkspaceTab(
                                            details.summary.id,
                                            selectedWorkspaceVersionId || undefined,
                                            revId
                                          );
                                        }
                                      }}
                                      options={filesWorkspace.revisions.map((rev) => ({
                                        value: rev.id,
                                        label: `#${rev.revisionNumber} · ${fileStatusLabel(rev.status)}`,
                                      }))}
                                    />
                                  </FormField>
                                </div>
                              )}

                              {filesWorkspace.selectedRevision && (
                                <div>
                                  <StatusBadge
                                    variant={
                                      filesWorkspace.selectedRevision.status === 'APPROVED'
                                        ? 'success'
                                        : filesWorkspace.selectedRevision.status === 'DRAFT'
                                          ? 'info'
                                          : 'warning'
                                    }
                                  >
                                    {c.filesDraftInfoBadge(
                                      filesWorkspace.selectedRevision.revisionNumber,
                                      fileStatusLabel(filesWorkspace.selectedRevision.status)
                                    )}
                                    {readOnlyFiles && (lang === 'ar' ? ' · للقراءة فقط' : ' · Read-only')}
                                  </StatusBadge>
                                </div>
                              )}
                            </div>

                            <div className="button-row">
                              {filesWorkspace.selectedRevision ? (
                                <>
                                  {(filesWorkspace.selectedRevision.status === 'DRAFT' ||
                                    filesWorkspace.selectedRevision.status === 'RETURNED') &&
                                    filesWorkspace.canUploadFiles && (
                                      <Button
                                        variant="primary"
                                        size="sm"
                                        disabled={submitting}
                                        onClick={() => openUploadFile()}
                                      >
                                        {c.filesUploadBtn}
                                      </Button>
                                    )}

                                  {(filesWorkspace.selectedRevision.status === 'DRAFT' ||
                                    filesWorkspace.selectedRevision.status === 'RETURNED') &&
                                    filesWorkspace.canSubmitRevision && (
                                      <Button
                                        variant="secondary"
                                        size="sm"
                                        disabled={
                                          submitting ||
                                          filesWorkspace.selectedRevision.isReadyForSubmission === false
                                        }
                                        onClick={() =>
                                          promptSubmitRevision(
                                            filesWorkspace.selectedRevision!.id,
                                            filesWorkspace.selectedRevision!.revisionNumber
                                          )
                                        }
                                      >
                                        {c.submitRevisionBtn}
                                      </Button>
                                    )}

                                  {filesWorkspace.canDownloadFiles &&
                                    filesWorkspace.files.some((f) => f.scanStatus === 'CLEAN') && (
                                      <Button
                                        variant="secondary"
                                        size="sm"
                                        disabled={submitting}
                                        onClick={() => {
                                          void downloadBinaryFileVerified(
                                            getRevisionPackageDownloadUrl(filesWorkspace.selectedRevision!.id),
                                            `Package_Rev${filesWorkspace.selectedRevision!.revisionNumber}.zip`,
                                            lang
                                          ).catch((err) => handleApiError(err, c.downloadBtn));
                                        }}
                                      >
                                        {lang === 'ar' ? 'تنزيل الحزمة (ZIP)' : 'Download Package (ZIP)'}
                                      </Button>
                                    )}

                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    disabled={submitting}
                                    onClick={() => setCertificateRevisionId(filesWorkspace.selectedRevision!.id)}
                                  >
                                    {lang === 'ar' ? 'سجل الاعتماد (PDF / Word)' : 'Governance Record (PDF / Word)'}
                                  </Button>
                                  {filesWorkspace.canCreateWorkingCopy &&
                                    filesWorkspace.selectedRevision &&
                                    canRevisionOpenWorkingCopy(
                                      filesWorkspace.revisions,
                                      filesWorkspace.selectedRevision.id
                                    ) && (
                                      <Button
                                        variant="secondary"
                                        size="sm"
                                        disabled={submitting}
                                        onClick={() =>
                                          openCreateWorkingCopy(filesWorkspace.selectedRevision!.id)
                                        }
                                      >
                                        {c.createWorkingCopyBtn}
                                      </Button>
                                    )}
                                </>
                              ) : (
                                filesWorkspace.canCreateDraftRevision &&
                                selectedWorkspaceVersionId &&
                                !filesWorkspace.revisions.some((r) => r.status !== 'REJECTED') && (
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    disabled={submitting}
                                    onClick={() =>
                                      void handleInitializeDraftRevision(selectedWorkspaceVersionId)
                                    }
                                  >
                                    {c.filesInitDraftBtn}
                                  </Button>
                                )
                              )}
                            </div>
                          </div>

                          {/* Subtle scanner notice only when unconfigured */}
                          {!filesWorkspace.scannerConfigured && (
                            <div style={{ marginBottom: 12 }}>
                              <StatusBadge variant="warning">
                                {lang === 'ar' ? filesWorkspace.scannerSummaryAr : filesWorkspace.scannerSummaryEn}
                              </StatusBadge>
                            </div>
                          )}

                          {/* 2. Requirements & submission blockers notice only when draft has blockers */}
                          {filesWorkspace.selectedRevision ? (
                            filesWorkspace.selectedRevision.status === 'DRAFT' &&
                            (lang === 'ar'
                              ? filesWorkspace.selectedRevision.submissionBlockersAr
                              : filesWorkspace.selectedRevision.submissionBlockersEn
                            )?.length ? (
                              <div
                                className="slot-stat-box"
                                style={{
                                  marginBottom: 12,
                                  borderInlineStart: '4px solid var(--brand-gold, #c68d28)',
                                }}
                              >
                                <ul
                                  style={{
                                    margin: 0,
                                    paddingInlineStart: 18,
                                    fontSize: '0.85rem',
                                  }}
                                >
                                  {(lang === 'ar'
                                    ? filesWorkspace.selectedRevision.submissionBlockersAr ?? []
                                    : filesWorkspace.selectedRevision.submissionBlockersEn ?? []
                                  ).map((blocker, idx) => (
                                    <li key={idx}>{blocker}</li>
                                  ))}
                                </ul>
                              </div>
                            ) : null
                          ) : details.requirementRules.length > 0 ? (
                            <details className="file-requirements">
                              <summary>{c.requirementsChecklistTitle}</summary>
                              <div className="badge-wrap-list">
                                {details.requirementRules.map((r) => (
                                  <StatusBadge
                                    key={r.fileTypeId}
                                    variant={
                                      r.requirementMode.toUpperCase() === 'REQUIRED'
                                        ? 'info'
                                        : r.requirementMode.toUpperCase() === 'OPTIONAL'
                                          ? 'neutral'
                                          : 'warning'
                                    }
                                  >
                                    <strong>{r.fileTypeName}</strong>
                                    {` (${formatModeLabel(r.requirementMode)} · ${r.minCount}–${r.maxCount}) · ${r.extensions.join(', ')}`}
                                  </StatusBadge>
                                ))}
                              </div>
                            </details>
                          ) : null}

                          {filesWorkspace.selectedRevision?.status === 'RETURNED' && (
                            <div
                              className="slot-stat-box"
                              style={{
                                marginBottom: 12,
                                borderInlineStart: '4px solid var(--brand-gold, #c68d28)',
                              }}
                            >
                              <div className="slot-stat-label">{c.workflowReworkAlertTitle}</div>
                              {filesWorkspace.selectedRevision.latestDecisionNotes && (
                                <div className="slot-stat-value" style={{ fontSize: '0.88rem' }}>
                                  {filesWorkspace.selectedRevision.latestDecisionNotes}
                                </div>
                              )}
                              <p className="card-subtitle" style={{ marginTop: 4, marginBottom: 0 }}>
                                {c.workflowReworkInstruction}
                              </p>
                            </div>
                          )}

                          {verifiedDownloadNotice && (
                            <div className="slot-stat-box" style={{ marginBottom: 12 }}>
                              <div className="slot-stat-value" style={{ fontSize: '0.86rem' }}>
                                {verifiedDownloadNotice}
                              </div>
                            </div>
                          )}

                          {/* 3. Clean unified files + requirements table */}
                          {!filesWorkspace.selectedRevision ? (
                            <p className="card-subtitle">{c.filesNoDraftNote}</p>
                          ) : filesWorkspace.files.length === 0 &&
                            filesWorkspace.selectedRevision.requirements.length === 0 ? (
                            <p className="card-subtitle">{c.filesEmptyList}</p>
                          ) : (
                            <div className="table-scroll-container">
                              <table className="data-table integration-files-table">
                                <thead>
                                  <tr>
                                    <th>{lang === 'ar' ? 'الملف' : 'File'}</th>
                                    <th>{c.colFileType}</th>
                                    <th>{lang === 'ar' ? 'حالة المتطلب' : 'Requirement'}</th>
                                    <th>{lang === 'ar' ? 'حالة الفحص' : 'Scan Status'}</th>
                                    <th>{c.colActions}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {filesWorkspace.files.map((f) => {
                                    const req = filesWorkspace.selectedRevision?.requirements.find(
                                      (r) => r.fileTypeId === f.fileTypeId
                                    );
                                    const reqState = req ? fileRequirementState(req) : null;
                                    const reqRange = req
                                      ? `${req.uploadedCleanCount}/${req.minCount}${req.maxCount > req.minCount ? `–${req.maxCount}` : ''}`
                                      : '';
                                    return (
                                      <tr key={f.id}>
                                        <td>
                                          <div className="integration-file-name">
                                            <strong>{f.originalName}</strong>
                                            <span className="muted-cell-text ltr-code">{formatFileSize(f.sizeBytes)}</span>
                                          </div>
                                        </td>
                                        <td>
                                          <span className="tag">{f.fileTypeName}</span>
                                        </td>
                                        <td>
                                          {req ? (
                                            <StatusBadge
                                              variant={
                                                reqState === 'excess'
                                                  ? 'danger'
                                                  : reqState === 'complete'
                                                    ? 'success'
                                                    : 'warning'
                                              }
                                            >
                                              {`${
                                                reqState === 'excess'
                                                  ? c.reqExceedsBadge
                                                  : reqState === 'complete'
                                                    ? c.reqSatisfiedBadge
                                                    : c.reqMissingBadge
                                              } (${reqRange})`}
                                            </StatusBadge>
                                          ) : (
                                            <span className="cr-actor-muted">—</span>
                                          )}
                                        </td>
                                        <td>{renderScanStatusBadge(f.scanStatus)}</td>
                                        <td>
                                          <div className="button-row">
                                            {f.scanStatus === 'PENDING_SCAN' &&
                                              (filesWorkspace.canRescanFiles ?? filesWorkspace.canUploadFiles) && (
                                                <Button
                                                  variant="secondary"
                                                  size="sm"
                                                  disabled={submitting}
                                                  onClick={() => void handleRescanFile(f)}
                                                >
                                                  {c.rescanBtn}
                                                </Button>
                                              )}
                                            {f.isAvailableForUse && (
                                              <Button
                                                variant={previewTargetFile?.id === f.id ? 'primary' : 'outline'}
                                                size="sm"
                                                onClick={() =>
                                                  setPreviewTargetFile((curr) => (curr?.id === f.id ? null : f))
                                                }
                                              >
                                                {previewTargetFile?.id === f.id
                                                  ? lang === 'ar'
                                                    ? 'إخفاء المعاينة'
                                                    : 'Hide Preview'
                                                  : lang === 'ar'
                                                    ? 'معاينة'
                                                    : 'Preview'}
                                              </Button>
                                            )}
                                            {f.isAvailableForUse && filesWorkspace.canDownloadFiles && (
                                              <a
                                                className="btn btn-outline btn-sm"
                                                href={getRevisionFileDownloadUrl(f.revisionId, f.id)}
                                                onClick={(e) => {
                                                  e.preventDefault();
                                                  void handleDownloadRevisionFile(f);
                                                }}
                                              >
                                                {c.downloadBtn}
                                              </a>
                                            )}
                                            {filesWorkspace.canDeleteFiles &&
                                              (filesWorkspace.selectedRevision?.status === 'DRAFT' ||
                                                filesWorkspace.selectedRevision?.status === 'RETURNED') && (
                                                <Button
                                                  variant="danger"
                                                  size="sm"
                                                  disabled={submitting}
                                                  onClick={() => promptRemoveFile(f)}
                                                >
                                                  {c.removeBtn}
                                                </Button>
                                              )}
                                          </div>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                  {filesWorkspace.selectedRevision.requirements
                                    .filter(
                                      (req) => !filesWorkspace.files.some((f) => f.fileTypeId === req.fileTypeId)
                                    )
                                    .map((req) => {
                                      const reqRange = `${req.uploadedCleanCount}/${req.minCount}${req.maxCount > req.minCount ? `–${req.maxCount}` : ''}`;
                                      const isRequiredMissing = req.minCount > 0;
                                      const canUploadHere =
                                        filesWorkspace.canUploadFiles &&
                                        (filesWorkspace.selectedRevision?.status === 'DRAFT' ||
                                          filesWorkspace.selectedRevision?.status === 'RETURNED');
                                      return (
                                        <tr key={`missing-${req.fileTypeId}`}>
                                          <td>
                                            <span className="cr-actor-muted">
                                              {lang === 'ar' ? 'لم يُرفع ملف بعد' : 'No file uploaded yet'}
                                            </span>
                                          </td>
                                          <td>
                                            <span className="tag">{req.fileTypeName}</span>
                                          </td>
                                          <td>
                                            <StatusBadge variant={isRequiredMissing ? 'warning' : 'neutral'}>
                                              {isRequiredMissing
                                                ? `${c.reqMissingBadge} (${reqRange})`
                                                : `${lang === 'ar' ? 'اختياري' : 'Optional'} (${reqRange})`}
                                            </StatusBadge>
                                          </td>
                                          <td>
                                            <span className="cr-actor-muted">—</span>
                                          </td>
                                          <td>
                                            {canUploadHere ? (
                                              <Button
                                                variant="primary"
                                                size="sm"
                                                disabled={submitting}
                                                onClick={() => openUploadFile(req.fileTypeId)}
                                              >
                                                {c.filesUploadBtn}
                                              </Button>
                                            ) : (
                                              <span className="cr-actor-muted">—</span>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {previewTargetFile &&
                            filesWorkspace.files.some((f) => f.id === previewTargetFile.id) && (
                              <RevisionFilePreviewModal
                                file={previewTargetFile}
                                canDownload={Boolean(filesWorkspace?.canDownloadFiles)}
                                lang={lang}
                                onClose={() => setPreviewTargetFile(null)}
                              />
                            )}
                        </>
                      )
                    ) : filesTabError ? (
                      <ErrorState
                        title={
                          filesTabError.isForbidden
                            ? lang === 'ar'
                              ? 'ليس لديك صلاحية عرض الملفات'
                              : 'No Permission to View Files'
                            : commonStrings.tableErrorTitle
                        }
                        message={filesTabError.message}
                        retryLabel={filesTabError.isForbidden ? undefined : commonStrings.tableRetryBtn}
                        onRetry={
                          filesTabError.isForbidden
                            ? undefined
                            : () => void loadFilesWorkspaceTab(details.summary.id, selectedWorkspaceVersionId || undefined)
                        }
                      />
                    ) : null
                  ) : (
                    <>
                      <div style={{ marginBottom: 14 }}>
                        <ErrorState
                          title={lang === 'ar' ? 'ليس لديك صلاحية عرض الملفات' : 'No Permission to View Files'}
                          message={
                            lang === 'ar'
                              ? 'حسابك لا يملك صلاحية استعراض ملفات التوثيق المرفوعة في هذا التكامل.'
                              : 'Your account does not have permission to view uploaded documentation files for this integration.'
                          }
                        />
                      </div>
                      {details.requirementRules.length === 0 ? (
                        <p className="card-subtitle">{c.emptyRules}</p>
                      ) : (
                        <div className="badge-wrap-list">
                          {details.requirementRules.map((r) => (
                            <StatusBadge
                              key={r.fileTypeId}
                              variant={
                                r.requirementMode.toUpperCase() === 'REQUIRED'
                                  ? 'info'
                                  : r.requirementMode.toUpperCase() === 'OPTIONAL'
                                    ? 'neutral'
                                    : 'warning'
                              }
                            >
                              <strong>{r.fileTypeName}</strong>
                              {` (${formatModeLabel(r.requirementMode)} · ${r.minCount}–${r.maxCount}) · ${r.extensions.join(', ')}`}
                            </StatusBadge>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {activeTab === 'revisions' && (
                <div>
                  {!canViewRevisionsGlobal || !canViewFilesGlobal ? (
                    <div style={{ marginBottom: 14 }}>
                      <ErrorState
                        title={lang === 'ar' ? 'ليس لديك صلاحية عرض نسخ التوثيق' : 'No Permission to View Revisions'}
                        message={
                          lang === 'ar'
                            ? 'حسابك لا يملك صلاحية استعراض نسخ ومراجعات التوثيق لهذا التكامل.'
                            : 'Your account does not have permission to view documentation revisions for this integration.'
                        }
                      />
                    </div>
                  ) : filesLoading ? (
                    <LoadingState title={commonStrings.tableLoadingTitle} />
                  ) : filesTabError ? (
                    <div style={{ marginBottom: 14 }}>
                      <ErrorState
                        title={
                          filesTabError.isForbidden
                            ? lang === 'ar'
                              ? 'ليس لديك صلاحية عرض نسخ التوثيق'
                              : 'No Permission to View Revisions'
                            : commonStrings.tableErrorTitle
                        }
                        message={filesTabError.message}
                        retryLabel={filesTabError.isForbidden ? undefined : commonStrings.tableRetryBtn}
                        onRetry={
                          filesTabError.isForbidden
                            ? undefined
                            : () => void loadFilesWorkspaceTab(details.summary.id, selectedWorkspaceVersionId || undefined)
                        }
                      />
                    </div>
                  ) : filesWorkspace && filesWorkspace.versions.length === 0 ? (
                    <p className="card-subtitle" style={{ marginBottom: 14 }}>{c.emptyVersions}</p>
                  ) : filesWorkspace && filesWorkspace.versions.length > 0 && (
                    <div className="revision-workspace">
                      <section className="revision-section revision-list-section" aria-labelledby="revision-list-title">
                      <div className="card-header-row integration-revisions-toolbar">
                        <h3 id="revision-list-title" className="card-title heading-font">{lang === 'ar' ? 'نسخ التوثيق' : 'Documentation revisions'}</h3>
                        <div className="integration-inline-fields">
                          <div>
                            <FormField id="rev-version-select" label={c.filesSelectVersionLabel}>
                              <SelectInput
                                id="rev-version-select"
                                value={selectedWorkspaceVersionId}
                                onChange={(e) => {
                                  const verId = e.target.value;
                                  setSelectedWorkspaceVersionId(verId);
                                  setSelectedWorkspaceRevisionId('');
                                  if (details) {
                                    void loadFilesWorkspaceTab(details.summary.id, verId);
                                  }
                                }}
                                options={filesWorkspace.versions.map((v) => ({
                                  value: v.id,
                                  label: v.versionLabel,
                                }))}
                              />
                            </FormField>
                          </div>
                          {filesWorkspace.revisions.length > 1 && filesWorkspace.selectedRevision && (
                            <div>
                              <FormField id="rev-revision-select" label={c.colRevNumber}>
                                <SelectInput
                                  id="rev-revision-select"
                                  value={filesWorkspace.selectedRevision.id}
                                  onChange={(e) => {
                                    const revId = e.target.value;
                                    setSelectedWorkspaceRevisionId(revId);
                                    if (details) {
                                      void loadFilesWorkspaceTab(
                                        details.summary.id,
                                        selectedWorkspaceVersionId || undefined,
                                        revId
                                      );
                                    }
                                  }}
                                  options={filesWorkspace.revisions.map((rev) => ({
                                    value: rev.id,
                                    label: `#${rev.revisionNumber} · ${fileStatusLabel(rev.status)}`,
                                  }))}
                                />
                              </FormField>
                            </div>
                          )}
                          {filesWorkspace.canCreateWorkingCopy &&
                            getEligibleWorkingCopyBaseRevisions(filesWorkspace.revisions).length > 0 && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={submitting}
                                onClick={() => openCreateWorkingCopy()}
                              >
                                {c.createWorkingCopyBtn}
                              </Button>
                            )}
                        </div>
                      </div>
                      <div className="table-scroll-container">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>{lang === 'ar' ? 'رقم النسخة' : 'Revision #'}</th>
                              <th>{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                              <th>{lang === 'ar' ? 'القابلية للتعديل' : 'Editability'}</th>
                              <th>{lang === 'ar' ? 'الأساس' : 'Base'}</th>
                              <th>{lang === 'ar' ? 'طلب التغيير' : 'Change Request'}</th>
                              <th>{lang === 'ar' ? 'الملفات السليمة' : 'Clean Files'}</th>
                              <th>{lang === 'ar' ? 'قيد الفحص' : 'Pending Scan'}</th>
                              <th>{c.colActions}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filesWorkspace.revisions.map((rev) => {
                              const cleanFilesCount = Math.max(0, rev.filesCount - rev.pendingScanCount);
                              const baseRev = rev.baseRevisionId
                                ? filesWorkspace.revisions.find((r) => r.id === rev.baseRevisionId)
                                : null;
                              const isEditableRev = rev.status === 'DRAFT' || rev.status === 'RETURNED';
                              return (
                              <tr key={rev.id} className={filesWorkspace.selectedRevision?.id === rev.id ? 'revision-selected-row' : undefined}>
                                <td>
                                  <code className="ltr-code">{`#${rev.revisionNumber}`}</code>
                                </td>
                                <td>
                                  <StatusBadge
                                    variant={
                                      rev.status === 'APPROVED'
                                        ? 'success'
                                        : rev.status === 'REJECTED'
                                          ? 'danger'
                                          : rev.status === 'DRAFT'
                                            ? 'info'
                                            : 'warning'
                                    }
                                  >
                                    {fileStatusLabel(rev.status)}
                                  </StatusBadge>
                                </td>
                                <td>
                                  <StatusBadge variant={isEditableRev ? 'info' : 'neutral'}>
                                    {isEditableRev
                                      ? (lang === 'ar' ? 'قابلة للتعديل' : 'Editable')
                                      : (lang === 'ar' ? 'قراءة فقط' : 'Read-Only')}
                                  </StatusBadge>
                                </td>
                                <td>
                                  {rev.baseRevisionId
                                    ? (baseRev?.revisionNumber != null ? <code className="ltr-code">{`#${baseRev.revisionNumber}`}</code> : '—')
                                    : (lang === 'ar' ? 'أولية' : 'Initial')}
                                </td>
                                <td>
                                  {rev.changeRequestId
                                    ? <StatusBadge variant="info">{lang === 'ar' ? 'مرتبطة بطلب تغيير' : 'Linked'}</StatusBadge>
                                    : <span className="cr-actor-muted">—</span>}
                                </td>
                                <td>
                                  <code className="ltr-code">{cleanFilesCount}</code>
                                </td>
                                <td>
                                  <code className="ltr-code">{rev.pendingScanCount}</code>
                                </td>
                                <td>
                                  <div className="button-row">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => {
                                        setSelectedWorkspaceRevisionId(rev.id);
                                        setActiveTab('files');
                                        if (details) {
                                          void loadFilesWorkspaceTab(
                                            details.summary.id,
                                            selectedWorkspaceVersionId || undefined,
                                            rev.id
                                          );
                                        }
                                      }}
                                    >
                                      {c.selectRevisionBtn}
                                    </Button>
                                    {(rev.status === 'DRAFT' || rev.status === 'RETURNED') &&
                                      filesWorkspace.canSubmitRevision && (
                                        <Button
                                          variant="primary"
                                          size="sm"
                                          disabled={submitting || rev.isReadyForSubmission === false}
                                          onClick={() => promptSubmitRevision(rev.id, rev.revisionNumber)}
                                        >
                                          {c.submitRevisionBtn}
                                        </Button>
                                      )}
                                    {filesWorkspace.canCreateWorkingCopy &&
                                      canRevisionOpenWorkingCopy(filesWorkspace.revisions, rev.id) && (
                                        <Button
                                          variant="secondary"
                                          size="sm"
                                          disabled={submitting}
                                          onClick={() => openCreateWorkingCopy(rev.id)}
                                        >
                                          {c.createWorkingCopyBtn}
                                        </Button>
                                      )}
                                  </div>
                                </td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {filesWorkspace.selectedRevision?.latestDecisionNotes &&
                        (filesWorkspace.selectedRevision.status === 'RETURNED' ||
                          filesWorkspace.selectedRevision.status === 'REJECTED') && (
                          <div
                            className="slot-stat-box"
                            style={{
                              marginTop: 8,
                              borderInlineStart:
                                filesWorkspace.selectedRevision.status === 'RETURNED'
                                  ? '4px solid var(--brand-gold, #c68d28)'
                                  : '4px solid var(--status-danger, #b42318)',
                            }}
                          >
                            <div className="slot-stat-label">
                              {filesWorkspace.selectedRevision.status === 'RETURNED'
                                ? c.workflowReworkAlertTitle
                                : c.workflowRejectedAlertTitle}
                            </div>
                            <div className="slot-stat-value" style={{ fontSize: '0.92rem' }}>
                              {filesWorkspace.selectedRevision.latestDecisionNotes}
                            </div>
                            {filesWorkspace.selectedRevision.status === 'RETURNED' && (
                              <p className="card-subtitle" style={{ marginTop: 6, marginBottom: 0 }}>
                                {c.workflowReworkInstruction}
                              </p>
                            )}
                          </div>
                        )}

                      </section>

                      {filesWorkspace.selectedRevision?.latestWorkflowRunId && !canViewWorkflowsGlobal && (
                        <section className="revision-section">
                          <ErrorState
                            title={lang === 'ar' ? 'ليس لديك صلاحية عرض مسار المراجعة والاعتماد' : 'No Permission to View Approval Workflow'}
                            message={
                              lang === 'ar'
                                ? 'حسابك لا يملك صلاحية استعراض مراحل وقرارات سير العمل لهذه النسخة.'
                                : 'Your account does not have permission to view workflow stages and decisions for this revision.'
                            }
                          />
                        </section>
                      )}

                      {canViewWorkflowsGlobal && workflowTabError && (
                        <section className="revision-section">
                          <ErrorState
                            title={
                              workflowTabError.isForbidden
                                ? lang === 'ar'
                                  ? 'ليس لديك صلاحية عرض مسار المراجعة والاعتماد'
                                  : 'No Permission to View Approval Workflow'
                                : commonStrings.tableErrorTitle
                            }
                            message={workflowTabError.message}
                            retryLabel={workflowTabError.isForbidden ? undefined : commonStrings.tableRetryBtn}
                            onRetry={
                              workflowTabError.isForbidden
                                ? undefined
                                : () => void loadWorkflowForRun(filesWorkspace.selectedRevision?.latestWorkflowRunId)
                            }
                          />
                        </section>
                      )}

                      {canViewWorkflowsGlobal && selectedWorkflowRun && (
                        <section className="revision-section revision-approval-section" aria-labelledby="revision-approval-title" data-status={selectedWorkflowRun.status} key={selectedWorkflowRun.id}>
                          <div className="card-header-row" style={{ marginBottom: 8 }}>
                            <div>
                              <h3 id="revision-approval-title" className="card-title heading-font">
                                {lang === 'ar' ? 'اعتماد نسخة التوثيق' : 'Documentation approval'}
                                {filesWorkspace.selectedRevision && (
                                  <span style={{ marginInlineStart: 8, fontSize: 13, fontWeight: 500, opacity: 0.85 }}>
                                    ({filesWorkspace.selectedRevision.versionLabel} · #{filesWorkspace.selectedRevision.revisionNumber})
                                  </span>
                                )}
                              </h3>
                            </div>
                            <StatusBadge
                              variant={
                                selectedWorkflowRun.status === 'APPROVED'
                                  ? 'success'
                                  : selectedWorkflowRun.status === 'REJECTED'
                                    ? 'danger'
                                    : selectedWorkflowRun.status === 'RETURNED'
                                      ? 'warning'
                                      : 'info'
                              }
                            >
                              {fileStatusLabel(selectedWorkflowRun.status)}
                            </StatusBadge>
                          </div>

                          {workflowLoading ? (
                            <LoadingState title={commonStrings.tableLoadingTitle} />
                          ) : (
                            <>
                              {(selectedWorkflowRun.status === 'REJECTED' || selectedWorkflowRun.status === 'RETURNED') && (() => {
                                const isRejected = selectedWorkflowRun.status === 'REJECTED';
                                const targetStage = selectedWorkflowRun.stages.find((s) =>
                                  isRejected
                                    ? s.status === 'REJECTED' || s.decision?.decision === 'REJECT'
                                    : s.status === 'RETURNED' || s.decision?.decision === 'RETURN'
                                );
                                const targetHistory = !targetStage
                                  ? workflowHistory.find((h) =>
                                      isRejected ? h.decision === 'REJECT' : h.decision === 'RETURN'
                                    )
                                  : null;
                                const actorName = targetStage?.decision?.actorUserName ?? targetHistory?.actorUserName;
                                const stageName = targetStage?.stageNameSnapshot ?? targetHistory?.stageNameSnapshot;
                                const notes = targetStage?.decision?.notes ?? targetHistory?.notes;
                                return (
                                  <div
                                    className={`cr-feedback-banner ${isRejected ? 'cr-feedback-banner--danger' : 'cr-feedback-banner--warn'}`}
                                    style={{ marginBottom: 12 }}
                                  >
                                    <div className="cr-feedback-banner-title">
                                      {isRejected
                                        ? lang === 'ar'
                                          ? `تم رفض المراجعة${actorName ? ` بواسطة: ${actorName}` : ''}${stageName ? ` (${stageName})` : ''}`
                                          : `Rejected${actorName ? ` by: ${actorName}` : ''}${stageName ? ` (${stageName})` : ''}`
                                        : lang === 'ar'
                                          ? `تم إرجاع المراجعة للتعديل${actorName ? ` بواسطة: ${actorName}` : ''}${stageName ? ` (${stageName})` : ''}`
                                          : `Returned for rework${actorName ? ` by: ${actorName}` : ''}${stageName ? ` (${stageName})` : ''}`}
                                    </div>
                                    {notes && <div>{notes}</div>}
                                  </div>
                                );
                              })()}
                              <div className="table-scroll-container" style={{ marginBottom: 8 }}>
                                <table className="data-table" aria-labelledby="revision-approval-title">
                                  <thead>
                                    <tr>
                                      <th>{c.colStageOrder}</th>
                                      <th>{c.colStageName}</th>
                                      <th>{c.colStageRole}</th>
                                      <th>{c.colAuditActor}</th>
                                      <th>{lang === 'ar' ? 'الحالة / القرار' : 'Status / decision'}</th>
                                      <th>{lang === 'ar' ? 'الملاحظة' : 'Notes'}</th>
                                      {hasSelectedWorkflowAction && <th>{c.colActions}</th>}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {selectedWorkflowRun.stages.map((st) => (
                                      <tr key={st.id}>
                                        <td>
                                          <code className="ltr-code">{st.position}</code>
                                        </td>
                                        <td>
                                          <strong>{st.stageNameSnapshot}</strong>
                                        </td>
                                        <td>{st.responsibleRoleName}</td>
                                        <td>{st.decision?.actorUserName ?? '—'}</td>
                                        <td>
                                          <StatusBadge
                                            variant={
                                              st.status === 'APPROVED'
                                                ? 'success'
                                                : st.status === 'ACTIVE'
                                                  ? 'info'
                                                  : st.status === 'REJECTED'
                                                    ? 'danger'
                                                    : 'neutral'
                                            }
                                          >
                                            {st.decision ? fileStatusLabel(st.decision.decision) : fileStatusLabel(st.status)}
                                          </StatusBadge>
                                        </td>
                                        <td className="revision-decision-note">{st.decision?.notes ?? '—'}
                                          {st.decision && <DecisionAttachmentList runId={selectedWorkflowRun.id} decisionId={st.decision.id}
                                            attachments={st.decision.attachments} lang={lang}
                                            onError={error => handleApiError(error, c.workflowDecisionTitle)}
                                            onRescanned={() => void loadWorkflowForRun(selectedWorkflowRun.id)} />}
                                        </td>
                                        {hasSelectedWorkflowAction && (
                                        <td>
                                          {st.status === 'ACTIVE' &&
                                            st.id === selectedWorkflowRun.activeStageId && (
                                              <Button
                                                variant="primary"
                                                size="sm"
                                                disabled={submitting}
                                                onClick={() =>
                                                  openDecideStage(
                                                    selectedWorkflowRun.id,
                                                    st,
                                                    `${selectedWorkflowRun.derivedTitle} (#${selectedWorkflowRun.revisionNumber ?? ''})`,
                                                    'details'
                                                  )
                                                }
                                              >
                                                {c.decideStageBtn}
                                              </Button>
                                            )}
                                        </td>
                                        )}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>

                              <details className="revision-disclosure">
                                <summary>{c.workflowHistoryTitle}</summary>
                                {workflowHistory.length === 0 ? (
                                  <p className="card-subtitle">{c.workflowHistoryEmpty}</p>
                                ) : (
                                  <div className="table-scroll-container">
                                    <table className="data-table">
                                      <thead>
                                        <tr>
                                          <th>{c.colStageOrder}</th>
                                          <th>{c.colStageName}</th>
                                          <th>{c.colAuditActor}</th>
                                          <th>{c.colAuditRes}</th>
                                          <th>{lang === 'ar' ? 'الملاحظة' : 'Notes'}</th>
                                          <th>{c.colAuditTime}</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {workflowHistory.map((h) => (
                                          <tr key={h.decision.id}>
                                            <td>
                                              <code className="ltr-code">{h.stagePosition}</code>
                                            </td>
                                            <td>{`${h.stageNameSnapshot} (${h.responsibleRoleName})`}</td>
                                            <td>{h.decision.actorUserName}</td>
                                            <td>
                                              <strong>{fileStatusLabel(h.decision.decision)}</strong>
                                            </td>
                                            <td>{h.decision.notes ?? '—'}<DecisionAttachmentList runId={h.runId} decisionId={h.decision.id}
                                              attachments={h.decision.attachments} lang={lang}
                                              onError={error => handleApiError(error, c.workflowDecisionTitle)}
                                              onRescanned={() => void loadWorkflowForRun(selectedWorkflowRun?.id)} /></td>
                                            <td>
                                              <code className="ltr-code">
                                                {new Date(h.decision.decidedAt).toISOString().replace('T', ' ').slice(0, 19)}
                                              </code>
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </details>
                            </>
                          )}
                        </section>
                      )}
                    </div>
                  )}

                  <details className="revision-disclosure revision-route-config">
                    <summary>{lang === 'ar' ? 'إعداد مسار الاعتماد' : 'Approval route configuration'}</summary>
                    {details.approvalStages.length === 0 ? (
                      <p className="card-subtitle">{c.emptyStages}</p>
                    ) : (
                      <div className="table-scroll-container">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>{c.colStageOrder}</th>
                              <th>{c.colStageName}</th>
                              <th>{c.colStageRole}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {details.approvalStages.map((s) => (
                              <tr key={s.position}>
                                <td>
                                  <code className="ltr-code">{s.position}</code>
                                </td>
                                <td>{s.stageName}</td>
                                <td>{s.responsibleRoleName}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </details>
                </div>
              )}

              {activeTab === 'versions' && (
                <div>
                  {canViewVersionsGlobal ? (
                    <>
                      <div className="card-header-row" style={{ marginBottom: 10 }}>
                        <div>
                          <h3 className="card-title heading-font">{c.versionsListTitle}</h3>
                        </div>
                        {versionsData?.canCreateVersion && (
                          <Button variant="primary" size="sm" disabled={submitting} onClick={openCreateVersion}>
                            {c.versionsCreateBtn}
                          </Button>
                        )}
                      </div>

                      {versionsLoading ? (
                        <LoadingState title={commonStrings.tableLoadingTitle} />
                      ) : versionsTabError ? (
                        <ErrorState
                          title={
                            versionsTabError.isForbidden
                              ? lang === 'ar'
                                ? 'ليس لديك صلاحية عرض الإصدارات'
                                : 'No Permission to View Versions'
                              : commonStrings.tableErrorTitle
                          }
                          message={versionsTabError.message}
                          retryLabel={versionsTabError.isForbidden ? undefined : commonStrings.tableRetryBtn}
                          onRetry={
                            versionsTabError.isForbidden
                              ? undefined
                              : () => void loadVersionsTab(details.summary.id)
                          }
                        />
                      ) : !versionsData || versionsData.versions.length === 0 ? (
                        <p className="card-subtitle">{c.emptyVersions}</p>
                      ) : (
                        <div className="table-scroll-container">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>{c.filesSelectVersionLabel}</th>
                                <th>{lang === 'ar' ? 'تاريخ الإنشاء' : 'Created Date'}</th>
                                <th>{lang === 'ar' ? 'نسخ التوثيق' : 'Revisions'}</th>
                                <th>{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                                <th>{lang === 'ar' ? 'النشر' : 'Publishing'}</th>
                                <th>{lang === 'ar' ? 'النشط للمستهلك' : 'Active Consumer'}</th>
                                <th>{c.colActions}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {versionsData.versions.map((ver) => {
                                const isActiveConsumerVer =
                                  activeConsumerVersionIds.has(ver.id);
                                const verPubs =
                                  publicationsData?.publications.filter((p) => p.apiVersionId === ver.id) ?? [];
                                const isPublished = verPubs.some((p) => p.state === 'PUBLISHED');
                                const isWithdrawn =
                                  !isPublished && verPubs.some((p) => p.state === 'WITHDRAWN');
                                const hasApproved =
                                  Boolean(ver.hasApprovedRevision) ||
                                  ver.latestRevisionStatus === 'APPROVED' ||
                                  isPublished ||
                                  isWithdrawn;
                                const isInitialInReview =
                                  !hasApproved &&
                                  (ver.latestRevisionStatus === 'SUBMITTED' ||
                                    ver.latestRevisionStatus === 'IN_REVIEW');
                                const canArchivePerm =
                                  canArchiveVersionsGlobal &&
                                  Boolean(versionsData.canArchiveVersion ?? versionsData.canCreateVersion);
                                const canShowArchiveBtn =
                                  canArchivePerm &&
                                  !ver.isArchived &&
                                  !isActiveConsumerVer &&
                                  !isPublished &&
                                  !isInitialInReview;

                                return (
                                  <>
                                    <tr key={ver.id}>
                                      <td>
                                        <code className="ltr-code" style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                                          {ver.versionLabel}
                                        </code>
                                      </td>
                                      <td>
                                        <code className="ltr-code" dir="ltr">
                                          {new Date(ver.createdAt).toISOString().slice(0, 10)}
                                        </code>
                                      </td>
                                      <td>
                                        <Button
                                          variant={expandedVersionId === ver.id ? 'primary' : 'outline'}
                                          size="sm"
                                          onClick={() => void handleToggleVersionRevisions(ver.id)}
                                        >
                                          <code className="ltr-code">{ver.revisionsCount}</code>
                                          {' · '}
                                          {expandedVersionId === ver.id
                                            ? (lang === 'ar' ? 'إخفاء' : 'Hide')
                                            : (lang === 'ar' ? 'عرض النسخ' : 'View')}
                                        </Button>
                                      </td>
                                    <td>
                                      <div className="badge-wrap-list">
                                        {ver.isArchived ? (
                                          <StatusBadge variant="danger">
                                            {lang === 'ar' ? 'مؤرشف' : 'Archived'}
                                          </StatusBadge>
                                        ) : hasApproved ? (
                                          <StatusBadge variant="success">
                                            {lang === 'ar' ? 'معتمد' : 'Approved'}
                                          </StatusBadge>
                                        ) : ver.revisionsCount === 0 ? (
                                          <StatusBadge variant="neutral">
                                            {lang === 'ar'
                                              ? 'بانتظار إنشاء مسودة التوثيق'
                                              : 'Awaiting Initial Draft'}
                                          </StatusBadge>
                                        ) : (
                                          <StatusBadge
                                            variant={
                                              ver.latestRevisionStatus === 'REJECTED'
                                                ? 'danger'
                                                : ver.latestRevisionStatus === 'RETURNED' ||
                                                    ver.latestRevisionStatus === 'IN_REVIEW' ||
                                                    ver.latestRevisionStatus === 'SUBMITTED'
                                                  ? 'warning'
                                                  : 'info'
                                            }
                                          >
                                            {fileStatusLabel(ver.latestRevisionStatus ?? 'DRAFT')}
                                          </StatusBadge>
                                        )}
                                      </div>
                                    </td>
                                    <td>
                                      {isPublished ? (
                                        <StatusBadge variant="success">
                                          {lang === 'ar' ? 'منشور' : 'Published'}
                                        </StatusBadge>
                                      ) : isWithdrawn ? (
                                        <StatusBadge variant="warning">
                                          {lang === 'ar' ? 'متوقف النشر' : 'Withdrawn'}
                                        </StatusBadge>
                                      ) : (
                                        <StatusBadge variant="neutral">
                                          {lang === 'ar' ? 'غير منشور' : 'Not Published'}
                                        </StatusBadge>
                                      )}
                                    </td>
                                    <td>
                                      {isActiveConsumerVer ? (
                                        <StatusBadge variant="info">
                                          {lang === 'ar' ? 'نشط' : 'Active'}
                                        </StatusBadge>
                                      ) : (
                                        <StatusBadge variant="neutral">
                                          {lang === 'ar' ? 'غير نشط' : 'Inactive'}
                                        </StatusBadge>
                                      )}
                                    </td>
                                    <td>
                                      <div className="button-row">
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          onClick={() => {
                                            setSelectedWorkspaceVersionId(ver.id);
                                            setSelectedWorkspaceRevisionId('');
                                            setActiveTab('files');
                                            void loadFilesWorkspaceTab(details.summary.id, ver.id);
                                          }}
                                        >
                                          {c.openFilesForVersionBtn}
                                        </Button>
                                        {canShowArchiveBtn && (
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={submitting}
                                            onClick={() => handleRequestArchiveVersion(ver.id, ver.versionLabel)}
                                          >
                                            {lang === 'ar' ? 'أرشفة الإصدار' : 'Archive Version'}
                                          </Button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                  {expandedVersionId === ver.id && (
                                    <tr key={`${ver.id}-revs`}>
                                      <td colSpan={7} style={{ padding: '12px 16px', background: 'rgba(15, 23, 42, 0.35)' }}>
                                        {expandedRevisionsLoading ? (
                                          <LoadingState title={commonStrings.tableLoadingTitle} />
                                        ) : expandedVersionRevisions.length === 0 ? (
                                          <p className="card-subtitle" style={{ margin: 0 }}>{c.emptyRevisions}</p>
                                        ) : (
                                          <table className="data-table" style={{ margin: 0 }}>
                                            <thead>
                                              <tr>
                                                <th>{c.colRevNumber}</th>
                                                <th>{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                                                <th>{lang === 'ar' ? 'تاريخ الإنشاء' : 'Created'}</th>
                                                <th>{c.colActions}</th>
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {expandedVersionRevisions.map((rev) => (
                                                <tr key={rev.id}>
                                                  <td>
                                                    <code className="ltr-code">#{rev.revisionNumber}</code>
                                                  </td>
                                                  <td>
                                                    <StatusBadge
                                                      variant={
                                                        rev.status === 'APPROVED'
                                                          ? 'success'
                                                          : rev.status === 'REJECTED'
                                                            ? 'danger'
                                                            : rev.status === 'RETURNED' || rev.status === 'IN_REVIEW' || rev.status === 'SUBMITTED'
                                                              ? 'warning'
                                                              : 'info'
                                                      }
                                                    >
                                                      {fileStatusLabel(rev.status)}
                                                    </StatusBadge>
                                                  </td>
                                                  <td>
                                                    <code className="ltr-code" dir="ltr">
                                                      {new Date(rev.createdAt).toISOString().slice(0, 10)}
                                                    </code>
                                                  </td>
                                                  <td>
                                                    <div className="button-row">
                                                      <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => {
                                                          setSelectedWorkspaceVersionId(ver.id);
                                                          setSelectedWorkspaceRevisionId(rev.id);
                                                          setActiveTab('files');
                                                          void loadFilesWorkspaceTab(details.summary.id, ver.id, rev.id);
                                                        }}
                                                      >
                                                        {lang === 'ar' ? 'الملفات' : 'Files'}
                                                      </Button>
                                                      <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => {
                                                          setSelectedWorkspaceVersionId(ver.id);
                                                          setSelectedWorkspaceRevisionId(rev.id);
                                                          setActiveTab('revisions');
                                                          void loadFilesWorkspaceTab(details.summary.id, ver.id, rev.id);
                                                        }}
                                                      >
                                                        {lang === 'ar' ? 'سير الاعتماد' : 'Workflow'}
                                                      </Button>
                                                    </div>
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        )}
                                      </td>
                                    </tr>
                                  )}
                                  </>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  ) : (
                    <ErrorState
                      title={lang === 'ar' ? 'ليس لديك صلاحية عرض الإصدارات' : 'No Permission to View Versions'}
                      message={
                        lang === 'ar'
                          ? 'حسابك لا يملك صلاحية استعراض إصدارات الـ API لهذا التكامل.'
                          : 'Your account does not have permission to view API versions for this integration.'
                      }
                    />
                  )}
                </div>
              )}

              {activeTab === 'changes' && (
                <div className="cr-tab-container">
                  {!canViewChangesGlobal ? (
                    <div style={{ marginBottom: 14 }}>
                      <ErrorState
                        title={lang === 'ar' ? 'ليس لديك صلاحية عرض طلبات التغيير' : 'No Permission to View Change Requests'}
                        message={
                          lang === 'ar'
                            ? 'حسابك لا يملك صلاحية استعراض طلبات التغيير المسجلة لهذا التكامل.'
                            : 'Your account does not have permission to view change requests for this integration.'
                        }
                      />
                    </div>
                  ) : (
                    <div className="cr-workspace-section">
                      <div className="card-header-row cr-workspace-header">
                        <div>
                          <h3 className="card-title heading-font">{c.crWorkspaceTitle}</h3>
                          <p className="card-subtitle" style={{ marginTop: 4, marginBottom: 0 }}>
                            {lang === 'ar'
                              ? 'يُشترط اعتماد طلب التغيير عبر مسار المراجعة المخصص قبل فتح مسودة توثيق لتعديل الملفات المحددة فقط.'
                              : 'Change requests must complete their assigned approval route before opening a working copy for the selected files.'}
                          </p>
                        </div>
                        {changesWorkspace?.canCreate && changesWorkspace.eligibleRevisions.length > 0 && (
                          <Button variant="primary" size="sm" disabled={submitting} onClick={openCreateChangeRequest}>
                            {`+ ${c.crCreateBtn}`}
                          </Button>
                        )}
                      </div>

                      {changesLoading ? (
                        <LoadingState title={commonStrings.tableLoadingTitle} />
                      ) : changesTabError ? (
                        <ErrorState
                          title={
                            changesTabError.isForbidden
                              ? lang === 'ar'
                                ? 'ليس لديك صلاحية عرض طلبات التغيير'
                                : 'No Permission to View Change Requests'
                              : commonStrings.tableErrorTitle
                          }
                          message={changesTabError.message}
                          retryLabel={changesTabError.isForbidden ? undefined : commonStrings.tableRetryBtn}
                          onRetry={
                            changesTabError.isForbidden
                              ? undefined
                              : () => void loadChangesTab(details.summary.id)
                          }
                        />
                      ) : !changesWorkspace ? null : (
                        <>
                          {changesWorkspace.eligibleRevisions.length === 0 && changesWorkspace.items.length === 0 && (
                            <p className="card-subtitle" style={{ marginBottom: 8 }}>
                              {c.crNoEligibleNotice}
                            </p>
                          )}
                          {changesWorkspace.items.length === 0 ? (
                            <p className="card-subtitle">{c.crEmptyList}</p>
                          ) : (
                            <div className="table-scroll-container">
                              <table className="data-table cr-requests-table">
                                <thead>
                                  <tr>
                                    <th>{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                                    <th>{lang === 'ar' ? 'الإصدار' : 'Version'}</th>
                                    <th>{lang === 'ar' ? 'نسخة التوثيق' : 'Revision'}</th>
                                    <th>{lang === 'ar' ? 'نطاق التحديث' : 'Scope'}</th>
                                    <th>{c.colChangeType}</th>
                                    <th>{lang === 'ar' ? 'سبب التغيير' : 'Reason'}</th>
                                    <th>{lang === 'ar' ? 'الأثر على المستهلك' : 'Consumer Impact'}</th>
                                    <th>{lang === 'ar' ? 'الملفات المسموح تعديلها' : 'Allowed Files'}</th>
                                    <th>{lang === 'ar' ? 'مقدّم الطلب' : 'Requester'}</th>
                                    <th>{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                                    <th>{c.colActions}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {changesWorkspace.items.map((cr) => {
                                    const stages = cr.approvalStages ?? [];
                                    const approvedStagesCount = stages.filter(
                                      (s) => s.status === 'APPROVED' || s.decision === 'APPROVE'
                                    ).length;
                                    const activeStages = stages.filter((s) => s.status === 'ACTIVE');
                                    const hasDecidableStage = stages.some((s) => s.canCurrentUserDecide);
                                    const returnedStage = stages.find(
                                      (s) => s.status === 'RETURNED' || s.decision === 'RETURN'
                                    );
                                    const rejectedStage = stages.find(
                                      (s) => s.status === 'REJECTED' || s.decision === 'REJECT'
                                    );
                                    const isStagesExpanded =
                                      expandedCrIds[cr.id] ??
                                      (cr.status === 'IN_REVIEW' ||
                                        cr.status === 'SUBMITTED' ||
                                        cr.status === 'RETURNED');

                                    const statusBadgeMeta = (() => {
                                      switch (cr.status) {
                                        case 'APPROVED':
                                          return {
                                            variant: 'success' as const,
                                            label: lang === 'ar' ? '✓ معتمد' : '✓ Approved',
                                          };
                                        case 'RETURNED':
                                          return {
                                            variant: 'warning' as const,
                                            label: lang === 'ar' ? '↩ مُعاد للتعديل' : '↩ Returned',
                                          };
                                        case 'REJECTED':
                                          return {
                                            variant: 'danger' as const,
                                            label: lang === 'ar' ? '✕ مرفوض' : '✕ Rejected',
                                          };
                                        case 'DRAFT':
                                          return {
                                            variant: 'neutral' as const,
                                            label: lang === 'ar' ? 'مسودة' : 'Draft',
                                          };
                                        default:
                                          return {
                                            variant: 'warning' as const,
                                            label: lang === 'ar' ? '● قيد المراجعة' : '● In Review',
                                          };
                                      }
                                    })();

                                    return (
                                      <Fragment key={cr.id}>
                                        <tr>
                                          <td>
                                            <StatusBadge variant={statusBadgeMeta.variant}>
                                              {statusBadgeMeta.label}
                                            </StatusBadge>
                                          </td>
                                          <td>
                                            <code className="ltr-code">{cr.versionLabel || 'v1'}</code>
                                          </td>
                                          <td>
                                            <code className="ltr-code">{`#${cr.sourceRevisionNumber}`}</code>
                                          </td>
                                          <td style={{ whiteSpace: 'nowrap' }}>
                                            {cr.requiresNewApiVersion ? (
                                              <span style={{ color: 'var(--primary-btn)', fontWeight: 700 }}>
                                                {lang === 'ar'
                                                  ? `إصدار جديد: ${cr.targetVersionLabel ?? '—'}`
                                                  : `New Version: ${cr.targetVersionLabel ?? '—'}`}
                                              </span>
                                            ) : (
                                              <span>
                                                {lang === 'ar' ? 'تحديث نفس الإصدار' : 'Same-Version'}
                                              </span>
                                            )}
                                          </td>
                                          <td style={{ whiteSpace: 'nowrap' }}>
                                            <strong>{cr.changeTypeName}</strong>
                                          </td>
                                          <td style={{ maxWidth: 260 }}>
                                            <div style={{ fontWeight: 600 }}>{cr.reason}</div>
                                            {(cr.status === 'RETURNED' || cr.status === 'REJECTED') &&
                                              (returnedStage?.notes || rejectedStage?.notes || cr.latestDecisionNotes) && (
                                                <div
                                                  className={`cr-feedback-banner ${
                                                    cr.status === 'REJECTED'
                                                      ? 'cr-feedback-banner--danger'
                                                      : 'cr-feedback-banner--warn'
                                                  }`}
                                                  style={{ marginTop: 6 }}
                                                >
                                                  <div className="cr-feedback-banner-title">
                                                    {cr.status === 'RETURNED'
                                                      ? lang === 'ar'
                                                        ? 'سبب الإرجاع:'
                                                        : 'Return Reason:'
                                                      : lang === 'ar'
                                                        ? 'سبب الرفض:'
                                                        : 'Rejection Reason:'}
                                                  </div>
                                                  <div>
                                                    {returnedStage?.notes ?? rejectedStage?.notes ?? cr.latestDecisionNotes}
                                                  </div>
                                                </div>
                                              )}
                                          </td>
                                          <td style={{ maxWidth: 200 }}>
                                            {cr.consumerImpact ? (
                                              <span>{cr.consumerImpact}</span>
                                            ) : (
                                              <span className="cr-actor-muted">—</span>
                                            )}
                                          </td>
                                          <td>
                                            <div className="cr-files-plain-list">
                                              {cr.affectedFiles.map((af) => (
                                                <code key={af.revisionFileId} className="ltr-code cr-file-plain-name">
                                                  {af.originalName}
                                                </code>
                                              ))}
                                            </div>
                                          </td>
                                          <td style={{ whiteSpace: 'nowrap' }}>
                                            <strong>{cr.requestedByName || '—'}</strong>
                                          </td>
                                          <td style={{ whiteSpace: 'nowrap' }}>
                                            {cr.createdAt ? (
                                              <code className="ltr-code" style={{ fontSize: 12 }}>
                                                {new Date(cr.createdAt).toISOString().replace('T', ' ').slice(0, 16)}
                                              </code>
                                            ) : (
                                              <span className="cr-actor-muted">—</span>
                                            )}
                                          </td>
                                          <td style={{ whiteSpace: 'nowrap' }}>
                                            <div className="button-row" style={{ flexWrap: 'nowrap' }}>
                                              {stages.length > 0 && (
                                                <Button
                                                  variant="outline"
                                                  size="sm"
                                                  onClick={() =>
                                                    setExpandedCrIds((prev) => ({
                                                      ...prev,
                                                      [cr.id]: !isStagesExpanded,
                                                    }))
                                                  }
                                                >
                                                  {lang === 'ar'
                                                    ? `المراحل (${approvedStagesCount}/${stages.length}) ${isStagesExpanded ? '▴' : '▾'}`
                                                    : `Stages (${approvedStagesCount}/${stages.length}) ${isStagesExpanded ? '▴' : '▾'}`}
                                                </Button>
                                              )}
                                              {cr.isEditable && changesWorkspace.canEdit && (
                                                <Button
                                                  variant="outline"
                                                  size="sm"
                                                  disabled={submitting}
                                                  onClick={() => openEditChangeRequest(cr)}
                                                >
                                                  {c.crEditBtn}
                                                </Button>
                                              )}
                                              {cr.isEditable && changesWorkspace.canSubmit && (
                                                <Button
                                                  variant="primary"
                                                  size="sm"
                                                  disabled={submitting}
                                                  onClick={() => void handleSubmitChangeRequest(cr.id)}
                                                >
                                                  {cr.status === 'RETURNED'
                                                    ? lang === 'ar'
                                                      ? 'إعادة إرسال للاعتماد'
                                                      : 'Resubmit for Approval'
                                                    : c.crSubmitBtn}
                                                </Button>
                                              )}
                                              {cr.status === 'APPROVED' && cr.requiresNewApiVersion && cr.canCreateNewVersion && (
                                                <Button
                                                  variant="primary"
                                                  size="sm"
                                                  disabled={submitting}
                                                  onClick={() => void handleCreateNewVersionFromChangeRequest(cr)}
                                                >
                                                  {lang === 'ar'
                                                    ? `إنشاء الإصدار (${cr.targetVersionLabel}) وفتح مسودة ←`
                                                    : `Create Version (${cr.targetVersionLabel}) & Open Draft →`}
                                                </Button>
                                              )}
                                              {cr.status === 'APPROVED' && !cr.requiresNewApiVersion && cr.canOpenWorkingCopy && (
                                                <Button
                                                  variant="primary"
                                                  size="sm"
                                                  disabled={submitting}
                                                  onClick={() => void openWorkingCopyFromChangeRequest(cr)}
                                                >
                                                  {lang === 'ar'
                                                    ? 'فتح مسودة توثيق للتنفيذ ←'
                                                    : 'Open Working Copy →'}
                                                </Button>
                                              )}
                                              {cr.linkedRevisionId && cr.linkedRevisionNumber != null && (
                                                <Button
                                                  variant="secondary"
                                                  size="sm"
                                                  onClick={() => {
                                                    const targetVerId = cr.linkedApiVersionId || cr.sourceApiVersionId || '';
                                                    setSelectedWorkspaceVersionId(targetVerId);
                                                    setSelectedWorkspaceRevisionId(cr.linkedRevisionId!);
                                                    setActiveTab('files');
                                                    if (details) {
                                                      void loadFilesWorkspaceTab(
                                                        details.summary.id,
                                                        targetVerId || undefined,
                                                        cr.linkedRevisionId!
                                                      );
                                                    }
                                                  }}
                                                >
                                                  {cr.requiresNewApiVersion && cr.linkedVersionLabel
                                                    ? lang === 'ar'
                                                      ? `فتح مسودة (${cr.linkedVersionLabel} · #${cr.linkedRevisionNumber})`
                                                      : `Open Draft (${cr.linkedVersionLabel} · #${cr.linkedRevisionNumber})`
                                                    : lang === 'ar'
                                                      ? `فتح المسودة (#${cr.linkedRevisionNumber} · ${fileStatusLabel(cr.linkedRevisionStatus ?? '')})`
                                                      : `Open Draft (#${cr.linkedRevisionNumber})`}
                                                </Button>
                                              )}
                                            </div>
                                          </td>
                                        </tr>

                                        {isStagesExpanded && stages.length > 0 && (
                                          <tr>
                                            <td colSpan={11} style={{ padding: 0, backgroundColor: 'var(--bg-subtle)' }}>
                                              <div className="cr-stages-section">
                                                <div className="cr-stages-header">
                                                  <div className="cr-stages-title">
                                                    {lang === 'ar' ? 'مسار اعتماد طلب التغيير: ' : 'Approval Route: '}
                                                    <span className="cr-stages-route-name">
                                                      {cr.approvalRouteName}
                                                      {cr.status === 'APPROVED'
                                                        ? lang === 'ar'
                                                          ? ' (اكتملت جميع المراحل بنجاح)'
                                                          : ' (All stages approved)'
                                                        : cr.status !== 'DRAFT'
                                                          ? lang === 'ar'
                                                            ? ` (اكتمل ${approvedStagesCount} من ${stages.length})`
                                                            : ` (${approvedStagesCount} of ${stages.length} completed)`
                                                          : lang === 'ar'
                                                            ? ' (لم يُرسل للاعتماد بعد)'
                                                            : ' (Not submitted yet)'}
                                                    </span>
                                                  </div>

                                                  {activeStages.length > 0 && (
                                                    <span className="cr-waiting-pill">
                                                      {lang === 'ar'
                                                        ? `بانتظار مراجعة: ${activeStages.map((s) => s.responsibleRoleName).join(' ، ')}`
                                                        : `Awaiting: ${activeStages.map((s) => s.responsibleRoleName).join(', ')}`}
                                                    </span>
                                                  )}
                                                </div>

                                                <div className="table-scroll-container cr-stages-table-wrap">
                                                  <table className="data-table cr-stages-table">
                                                    <thead>
                                                      <tr>
                                                        <th style={{ width: 46 }}>#</th>
                                                        <th>{c.colStageName}</th>
                                                        <th>{c.colStageRole}</th>
                                                        <th>{lang === 'ar' ? 'من اعتمد / المراجع' : 'Approver / Reviewer'}</th>
                                                        <th>{lang === 'ar' ? 'الحالة / القرار' : 'Status / Decision'}</th>
                                                        <th>{lang === 'ar' ? 'الملاحظة والتوقيت' : 'Notes & Timestamp'}</th>
                                                        {(hasDecidableStage || canDecideWorkflowsGlobal) &&
                                                          cr.status !== 'APPROVED' &&
                                                          cr.status !== 'DRAFT' && <th>{c.colActions}</th>}
                                                      </tr>
                                                    </thead>
                                                    <tbody>
                                                      {stages.map((st, idx) => {
                                                        const isApproved = st.status === 'APPROVED' || st.decision === 'APPROVE';
                                                        const isReturned = st.status === 'RETURNED' || st.decision === 'RETURN';
                                                        const isRejected = st.status === 'REJECTED' || st.decision === 'REJECT';
                                                        const isActive = st.status === 'ACTIVE';
                                                        const isNotSubmitted = st.status === 'NOT_SUBMITTED';

                                                        const reviewerCell = st.actorUserName ? (
                                                          <span
                                                            className={
                                                              isApproved
                                                                ? 'cr-actor-approved'
                                                                : isReturned
                                                                  ? 'cr-actor-returned'
                                                                  : isRejected
                                                                    ? 'cr-actor-rejected'
                                                                    : undefined
                                                            }
                                                          >
                                                            {st.actorUserName}
                                                          </span>
                                                        ) : isActive ? (
                                                          <span className="cr-actor-waiting">
                                                            {lang === 'ar' ? 'لم يعتمد بعد (بانتظار الدور)' : 'Pending role review'}
                                                          </span>
                                                        ) : isNotSubmitted ? (
                                                          <span className="cr-actor-muted">
                                                            {lang === 'ar' ? 'بانتظار إرسال الطلب' : 'Awaiting submission'}
                                                          </span>
                                                        ) : (
                                                          <span className="cr-actor-muted">
                                                            {lang === 'ar' ? 'لم يصلها الدور بعد' : 'Waiting prior stages'}
                                                          </span>
                                                        );

                                                        const decisionBadge = isApproved ? (
                                                          <StatusBadge variant="success">
                                                            {idx === stages.length - 1 && stages.length > 1
                                                              ? lang === 'ar'
                                                                ? '✓ اعتمد نهائيًا'
                                                                : '✓ Final Approved'
                                                              : lang === 'ar'
                                                                ? '✓ اعتمد'
                                                                : '✓ Approved'}
                                                          </StatusBadge>
                                                        ) : isReturned ? (
                                                          <StatusBadge variant="warning">
                                                            {lang === 'ar' ? '↩ أعاد للتعديل' : '↩ Returned'}
                                                          </StatusBadge>
                                                        ) : isRejected ? (
                                                          <StatusBadge variant="danger">
                                                            {lang === 'ar' ? '✕ رفض' : '✕ Rejected'}
                                                          </StatusBadge>
                                                        ) : isActive ? (
                                                          <StatusBadge variant="warning">
                                                            {lang === 'ar' ? '● نشطة الآن' : '● Active Now'}
                                                          </StatusBadge>
                                                        ) : (
                                                          <StatusBadge variant="neutral">
                                                            {lang === 'ar' ? 'بالانتظار' : 'Waiting'}
                                                          </StatusBadge>
                                                        );

                                                        const showActionCol =
                                                          (hasDecidableStage || canDecideWorkflowsGlobal) &&
                                                          cr.status !== 'APPROVED' &&
                                                          cr.status !== 'DRAFT';

                                                        return (
                                                          <tr
                                                            key={st.stageId ?? `${cr.id}-st-${st.position}`}
                                                            className={isActive ? 'cr-stage-row--active' : undefined}
                                                          >
                                                            <td>
                                                              <code className="ltr-code">{st.position}</code>
                                                            </td>
                                                            <td>
                                                              <strong>{st.stageName}</strong>
                                                            </td>
                                                            <td>{st.responsibleRoleName}</td>
                                                            <td>{reviewerCell}</td>
                                                            <td>{decisionBadge}</td>
                                                            <td className="cr-stage-notes-cell">
                                                              {st.notes || st.decidedAt ? (
                                                                <div className="cr-stage-notes-wrap">
                                                                  {st.notes && <span>{st.notes}</span>}
                                                                  {st.decidedAt && (
                                                                    <code className="ltr-code cr-stage-time">
                                                                      {new Date(st.decidedAt)
                                                                        .toISOString()
                                                                        .replace('T', ' ')
                                                                        .slice(0, 16)}
                                                                    </code>
                                                                  )}
                                                                </div>
                                                              ) : (
                                                                <span className="cr-actor-muted">—</span>
                                                              )}
                                                            </td>
                                                            {showActionCol && (
                                                              <td>
                                                                {st.canCurrentUserDecide && st.runId && st.stageId ? (
                                                                  <Button
                                                                    variant="primary"
                                                                    size="sm"
                                                                    disabled={submitting}
                                                                    onClick={() =>
                                                                      void openDecideStage(
                                                                        st.runId!,
                                                                        {
                                                                          id: st.stageId!,
                                                                          runId: st.runId!,
                                                                          position: st.position,
                                                                          stageNameSnapshot: st.stageName,
                                                                          responsibleRoleIdSnapshot: st.responsibleRoleId,
                                                                          responsibleRoleName: st.responsibleRoleName,
                                                                          status: st.status,
                                                                        },
                                                                        `${cr.changeTypeName} (${cr.versionLabel || ''})`,
                                                                        'details-changes'
                                                                      )
                                                                    }
                                                                  >
                                                                    {lang === 'ar' ? 'اتخاذ قرار' : 'Decide'}
                                                                  </Button>
                                                                ) : (
                                                                  <span className="cr-actor-muted">—</span>
                                                                )}
                                                              </td>
                                                            )}
                                                          </tr>
                                                        );
                                                      })}
                                                    </tbody>
                                                  </table>
                                                </div>

                                                {cr.latestWorkflowRunId && canViewWorkflowsGlobal && (
                                                  <DecisionAttachmentHistory
                                                    runId={cr.latestWorkflowRunId}
                                                    lang={lang}
                                                    onError={(error) => handleApiError(error, c.workflowDecisionTitle)}
                                                  />
                                                )}
                                              </div>
                                            </td>
                                          </tr>
                                        )}
                                      </Fragment>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Quiet Collapsible Policy Reference at Bottom */}
                  <details className="revision-disclosure cr-policy-disclosure">
                    <summary>
                      {lang === 'ar'
                        ? `مرجع سياسة التغيير المطبّقة على الوثيقة وأنواع التغيير المسموحة (${details.allowedChangeTypes.length})`
                        : `Applied Change Policy & Allowed Change Types (${details.allowedChangeTypes.length})`}
                    </summary>
                    {details.allowedChangeTypes.length === 0 ? (
                      <p className="card-subtitle">{c.emptyChangeTypes}</p>
                    ) : (
                      <div className="table-scroll-container" style={{ marginTop: 8 }}>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>{c.colChangeType}</th>
                              <th>{c.colChangeRoute}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {details.allowedChangeTypes.map((ct) => (
                              <tr key={ct.changeTypeId}>
                                <td>{ct.changeTypeName}</td>
                                <td>{ct.routeName}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </details>
                </div>
              )}

              {activeTab === 'workflows' && (
                <div>
                  {!canViewWorkflowsGlobal ? (
                    <ErrorState
                      title={lang === 'ar' ? 'ليس لديك صلاحية عرض المراجعات والاعتمادات' : 'No Permission to View Approval Workflows'}
                      message={
                        lang === 'ar'
                          ? 'حسابك لا يملك صلاحية استعراض دورات ومراحل المراجعة والاعتماد لهذا التكامل.'
                          : 'Your account does not have permission to view approval workflows for this integration.'
                      }
                    />
                  ) : integrationWorkflowsLoading ? (
                    <LoadingState title={commonStrings.tableLoadingTitle} />
                  ) : workflowTabError ? (
                    <ErrorState
                      title={
                        workflowTabError.isForbidden
                          ? lang === 'ar'
                            ? 'ليس لديك صلاحية عرض المراجعات والاعتمادات'
                            : 'No Permission to View Approval Workflows'
                          : commonStrings.tableErrorTitle
                      }
                      message={workflowTabError.message}
                      retryLabel={workflowTabError.isForbidden ? undefined : commonStrings.tableRetryBtn}
                      onRetry={
                        workflowTabError.isForbidden
                          ? undefined
                          : () => void loadWorkflowsTab(details.summary.id, selectedIntegrationRunId || undefined)
                      }
                    />
                  ) : integrationWorkflowRuns.length === 0 ? (
                    <p className="card-subtitle">
                      {lang === 'ar'
                        ? 'لا توجد دورات مراجعة أو اعتماد مسجلة لهذا التكامل بعد.'
                        : 'No approval workflow runs recorded for this integration yet.'}
                    </p>
                  ) : (
                    <div style={{ display: 'grid', gap: 16 }}>
                      <div className="table-scroll-container">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>{lang === 'ar' ? 'الهدف' : 'Target'}</th>
                              <th>{c.filesSelectVersionLabel}</th>
                              <th>{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                              <th>{lang === 'ar' ? 'المرحلة الحالية' : 'Active Stage'}</th>
                              <th>{lang === 'ar' ? 'التقدم' : 'Progress'}</th>
                              <th>{c.colActions}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {integrationWorkflowRuns.map((run) => (
                              <tr
                                key={run.runId}
                                className={selectedWorkflowRun?.id === run.runId ? 'revision-selected-row' : undefined}
                              >
                                <td>
                                  <strong>{lang === 'ar' ? run.targetLabelAr : run.targetLabelEn}</strong>
                                </td>
                                <td>
                                  <code className="ltr-code">{run.versionLabel ?? '—'}</code>
                                </td>
                                <td>
                                  <StatusBadge
                                    variant={
                                      run.status === 'APPROVED'
                                        ? 'success'
                                        : run.status === 'REJECTED'
                                          ? 'danger'
                                          : run.status === 'RETURNED'
                                            ? 'warning'
                                            : 'info'
                                    }
                                  >
                                    {fileStatusLabel(run.status)}
                                  </StatusBadge>
                                </td>
                                <td>{run.activeStageName ?? '—'}</td>
                                <td>
                                  <code className="ltr-code">{`${run.completedStagesCount}/${run.totalStagesCount}`}</code>
                                </td>
                                <td>
                                  <Button
                                    variant={selectedWorkflowRun?.id === run.runId ? 'primary' : 'outline'}
                                    size="sm"
                                    onClick={() => {
                                      setSelectedIntegrationRunId(run.runId);
                                      void loadWorkflowForRun(run.runId);
                                    }}
                                  >
                                    {run.canCurrentUserDecide
                                      ? (lang === 'ar' ? 'اتخاذ قرار' : 'Decide')
                                      : (lang === 'ar' ? 'عرض المراحل' : 'View Stages')}
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {selectedWorkflowRun && (
                        <section className="revision-section revision-approval-section" data-status={selectedWorkflowRun.status}>
                          <div className="card-header-row" style={{ marginBottom: 8 }}>
                            <h3 className="card-title heading-font">
                              {selectedWorkflowRun.routeName}
                            </h3>
                            <StatusBadge
                              variant={
                                selectedWorkflowRun.status === 'APPROVED'
                                  ? 'success'
                                  : selectedWorkflowRun.status === 'REJECTED'
                                    ? 'danger'
                                    : selectedWorkflowRun.status === 'RETURNED'
                                      ? 'warning'
                                      : 'info'
                              }
                            >
                              {fileStatusLabel(selectedWorkflowRun.status)}
                            </StatusBadge>
                          </div>

                          {workflowLoading ? (
                            <LoadingState title={commonStrings.tableLoadingTitle} />
                          ) : (
                            <>
                              <div className="table-scroll-container" style={{ marginBottom: 8 }}>
                                <table className="data-table">
                                  <thead>
                                    <tr>
                                      <th>{c.colStageOrder}</th>
                                      <th>{c.colStageName}</th>
                                      <th>{c.colStageRole}</th>
                                      <th>{c.colAuditActor}</th>
                                      <th>{lang === 'ar' ? 'الحالة / القرار' : 'Status / decision'}</th>
                                      <th>{lang === 'ar' ? 'الملاحظة' : 'Notes'}</th>
                                      {hasSelectedWorkflowAction && <th>{c.colActions}</th>}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {selectedWorkflowRun.stages.map((st) => (
                                      <tr key={st.id}>
                                        <td><code className="ltr-code">{st.position}</code></td>
                                        <td><strong>{st.stageNameSnapshot}</strong></td>
                                        <td>{st.responsibleRoleName}</td>
                                        <td>{st.decision?.actorUserName ?? '—'}</td>
                                        <td>
                                          <StatusBadge
                                            variant={
                                              st.status === 'APPROVED'
                                                ? 'success'
                                                : st.status === 'ACTIVE'
                                                  ? 'info'
                                                  : st.status === 'REJECTED'
                                                    ? 'danger'
                                                    : 'neutral'
                                            }
                                          >
                                            {st.decision ? fileStatusLabel(st.decision.decision) : fileStatusLabel(st.status)}
                                          </StatusBadge>
                                        </td>
                                        <td className="revision-decision-note">
                                          {st.decision?.notes ?? '—'}
                                          {st.decision && (
                                            <DecisionAttachmentList
                                              runId={selectedWorkflowRun.id}
                                              decisionId={st.decision.id}
                                              attachments={st.decision.attachments}
                                              lang={lang}
                                              onError={(error) => handleApiError(error, c.workflowDecisionTitle)}
                                              onRescanned={() => void loadWorkflowForRun(selectedWorkflowRun.id)}
                                            />
                                          )}
                                        </td>
                                        {hasSelectedWorkflowAction && (
                                          <td>
                                            {st.status === 'ACTIVE' && st.id === selectedWorkflowRun.activeStageId && (
                                              <Button
                                                variant="primary"
                                                size="sm"
                                                disabled={submitting}
                                                onClick={() =>
                                                  openDecideStage(
                                                    selectedWorkflowRun.id,
                                                    st,
                                                    `${selectedWorkflowRun.derivedTitle} (#${selectedWorkflowRun.revisionNumber ?? ''})`,
                                                    'details-workflows'
                                                  )
                                                }
                                              >
                                                {c.decideStageBtn}
                                              </Button>
                                            )}
                                          </td>
                                        )}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </>
                          )}
                        </section>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'publishing' && (
                <div>
                  {!canViewPublicationsGlobal ? (
                    <ErrorState
                      title={
                        lang === 'ar'
                          ? 'ليس لديك صلاحية عرض النشر'
                          : 'No Permission to View Publications'
                      }
                      message={
                        lang === 'ar'
                          ? 'حسابك لا يملك صلاحية استعراض النشر المسجلة للجهة المستهلكة.'
                          : 'Your account does not have permission to view published packages for the consumer.'
                      }
                    />
                  ) : publishingLoading ? (
                    <LoadingState title={commonStrings.tableLoadingTitle} />
                  ) : publishingTabError ? (
                    <ErrorState
                      title={
                        publishingTabError.isForbidden
                          ? lang === 'ar'
                            ? 'ليس لديك صلاحية عرض النشر'
                            : 'No Permission to View Publications'
                          : commonStrings.tableErrorTitle
                      }
                      message={publishingTabError.message}
                      retryLabel={publishingTabError.isForbidden ? undefined : commonStrings.tableRetryBtn}
                      onRetry={
                        publishingTabError.isForbidden
                          ? undefined
                          : () => void loadPublishingTab(details.summary.id)
                      }
                    />
                  ) : (
                    <>
                      <div className="card-header-row" style={{ marginBottom: 10 }}>
                        <h3 className="card-title heading-font">{c.publishingWorkspaceTitle}</h3>
                        {publicationsData?.canCreatePublication && (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={submitting}
                            onClick={() => void openPublishRevisionForm()}
                          >
                            {c.publishRevisionBtn}
                          </Button>
                        )}
                      </div>

                      {!publicationsData || publicationsData.publications.length === 0 ? (
                        <p className="card-subtitle">{c.emptyPublications}</p>
                      ) : (
                        <div className="table-scroll-container">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>{c.filesSelectVersionLabel}</th>
                                <th>{lang === 'ar' ? 'نسخة التوثيق' : 'Revision'}</th>
                                <th>{lang === 'ar' ? 'حالة الإصدار' : 'Version State'}</th>
                                <th>{lang === 'ar' ? 'حالة النشر' : 'Publication State'}</th>
                                <th>{c.colPubFiles}</th>
                                <th>{lang === 'ar' ? 'الناشر' : 'Publisher'}</th>
                                <th>{lang === 'ar' ? 'تاريخ النشر' : 'Published At'}</th>
                                <th>{lang === 'ar' ? 'تاريخ الإيقاف' : 'Withdrawn At'}</th>
                                <th>{c.colActions}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {[...publicationsData.publications]
                                .sort((a, b) => {
                                  const aPub = a.state === 'PUBLISHED' ? 0 : 1;
                                  const bPub = b.state === 'PUBLISHED' ? 0 : 1;
                                  if (aPub !== bPub) return aPub - bPub;
                                  return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
                                })
                                .map((pub) => {
                                  const verObj = versionsData?.versions.find((v) => v.id === pub.apiVersionId);
                                  const isFilesExpanded = expandedPubId === pub.id;
                                  return (
                                    <Fragment key={pub.id}>
                                      <tr>
                                        <td>
                                          <code className="ltr-code">{pub.versionLabel}</code>
                                        </td>
                                        <td>
                                          <code className="ltr-code">{`#${pub.revisionNumber}`}</code>
                                        </td>
                                        <td>
                                          <StatusBadge variant={verObj?.isArchived ? 'danger' : 'success'}>
                                            {verObj?.isArchived
                                              ? (lang === 'ar' ? 'مؤرشف' : 'Archived')
                                              : (lang === 'ar' ? 'فعّال' : 'Active')}
                                          </StatusBadge>
                                        </td>
                                        <td>
                                          <StatusBadge
                                            variant={pub.state === 'PUBLISHED' ? 'success' : 'warning'}
                                          >
                                            {pub.state === 'PUBLISHED'
                                              ? (lang === 'ar' ? 'منشور' : 'Published')
                                              : pub.state === 'WITHDRAWN'
                                                ? (lang === 'ar' ? 'متوقف النشر' : 'Withdrawn')
                                                : pub.state}
                                          </StatusBadge>
                                        </td>
                                        <td>
                                          <Button
                                            variant={isFilesExpanded ? 'primary' : 'outline'}
                                            size="sm"
                                            onClick={() =>
                                              setExpandedPubId((prev) => (prev === pub.id ? null : pub.id))
                                            }
                                          >
                                            {lang === 'ar'
                                              ? `${pub.files.length} ملفات · ${isFilesExpanded ? 'إخفاء' : 'عرض'}`
                                              : `${pub.files.length} files · ${isFilesExpanded ? 'Hide' : 'View'}`}
                                          </Button>
                                        </td>
                                        <td>
                                          <strong>{pub.publishedByName}</strong>
                                        </td>
                                        <td>
                                          <code className="ltr-code" dir="ltr">
                                            {formatUsageDate(pub.publishedAt)}
                                          </code>
                                        </td>
                                        <td>
                                          {pub.withdrawnAt ? (
                                            <code className="ltr-code" dir="ltr">
                                              {formatUsageDate(pub.withdrawnAt)}
                                            </code>
                                          ) : (
                                            <span className="cr-actor-muted">—</span>
                                          )}
                                        </td>
                                        <td>
                                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                            {pub.state === 'PUBLISHED' &&
                                              activeConsumerVersionIds.has(pub.apiVersionId) && (
                                                <StatusBadge variant="info">
                                                  {lang === 'ar' ? 'الإصدار النشط للمستهلك' : 'Active Consumer Version'}
                                                </StatusBadge>
                                              )}
                                            {publicationsData.canWithdrawPublication && pub.state === 'PUBLISHED' ? (
                                              <Button
                                                variant="danger"
                                                size="sm"
                                                disabled={submitting}
                                                onClick={() =>
                                                  handleRequestWithdrawPublication(
                                                    pub.id,
                                                    pub.versionLabel,
                                                    pub.revisionNumber,
                                                    pub.apiVersionId
                                                  )
                                                }
                                              >
                                                {c.withdrawBtn}
                                              </Button>
                                            ) : pub.state !== 'PUBLISHED' ? (
                                              <span style={{ color: 'var(--text-muted)' }}>—</span>
                                            ) : null}
                                          </div>
                                        </td>
                                      </tr>
                                      {isFilesExpanded && (
                                        <tr>
                                          <td colSpan={9} style={{ padding: '12px 16px', background: 'rgba(15, 23, 42, 0.35)' }}>
                                            <div className="badge-wrap-list">
                                              {pub.files.map((f) => (
                                                <StatusBadge key={f.id} variant="neutral">
                                                  <bdi dir="ltr">{f.originalName}</bdi>
                                                </StatusBadge>
                                              ))}
                                            </div>
                                          </td>
                                        </tr>
                                      )}
                                    </Fragment>
                                  );
                                })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {activeTab === 'consumer-version' && (
                <div>
                  {!canViewConsumerUsageGlobal ? (
                    <ErrorState
                      title={
                        lang === 'ar'
                          ? 'ليس لديك صلاحية عرض إصدار المستهلك النشط'
                          : 'No Permission to View Active Consumer Version'
                      }
                      message={
                        lang === 'ar'
                          ? 'حسابك لا يملك صلاحية استعراض إصدار الاستخدام الحالي لدى الجهة المستهلكة.'
                          : 'Your account does not have permission to view the active consumer version usage.'
                      }
                    />
                  ) : consumerVersionLoading ? (
                    <LoadingState title={commonStrings.tableLoadingTitle} />
                  ) : consumerVersionTabError ? (
                    <ErrorState
                      title={
                        consumerVersionTabError.isForbidden
                          ? lang === 'ar'
                            ? 'ليس لديك صلاحية عرض إصدار المستهلك النشط'
                            : 'No Permission to View Active Consumer Version'
                          : commonStrings.tableErrorTitle
                      }
                      message={consumerVersionTabError.message}
                      retryLabel={consumerVersionTabError.isForbidden ? undefined : commonStrings.tableRetryBtn}
                      onRetry={
                        consumerVersionTabError.isForbidden
                          ? undefined
                          : () => void loadConsumerVersionTab(details.summary.id)
                      }
                    />
                  ) : consumerVersionData ? (() => {
                    const activeUsages =
                      consumerVersionData.activeUsages ??
                      (consumerVersionData.activeUsage ? [consumerVersionData.activeUsage] : []);
                    const publishedVersions = consumerVersionData.publishedVersions ?? [];
                    return (
                      <div className="surface-card integration-consumer-version">
                        <div className="card-header-row">
                          <div>
                            <h3 className="card-title heading-font">
                              {lang === 'ar' ? 'الإصدارات النشطة للمستهلك' : 'Active Consumer Versions'}
                            </h3>
                            <div className="badge-wrap-list" style={{ marginTop: 6 }}>
                              <span className="card-subtitle" style={{ margin: 0 }}>
                                {lang === 'ar' ? 'الإصدارات المفعّلة حاليًا:' : 'Currently Active:'}
                              </span>
                              {activeUsages.length > 0 ? (
                                activeUsages.map((u) => (
                                  <StatusBadge key={u.id} variant="success">
                                    <bdi dir="ltr">{u.versionLabel}</bdi>
                                  </StatusBadge>
                                ))
                              ) : (
                                <StatusBadge variant="neutral">
                                  {lang === 'ar' ? 'لا يوجد إصدار نشط حاليًا' : 'No active version currently'}
                                </StatusBadge>
                              )}
                            </div>
                          </div>
                        </div>

                        {publishedVersions.length === 0 ? (
                          <p className="card-subtitle" style={{ marginTop: 8 }}>
                            {lang === 'ar'
                              ? 'لا يوجد إصدار منشور حاليًا؛ انشر إصدارًا من تبويب النشر لتتمكن من تفعيله.'
                              : 'No published version is currently available; publish a package from the Publishing tab first.'}
                          </p>
                        ) : (
                          <div className="table-scroll-container" style={{ width: '100%', marginTop: 8 }}>
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>{c.filesSelectVersionLabel}</th>
                                  <th>{lang === 'ar' ? 'حالة التفعيل' : 'Activation Status'}</th>
                                  <th>{lang === 'ar' ? 'بداية التفعيل الحالي' : 'Activated At'}</th>
                                  <th>{lang === 'ar' ? 'اعتمده' : 'Assigned By'}</th>
                                  {consumerVersionData.canManage && <th>{c.colActions}</th>}
                                </tr>
                              </thead>
                              <tbody>
                                {publishedVersions.map((pv) => (
                                  <tr key={pv.apiVersionId}>
                                    <td>
                                      <code className="ltr-code" style={{ fontWeight: 700 }}>
                                        {pv.versionLabel}
                                      </code>
                                    </td>
                                    <td>
                                      {pv.isActive ? (
                                        <StatusBadge variant="success">
                                          {lang === 'ar' ? 'نشط حاليًا' : 'Active Now'}
                                        </StatusBadge>
                                      ) : (
                                        <StatusBadge variant="neutral">
                                          {lang === 'ar' ? 'غير مفعّل' : 'Inactive'}
                                        </StatusBadge>
                                      )}
                                    </td>
                                    <td>
                                      {pv.validFrom ? (
                                        <time dateTime={pv.validFrom}>
                                          <code className="ltr-code" dir="ltr">
                                            {formatUsageDate(pv.validFrom)}
                                          </code>
                                        </time>
                                      ) : (
                                        <span className="cr-actor-muted">—</span>
                                      )}
                                    </td>
                                    <td>
                                      {pv.assignedByName ? (
                                        pv.assignedByName
                                      ) : (
                                        <span className="cr-actor-muted">—</span>
                                      )}
                                    </td>
                                    {consumerVersionData.canManage && (
                                      <td>
                                        {pv.isActive ? (
                                          <Button
                                            variant="danger"
                                            size="sm"
                                            disabled={submitting}
                                            onClick={() =>
                                              void handleDeactivateConsumerVersion(
                                                pv.apiVersionId,
                                                pv.versionLabel
                                              )
                                            }
                                          >
                                            {lang === 'ar' ? 'إيقاف التفعيل' : 'Deactivate'}
                                          </Button>
                                        ) : (
                                          <Button
                                            variant="primary"
                                            size="sm"
                                            disabled={submitting}
                                            onClick={() =>
                                              void handleActivateConsumerVersion(
                                                pv.apiVersionId,
                                                pv.versionLabel
                                              )
                                            }
                                          >
                                            {lang === 'ar' ? 'تفعيل' : 'Activate'}
                                          </Button>
                                        )}
                                      </td>
                                    )}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      {consumerVersionData.history && consumerVersionData.history.length > 0 && (
                        <details className="revision-disclosure" style={{ width: '100%', marginTop: 6 }} open>
                          <summary>
                            {lang === 'ar'
                              ? `سجل فترات تفعيل الإصدار النشط (${consumerVersionData.history.length})`
                              : `Active Version Activation History (${consumerVersionData.history.length})`}
                          </summary>
                          <div className="consumer-version-history-scroll">
                            <table className="data-table consumer-version-history-table" aria-label={lang === 'ar' ? 'سجل فترات تفعيل الإصدار النشط' : 'Consumer version activation history'}>
                              <thead>
                                <tr>
                                  <th style={{ width: 46 }}>#</th>
                                  <th>{c.filesSelectVersionLabel}</th>
                                  <th>{lang === 'ar' ? 'اعتمده' : 'Assigned by'}</th>
                                  <th>{lang === 'ar' ? 'بداية التفعيل' : 'Activated At'}</th>
                                  <th>{lang === 'ar' ? 'نهاية التفعيل' : 'Ended At'}</th>
                                  <th>{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {consumerVersionData.history.map((h, idx) => (
                                  <tr key={h.id}>
                                    <td><code className="ltr-code">{consumerVersionData.history!.length - idx}</code></td>
                                    <td><bdi dir="ltr">{h.versionLabel}</bdi></td>
                                    <td>{h.assignedByName}</td>
                                    <td><time dateTime={h.validFrom}><code className="ltr-code" dir="ltr">{formatUsageDate(h.validFrom)}</code></time></td>
                                    <td>{h.validTo
                                      ? <time dateTime={h.validTo}><code className="ltr-code" dir="ltr">{formatUsageDate(h.validTo)}</code></time>
                                      : <span className="cr-actor-muted">—</span>}
                                    </td>
                                    <td>
                                      {h.validTo
                                        ? <StatusBadge variant="neutral">{lang === 'ar' ? 'منتهي' : 'Ended'}</StatusBadge>
                                        : <StatusBadge variant="success">{lang === 'ar' ? 'نشط حاليًا' : 'Active Now'}</StatusBadge>}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </details>
                      )}
                      </div>
                    );
                  })() : null}
                </div>
              )}

              </section>
            </>
          )}
        </div>
      ) : mode === 'create' ? (
        <StandaloneFormPage
          modeBadgeLabel={c.createBadge}
          formTitle={c.createTitle}
          formSubtitle={c.formSub}
          backButtonLabel={c.backBtn}
          submitButtonLabel={c.saveCreateBtn}
          cancelButtonLabel={c.cancelBtn}
          isSubmitting={submitting}
          onBack={() => setMode('list')}
          onCancel={() => setMode('list')}
          onSubmit={() => void handleCreateSubmit()}
        >
          {createLookupsError ? (
            <p className="form-error-text" role="alert">{createLookupsError}</p>
          ) : (
            eligibleDocs.length === 0 && <p className="form-error-text">{c.noEligibleDocsNotice}</p>
          )}
          {formError && (
            <p className="form-error-text" role="alert">
              {formError}
            </p>
          )}

          <FormField id="int-doc-select" label={c.docSelectLabel} required>
            <SelectInput
              id="int-doc-select"
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              options={[
                { value: '', label: c.selectDocPrompt },
                ...eligibleDocs.map((d) => ({
                  value: d.documentId,
                  label: `${pickLocalized(lang, d.derivedTitle, d.derivedTitleEn)} — ${pickLocalized(lang, d.apiGroupName, d.apiGroupNameEn)}`,
                })),
              ]}
            />
          </FormField>

          {selectedEligibleDoc && (
            <div className="slot-stat-box" style={{ marginTop: 12, marginBottom: 12 }}>
              <div className="slot-stat-label">{c.partiesPreviewLabel}</div>
              <div className="slot-stat-value">
                {pickLocalized(lang, selectedEligibleDoc.providerName, selectedEligibleDoc.providerNameEn)} → {pickLocalized(lang, selectedEligibleDoc.consumerName, selectedEligibleDoc.consumerNameEn)} (
                {pickLocalized(lang, selectedEligibleDoc.apiGroupName, selectedEligibleDoc.apiGroupNameEn)})
              </div>
            </div>
          )}

        </StandaloneFormPage>
      ) : (
        <section className="surface-card panel clean-table-panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <div style={{ flex: 1, minWidth: 280 }}>
              <SearchFilterBar
                searchValue={searchQuery}
                searchPlaceholder={c.searchPlaceholder}
                searchAriaLabel={c.searchAria}
                onSearchChange={(val) => {
                  setSearchQuery(val);
                  setPage(1);
                }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {canCreateGlobal && (
                <button
                  type="button"
                  className="compact-add-icon-btn"
                  title={c.addBtn}
                  aria-label={c.addBtn}
                  disabled={submitting}
                  onClick={openCreate}
                >
                  <ReferenceIcon name="plus" size={18} />
                </button>
              )}
            </div>
          </div>

          {errorMsg ? (
            <ErrorState
              title={commonStrings.tableErrorTitle}
              message={errorMsg}
              retryLabel={commonStrings.tableRetryBtn}
              onRetry={() => void loadIntegrations()}
            />
          ) : (
            <>
              <DataTable<IntegrationItem>
                columns={integrationColumns}
                rows={items}
                getRowKey={(row) => row.id}
                isLoading={loading}
                loadingTitle={c.loadingText}
                emptyTitle={commonStrings.tableEmptyTitle}
                emptyDescription={commonStrings.tableEmptyDesc}
              />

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
      )}

      <CentralModalDialog
        isOpen={modal !== null}
        variant={modal?.variant ?? 'info'}
        title={modal?.title ?? ''}
        message={modal?.message ?? ''}
        traceId={modal?.traceId}
        blockingDependencies={modal?.blockingDependencies}
        confirmLabel={commonStrings.modalConfirmBtn}
        cancelLabel={modal?.variant === 'confirm' ? c.cancelBtn : undefined}
        closeAriaLabel={commonStrings.modalCloseAria}
        onConfirm={() => {
          const act = modal?.onConfirmAction;
          setModal(null);
          if (act) act(usageReason.trim());
        }}
        confirmDisabled={modal?.requiresReason && !usageReason.trim()}
        onCancel={() => setModal(null)}
      >
        {modal?.requiresReason && (
          <label>{lang === 'ar' ? 'السبب' : 'Reason'}
            <textarea className="form-input" required value={usageReason}
              onChange={(event) => setUsageReason(event.target.value)} />
          </label>
        )}
      </CentralModalDialog>

      <GovernanceCertificateModal
        open={certificateRevisionId !== null}
        revisionId={certificateRevisionId}
        lang={lang}
        onClose={() => setCertificateRevisionId(null)}
      />
    </>
  );
}
