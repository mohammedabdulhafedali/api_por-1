import { AppLanguage } from '../constants/uiBaseline';
import type { AuditEventListItem } from '../api/monitoringApi';
import { resolvePermissionChipLabel } from './permissionLabels';

const RESOURCE_KIND_LABELS: Record<string, { ar: string; en: string }> = {
  USER: { ar: 'مستخدم', en: 'User' },
  ROLE: { ar: 'دور', en: 'Role' },
  PERMISSION: { ar: 'صلاحية', en: 'Permission' },
  ROLE_PERMISSIONS: { ar: 'صلاحيات الدور', en: 'Role Permissions' },
  SESSION: { ar: 'جلسة دخول', en: 'Session' },
  AUDIT_EVENT: { ar: 'سجل تدقيق', en: 'Audit Event' },
  AUDIT_EVENTS: { ar: 'سجل التدقيق', en: 'Audit Log' },
  COMPANY_SYSTEM: { ar: 'نظام شركة', en: 'Company System' },
  CONSUMER_CATEGORY: { ar: 'قطاع مستهلكين', en: 'Consumer Sector' },
  CONSUMER_ENTITY: { ar: 'جهة مستهلكة', en: 'Consumer Entity' },
  INTERNAL_PROVIDER_SYSTEM: { ar: 'مزود داخلي', en: 'Internal Provider' },
  EXTERNAL_PROVIDER_SYSTEM: { ar: 'مزود خارجي', en: 'External Provider' },
  PROVIDER: { ar: 'جهة مزوّدة', en: 'Provider' },
  API_GROUP: { ar: 'مجموعة API', en: 'API Group' },
  FILE_TYPE: { ar: 'نوع ملف', en: 'File Type' },
  FILE_REQUIREMENT_TEMPLATE: { ar: 'قالب متطلبات', en: 'Requirement Template' },
  REQUIREMENT_TEMPLATE: { ar: 'قالب متطلبات', en: 'Requirement Template' },
  REQUIREMENT_TEMPLATES: { ar: 'قوالب المتطلبات', en: 'Requirement Templates' },
  APPROVAL_ROUTE: { ar: 'مسار اعتماد', en: 'Approval Route' },
  APPROVAL_ROUTES: { ar: 'مسارات الاعتماد', en: 'Approval Routes' },
  CHANGE_TYPE: { ar: 'نوع تغيير', en: 'Change Type' },
  CHANGE_TYPES: { ar: 'أنواع التغيير', en: 'Change Types' },
  CHANGE_POLICY: { ar: 'سياسة تغيير', en: 'Change Policy' },
  API_DOCUMENT: { ar: 'وثيقة API', en: 'API Document' },
  INTEGRATION: { ar: 'تكامل', en: 'Integration' },
  INTEGRATIONS: { ar: 'التكاملات', en: 'Integrations' },
  API_VERSION: { ar: 'إصدار API', en: 'API Version' },
  DOCUMENT_REVISION: { ar: 'مراجعة وثيقة', en: 'Document Revision' },
  REVISION_FILE: { ar: 'ملف مراجعة', en: 'Revision File' },
  REVISION_FILES: { ar: 'ملفات المراجعة', en: 'Revision Files' },
  FILE_OBJECT: { ar: 'كائن ملف', en: 'File Object' },
  CHANGE_REQUEST: { ar: 'طلب تغيير', en: 'Change Request' },
  CHANGE_REQUESTS: { ar: 'طلبات التغيير', en: 'Change Requests' },
  WORKFLOW_RUN: { ar: 'دورة اعتماد', en: 'Workflow Run' },
  WORKFLOW_RUNS: { ar: 'دورات الاعتماد', en: 'Workflow Runs' },
  WORKFLOW_STAGE: { ar: 'مرحلة اعتماد', en: 'Workflow Stage' },
  PUBLICATION: { ar: 'نشر', en: 'Publication' },
  PUBLICATION_FILE: { ar: 'ملف منشور', en: 'Published File' },
  CONSUMER_USAGE: { ar: 'استخدام مستهلك', en: 'Consumer Usage' },
  WORD_DOC: { ar: 'مستند Word', en: 'Word Document' },
};

const OPERATION_LABELS: Record<string, { ar: string; en: string }> = {
  AUTH_LOGIN_SUCCEEDED: { ar: 'تسجيل دخول ناجح', en: 'Successful Sign In' },
  AUTH_LOGIN_FAILED: { ar: 'فشل تسجيل الدخول', en: 'Failed Sign In' },
  AUTH_LOGOUT: { ar: 'تسجيل خروج', en: 'Sign Out' },
  AUTH_PASSWORD_CHANGED: { ar: 'تغيير كلمة المرور', en: 'Password Changed' },
  AUTH_PASSWORD_RESET_INITIATED: { ar: 'بدء استعادة كلمة المرور', en: 'Password Reset Initiated' },
  AUTH_PASSWORD_RESET_COMPLETED: { ar: 'إتمام استعادة كلمة المرور', en: 'Password Reset Completed' },
  AUTH_ACCOUNT_ACTIVATED: { ar: 'تفعيل الحساب', en: 'Account Activated' },
  BOOTSTRAP_ADMIN_CREATED: { ar: 'تهيئة مدير النظام الأول', en: 'Initial Admin Bootstrapped' },
  USER_CREATED: { ar: 'إنشاء مستخدم جديد', en: 'User Created' },
  USER_UPDATED: { ar: 'تحديث بيانات مستخدم', en: 'User Updated' },
  USER_PROFILE_UPDATED: { ar: 'تحديث البيانات الشخصية', en: 'Personal Profile Updated' },
  USER_ACTIVATED: { ar: 'تفعيل حساب مستخدم', en: 'User Account Activated' },
  USER_DEACTIVATED: { ar: 'تعطيل حساب مستخدم', en: 'User Account Deactivated' },
  USER_DELETED: { ar: 'حذف مستخدم', en: 'User Deleted' },
  USER_ROLES_REPLACED: { ar: 'تحديث أدوار المستخدم', en: 'User Roles Updated' },
  USER_PERMISSION_OVERRIDES_UPDATED: { ar: 'تحديث استثناءات صلاحيات المستخدم', en: 'User Permission Overrides Updated' },
  ROLE_CREATED: { ar: 'إنشاء دور جديد', en: 'Role Created' },
  ROLE_UPDATED: { ar: 'تحديث دور', en: 'Role Updated' },
  ROLE_ACTIVATED: { ar: 'تفعيل دور', en: 'Role Activated' },
  ROLE_DEACTIVATED: { ar: 'تعطيل دور', en: 'Role Deactivated' },
  ROLE_DELETED: { ar: 'حذف دور', en: 'Role Deleted' },
  ROLE_PERMISSIONS_UPDATED: { ar: 'تحديث صلاحيات دور', en: 'Role Permissions Updated' },
  ROLE_PERMISSIONS_ESCALATION_BLOCKED: { ar: 'منع تصعيد صلاحيات دور', en: 'Role Permission Escalation Blocked' },
  USER_OVERRIDES_ESCALATION_BLOCKED: { ar: 'منع تصعيد صلاحيات مستخدم', en: 'User Permission Escalation Blocked' },
  REQUIREMENT_TEMPLATE_CREATED: { ar: 'إنشاء قالب متطلبات', en: 'Requirement Template Created' },
  REQUIREMENT_TEMPLATE_UPDATED: { ar: 'تحديث قالب متطلبات', en: 'Requirement Template Updated' },
  REQUIREMENT_TEMPLATE_ACTIVATED: { ar: 'تفعيل قالب متطلبات', en: 'Requirement Template Activated' },
  REQUIREMENT_TEMPLATE_DEACTIVATED: { ar: 'تعطيل قالب متطلبات', en: 'Requirement Template Deactivated' },
  REQUIREMENT_TEMPLATE_DELETED: { ar: 'حذف قالب متطلبات', en: 'Requirement Template Deleted' },
  APPROVAL_ROUTE_CREATED: { ar: 'إنشاء مسار اعتماد', en: 'Approval Route Created' },
  APPROVAL_ROUTE_UPDATED: { ar: 'تحديث مسار اعتماد', en: 'Approval Route Updated' },
  APPROVAL_ROUTE_ACTIVATED: { ar: 'تفعيل مسار اعتماد', en: 'Approval Route Activated' },
  APPROVAL_ROUTE_DEACTIVATED: { ar: 'تعطيل مسار اعتماد', en: 'Approval Route Deactivated' },
  APPROVAL_ROUTE_DELETED: { ar: 'حذف مسار اعتماد', en: 'Approval Route Deleted' },
  APPROVAL_ROUTE_STAGES_REPLACED: { ar: 'تحديث مراحل مسار الاعتماد', en: 'Approval Route Stages Updated' },
  CHANGE_TYPE_CREATED: { ar: 'إنشاء نوع تغيير', en: 'Change Type Created' },
  CHANGE_TYPE_UPDATED: { ar: 'تحديث نوع تغيير', en: 'Change Type Updated' },
  CHANGE_TYPE_DELETED: { ar: 'حذف نوع تغيير', en: 'Change Type Deleted' },
  CHANGE_POLICY_CREATED: { ar: 'إنشاء سياسة تغيير', en: 'Change Policy Created' },
  CHANGE_POLICY_UPDATED: { ar: 'تحديث سياسة تغيير', en: 'Change Policy Updated' },
  CHANGE_POLICY_DELETED: { ar: 'حذف سياسة تغيير', en: 'Change Policy Deleted' },
  COMPANY_SYSTEM_CREATED: { ar: 'إضافة نظام شركة', en: 'Company System Created' },
  COMPANY_SYSTEM_UPDATED: { ar: 'تحديث نظام شركة', en: 'Company System Updated' },
  COMPANY_SYSTEM_DELETED: { ar: 'حذف نظام شركة', en: 'Company System Deleted' },
  CONSUMER_CATEGORY_CREATED: { ar: 'إضافة قطاع مستهلكين', en: 'Consumer Sector Created' },
  CONSUMER_CATEGORY_UPDATED: { ar: 'تحديث قطاع مستهلكين', en: 'Consumer Sector Updated' },
  CONSUMER_CATEGORY_DELETED: { ar: 'حذف قطاع مستهلكين', en: 'Consumer Sector Deleted' },
  CONSUMER_CREATED: { ar: 'إضافة جهة مستهلكة', en: 'Consumer Entity Created' },
  CONSUMER_UPDATED: { ar: 'تحديث جهة مستهلكة', en: 'Consumer Entity Updated' },
  CONSUMER_DELETED: { ar: 'حذف جهة مستهلكة', en: 'Consumer Entity Deleted' },
  API_GROUP_CREATED: { ar: 'إنشاء مجموعة API', en: 'API Group Created' },
  API_GROUP_UPDATED: { ar: 'تحديث مجموعة API', en: 'API Group Updated' },
  API_GROUP_DELETED: { ar: 'حذف مجموعة API', en: 'API Group Deleted' },
  FILE_TYPE_CREATED: { ar: 'إضافة نوع ملف', en: 'File Type Created' },
  FILE_TYPE_UPDATED: { ar: 'تحديث نوع ملف', en: 'File Type Updated' },
  FILE_TYPE_DELETED: { ar: 'حذف نوع ملف', en: 'File Type Deleted' },
  SUBJECT_DOCUMENT_ACL_UPDATED: { ar: 'تحديث صلاحيات وثيقة API', en: 'Document Access Permissions Updated' },
  INTEGRATION_CREATED: { ar: 'إنشاء تكامل', en: 'Integration Created' },
  INTEGRATION_DELETED: { ar: 'حذف تكامل', en: 'Integration Deleted' },
  INTEGRATION_DEVELOPERS_REPLACED: { ar: 'تحديث مطوري التكامل', en: 'Integration Developers Updated' },
  API_VERSION_CREATED: { ar: 'إنشاء إصدار API', en: 'API Version Created' },
  API_VERSION_ARCHIVED: { ar: 'أرشفة إصدار API', en: 'API Version Archived' },
  DOCUMENT_REVISION_CREATED: { ar: 'إنشاء مراجعة وثيقة', en: 'Document Revision Created' },
  DOCUMENT_WORKING_COPY_CREATED: { ar: 'إنشاء نسخة عمل جديدة', en: 'Working Copy Created' },
  FILE_UPLOADED_CLEAN: { ar: 'رفع ملف واجتياز الفحص الأمني', en: 'File Uploaded (Clean Scan)' },
  REVISION_FILE_PREVIEWED: { ar: 'معاينة ملف توثيقي', en: 'Revision File Previewed' },
  REVISION_FILE_PREVIEW_STREAMED: { ar: 'عرض مضمّن لملف توثيقي', en: 'Revision File Inline Streamed' },
  FILE_QUARANTINED_PENDING_SCAN: { ar: 'تعليق ملف بانتظار الفحص الأمني', en: 'File Quarantined (Pending Scan)' },
  FILE_QUARANTINED_INFECTED: { ar: 'حجر ملف مصاب أمنيًا', en: 'File Quarantined (Infected)' },
  FILE_DOWNLOADED: { ar: 'تنزيل ملف', en: 'File Downloaded' },
  REVISION_FILE_REMOVED: { ar: 'إزالة ملف من المراجعة', en: 'Revision File Removed' },
  REVISION_SUBMITTED: { ar: 'تقديم المراجعة للاعتماد', en: 'Revision Submitted for Approval' },
  REVISION_APPROVED: { ar: 'اعتماد المراجعة', en: 'Revision Approved' },
  REVISION_RETURNED: { ar: 'إعادة المراجعة بملاحظات', en: 'Revision Returned with Feedback' },
  REVISION_REJECTED: { ar: 'رفض المراجعة', en: 'Revision Rejected' },
  REVISION_PUBLISHED: { ar: 'نشر المراجعة في البوابة', en: 'Revision Published' },
  PUBLICATION_WITHDRAWN: { ar: 'سحب النشر', en: 'Publication Withdrawn' },
  CONSUMER_VERSION_UPDATED: { ar: 'تحديث الإصدار المعتمد للمستهلك', en: 'Consumer Active Version Updated' },
  CONSUMER_VERSION_ACTIVATED: { ar: 'تفعيل إصدار نشط للمستهلك', en: 'Consumer Active Version Activated' },
  CONSUMER_VERSION_DEACTIVATED: { ar: 'إيقاف تفعيل إصدار نشط للمستهلك', en: 'Consumer Active Version Deactivated' },
  PORTAL_INTEGRATIONS_VIEWED: { ar: 'استعراض بوابة المستهلك', en: 'Consumer Portal Viewed' },
  PORTAL_FILE_DOWNLOADED: { ar: 'تنزيل ملف من بوابة المستهلك', en: 'Portal File Downloaded' },
  CHANGE_REQUEST_CREATED: { ar: 'إنشاء طلب تغيير', en: 'Change Request Created' },
  CHANGE_REQUEST_UPDATED: { ar: 'تحديث طلب تغيير', en: 'Change Request Updated' },
  CHANGE_REQUEST_SUBMITTED: { ar: 'تقديم طلب التغيير للاعتماد', en: 'Change Request Submitted' },
  WORKFLOW_RUN_CREATED: { ar: 'بدء دورة اعتماد', en: 'Workflow Run Started' },
  WORKFLOW_APPROVED: { ar: 'اعتماد مرحلة في المسار', en: 'Workflow Stage Approved' },
  WORKFLOW_RETURNED: { ar: 'إعادة مرحلة في المسار', en: 'Workflow Stage Returned' },
  WORKFLOW_REJECTED: { ar: 'رفض مرحلة في المسار', en: 'Workflow Stage Rejected' },
  WORD_DERIVATIVE_VERIFIED: { ar: 'التحقق من ملف Word المشتق', en: 'Word Derivative Verified' },
  WORD_DERIVATIVE_DOWNLOADED: { ar: 'تنزيل ملف Word المشتق', en: 'Word Derivative Downloaded' },
};

const RESULT_LABELS: Record<string, { ar: string; en: string }> = {
  SUCCESS: { ar: 'ناجحة', en: 'Success' },
  FAILURE: { ar: 'فاشلة', en: 'Failed' },
  FAILED: { ar: 'فاشلة', en: 'Failed' },
  DENIED: { ar: 'مرفوضة', en: 'Denied' },
  FORBIDDEN: { ar: 'ممنوعة', en: 'Forbidden' },
  LOCKED: { ar: 'مقفل', en: 'Locked' },
  BLOCKED: { ar: 'محجوبة', en: 'Blocked' },
};

const REASON_LABELS: Record<string, { ar: string; en: string }> = {
  INVALID_OR_UNACTIVATED_ACCOUNT: {
    ar: 'بيانات دخول غير صحيحة أو الحساب غير مفعّل',
    en: 'Invalid credentials or unactivated account',
  },
  INVALID_CREDENTIALS: { ar: 'اسم المستخدم أو كلمة المرور غير صحيحة', en: 'Invalid credentials' },
  ACCOUNT_LOCKED: { ar: 'تم قفل الحساب مؤقتًا لكثرة المحاولات الفاشلة', en: 'Account temporarily locked' },
  LOCKOUT_TRIGGERED: { ar: 'تم تفعيل القفل المؤقت بعد محاولات فاشلة', en: 'Lockout triggered' },
  CURRENT_PASSWORD_MISMATCH: { ar: 'كلمة المرور الحالية غير مطابقة', en: 'Current password mismatch' },
  PASSWORD_POLICY_REJECTED: { ar: 'كلمة المرور لا تستوفي سياسة التعقيد', en: 'Password policy rejected' },
  INVALID_OR_EXPIRED_TOKEN: { ar: 'الرمز غير صالح أو منتهي الصلاحية', en: 'Invalid or expired token' },
};

const SUMMARY_KEY_LABELS: Record<string, { ar: string; en: string }> = {
  reason: { ar: 'السبب', en: 'Reason' },
  provider: { ar: 'مزود المصادقة', en: 'Auth Provider' },
  roleCount: { ar: 'عدد الأدوار', en: 'Role Count' },
  isActive: { ar: 'الحساب فعّال', en: 'Account Active' },
  isActivated: { ar: 'الحساب مفعّل بكلمة مرور', en: 'Password Activated' },
  sessionsRevoked: { ar: 'تم إبطال الجلسات السابقة', en: 'Sessions Revoked' },
  passwordUpdated: { ar: 'تم تحديث كلمة المرور', en: 'Password Updated' },
  selfService: { ar: 'تحديث ذاتي من صاحب الحساب', en: 'Self-Service Update' },
  name: { ar: 'الاسم', en: 'Name' },
  title: { ar: 'العنوان', en: 'Title' },
  fullName: { ar: 'الاسم الكامل', en: 'Full Name' },
  email: { ar: 'البريد الإلكتروني', en: 'Email' },
  roleName: { ar: 'اسم الدور', en: 'Role Name' },
  templateName: { ar: 'اسم القالب', en: 'Template Name' },
  referenceCode: { ar: 'الرمز المرجعي', en: 'Reference Code' },
  originalFileName: { ar: 'اسم الملف', en: 'File Name' },
  fileName: { ar: 'اسم الملف', en: 'File Name' },
  permissionCodes: { ar: 'الصلاحيات', en: 'Permissions' },
  grantedCount: { ar: 'عدد الصلاحيات الممنوحة', en: 'Granted Permissions' },
  addedPermissions: { ar: 'الصلاحيات المضافة', en: 'Added Permissions' },
  removedPermissions: { ar: 'الصلاحيات المزالة', en: 'Removed Permissions' },
  stageName: { ar: 'المرحلة', en: 'Stage' },
  decision: { ar: 'القرار', en: 'Decision' },
  comment: { ar: 'الملاحظة', en: 'Comment' },
  notes: { ar: 'الملاحظات', en: 'Notes' },
};

const SUFFIX_RULES: Array<{ suffix: string; arVerb: string; enVerb: string }> = [
  { suffix: '_CREATED', arVerb: 'إنشاء', enVerb: 'Created' },
  { suffix: '_UPDATED', arVerb: 'تحديث', enVerb: 'Updated' },
  { suffix: '_DELETED', arVerb: 'حذف', enVerb: 'Deleted' },
  { suffix: '_ACTIVATED', arVerb: 'تفعيل', enVerb: 'Activated' },
  { suffix: '_DEACTIVATED', arVerb: 'تعطيل', enVerb: 'Deactivated' },
  { suffix: '_REPLACED', arVerb: 'تحديث', enVerb: 'Updated' },
  { suffix: '_APPROVED', arVerb: 'اعتماد', enVerb: 'Approved' },
  { suffix: '_REJECTED', arVerb: 'رفض', enVerb: 'Rejected' },
  { suffix: '_RETURNED', arVerb: 'إعادة', enVerb: 'Returned' },
  { suffix: '_SUBMITTED', arVerb: 'تقديم', enVerb: 'Submitted' },
  { suffix: '_DOWNLOADED', arVerb: 'تنزيل', enVerb: 'Downloaded' },
  { suffix: '_VIEWED', arVerb: 'استعراض', enVerb: 'Viewed' },
  { suffix: '_DENIED', arVerb: 'رفض صلاحية', enVerb: 'Access Denied' },
  { suffix: '_BLOCKED', arVerb: 'منع', enVerb: 'Blocked' },
];

export function getAuditResourceKindLabel(kind: string, lang: AppLanguage): string {
  const key = (kind || '').trim().toUpperCase();
  if (RESOURCE_KIND_LABELS[key]) {
    return RESOURCE_KIND_LABELS[key][lang];
  }
  return kind;
}

export function getAuditOperationLabel(operation: string, lang: AppLanguage): string {
  const key = (operation || '').trim().toUpperCase();
  if (OPERATION_LABELS[key]) {
    return OPERATION_LABELS[key][lang];
  }

  for (const rule of SUFFIX_RULES) {
    if (key.endsWith(rule.suffix)) {
      const nounRaw = key.slice(0, -rule.suffix.length);
      const noun = RESOURCE_KIND_LABELS[nounRaw]?.[lang] ?? nounRaw.replace(/_/g, ' ');
      return lang === 'ar' ? `${rule.arVerb} ${noun}` : `${noun} ${rule.enVerb}`;
    }
  }

  return operation.replace(/_/g, ' ');
}

export function getAuditResultLabel(result: string, lang: AppLanguage): string {
  const key = (result || '').trim().toUpperCase();
  return RESULT_LABELS[key]?.[lang] ?? result;
}

function formatSummaryValue(key: string, value: unknown, lang: AppLanguage): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') {
    return value ? (lang === 'ar' ? 'نعم' : 'Yes') : lang === 'ar' ? 'لا' : 'No';
  }
  if (typeof value === 'string') {
    if (key === 'reason' && REASON_LABELS[value]) {
      return REASON_LABELS[value][lang];
    }
    if (value === 'LocalIdentity') {
      return lang === 'ar' ? 'الهوية المحلية' : 'Local Identity';
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return lang === 'ar' ? 'لا يوجد' : 'None';
    if (key.toLowerCase().includes('permission')) {
      return value
        .map((item) => {
          const code = String(item);
          const col = code.split('.').pop() ?? code;
          return resolvePermissionChipLabel(code, col, code, lang);
        })
        .join('، ');
    }
    return value.map((item) => String(item)).join('، ');
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

export function formatLocalDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} · ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatAuditEventDetailsText(
  item: AuditEventListItem,
  lang: AppLanguage
): string {
  const opLabel = getAuditOperationLabel(item.operation, lang);
  const rkLabel = getAuditResourceKindLabel(item.resourceKind, lang);
  const resLabel = getAuditResultLabel(item.result, lang);
  const actorText = item.actorName
    ? `${item.actorName}${item.actorEmail ? ` (${item.actorEmail})` : ''}`
    : lang === 'ar'
      ? 'النظام / غير مصادق'
      : 'System / Unauthenticated';
  const resourceText = item.resourceDisplayName
    ? `${rkLabel} — ${item.resourceDisplayName}`
    : rkLabel;
  const timeText = formatLocalDateTime(item.recordedAt);

  const lines =
    lang === 'ar'
      ? [
          `العملية: ${opLabel}`,
          `المنفذ: ${actorText}`,
          `المورد: ${resourceText}`,
          `النتيجة: ${resLabel}`,
          `الوقت: ${timeText}`,
        ]
      : [
          `Operation: ${opLabel}`,
          `Actor: ${actorText}`,
          `Resource: ${resourceText}`,
          `Result: ${resLabel}`,
          `Recorded At: ${timeText}`,
        ];

  if (item.changeSummaryJson) {
    try {
      const parsed = JSON.parse(item.changeSummaryJson) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const detailLines: string[] = [];
        for (const [k, v] of Object.entries(parsed)) {
          if (k.toLowerCase().includes('sha256')) {
            continue;
          }
          if (k === 'newRoleIds' || k === 'previousRoleIds' || k === 'assignedRoleIds') {
            const count = Array.isArray(v) ? v.length : 0;
            const label =
              k === 'previousRoleIds'
                ? lang === 'ar'
                  ? 'عدد الأدوار السابقة'
                  : 'Previous Roles Count'
                : lang === 'ar'
                  ? 'عدد الأدوار المحددة'
                  : 'Assigned Roles Count';
            detailLines.push(`• ${label}: ${count}`);
            continue;
          }
          const keyLabel = SUMMARY_KEY_LABELS[k]?.[lang] ?? k;
          detailLines.push(`• ${keyLabel}: ${formatSummaryValue(k, v, lang)}`);
        }
        if (detailLines.length > 0) {
          lines.push('');
          lines.push(lang === 'ar' ? 'الملخص:' : 'Summary:');
          lines.push(...detailLines);
        }
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  return lines.join('\n');
}
