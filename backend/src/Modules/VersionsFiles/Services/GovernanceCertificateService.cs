using System.Security.Claims;
using System.Text.RegularExpressions;
using ApiGovernance.Modules.VersionsFiles.Contracts;
using ApiGovernance.Modules.VersionsFiles.OpenXml;
using ApiGovernance.Shared.Contracts;
using ApiGovernance.Shared.Persistence;
using ApiGovernance.Shared.Security;
using Microsoft.EntityFrameworkCore;

namespace ApiGovernance.Modules.VersionsFiles.Services;

public interface IGovernanceCertificateService
{
    Task<GovernanceCertificateDto> GetCertificateAsync(
        ClaimsPrincipal actorPrincipal,
        Guid revisionId,
        CancellationToken cancellationToken = default,
        string? requiredDocumentPermissionOverride = null);

    Task<(byte[] Bytes, string FileName)> GenerateDocxAsync(
        ClaimsPrincipal actorPrincipal,
        Guid revisionId,
        string? lang,
        CancellationToken cancellationToken = default);
}

public sealed partial class GovernanceCertificateService(
    ApiGovernanceDbContext dbContext,
    IServerAuthorizationService serverAuthorization,
    IDocumentAuthorizationService documentAuthorization,
    IGovernanceCertificateDocxGenerator docxGenerator) : IGovernanceCertificateService
{
    public async Task<GovernanceCertificateDto> GetCertificateAsync(
        ClaimsPrincipal actorPrincipal,
        Guid revisionId,
        CancellationToken cancellationToken = default,
        string? requiredDocumentPermissionOverride = null)
    {
        var (actorId, dto) = await BuildCertificateAsync(
            actorPrincipal,
            revisionId,
            "GOVERNANCE_CERTIFICATE_READ_DENIED",
            cancellationToken,
            requiredDocumentPermissionOverride);

        await serverAuthorization.WriteAuditEventAsync(
            actorId,
            "GOVERNANCE_CERTIFICATE_VIEWED",
            "DOCUMENT_REVISION",
            revisionId,
            "ALLOWED",
            new { revisionId, integrationId = dto.IntegrationId },
            cancellationToken);

        return dto;
    }

    public async Task<(byte[] Bytes, string FileName)> GenerateDocxAsync(
        ClaimsPrincipal actorPrincipal,
        Guid revisionId,
        string? lang,
        CancellationToken cancellationToken = default)
    {
        var isArabic = !string.Equals(lang, "en", StringComparison.OrdinalIgnoreCase);

        var (actorId, dto) = await BuildCertificateAsync(
            actorPrincipal,
            revisionId,
            "GOVERNANCE_CERTIFICATE_EXPORT_DENIED",
            cancellationToken);

        var bytes = docxGenerator.Generate(dto, isArabic);

        await serverAuthorization.WriteAuditEventAsync(
            actorId,
            "GOVERNANCE_CERTIFICATE_DOCX_EXPORTED",
            "DOCUMENT_REVISION",
            revisionId,
            "ALLOWED",
            new { revisionId, integrationId = dto.IntegrationId, lang = isArabic ? "ar" : "en", sizeBytes = bytes.Length },
            cancellationToken);

        var safeVersion = SafeFileTokenRegex().Replace(dto.DocumentControl.ApiVersionLabel, "_");
        var langSuffix = isArabic ? "AR" : "EN";
        var fileName = $"Governance_Record_{safeVersion}_Rev{dto.DocumentControl.RevisionNumber}_{langSuffix}.docx";
        return (bytes, fileName);
    }

    private async Task<(Guid ActorId, GovernanceCertificateDto Certificate)> BuildCertificateAsync(
        ClaimsPrincipal actorPrincipal,
        Guid revisionId,
        string deniedAuditOperation,
        CancellationToken cancellationToken,
        string? requiredDocumentPermissionOverride = null)
    {
        var revision = await dbContext.DocumentRevisions
            .AsNoTracking()
            .FirstOrDefaultAsync(r => r.Id == revisionId, cancellationToken);

        if (revision is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "لم يتم العثور على المراجعة المطلوبة.",
                messageEn: "The requested document revision was not found.");
        }

        var version = await dbContext.ApiVersions
            .AsNoTracking()
            .FirstOrDefaultAsync(v => v.Id == revision.ApiVersionId, cancellationToken);

        var integration = version is null
            ? null
            : await dbContext.Integrations
                .AsNoTracking()
                .FirstOrDefaultAsync(i => i.Id == version.IntegrationId, cancellationToken);

        var document = integration is null
            ? null
            : await dbContext.ApiDocuments
                .AsNoTracking()
                .FirstOrDefaultAsync(d => d.Id == integration.DocumentId, cancellationToken);

        if (version is null || integration is null || document is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "لم يتم العثور على المراجعة المطلوبة.",
                messageEn: "The requested document revision was not found.");
        }

        var access = await documentAuthorization.RequireDocumentPermissionAsync(
            actorPrincipal,
            document.Id,
            requiredDocumentPermissionOverride ?? DocumentPermissionCatalog.FilesView,
            deniedAuditOperation,
            cancellationToken);

        // 1. Resolve bilingual provider, consumer, API group
        var providerName = "—";
        var providerNameEn = "—";
        if (document.ProviderInternalSystemId.HasValue)
        {
            var pSys = await dbContext.CompanySystems
                .AsNoTracking()
                .Where(cs => cs.Id == document.ProviderInternalSystemId.Value)
                .Select(cs => new { cs.Name, cs.NameEn })
                .FirstOrDefaultAsync(cancellationToken)
                ?? await (
                    from ips in dbContext.InternalProviderSystems.AsNoTracking()
                    join cs in dbContext.CompanySystems.AsNoTracking() on ips.CompanySystemId equals cs.Id
                    where ips.Id == document.ProviderInternalSystemId.Value
                    select new { cs.Name, cs.NameEn }
                ).FirstOrDefaultAsync(cancellationToken);

            if (pSys is not null)
            {
                providerName = pSys.Name;
                providerNameEn = PickEn(pSys.NameEn, pSys.Name);
            }
        }
        else if (document.ProviderExternalSystemId.HasValue)
        {
            var extSys = await dbContext.ExternalProviderSystems
                .AsNoTracking()
                .Where(e => e.Id == document.ProviderExternalSystemId.Value)
                .Select(e => new { e.Name, e.NameEn })
                .FirstOrDefaultAsync(cancellationToken);

            if (extSys is not null)
            {
                providerName = extSys.Name;
                providerNameEn = PickEn(extSys.NameEn, extSys.Name);
            }
        }

        var consumerName = "—";
        var consumerNameEn = "—";
        if (document.ConsumerCompanySystemId.HasValue)
        {
            var cSys = await dbContext.CompanySystems
                .AsNoTracking()
                .Where(c => c.Id == document.ConsumerCompanySystemId.Value)
                .Select(c => new { c.Name, c.NameEn })
                .FirstOrDefaultAsync(cancellationToken);

            if (cSys is not null)
            {
                consumerName = cSys.Name;
                consumerNameEn = PickEn(cSys.NameEn, cSys.Name);
            }
        }
        else if (document.ConsumerEntityId.HasValue)
        {
            var cEnt = await dbContext.ConsumerEntities
                .AsNoTracking()
                .Where(c => c.Id == document.ConsumerEntityId.Value)
                .Select(c => new { c.Name, c.NameEn })
                .FirstOrDefaultAsync(cancellationToken);

            if (cEnt is not null)
            {
                consumerName = cEnt.Name;
                consumerNameEn = PickEn(cEnt.NameEn, cEnt.Name);
            }
        }

        var apiGroup = await dbContext.ApiGroups
            .AsNoTracking()
            .Where(g => g.Id == document.ApiGroupId)
            .Select(g => new { g.Name, g.NameEn })
            .FirstOrDefaultAsync(cancellationToken);

        var apiGroupName = apiGroup?.Name ?? "—";
        var apiGroupNameEn = apiGroup is not null ? PickEn(apiGroup.NameEn, apiGroup.Name) : "—";

        var apiDisplayName = $"{apiGroupName} ({providerName} → {consumerName})";
        var apiDisplayNameEn = $"{apiGroupNameEn} ({providerNameEn} → {consumerNameEn})";

        // Owner (revision creator)
        var owner = await dbContext.Users
            .AsNoTracking()
            .Where(u => u.Id == revision.CreatedBy)
            .Select(u => new { u.FullName, u.FullNameEn, u.Email })
            .FirstOrDefaultAsync(cancellationToken);

        var ownerName = owner?.FullName ?? "—";
        var ownerNameEn = owner is not null ? PickEn(owner.FullNameEn, owner.FullName) : "—";

        // 2. Deliverables & Dynamic Required Delivery Package
        var rawRevisionFiles = await (
            from rf in dbContext.RevisionFiles.AsNoTracking()
            join ft in dbContext.FileTypes.AsNoTracking() on rf.FileTypeId equals ft.Id
            join fo in dbContext.FileObjects.AsNoTracking() on rf.ObjectId equals fo.Id
            join u in dbContext.Users.AsNoTracking() on rf.UploadedBy equals u.Id into uJoin
            from uploader in uJoin.DefaultIfEmpty()
            where rf.RevisionId == revisionId
            orderby rf.UploadedAt ascending
            select new
            {
                rf.FileTypeId,
                ft.CatalogCode,
                ft.DisplayName,
                ft.DisplayNameEn,
                rf.OriginalName,
                fo.SizeBytes,
                fo.ScanStatus,
                UploaderName = uploader != null ? uploader.FullName : "—",
                UploaderNameEn = uploader != null ? (string.IsNullOrWhiteSpace(uploader.FullNameEn) ? uploader.FullName : uploader.FullNameEn) : "—",
                rf.UploadedAt
            }
        ).ToListAsync(cancellationToken);

        var deliverables = rawRevisionFiles
            .Select(f => new GovernanceDeliverableItemDto(
                f.DisplayName,
                f.OriginalName,
                f.SizeBytes,
                f.UploaderName,
                f.UploadedAt,
                PickEn(f.DisplayNameEn, f.DisplayName),
                f.UploaderNameEn,
                f.ScanStatus,
                f.CatalogCode))
            .ToList();

        // Build RequiredDeliveryPackage dynamically from RevisionFileRequirements (fallback: template rules) + uploaded files
        var revReqRules = await (
            from req in dbContext.RevisionFileRequirements.AsNoTracking()
            join ft in dbContext.FileTypes.AsNoTracking() on req.FileTypeId equals ft.Id
            where req.RevisionId == revisionId
            orderby req.RequirementMode ascending, ft.CatalogCode ascending
            select new
            {
                req.FileTypeId,
                ft.CatalogCode,
                ft.DisplayName,
                ft.DisplayNameEn,
                req.RequirementMode,
                req.MinCount,
                req.MaxCount
            }
        ).ToListAsync(cancellationToken);

        if (revReqRules.Count == 0)
        {
            revReqRules = await (
                from rule in dbContext.FileRequirementRules.AsNoTracking()
                join ft in dbContext.FileTypes.AsNoTracking() on rule.FileTypeId equals ft.Id
                where rule.TemplateId == document.RequirementTemplateId
                orderby rule.RequirementMode ascending, ft.CatalogCode ascending
                select new
                {
                    rule.FileTypeId,
                    ft.CatalogCode,
                    ft.DisplayName,
                    ft.DisplayNameEn,
                    rule.RequirementMode,
                    rule.MinCount,
                    rule.MaxCount
                }
            ).ToListAsync(cancellationToken);
        }

        var filesByType = rawRevisionFiles
            .GroupBy(x => x.FileTypeId)
            .ToDictionary(g => g.Key, g => g.ToList());

        var requiredDeliveryPackage = new List<GovernanceDeliveryPackageRowDto>();
        var coveredTypeIds = new HashSet<Guid>();

        foreach (var req in revReqRules)
        {
            coveredTypeIds.Add(req.FileTypeId);
            var matchedFiles = filesByType.GetValueOrDefault(req.FileTypeId) ?? [];
            requiredDeliveryPackage.Add(BuildDeliveryPackageRow(
                req.CatalogCode,
                req.DisplayName,
                PickEn(req.DisplayNameEn, req.DisplayName),
                req.RequirementMode,
                req.MinCount,
                req.MaxCount,
                matchedFiles.Select(m => (m.OriginalName, m.ScanStatus)).ToList()));
        }

        foreach (var extraGroup in rawRevisionFiles.Where(f => !coveredTypeIds.Contains(f.FileTypeId)).GroupBy(f => f.FileTypeId))
        {
            var first = extraGroup.First();
            requiredDeliveryPackage.Add(BuildDeliveryPackageRow(
                first.CatalogCode,
                first.DisplayName,
                PickEn(first.DisplayNameEn, first.DisplayName),
                "ADDITIONAL",
                0,
                extraGroup.Count(),
                extraGroup.Select(m => (m.OriginalName, m.ScanStatus)).ToList()));
        }

        // 3. Review & Approval Matrix
        var latestRun = await dbContext.WorkflowRuns
            .AsNoTracking()
            .Where(w => w.RevisionId == revisionId)
            .OrderByDescending(w => w.StartedAt)
            .FirstOrDefaultAsync(cancellationToken);

        var approvalMatrix = new List<GovernanceApprovalStageDto>();
        DateTimeOffset? lastReviewedAt = revision.ApprovedAt;

        if (latestRun is not null)
        {
            var stages = await (
                from st in dbContext.WorkflowRunStages.AsNoTracking()
                join role in dbContext.Roles.AsNoTracking() on st.ResponsibleRoleIdSnapshot equals role.Id into rJoin
                from r in rJoin.DefaultIfEmpty()
                where st.RunId == latestRun.Id
                orderby st.Position ascending
                select new
                {
                    st.Id,
                    st.Position,
                    st.StageNameSnapshot,
                    st.StageNameEnSnapshot,
                    RoleName = r != null ? r.Name : "—",
                    RoleNameEn = r != null ? r.NameEn : string.Empty,
                    st.Status
                }
            ).ToListAsync(cancellationToken);

            var stageIds = stages.Select(s => s.Id).ToList();
            var decisions = await (
                from dec in dbContext.WorkflowDecisions.AsNoTracking()
                join u in dbContext.Users.AsNoTracking() on dec.ActorUserId equals u.Id into uJoin
                from actor in uJoin.DefaultIfEmpty()
                where stageIds.Contains(dec.RunStageId)
                orderby dec.DecidedAt descending
                select new
                {
                    dec.RunStageId,
                    dec.Decision,
                    dec.Notes,
                    dec.DecidedAt,
                    ActorName = actor != null ? actor.FullName : null,
                    ActorNameEn = actor != null ? actor.FullNameEn : null,
                    ActorEmail = actor != null ? actor.Email : null
                }
            ).ToListAsync(cancellationToken);

            var latestDecisionByStage = decisions
                .GroupBy(d => d.RunStageId)
                .ToDictionary(g => g.Key, g => g.First());

            foreach (var st in stages)
            {
                latestDecisionByStage.TryGetValue(st.Id, out var dec);
                if (dec is not null && (!lastReviewedAt.HasValue || dec.DecidedAt > lastReviewedAt.Value))
                {
                    lastReviewedAt = dec.DecidedAt;
                }

                var approverEn = dec?.ActorName is not null
                    ? PickEn(dec.ActorNameEn, dec.ActorName)
                    : null;

                approvalMatrix.Add(new GovernanceApprovalStageDto(
                    st.Position,
                    st.StageNameSnapshot,
                    st.RoleName,
                    dec?.ActorName,
                    dec?.ActorEmail,
                    dec?.Decision ?? st.Status,
                    dec?.DecidedAt,
                    dec?.Notes,
                    PickEn(st.StageNameEnSnapshot, st.StageNameSnapshot),
                    PickEn(st.RoleNameEn, st.RoleName),
                    approverEn));
            }
        }
        else
        {
            var routeStages = await (
                from st in dbContext.ApprovalRouteStages.AsNoTracking()
                join role in dbContext.Roles.AsNoTracking() on st.ResponsibleRoleId equals role.Id into rJoin
                from r in rJoin.DefaultIfEmpty()
                where st.RouteId == document.ApprovalRouteId
                orderby st.Position ascending
                select new
                {
                    st.Position,
                    st.StageName,
                    st.StageNameEn,
                    RoleName = r != null ? r.Name : "—",
                    RoleNameEn = r != null ? r.NameEn : string.Empty
                }
            ).ToListAsync(cancellationToken);

            foreach (var st in routeStages)
            {
                approvalMatrix.Add(new GovernanceApprovalStageDto(
                    st.Position,
                    st.StageName,
                    st.RoleName,
                    null,
                    null,
                    "PENDING",
                    null,
                    null,
                    PickEn(st.StageNameEn, st.StageName),
                    PickEn(st.RoleNameEn, st.RoleName),
                    null));
            }
        }

        // 4. Publication Details
        var latestPub = await (
            from p in dbContext.Publications.AsNoTracking()
            join u in dbContext.Users.AsNoTracking() on p.PublishedBy equals u.Id into uJoin
            from publisher in uJoin.DefaultIfEmpty()
            where p.RevisionId == revisionId
            orderby p.PublishedAt descending
            select new
            {
                p.State,
                p.PublishedAt,
                PublisherName = publisher != null ? publisher.FullName : null,
                PublisherNameEn = publisher != null ? publisher.FullNameEn : null,
                PublisherEmail = publisher != null ? publisher.Email : null
            }
        ).FirstOrDefaultAsync(cancellationToken);

        var isActiveConsumerVersion = await dbContext.ConsumerVersionUsage
            .AsNoTracking()
            .AnyAsync(
                u => u.IntegrationId == integration.Id && u.ApiVersionId == version.Id && u.ValidTo == null,
                cancellationToken);

        var isPublished = latestPub is not null &&
            string.Equals(latestPub.State, "PUBLISHED", StringComparison.OrdinalIgnoreCase);

        var publisherNameEn = latestPub?.PublisherName is not null
            ? PickEn(latestPub.PublisherNameEn, latestPub.PublisherName)
            : null;

        var publicationDetails = new GovernancePublicationDetailsDto(
            IsPublished: isPublished,
            PublicationState: latestPub?.State ?? "NOT_PUBLISHED",
            PublisherName: latestPub?.PublisherName,
            PublisherEmail: latestPub?.PublisherEmail,
            PublishedAt: latestPub?.PublishedAt,
            IsActiveConsumerVersion: isActiveConsumerVersion,
            PublisherNameEn: publisherNameEn);

        var effectiveStatus = latestPub is not null &&
            (string.Equals(latestPub.State, "PUBLISHED", StringComparison.OrdinalIgnoreCase) ||
             string.Equals(latestPub.State, "WITHDRAWN", StringComparison.OrdinalIgnoreCase))
            ? latestPub.State
            : revision.Status;

        var statusDate = latestPub?.PublishedAt ?? revision.ApprovedAt ?? lastReviewedAt ?? revision.CreatedAt;

        // 5. Change Log (all ChangeRequests for this integration)
        var rawChangeRequests = await (
            from cr in dbContext.ChangeRequests.AsNoTracking()
            join ct in dbContext.ChangeTypes.AsNoTracking() on cr.ChangeTypeId equals ct.Id into ctJoin
            from changeType in ctJoin.DefaultIfEmpty()
            join reqUser in dbContext.Users.AsNoTracking() on cr.RequestedBy equals reqUser.Id into ruJoin
            from requester in ruJoin.DefaultIfEmpty()
            join srcRev in dbContext.DocumentRevisions.AsNoTracking() on cr.SourceRevisionId equals srcRev.Id into srJoin
            from sourceRev in srJoin.DefaultIfEmpty()
            join srcVer in dbContext.ApiVersions.AsNoTracking() on (sourceRev != null ? sourceRev.ApiVersionId : Guid.Empty) equals srcVer.Id into svJoin
            from sourceVer in svJoin.DefaultIfEmpty()
            where cr.IntegrationId == integration.Id
            orderby cr.CreatedAt descending
            select new
            {
                cr.Id,
                cr.CreatedAt,
                cr.Reason,
                cr.ConsumerImpact,
                cr.Status,
                ChangeTypeName = changeType != null ? changeType.Name : "—",
                ChangeTypeNameEn = changeType != null ? changeType.NameEn : string.Empty,
                RequestedByName = requester != null ? requester.FullName : "—",
                RequestedByNameEn = requester != null ? requester.FullNameEn : string.Empty,
                SourceRevisionNumber = sourceRev != null ? (int?)sourceRev.RevisionNumber : null,
                ApiVersionLabel = sourceVer != null ? sourceVer.VersionLabel : version.VersionLabel
            }
        ).ToListAsync(cancellationToken);

        var crIds = rawChangeRequests.Select(c => c.Id).ToList();
        var crApproverMap = new Dictionary<Guid, (string NameAr, string NameEn)>();
        if (crIds.Count > 0)
        {
            var crApprovals = await (
                from run in dbContext.WorkflowRuns.AsNoTracking()
                join st in dbContext.WorkflowRunStages.AsNoTracking() on run.Id equals st.RunId
                join dec in dbContext.WorkflowDecisions.AsNoTracking() on st.Id equals dec.RunStageId
                join u in dbContext.Users.AsNoTracking() on dec.ActorUserId equals u.Id
                where run.ChangeRequestId.HasValue && crIds.Contains(run.ChangeRequestId.Value) && dec.Decision == "APPROVE"
                orderby dec.DecidedAt descending
                select new
                {
                    ChangeRequestId = run.ChangeRequestId!.Value,
                    ApproverName = u.FullName,
                    ApproverNameEn = u.FullNameEn,
                    dec.DecidedAt
                }
            ).ToListAsync(cancellationToken);

            foreach (var group in crApprovals.GroupBy(x => x.ChangeRequestId))
            {
                var first = group.First();
                crApproverMap[group.Key] = (first.ApproverName, PickEn(first.ApproverNameEn, first.ApproverName));
            }
        }

        var changeLog = rawChangeRequests.Select(cr =>
        {
            var hasApprover = crApproverMap.TryGetValue(cr.Id, out var approver);
            return new GovernanceChangeLogItemDto(
                cr.SourceRevisionNumber,
                cr.ApiVersionLabel,
                cr.CreatedAt,
                cr.ChangeTypeName,
                cr.Reason,
                cr.ConsumerImpact,
                cr.Status,
                cr.RequestedByName,
                hasApprover ? approver.NameAr : null,
                PickEn(cr.ChangeTypeNameEn, cr.ChangeTypeName),
                PickEn(cr.RequestedByNameEn, cr.RequestedByName),
                hasApprover ? approver.NameEn : null);
        }).ToList();

        var docControl = new GovernanceDocumentControlDto(
            ProviderName: providerName,
            ApiName: apiDisplayName,
            ConsumerName: consumerName,
            ApiGroupName: apiGroupName,
            ApiVersionLabel: version.VersionLabel,
            RevisionNumber: revision.RevisionNumber,
            DocumentStatus: effectiveStatus,
            StatusDate: statusDate,
            OwnerName: ownerName,
            OwnerEmail: owner?.Email ?? string.Empty,
            LastReviewedAt: lastReviewedAt,
            ProviderNameEn: providerNameEn,
            ApiNameEn: apiDisplayNameEn,
            ConsumerNameEn: consumerNameEn,
            ApiGroupNameEn: apiGroupNameEn,
            OwnerNameEn: ownerNameEn);

        var certificate = new GovernanceCertificateDto(
            RevisionId: revision.Id,
            IntegrationId: integration.Id,
            ApiName: apiDisplayName,
            EffectiveStatus: effectiveStatus,
            GeneratedAt: DateTimeOffset.UtcNow,
            DocumentControl: docControl,
            Deliverables: deliverables,
            ApprovalMatrix: approvalMatrix,
            PublicationDetails: publicationDetails,
            ChangeLog: changeLog,
            ApiNameEn: apiDisplayNameEn,
            RequiredDeliveryPackage: requiredDeliveryPackage);

        return (access.Actor.Id, certificate);
    }

    private static GovernanceDeliveryPackageRowDto BuildDeliveryPackageRow(
        string catalogCode,
        string deliverableAr,
        string deliverableEn,
        string requirementMode,
        int minCount,
        int maxCount,
        IReadOnlyList<(string FileName, string ScanStatus)> uploadedFiles)
    {
        var normMode = (requirementMode ?? string.Empty).Trim().ToUpperInvariant();
        var modeAr = normMode switch
        {
            "REQUIRED" => $"إلزامي (الحد الأدنى: {minCount})",
            "OPTIONAL" => "اختياري",
            "CONDITIONAL" => "مشروط بحسب انطباق الواجهة",
            _ => "ملف إضافي مرفوع"
        };
        var modeEn = normMode switch
        {
            "REQUIRED" => $"Mandatory (Min: {minCount})",
            "OPTIONAL" => "Optional",
            "CONDITIONAL" => "Conditional",
            _ => "Additional deliverable"
        };

        var (descAr, descEn) = (catalogCode ?? string.Empty).Trim().ToUpperInvariant() switch
        {
            "WORD_DOC" => (
                "دليل التكامل التوثيقي الشامل بجميع الحقول والمسارات والأمثلة الآمنة.",
                "All applicable fields, actual endpoints and tested safe examples."),
            "OPENAPI_SPEC" => (
                "مواصفة OpenAPI 3.x مطابقة للنشر الفعلي شاملة المخططات والمصادقة والأخطاء.",
                "OpenAPI 3.x contract; schemas, auth, examples and errors match deployment."),
            "POSTMAN_COLLECTION" => (
                "مجموعة طلبات Postman ومتغيرات البيئة بدون أسرار مضمّنة.",
                "Postman collection & environment variables; no embedded secrets."),
            "JSON_SCHEMA" => (
                "مخططات JSON وقاموس الحقول وقواعد التحقق.",
                "JSON schema definitions, field types and validation rules."),
            "PDF_DOC" => (
                "نسخة PDF المرجعية المعتمدة لوثيقة المواصفة.",
                "Formal PDF specification package document."),
            "EXCEL_SHEET" => (
                "قاموس البيانات وجداول ربط وتحويل الحقول.",
                "Data dictionary and field transformation mappings workbook."),
            "MARKDOWN_DOC" => (
                "ملف التوثيق الفني بصيغة Markdown.",
                "Technical Markdown documentation and release notes."),
            "ARCHIVE_ZIP" => (
                "حزمة التسليم المجمّعة بصيغة ZIP.",
                "Bundled delivery archive package (.zip)."),
            _ => (
                "مخرج توثيقي ضمن حزمة المراجعة.",
                "Governed documentation deliverable in revision package.")
        };

        var applicabilityAr = $"{modeAr} — {descAr}";
        var applicabilityEn = $"{modeEn} — {descEn}";

        string refAr;
        string refEn;

        if (uploadedFiles.Count > 0)
        {
            var isWordGuide = string.Equals(catalogCode, "WORD_DOC", StringComparison.OrdinalIgnoreCase);
            var refsEn = uploadedFiles.Select(f =>
            {
                var statusNote = string.Equals(f.ScanStatus, "CLEAN", StringComparison.OrdinalIgnoreCase)
                    ? "Verified CLEAN"
                    : f.ScanStatus;
                return isWordGuide
                    ? $"Included in this document — {f.FileName} ({statusNote})"
                    : $"{f.FileName} ({statusNote})";
            });
            var refsAr = uploadedFiles.Select(f =>
            {
                var statusNote = string.Equals(f.ScanStatus, "CLEAN", StringComparison.OrdinalIgnoreCase)
                    ? "مفحوص وسليم CLEAN"
                    : f.ScanStatus;
                return isWordGuide
                    ? $"مضمّن في هذا المستند — {f.FileName} ({statusNote})"
                    : $"{f.FileName} ({statusNote})";
            });

            refEn = string.Join("; ", refsEn);
            refAr = string.Join("؛ ", refsAr);
        }
        else
        {
            (refAr, refEn) = normMode switch
            {
                "OPTIONAL" => ("غير مرفوع (اختياري)", "Not uploaded — Optional deliverable."),
                "CONDITIONAL" => ("غير منطبق / غير مرفوع (مشروط)", "N/A or not uploaded (Conditional)."),
                _ => ("بانتظار رفع الملف واستكمال الفحص", "Pending file upload and verification.")
            };
        }

        return new GovernanceDeliveryPackageRowDto(
            CatalogCode: catalogCode ?? string.Empty,
            DeliverableAr: deliverableAr,
            DeliverableEn: deliverableEn,
            RequirementMode: normMode,
            ApplicabilityAr: applicabilityAr,
            ApplicabilityEn: applicabilityEn,
            FileReferenceAr: refAr,
            FileReferenceEn: refEn);
    }

    private static string PickEn(string? valueEn, string fallbackAr) =>
        !string.IsNullOrWhiteSpace(valueEn) ? valueEn.Trim() : fallbackAr;

    [GeneratedRegex(@"[^A-Za-z0-9._-]+")]
    private static partial Regex SafeFileTokenRegex();
}
