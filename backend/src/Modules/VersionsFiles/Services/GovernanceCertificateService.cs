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
        CancellationToken cancellationToken = default);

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
        CancellationToken cancellationToken = default)
    {
        var (actorId, dto) = await BuildCertificateAsync(
            actorPrincipal,
            revisionId,
            "GOVERNANCE_CERTIFICATE_READ_DENIED",
            cancellationToken);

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
        CancellationToken cancellationToken)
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
            DocumentPermissionCatalog.FilesView,
            deniedAuditOperation,
            cancellationToken);

        // Resolve provider, consumer, API group
        var providerName = "—";
        if (document.ProviderInternalSystemId.HasValue)
        {
            providerName = await dbContext.CompanySystems
                .AsNoTracking()
                .Where(cs => cs.Id == document.ProviderInternalSystemId.Value)
                .Select(cs => cs.Name)
                .FirstOrDefaultAsync(cancellationToken)
                ?? await (
                    from ips in dbContext.InternalProviderSystems.AsNoTracking()
                    join cs in dbContext.CompanySystems.AsNoTracking() on ips.CompanySystemId equals cs.Id
                    where ips.Id == document.ProviderInternalSystemId.Value
                    select cs.Name
                ).FirstOrDefaultAsync(cancellationToken)
                ?? "—";
        }
        else if (document.ProviderExternalSystemId.HasValue)
        {
            providerName = await dbContext.ExternalProviderSystems
                .AsNoTracking()
                .Where(e => e.Id == document.ProviderExternalSystemId.Value)
                .Select(e => e.Name)
                .FirstOrDefaultAsync(cancellationToken) ?? "—";
        }

        var consumerName = "—";
        if (document.ConsumerCompanySystemId.HasValue)
        {
            consumerName = await dbContext.CompanySystems
                .AsNoTracking()
                .Where(c => c.Id == document.ConsumerCompanySystemId.Value)
                .Select(c => c.Name)
                .FirstOrDefaultAsync(cancellationToken) ?? "—";
        }
        else if (document.ConsumerEntityId.HasValue)
        {
            consumerName = await dbContext.ConsumerEntities
                .AsNoTracking()
                .Where(c => c.Id == document.ConsumerEntityId.Value)
                .Select(c => c.Name)
                .FirstOrDefaultAsync(cancellationToken) ?? "—";
        }

        var apiGroupName = await dbContext.ApiGroups
            .AsNoTracking()
            .Where(g => g.Id == document.ApiGroupId)
            .Select(g => g.Name)
            .FirstOrDefaultAsync(cancellationToken) ?? "—";

        var apiDisplayName = $"{apiGroupName} ({providerName} → {consumerName})";

        // Owner (revision creator)
        var owner = await dbContext.Users
            .AsNoTracking()
            .Where(u => u.Id == revision.CreatedBy)
            .Select(u => new { u.FullName, u.Email })
            .FirstOrDefaultAsync(cancellationToken);

        // 2. Deliverables (No ScanStatus, No Sha256)
        var deliverables = await (
            from rf in dbContext.RevisionFiles.AsNoTracking()
            join ft in dbContext.FileTypes.AsNoTracking() on rf.FileTypeId equals ft.Id
            join fo in dbContext.FileObjects.AsNoTracking() on rf.ObjectId equals fo.Id
            join u in dbContext.Users.AsNoTracking() on rf.UploadedBy equals u.Id into uJoin
            from uploader in uJoin.DefaultIfEmpty()
            where rf.RevisionId == revisionId
            orderby rf.UploadedAt ascending
            select new GovernanceDeliverableItemDto(
                ft.DisplayName,
                rf.OriginalName,
                fo.SizeBytes,
                uploader != null ? uploader.FullName : "—",
                rf.UploadedAt)
        ).ToListAsync(cancellationToken);

        // 3. Review & Approval Matrix (live WorkflowRun stages or configured route stages if still draft)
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
                    RoleName = r != null ? r.Name : "—",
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

                approvalMatrix.Add(new GovernanceApprovalStageDto(
                    st.Position,
                    st.StageNameSnapshot,
                    st.RoleName,
                    dec?.ActorName,
                    dec?.ActorEmail,
                    dec?.Decision ?? st.Status,
                    dec?.DecidedAt,
                    dec?.Notes));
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
                select new GovernanceApprovalStageDto(
                    st.Position,
                    st.StageName,
                    r != null ? r.Name : "—",
                    null,
                    null,
                    "PENDING",
                    null,
                    null)
            ).ToListAsync(cancellationToken);

            approvalMatrix.AddRange(routeStages);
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

        var publicationDetails = new GovernancePublicationDetailsDto(
            IsPublished: isPublished,
            PublicationState: latestPub?.State ?? "NOT_PUBLISHED",
            PublisherName: latestPub?.PublisherName,
            PublisherEmail: latestPub?.PublisherEmail,
            PublishedAt: latestPub?.PublishedAt,
            IsActiveConsumerVersion: isActiveConsumerVersion);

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
                RequestedByName = requester != null ? requester.FullName : "—",
                SourceRevisionNumber = sourceRev != null ? (int?)sourceRev.RevisionNumber : null,
                ApiVersionLabel = sourceVer != null ? sourceVer.VersionLabel : version.VersionLabel
            }
        ).ToListAsync(cancellationToken);

        var crIds = rawChangeRequests.Select(c => c.Id).ToList();
        var crApproverMap = new Dictionary<Guid, string>();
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
                    dec.DecidedAt
                }
            ).ToListAsync(cancellationToken);

            foreach (var group in crApprovals.GroupBy(x => x.ChangeRequestId))
            {
                crApproverMap[group.Key] = group.First().ApproverName;
            }
        }

        var changeLog = rawChangeRequests.Select(cr => new GovernanceChangeLogItemDto(
            cr.SourceRevisionNumber,
            cr.ApiVersionLabel,
            cr.CreatedAt,
            cr.ChangeTypeName,
            cr.Reason,
            cr.ConsumerImpact,
            cr.Status,
            cr.RequestedByName,
            crApproverMap.GetValueOrDefault(cr.Id))).ToList();

        var docControl = new GovernanceDocumentControlDto(
            ProviderName: providerName,
            ApiName: apiDisplayName,
            ConsumerName: consumerName,
            ApiGroupName: apiGroupName,
            ApiVersionLabel: version.VersionLabel,
            RevisionNumber: revision.RevisionNumber,
            DocumentStatus: effectiveStatus,
            StatusDate: statusDate,
            OwnerName: owner?.FullName ?? "—",
            OwnerEmail: owner?.Email ?? string.Empty,
            LastReviewedAt: lastReviewedAt);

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
            ChangeLog: changeLog);

        return (access.Actor.Id, certificate);
    }

    [GeneratedRegex(@"[^A-Za-z0-9._-]+")]
    private static partial Regex SafeFileTokenRegex();
}
