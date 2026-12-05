namespace ApiGovernance.Modules.Documents.Contracts;

public sealed record DocumentationGuideResponse(
    IReadOnlyList<DocumentationGuideDocumentOptionDto> AuthorizedDocuments,
    Guid? SelectedDocumentId,
    DocumentationGuideDocumentContextDto? DocumentContext,
    IReadOnlyList<DocumentationGuideTemplateDto> Templates,
    string TraceId,
    IReadOnlyList<GuideStep>? Steps = null);

public sealed record DocumentationGuideDocumentOptionDto(
    Guid Id,
    string DerivedTitle,
    string DerivedTitleEn,
    string ApiGroupName,
    string ApiGroupNameEn,
    string State);

public sealed record DocumentationGuideDocumentContextDto(
    Guid DocumentId,
    string DerivedTitle,
    string DerivedTitleEn,
    string RequirementTemplateName,
    string RequirementTemplateNameEn,
    IReadOnlyList<DocumentationGuideFileRuleDto> FileRules,
    string ApprovalRouteName,
    string ApprovalRouteNameEn,
    IReadOnlyList<DocumentationGuideRouteStageDto> ApprovalStages,
    string ChangePolicyName,
    string ChangePolicyNameEn,
    IReadOnlyList<DocumentationGuideChangeTypeDto> ChangeTypes);

public sealed record DocumentationGuideFileRuleDto(
    Guid FileTypeId,
    string CatalogCode,
    string DisplayName,
    string DisplayNameEn,
    string RequirementMode,
    int MinCount,
    int MaxCount,
    long MaxSizeBytes,
    IReadOnlyList<string> Extensions);

public sealed record DocumentationGuideRouteStageDto(
    int Position,
    string StageName,
    string StageNameEn,
    string RoleName,
    string RoleNameEn,
    bool IsFinalStage);

public sealed record DocumentationGuideChangeTypeDto(
    Guid Id,
    string Name,
    string NameEn,
    string RouteName,
    string RouteNameEn);

public sealed record DocumentationGuideTemplateDto(
    string Key,
    string FileName,
    string TitleAr,
    string TitleEn,
    string DescriptionAr,
    string DescriptionEn,
    long SizeBytes);
