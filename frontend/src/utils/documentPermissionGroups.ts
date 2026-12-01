export const DOCUMENT_GROUPS = [
  {
    id: 'doc_files',
    ar: 'الوثيقة والملفات',
    en: 'Document & Files',
    codes: [
      'doc.view',
      'doc.edit',
      'doc.delete',
      'doc.access.manage',
      'doc.manage_integration',
      'doc.files.view',
      'doc.files.download',
      'doc.files.upload',
      'doc.files.delete',
      'doc.files.rescan',
    ],
  },
  {
    id: 'versions_changes',
    ar: 'الإصدارات ونسخ التوثيق والتغيير',
    en: 'Versions, Revisions & Changes',
    codes: [
      'doc.versions.create',
      'doc.versions.usage',
      'doc.revisions.create',
      'doc.revisions.submit',
      'doc.changes.create',
      'doc.changes.edit',
      'doc.changes.submit',
    ],
  },
  {
    id: 'approval_publish',
    ar: 'الاعتماد والنشر',
    en: 'Approval & Publishing',
    codes: [
      'doc.review.approve',
      'doc.review.return',
      'doc.review.reject',
      'doc.publications.create',
      'doc.publications.withdraw',
    ],
  },
];

export const DOCUMENT_SCREEN_SECTIONS = [
  { id: 'documents', ar: 'وثائق API', en: 'API Documents' },
  { id: 'integrations', ar: 'التكاملات', en: 'Integrations' },
];

export const DOCUMENT_SCREEN_GROUPS = [
  {
    id: 'document',
    section: 'documents',
    ar: 'بيانات الوثيقة',
    en: 'Document Details',
    codes: ['doc.view', 'doc.edit', 'doc.delete'],
  },
  {
    id: 'access',
    section: 'documents',
    ar: 'إدارة الوصول',
    en: 'Access Control',
    codes: ['doc.access.manage'],
  },
  {
    id: 'integration',
    section: 'integrations',
    ar: 'بيانات التكامل',
    en: 'Integration Details',
    codes: ['doc.manage_integration'],
  },
  {
    id: 'files',
    section: 'integrations',
    ar: 'الملفات',
    en: 'Files',
    codes: ['doc.files.view', 'doc.files.download', 'doc.files.upload', 'doc.files.delete', 'doc.files.rescan'],
  },
  {
    id: 'revisions',
    section: 'integrations',
    ar: 'نسخ التوثيق',
    en: 'Documentation Revisions',
    codes: ['doc.revisions.create', 'doc.revisions.submit'],
  },
  {
    id: 'versions',
    section: 'integrations',
    ar: 'الإصدارات',
    en: 'Versions',
    codes: ['doc.versions.create'],
  },
  {
    id: 'changes',
    section: 'integrations',
    ar: 'طلبات التغيير',
    en: 'Change Requests',
    codes: ['doc.changes.create', 'doc.changes.edit', 'doc.changes.submit'],
  },
  {
    id: 'approval',
    section: 'integrations',
    ar: 'المراجعة والاعتماد',
    en: 'Review & Approval',
    codes: ['doc.review.approve', 'doc.review.return', 'doc.review.reject'],
  },
  {
    id: 'publishing',
    section: 'integrations',
    ar: 'النشر وإصدار المستهلك',
    en: 'Publishing & Consumer Version',
    codes: ['doc.publications.create', 'doc.publications.withdraw', 'doc.versions.usage'],
  },
];
