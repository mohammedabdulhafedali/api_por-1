namespace ApiGovernance.Modules.VersionsFiles.Contracts;

public sealed record GovernanceCertificateDto(
    Guid RevisionId,
    Guid IntegrationId,
    string ApiName,
    string EffectiveStatus,
    DateTimeOffset GeneratedAt,
    GovernanceDocumentControlDto DocumentControl,
    IReadOnlyList<GovernanceDeliverableItemDto> Deliverables,
    IReadOnlyList<GovernanceApprovalStageDto> ApprovalMatrix,
    GovernancePublicationDetailsDto PublicationDetails,
    IReadOnlyList<GovernanceChangeLogItemDto> ChangeLog,
    string ApiNameEn = "",
    IReadOnlyList<GovernanceDeliveryPackageRowDto>? RequiredDeliveryPackage = null);

public sealed record GovernanceDocumentControlDto(
    string ProviderName,
    string ApiName,
    string ConsumerName,
    string ApiGroupName,
    string ApiVersionLabel,
    int RevisionNumber,
    string DocumentStatus,
    DateTimeOffset StatusDate,
    string OwnerName,
    string OwnerEmail,
    DateTimeOffset? LastReviewedAt,
    string ProviderNameEn = "",
    string ApiNameEn = "",
    string ConsumerNameEn = "",
    string ApiGroupNameEn = "",
    string OwnerNameEn = "");

public sealed record GovernanceDeliverableItemDto(
    string DeliverableType,
    string FileName,
    long SizeBytes,
    string UploadedByName,
    DateTimeOffset UploadedAt,
    string DeliverableTypeEn = "",
    string UploadedByNameEn = "",
    string ScanStatus = "CLEAN",
    string CatalogCode = "");

public sealed record GovernanceDeliveryPackageRowDto(
    string CatalogCode,
    string DeliverableAr,
    string DeliverableEn,
    string RequirementMode,
    string ApplicabilityAr,
    string ApplicabilityEn,
    string FileReferenceAr,
    string FileReferenceEn);

public sealed record GovernanceApprovalStageDto(
    int Position,
    string StageName,
    string RoleName,
    string? ApproverName,
    string? ApproverEmail,
    string Status,
    DateTimeOffset? DecidedAt,
    string? Notes,
    string StageNameEn = "",
    string RoleNameEn = "",
    string? ApproverNameEn = null);

public sealed record GovernancePublicationDetailsDto(
    bool IsPublished,
    string PublicationState,
    string? PublisherName,
    string? PublisherEmail,
    DateTimeOffset? PublishedAt,
    bool IsActiveConsumerVersion,
    string? PublisherNameEn = null);

public sealed record GovernanceChangeLogItemDto(
    int? DocumentRevisionNumber,
    string ApiVersionLabel,
    DateTimeOffset Date,
    string ChangeTypeName,
    string Summary,
    string? ConsumerImpact,
    string Status,
    string RequestedByName,
    string? ApprovedByName,
    string ChangeTypeNameEn = "",
    string RequestedByNameEn = "",
    string? ApprovedByNameEn = null);
