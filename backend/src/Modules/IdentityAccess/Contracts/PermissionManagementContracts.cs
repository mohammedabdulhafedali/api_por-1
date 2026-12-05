using System.ComponentModel.DataAnnotations;

namespace ApiGovernance.Modules.IdentityAccess.Contracts;

public sealed record MatrixActionColumnDto(
    string Id,
    string LabelAr,
    string LabelEn);

public sealed record MatrixScreenRowDto(
    string Id,
    string GroupId,
    string GroupLabelAr,
    string GroupLabelEn,
    string TitleAr,
    string TitleEn,
    string TechnicalPath,
    IReadOnlyList<string> ApplicableColumnIds);

public sealed record PermissionCatalogMetadataEntry(
    string Code,
    string Resource,
    string Action,
    string ScreenId,
    string GroupId,
    string ColumnId);

public sealed record PermissionDictionaryItemDto(
    Guid Id,
    string Code,
    string Resource,
    string Action,
    string ScreenId,
    string GroupId,
    string ColumnId);

public sealed record PermissionsCatalogResponse(
    IReadOnlyList<PermissionDictionaryItemDto> Permissions,
    IReadOnlyList<MatrixActionColumnDto> Columns,
    IReadOnlyList<MatrixScreenRowDto> Screens,
    string TraceId);

public sealed record RolePermissionsResponse(
    Guid RoleId,
    string RoleName,
    bool IsActive,
    bool IsPinned,
    IReadOnlyList<Guid> PermissionIds,
    IReadOnlyList<string> PermissionCodes,
    string TraceId);

public sealed record ReplaceRolePermissionsRequest
{
    [Required(ErrorMessage = "قائمة معرفات الصلاحيات مطلوبة / PermissionIds collection is required.")]
    public IReadOnlyList<Guid> PermissionIds { get; init; } = [];
}

public sealed record UserPermissionEntryDto(
    Guid PermissionId,
    string Code,
    string Resource,
    string Action,
    string ScreenId,
    string GroupId,
    string ColumnId,
    bool IsInherited,
    IReadOnlyList<RoleSummaryDto> InheritedFromRoles,
    string? OverrideDecision,
    bool EffectiveAllowed,
    string ResolutionSource);

public sealed record UserPermissionsMatrixResponse(
    Guid UserId,
    string FullName,
    string Email,
    bool IsActive,
    IReadOnlyList<RoleSummaryDto> ActiveRoles,
    IReadOnlyList<UserPermissionEntryDto> Permissions,
    IReadOnlyList<MatrixActionColumnDto> Columns,
    IReadOnlyList<MatrixScreenRowDto> Screens,
    int EffectiveAllowedCount,
    string TraceId);

public sealed record UserPermissionOverrideItemInput
{
    [Required]
    public Guid PermissionId { get; init; }

    [Required(ErrorMessage = "نوع القرار الفردي مطلوب (GRANT أو REVOKE) / Override decision is required.")]
    public string Decision { get; init; } = string.Empty;
}

public sealed record ReplaceUserPermissionOverridesRequest
{
    [Required(ErrorMessage = "قائمة الاستثناءات الفردية مطلوبة / Overrides collection is required.")]
    public IReadOnlyList<UserPermissionOverrideItemInput> Overrides { get; init; } = [];
}

/// <summary>
/// Canonical platform permission dictionary &amp; UI-25/UI-15A screen-action matrix catalog
/// derived strictly from docs/baseline/05_API_catalog_v1.2.csv &amp; 02_UX_UI_v1.2.md.
/// Permissions are permanent dictionary items and are never deleted.
/// </summary>
public static class PlatformPermissionCatalog
{
    public static readonly IReadOnlyList<MatrixActionColumnDto> ActionColumns =
    [
        new("view", "عرض", "View"),
        new("create", "إضافة", "Create"),
        new("edit", "تعديل", "Edit"),
        new("delete", "حذف", "Delete"),
        new("archive", "أرشفة", "Archive"),
        new("manage", "تعديل", "Edit"),
        new("assign", "إسناد الأدوار", "Assign Roles"),
        new("reset_password", "إعادة تعيين كلمة المرور", "Reset Password"),
        new("submit", "إرسال", "Submit"),
        new("decide", "اعتماد", "Decide"),
        new("withdraw", "إيقاف نشر", "Withdraw"),
        new("download", "تنزيل", "Download")
    ];

    public static readonly IReadOnlyList<MatrixScreenRowDto> ScreenRows =
    [
        // 1. Dashboard
        new("UI-17", "navigation", "لوحة الداشبورد", "Dashboard", "لوحة الداشبورد", "Dashboard", "/api/v1/dashboard", ["view"]),

        // 2. Systems & Entities
        new("UI-01", "systems", "الأنظمة والجهات", "Systems & Entities", "أنظمة الشركة", "Company Systems", "/api/v1/company-systems", ["view", "create", "edit", "delete"]),
        new("UI-02", "systems", "الأنظمة والجهات", "Systems & Entities", "الجهات المستهلكة", "Consumer Entities", "/api/v1/consumers", ["view", "create", "edit", "delete"]),
        new("UI-03", "systems", "الأنظمة والجهات", "Systems & Entities", "الأنظمة المزودة", "Provider Systems", "/api/v1/internal-providers", ["view", "create", "edit", "delete"]),

        // 3. Settings
        new("UI-04", "settings", "الإعدادات", "Settings", "أنواع الملفات", "File Types", "/api/v1/file-types", ["view", "create", "edit", "delete"]),
        new("UI-23", "settings", "الإعدادات", "Settings", "قوالب متطلبات الملفات", "Requirement Templates", "/api/v1/requirement-templates", ["view", "create", "edit", "delete"]),
        new("UI-05", "settings", "الإعدادات", "Settings", "مسارات الاعتماد", "Approval Routes", "/api/v1/approval-routes", ["view", "create", "edit", "delete"]),
        new("UI-06", "settings", "الإعدادات", "Settings", "أنواع طلبات التغيير", "Change Request Types", "/api/v1/change-types", ["view", "create", "edit", "delete"]),
        new("UI-06P", "settings", "الإعدادات", "Settings", "سياسات التغيير", "Change Policies", "/api/v1/change-policies", ["view", "create", "edit", "delete"]),

        // 4. Administration
        new("UI-25-ROLES", "administration", "الإدارة", "Administration", "الأدوار والصلاحيات", "Roles & Permissions", "/api/v1/roles", ["view", "create", "edit", "delete"]),
        new("UI-25-PERMS", "administration", "الإدارة", "Administration", "صلاحيات النظام", "System Permissions", "/api/v1/permissions", ["view", "edit"]),
        new("UI-21A", "administration", "الإدارة", "Administration", "صلاحيات الوثائق", "Document Permissions", "/api/v1/api-documents/{documentId}/access", ["view", "edit"]),
        new("UI-15", "administration", "الإدارة", "Administration", "المستخدمون", "Users", "/api/v1/users", ["view", "create", "edit", "delete", "assign"]),
        new("UI-16", "administration", "الإدارة", "Administration", "سجل التدقيق", "Audit Log", "/api/v1/audit-events", ["view"]),

        // 5. API Documents
        new("UI-GROUPS", "documents", "وثائق API", "API Documents", "مجموعة واجهات API", "API Interface Groups", "/api/v1/api-groups", ["view", "create", "edit", "delete"]),
        new("UI-21", "documents", "وثائق API", "API Documents", "وثائق API", "API Documents", "/api/v1/api-documents", ["view", "create", "edit", "delete", "assign"]),
        new("UI-DOCUMENTATION-GUIDE", "documents", "وثائق API", "API Documents", "دليل التوثيق", "Documentation Guide", "/api/v1/documentation-guide", ["view", "manage"]),

        // 6. Integrations (Main Screen & Integration Guide)
        new("UI-22", "integrations", "التكاملات", "Integrations", "التكاملات", "Integrations", "/api/v1/integrations", ["view", "create", "delete", "assign"]),
        new("UI-GUIDE", "integrations", "التكاملات", "Integrations", "دليل الربط", "Integration Guide", "/api/v1/guide/integrations", ["view"]),

        // 7. Integration Details (Tabs shown inside Integration Details view)
        new("UI-10-FILES", "integration_details", "بيانات التكامل", "Integration Details", "الملفات", "Files", "/api/v1/revisions/{revisionId}/files", ["view", "create", "delete", "download"]),
        new("UI-10-REV", "integration_details", "بيانات التكامل", "Integration Details", "نسخ التوثيق", "Documentation Revisions", "/api/v1/versions/{versionId}/revisions", ["view", "create", "submit"]),
        new("UI-12", "integration_details", "بيانات التكامل", "Integration Details", "الإصدارات", "Versions", "/api/v1/integrations/{integrationId}/versions", ["view", "create", "archive"]),
        new("UI-13", "integration_details", "بيانات التكامل", "Integration Details", "طلبات التغيير", "Change Requests", "/api/v1/change-requests", ["view", "create", "edit", "submit"]),
        new("UI-11", "integration_details", "بيانات التكامل", "Integration Details", "المراجعات والاعتمادات", "Approval Workflows", "/api/v1/workflows", ["view", "decide"]),
        new("UI-14", "integration_details", "بيانات التكامل", "Integration Details", "النشر", "Publication Packages", "/api/v1/publications", ["view", "create", "withdraw"]),
        new("UI-12-USAGE", "integration_details", "بيانات التكامل", "Integration Details", "الإصدار النشط", "Active Consumer Version", "/api/v1/integrations/{integrationId}/consumer-version", ["view", "manage"])
    ];

    public static readonly IReadOnlyList<PermissionCatalogMetadataEntry> CanonicalEntries =
    [
        // Navigation & Monitoring
        new("dashboard.view", "dashboard", "view", "UI-17", "navigation", "view"),
        new("search.view", "search", "view", "UI-18", "navigation", "view"),

        // Administration & Identity
        new(UserPermissionCodes.UsersView, "users", "view", "UI-15", "administration", "view"),
        new(UserPermissionCodes.UsersCreate, "users", "create", "UI-15", "administration", "create"),
        new(UserPermissionCodes.UsersEdit, "users", "edit", "UI-15", "administration", "edit"),
        new(UserPermissionCodes.UsersDelete, "users", "delete", "UI-15", "administration", "delete"),
        new(UserPermissionCodes.UsersAssignRoles, "users", "assign_roles", "UI-15", "administration", "assign"),
        new(UserPermissionCodes.UsersPasswordReset, "users", "password.reset", "UI-15", "administration", "reset_password"),

        new(UserPermissionCodes.RolesView, "roles", "view", "UI-25-ROLES", "administration", "view"),
        new(UserPermissionCodes.RolesCreate, "roles", "create", "UI-25-ROLES", "administration", "create"),
        new(UserPermissionCodes.RolesEdit, "roles", "edit", "UI-25-ROLES", "administration", "edit"),
        new(UserPermissionCodes.RolesDelete, "roles", "delete", "UI-25-ROLES", "administration", "delete"),

        new(UserPermissionCodes.PermissionsView, "permissions", "view", "UI-25-PERMS", "administration", "view"),
        new(UserPermissionCodes.PermissionsManage, "permissions", "manage", "UI-25-PERMS", "administration", "edit"),

        new("audit.view", "audit", "view", "UI-16", "administration", "view"),

        // Systems & Entities
        new("company_systems.view", "company_systems", "view", "UI-01", "systems", "view"),
        new("company_systems.create", "company_systems", "create", "UI-01", "systems", "create"),
        new("company_systems.edit", "company_systems", "edit", "UI-01", "systems", "edit"),
        new("company_systems.delete", "company_systems", "delete", "UI-01", "systems", "delete"),

        new("providers.view", "providers", "view", "UI-03", "systems", "view"),
        new("providers.create", "providers", "create", "UI-03", "systems", "create"),
        new("providers.edit", "providers", "edit", "UI-03", "systems", "edit"),
        new("providers.delete", "providers", "delete", "UI-03", "systems", "delete"),

        new("consumers.view", "consumers", "view", "UI-02", "systems", "view"),
        new("consumers.create", "consumers", "create", "UI-02", "systems", "create"),
        new("consumers.edit", "consumers", "edit", "UI-02", "systems", "edit"),
        new("consumers.delete", "consumers", "delete", "UI-02", "systems", "delete"),
        new("consumers.manage", "consumers", "manage", "LEGACY_COMPOUND", "legacy", "manage"),

        new("api_groups.view", "api_groups", "view", "UI-GROUPS", "documents", "view"),
        new("api_groups.create", "api_groups", "create", "UI-GROUPS", "documents", "create"),
        new("api_groups.edit", "api_groups", "edit", "UI-GROUPS", "documents", "edit"),
        new("api_groups.delete", "api_groups", "delete", "UI-GROUPS", "documents", "delete"),
        new("api_groups.manage", "api_groups", "manage", "LEGACY_COMPOUND", "legacy", "manage"),

        // Settings
        new("file_types.view", "file_types", "view", "UI-04", "settings", "view"),
        new("file_types.create", "file_types", "create", "UI-04", "settings", "create"),
        new("file_types.edit", "file_types", "edit", "UI-04", "settings", "edit"),
        new("file_types.delete", "file_types", "delete", "UI-04", "settings", "delete"),
        new("file_types.manage", "file_types", "manage", "LEGACY_COMPOUND", "legacy", "manage"),

        new("requirements.view", "requirements", "view", "UI-23", "settings", "view"),
        new("requirements.create", "requirements", "create", "UI-23", "settings", "create"),
        new("requirements.edit", "requirements", "edit", "UI-23", "settings", "edit"),
        new("requirements.delete", "requirements", "delete", "UI-23", "settings", "delete"),
        new("requirements.manage", "requirements", "manage", "LEGACY_COMPOUND", "legacy", "manage"),

        new("routes.view", "routes", "view", "UI-05", "settings", "view"),
        new("routes.create", "routes", "create", "UI-05", "settings", "create"),
        new("routes.edit", "routes", "edit", "UI-05", "settings", "edit"),
        new("routes.delete", "routes", "delete", "UI-05", "settings", "delete"),
        new("routes.manage", "routes", "manage", "LEGACY_COMPOUND", "legacy", "manage"),

        new("change_types.view", "change_types", "view", "UI-06", "settings", "view"),
        new("change_types.create", "change_types", "create", "UI-06", "settings", "create"),
        new("change_types.edit", "change_types", "edit", "UI-06", "settings", "edit"),
        new("change_types.delete", "change_types", "delete", "UI-06", "settings", "delete"),

        new("change_policies.view", "change_policies", "view", "UI-06P", "settings", "view"),
        new("change_policies.create", "change_policies", "create", "UI-06P", "settings", "create"),
        new("change_policies.edit", "change_policies", "edit", "UI-06P", "settings", "edit"),
        new("change_policies.delete", "change_policies", "delete", "UI-06P", "settings", "delete"),

        new("changes.config.view", "changes.config", "view", "LEGACY_COMPOUND", "legacy", "view"),
        new("changes.config.create", "changes.config", "create", "LEGACY_COMPOUND", "legacy", "create"),
        new("changes.config.edit", "changes.config", "edit", "LEGACY_COMPOUND", "legacy", "edit"),
        new("changes.config.delete", "changes.config", "delete", "LEGACY_COMPOUND", "legacy", "delete"),
        new("changes.config.manage", "changes.config", "manage", "LEGACY_COMPOUND", "legacy", "manage"),

        // API Documents & ACL
        new("api_documents.view", "api_documents", "view", "UI-21", "documents", "view"),
        new("api_documents.create", "api_documents", "create", "UI-21", "documents", "create"),
        new("api_documents.edit", "api_documents", "edit", "UI-21", "documents", "edit"),
        new("api_documents.delete", "api_documents", "delete", "UI-21", "documents", "delete"),
        new("api_documents.assign_developer", "api_documents", "assign_developer", "UI-21", "documents", "assign"),

        new("documents.permissions.view", "documents.permissions", "view", "UI-21A", "administration", "view"),
        new("documents.permissions.manage", "documents.permissions", "manage", "UI-21A", "administration", "edit"),

        // Integrations (Main Screen)
        new("integrations.view", "integrations", "view", "UI-22", "integrations", "view"),
        new("integrations.create", "integrations", "create", "UI-22", "integrations", "create"),
        new("integrations.delete", "integrations", "delete", "UI-22", "integrations", "delete"),
        new("integrations.assign_developer", "integrations", "assign_developer", "UI-22", "integrations", "assign"),

        // Integration Details (Tabs inside Integration view)
        new("files.view", "files", "view", "UI-10-FILES", "integration_details", "view"),
        new("files.upload", "files", "upload", "UI-10-FILES", "integration_details", "create"),
        new("files.delete", "files", "delete", "UI-10-FILES", "integration_details", "delete"),
        new("files.download", "files", "download", "UI-10-FILES", "integration_details", "download"),

        new("revisions.view", "revisions", "view", "UI-10-REV", "integration_details", "view"),
        new("revisions.create", "revisions", "create", "UI-10-REV", "integration_details", "create"),
        new("revisions.submit", "revisions", "submit", "UI-10-REV", "integration_details", "submit"),

        new("versions.view", "versions", "view", "UI-12", "integration_details", "view"),
        new("versions.create", "versions", "create", "UI-12", "integration_details", "create"),
        new("versions.archive", "versions", "archive", "UI-12", "integration_details", "archive"),

        new("changes.view", "changes", "view", "UI-13", "integration_details", "view"),
        new("changes.create", "changes", "create", "UI-13", "integration_details", "create"),
        new("changes.edit", "changes", "edit", "UI-13", "integration_details", "edit"),
        new("changes.submit", "changes", "submit", "UI-13", "integration_details", "submit"),

        new("workflows.view", "workflows", "view", "UI-11", "integration_details", "view"),
        new("workflows.decide", "workflows", "decide", "UI-11", "integration_details", "decide"),

        new("publications.view", "publications", "view", "UI-14", "integration_details", "view"),
        new("publications.create", "publications", "create", "UI-14", "integration_details", "create"),
        new("publications.withdraw", "publications", "withdraw", "UI-14", "integration_details", "withdraw"),

        new("versions.usage.view", "versions.usage", "view", "UI-12-USAGE", "integration_details", "view"),
        new("versions.usage.manage", "versions.usage", "manage", "UI-12-USAGE", "integration_details", "manage"),
        new("guide.view", "integration_guide", "view", "UI-GUIDE", "integrations", "view"),
        new("documentation_guide.view", "documentation_guide", "view", "UI-DOCUMENTATION-GUIDE", "documents", "view"),
        new("documentation_guide.manage", "documentation_guide", "manage", "UI-DOCUMENTATION-GUIDE", "documents", "manage")
    ];

    public static readonly IReadOnlyDictionary<string, string> SplitPermissionToLegacyParent =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["consumers.create"] = "consumers.manage",
            ["consumers.edit"] = "consumers.manage",
            ["consumers.delete"] = "consumers.manage",
            ["api_groups.create"] = "api_groups.manage",
            ["api_groups.edit"] = "api_groups.manage",
            ["api_groups.delete"] = "api_groups.manage",
            ["file_types.create"] = "file_types.manage",
            ["file_types.edit"] = "file_types.manage",
            ["file_types.delete"] = "file_types.manage",
            ["requirements.create"] = "requirements.manage",
            ["requirements.edit"] = "requirements.manage",
            ["requirements.delete"] = "requirements.manage",
            ["routes.create"] = "routes.manage",
            ["routes.edit"] = "routes.manage",
            ["routes.delete"] = "routes.manage",
            ["changes.config.create"] = "changes.config.manage",
            ["changes.config.edit"] = "changes.config.manage",
            ["changes.config.delete"] = "changes.config.manage",
            ["change_types.view"] = "changes.config.view",
            ["change_types.create"] = "changes.config.create",
            ["change_types.edit"] = "changes.config.edit",
            ["change_types.delete"] = "changes.config.delete",
            ["change_policies.view"] = "changes.config.view",
            ["change_policies.create"] = "changes.config.create",
            ["change_policies.edit"] = "changes.config.edit",
            ["change_policies.delete"] = "changes.config.delete",
            ["company_systems.delete"] = "company_systems.edit",
            ["providers.delete"] = "providers.edit",
            ["users.delete"] = UserPermissionCodes.UsersEdit,
            ["integrations.delete"] = "integrations.create",
            ["versions.archive"] = "versions.create"
        };

    private static readonly Dictionary<string, PermissionCatalogMetadataEntry> ByCode =
        CanonicalEntries.ToDictionary(e => e.Code, StringComparer.OrdinalIgnoreCase);

    public static PermissionCatalogMetadataEntry ResolveMetadata(string code, string resource, string action)
    {
        if (ByCode.TryGetValue(code, out var entry))
        {
            return entry;
        }

        // Preserve any non-deleted legacy/extended permission row safely inside UI-16 / ungrouped metadata
        if (string.Equals(code, "audit_events.view", StringComparison.OrdinalIgnoreCase))
        {
            return new PermissionCatalogMetadataEntry(code, resource, action, "UI-16", "administration", "view");
        }

        return new PermissionCatalogMetadataEntry(code, resource, action, "UI-25-PERMS", "administration", "view");
    }
}

