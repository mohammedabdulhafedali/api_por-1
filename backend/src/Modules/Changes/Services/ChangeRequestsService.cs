using System.Security.Claims;
using ApiGovernance.Modules.Changes.Contracts;
using ApiGovernance.Shared.Contracts;
using ApiGovernance.Shared.Persistence;
using ApiGovernance.Shared.Persistence.Entities;
using ApiGovernance.Shared.Security;
using Microsoft.EntityFrameworkCore;

namespace ApiGovernance.Modules.Changes.Services;

public interface IChangeRequestsService
{
    Task<IntegrationChangeRequestsWorkspaceResponse> GetIntegrationChangeRequestsAsync(
        ClaimsPrincipal actorPrincipal,
        Guid integrationId,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ChangeRequestDto> CreateChangeRequestAsync(
        ClaimsPrincipal actorPrincipal,
        Guid integrationId,
        CreateChangeRequestInput request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ChangeRequestDto> GetChangeRequestDetailsAsync(
        ClaimsPrincipal actorPrincipal,
        Guid requestId,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ChangeRequestDto> UpdateChangeRequestAsync(
        ClaimsPrincipal actorPrincipal,
        Guid requestId,
        UpdateChangeRequestInput request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<SubmitChangeRequestResponse> SubmitChangeRequestAsync(
        ClaimsPrincipal actorPrincipal,
        Guid requestId,
        string traceId,
        CancellationToken cancellationToken = default);
}

public sealed class ChangeRequestsService(
    ApiGovernanceDbContext dbContext,
    IServerAuthorizationService serverAuthorization,
    IDocumentAuthorizationService documentAuthorization,
    IWorkflowRunStarter workflowRunStarter) : IChangeRequestsService
{
    private static bool IsEditableStatus(string status) =>
        string.Equals(status, ChangeRequestStatusValues.Draft, StringComparison.OrdinalIgnoreCase) ||
        string.Equals(status, ChangeRequestStatusValues.Returned, StringComparison.OrdinalIgnoreCase);

    public async Task<IntegrationChangeRequestsWorkspaceResponse> GetIntegrationChangeRequestsAsync(
        ClaimsPrincipal actorPrincipal,
        Guid integrationId,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var (access, integration) = await documentAuthorization.RequireIntegrationDocumentPermissionAsync(
            actorPrincipal,
            integrationId,
            DocumentPermissionCatalog.View,
            "CHANGE_REQUESTS_LIST_DENIED",
            cancellationToken);

        bool DocAllows(string code) => access.EffectivePermissions.TryGetValue(code, out var result) && result.Allowed;
        var canActOnChanges = !string.Equals(access.Document.State, "ARCHIVED", StringComparison.OrdinalIgnoreCase);

        var canCreate = canActOnChanges && DocAllows(DocumentPermissionCatalog.ChangeCreate) && await serverAuthorization.HasGeneralPermissionAsync(actorPrincipal, "changes.create", cancellationToken);
        var canEdit = canActOnChanges && DocAllows(DocumentPermissionCatalog.ChangeEdit) && await serverAuthorization.HasGeneralPermissionAsync(actorPrincipal, "changes.edit", cancellationToken);
        var canSubmit = canActOnChanges && DocAllows(DocumentPermissionCatalog.ChangeSubmit) && await serverAuthorization.HasGeneralPermissionAsync(actorPrincipal, "changes.submit", cancellationToken);

        var allowedChangeTypes = await (
            from cpt in dbContext.ChangePolicyTypes.AsNoTracking()
            join ct in dbContext.ChangeTypes.AsNoTracking() on cpt.ChangeTypeId equals ct.Id
            join route in dbContext.ApprovalRoutes.AsNoTracking() on ct.RouteId equals route.Id
            where cpt.PolicyId == access.Document.ChangePolicyId && ct.IsActive && route.IsActive
            orderby ct.Name
            select new AllowedChangeTypeOptionDto(ct.Id, ct.Name, ct.RouteId, route.Name))
            .ToListAsync(cancellationToken);

        var approvedRevisions = await (
            from rev in dbContext.DocumentRevisions.AsNoTracking()
            join ver in dbContext.ApiVersions.AsNoTracking() on rev.ApiVersionId equals ver.Id
            where ver.IntegrationId == integration.Id && !ver.IsArchived && rev.Status == "APPROVED"
            orderby ver.CreatedAt descending, rev.RevisionNumber descending
            select new { rev, ver.VersionLabel })
            .ToListAsync(cancellationToken);

        var versionIdsForApproved = approvedRevisions.Select(r => r.rev.ApiVersionId).Distinct().ToList();
        var versionsWithInFlightRev = versionIdsForApproved.Count == 0
            ? new HashSet<Guid>()
            : (await dbContext.DocumentRevisions.AsNoTracking()
                .Where(r => versionIdsForApproved.Contains(r.ApiVersionId) &&
                            (r.Status == "DRAFT" || r.Status == "RETURNED" || r.Status == "SUBMITTED" || r.Status == "IN_REVIEW"))
                .Select(r => r.ApiVersionId)
                .Distinct()
                .ToListAsync(cancellationToken)).ToHashSet();

        var appRevIds = approvedRevisions.Select(r => r.rev.Id).ToList();
        var revIdsWithSuccessor = appRevIds.Count == 0
            ? new HashSet<Guid>()
            : (await dbContext.DocumentRevisions.AsNoTracking()
                .Where(r => r.BaseRevisionId.HasValue && appRevIds.Contains(r.BaseRevisionId.Value) && r.Status != "REJECTED")
                .Select(r => r.BaseRevisionId!.Value)
                .Distinct()
                .ToListAsync(cancellationToken)).ToHashSet();

        var latestApprovedPerVersion = approvedRevisions
            .GroupBy(r => r.rev.ApiVersionId)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.rev.RevisionNumber).First().rev.Id);

        var crEntities = await dbContext.ChangeRequests.AsNoTracking()
            .Where(c => c.IntegrationId == integration.Id)
            .OrderByDescending(c => c.CreatedAt)
            .ToListAsync(cancellationToken);

        var revIdsWithOpenOrApprovedCr = crEntities
            .Where(c => !string.Equals(c.Status, ChangeRequestStatusValues.Rejected, StringComparison.OrdinalIgnoreCase))
            .Select(c => c.SourceRevisionId)
            .ToHashSet();

        var revFilesMap = appRevIds.Count == 0
            ? new Dictionary<Guid, List<AffectedSourceFileDto>>()
            : (await (
                from rf in dbContext.RevisionFiles.AsNoTracking()
                join fo in dbContext.FileObjects.AsNoTracking() on rf.ObjectId equals fo.Id
                join ft in dbContext.FileTypes.AsNoTracking() on rf.FileTypeId equals ft.Id
                where appRevIds.Contains(rf.RevisionId) && fo.ScanStatus == "CLEAN"
                orderby rf.OriginalName
                select new
                {
                    rf.RevisionId,
                    Dto = new AffectedSourceFileDto(rf.Id, rf.OriginalName, ft.DisplayName, fo.Sha256, fo.SizeBytes)
                })
                .ToListAsync(cancellationToken))
                .GroupBy(x => x.RevisionId)
                .ToDictionary(g => g.Key, g => g.Select(x => x.Dto).ToList());

        var eligibleRevs = approvedRevisions
            .Where(r =>
                latestApprovedPerVersion.GetValueOrDefault(r.rev.ApiVersionId) == r.rev.Id &&
                !versionsWithInFlightRev.Contains(r.rev.ApiVersionId) &&
                !revIdsWithSuccessor.Contains(r.rev.Id) &&
                !revIdsWithOpenOrApprovedCr.Contains(r.rev.Id))
            .Select(r => new EligibleApprovedRevisionForChangeDto(
                r.rev.Id,
                r.rev.ApiVersionId,
                r.VersionLabel,
                r.rev.RevisionNumber,
                revFilesMap.GetValueOrDefault(r.rev.Id, [])))
            .Where(r => r.AvailableFiles.Count > 0)
            .ToList();

        var dtos = await BuildChangeRequestDtosAsync(actorPrincipal, access, crEntities, integration, traceId, cancellationToken);
        var derivedTitle = await BuildDerivedTitleAsync(access.Document, cancellationToken);

        return new IntegrationChangeRequestsWorkspaceResponse(
            integration.Id,
            access.Document.Id,
            integration.ReferenceCode,
            derivedTitle,
            canCreate,
            canEdit,
            canSubmit,
            eligibleRevs,
            allowedChangeTypes,
            dtos,
            traceId);
    }

    public async Task<ChangeRequestDto> CreateChangeRequestAsync(
        ClaimsPrincipal actorPrincipal,
        Guid integrationId,
        CreateChangeRequestInput request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var (access, integration) = await documentAuthorization.RequireIntegrationDocumentPermissionAsync(
            actorPrincipal,
            integrationId,
            DocumentPermissionCatalog.ChangeCreate,
            "CHANGE_REQUEST_CREATE_DENIED",
            cancellationToken);

        EnsureDocumentNotArchived(access);

        var sourceRow = await (
            from rev in dbContext.DocumentRevisions.AsNoTracking()
            join ver in dbContext.ApiVersions.AsNoTracking() on rev.ApiVersionId equals ver.Id
            where rev.Id == request.SourceRevisionId && ver.IntegrationId == integration.Id
            select new { rev, ver.IsArchived, ver.VersionLabel })
            .FirstOrDefaultAsync(cancellationToken);

        if (sourceRow is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "المراجعة المرجعية المطلوبة غير موجودة ضمن هذا التكامل.",
                messageEn: "Specified source revision was not found for this integration.");
        }

        if (sourceRow.IsArchived)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: $"لا يمكن إنشاء طلب تغيير لأن الإصدار ({sourceRow.VersionLabel}) مؤرشف.",
                messageEn: $"Cannot create a change request for archived API version '{sourceRow.VersionLabel}'.");
        }

        var sourceRevision = sourceRow.rev;

        if (!string.Equals(sourceRevision.Status, "APPROVED", StringComparison.OrdinalIgnoreCase))
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: $"لا يمكن إنشاء طلب تغيير إلا انطلاقًا من مراجعة معتمدة (APPROVED)، الحالة الحالية: {sourceRevision.Status}.",
                messageEn: $"Change requests can only target an APPROVED revision (current status: {sourceRevision.Status}).");
        }

        var hasSuccessorRevision = await dbContext.DocumentRevisions.AsNoTracking()
            .AnyAsync(r => r.BaseRevisionId == sourceRevision.Id && r.Status != "REJECTED", cancellationToken);
        if (hasSuccessorRevision)
        {
            throw ApiContractException.Conflict(
                messageAr: $"تم فتح مسودة توثيق مسبقًا انطلاقًا من نسخة التوثيق #{sourceRevision.RevisionNumber}؛ لا يمكن فتح طلب تغيير إضافي أو مسودة ثانية من نفس النسخة.",
                messageEn: $"A successor revision was already opened from revision #{sourceRevision.RevisionNumber}; cannot create another change request on it.");
        }

        var hasInFlightOnVersion = await dbContext.DocumentRevisions.AsNoTracking()
            .AnyAsync(r => r.ApiVersionId == sourceRevision.ApiVersionId &&
                           (r.Status == "DRAFT" || r.Status == "RETURNED" || r.Status == "SUBMITTED" || r.Status == "IN_REVIEW"),
                      cancellationToken);
        if (hasInFlightOnVersion)
        {
            throw ApiContractException.Conflict(
                messageAr: "توجد مسودة توثيق قيد العمل أو المراجعة حاليًا لهذا الإصدار؛ لا يمكن إنشاء طلب تغيير جديد قبل اكتمالها.",
                messageEn: "An open or in-review revision already exists for this API version; complete it before creating a new change request.");
        }

        var hasExistingActiveOrApprovedCr = await dbContext.ChangeRequests.AsNoTracking()
            .AnyAsync(cr => cr.SourceRevisionId == sourceRevision.Id && cr.Status != ChangeRequestStatusValues.Rejected, cancellationToken);
        if (hasExistingActiveOrApprovedCr)
        {
            throw ApiContractException.Conflict(
                messageAr: $"يوجد طلب تغيير نشط أو معتمد مسبقًا لنسخة التوثيق #{sourceRevision.RevisionNumber}؛ يُسمح بطلب تغيير واحد ومسودة واحدة فقط لكل نسخة توثيقية.",
                messageEn: $"An active or approved change request already exists for revision #{sourceRevision.RevisionNumber}; only one change request and draft is allowed per revision.");
        }

        var distinctFileIds = request.AffectedSourceFileIds.Distinct().ToList();
        await ValidateChangeTypeAndFileScopeAsync(
            access.Document.ChangePolicyId,
            request.ChangeTypeId,
            sourceRevision.Id,
            distinctFileIds,
            cancellationToken);

        var normalizedTargetVersionLabel = request.RequiresNewApiVersion && !string.IsNullOrWhiteSpace(request.TargetVersionLabel)
            ? request.TargetVersionLabel.Trim()
            : null;

        await ValidateTargetVersionScopeAsync(
            integration.Id,
            request.RequiresNewApiVersion,
            normalizedTargetVersionLabel,
            excludeChangeRequestId: null,
            cancellationToken);

        var entity = new ChangeRequestEntity
        {
            Id = Guid.NewGuid(),
            IntegrationId = integration.Id,
            SourceRevisionId = sourceRevision.Id,
            ChangeTypeId = request.ChangeTypeId,
            Reason = request.Reason.Trim(),
            ConsumerImpact = string.IsNullOrWhiteSpace(request.ConsumerImpact) ? null : request.ConsumerImpact.Trim(),
            RequiresNewApiVersion = request.RequiresNewApiVersion,
            TargetVersionLabel = normalizedTargetVersionLabel,
            Status = ChangeRequestStatusValues.Draft,
            RequestedBy = access.Actor.Id,
            CreatedAt = DateTimeOffset.UtcNow
        };

        var fileLinks = distinctFileIds.Select(fileId => new ChangeRequestFileEntity
        {
            Id = Guid.NewGuid(),
            ChangeRequestId = entity.Id,
            SourceRevisionFileId = fileId
        }).ToList();

        await using (var tx = await dbContext.Database.BeginTransactionAsync(cancellationToken))
        {
            dbContext.ChangeRequests.Add(entity);
            dbContext.ChangeRequestFiles.AddRange(fileLinks);
            await dbContext.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }

        await serverAuthorization.WriteAuditEventAsync(
            access.Actor.Id,
            "CHANGE_REQUEST_CREATED",
            "CHANGE_REQUEST",
            entity.Id,
            "SUCCESS",
            new
            {
                integrationId = integration.Id,
                sourceRevisionId = sourceRevision.Id,
                changeTypeId = request.ChangeTypeId,
                affectedFilesCount = distinctFileIds.Count
            },
            cancellationToken);

        var dtos = await BuildChangeRequestDtosAsync(actorPrincipal, access, [entity], integration, traceId, cancellationToken);
        return dtos[0];
    }

    public async Task<ChangeRequestDto> GetChangeRequestDetailsAsync(
        ClaimsPrincipal actorPrincipal,
        Guid requestId,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var cr = await dbContext.ChangeRequests.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == requestId, cancellationToken);
        if (cr is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "طلب التغيير المطلوب غير موجود.",
                messageEn: "Change request was not found.");
        }

        var (access, integration) = await documentAuthorization.RequireIntegrationDocumentPermissionAsync(
            actorPrincipal,
            cr.IntegrationId,
            DocumentPermissionCatalog.View,
            "CHANGE_REQUEST_READ_DENIED",
            cancellationToken);

        var dtos = await BuildChangeRequestDtosAsync(actorPrincipal, access, [cr], integration, traceId, cancellationToken);
        return dtos[0];
    }

    public async Task<ChangeRequestDto> UpdateChangeRequestAsync(
        ClaimsPrincipal actorPrincipal,
        Guid requestId,
        UpdateChangeRequestInput request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var cr = await dbContext.ChangeRequests
            .FirstOrDefaultAsync(c => c.Id == requestId, cancellationToken);
        if (cr is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "طلب التغيير المطلوب غير موجود.",
                messageEn: "Change request was not found.");
        }

        var (access, integration) = await documentAuthorization.RequireIntegrationDocumentPermissionAsync(
            actorPrincipal,
            cr.IntegrationId,
            DocumentPermissionCatalog.ChangeEdit,
            "CHANGE_REQUEST_EDIT_DENIED",
            cancellationToken);

        EnsureDocumentNotArchived(access);

        if (!IsEditableStatus(cr.Status))
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: $"لا يمكن تعديل طلب التغيير في حالة ({cr.Status}). التعديل متاح فقط في حالة DRAFT أو RETURNED.",
                messageEn: $"Cannot edit change request in '{cr.Status}' status (only DRAFT or RETURNED is editable).");
        }

        var distinctFileIds = request.AffectedSourceFileIds.Distinct().ToList();
        await ValidateChangeTypeAndFileScopeAsync(
            access.Document.ChangePolicyId,
            request.ChangeTypeId,
            cr.SourceRevisionId,
            distinctFileIds,
            cancellationToken);

        var normalizedTargetVersionLabel = request.RequiresNewApiVersion && !string.IsNullOrWhiteSpace(request.TargetVersionLabel)
            ? request.TargetVersionLabel.Trim()
            : null;

        await ValidateTargetVersionScopeAsync(
            integration.Id,
            request.RequiresNewApiVersion,
            normalizedTargetVersionLabel,
            excludeChangeRequestId: cr.Id,
            cancellationToken);

        await using (var tx = await dbContext.Database.BeginTransactionAsync(cancellationToken))
        {
            cr.ChangeTypeId = request.ChangeTypeId;
            cr.Reason = request.Reason.Trim();
            cr.ConsumerImpact = string.IsNullOrWhiteSpace(request.ConsumerImpact) ? null : request.ConsumerImpact.Trim();
            cr.RequiresNewApiVersion = request.RequiresNewApiVersion;
            cr.TargetVersionLabel = normalizedTargetVersionLabel;

            var existingLinks = await dbContext.ChangeRequestFiles
                .Where(f => f.ChangeRequestId == cr.Id)
                .ToListAsync(cancellationToken);
            dbContext.ChangeRequestFiles.RemoveRange(existingLinks);

            dbContext.ChangeRequestFiles.AddRange(distinctFileIds.Select(fileId => new ChangeRequestFileEntity
            {
                Id = Guid.NewGuid(),
                ChangeRequestId = cr.Id,
                SourceRevisionFileId = fileId
            }));

            await dbContext.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }

        await serverAuthorization.WriteAuditEventAsync(
            access.Actor.Id,
            "CHANGE_REQUEST_UPDATED",
            "CHANGE_REQUEST",
            cr.Id,
            "SUCCESS",
            new { integrationId = integration.Id, changeTypeId = request.ChangeTypeId, affectedFilesCount = distinctFileIds.Count },
            cancellationToken);

        var dtos = await BuildChangeRequestDtosAsync(actorPrincipal, access, [cr], integration, traceId, cancellationToken);
        return dtos[0];
    }

    public async Task<SubmitChangeRequestResponse> SubmitChangeRequestAsync(
        ClaimsPrincipal actorPrincipal,
        Guid requestId,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var cr = await dbContext.ChangeRequests.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == requestId, cancellationToken);
        if (cr is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "طلب التغيير المطلوب غير موجود.",
                messageEn: "Change request was not found.");
        }

        var (access, integration) = await documentAuthorization.RequireIntegrationDocumentPermissionAsync(
            actorPrincipal,
            cr.IntegrationId,
            DocumentPermissionCatalog.ChangeSubmit,
            "CHANGE_REQUEST_SUBMIT_DENIED",
            cancellationToken);

        EnsureDocumentNotArchived(access);

        if (!IsEditableStatus(cr.Status))
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: $"لا يمكن إرسال طلب التغيير للاعتماد من الحالة الحالية ({cr.Status}).",
                messageEn: $"Change request cannot be submitted from status '{cr.Status}'.");
        }

        var hasAffectedFiles = await dbContext.ChangeRequestFiles.AsNoTracking()
            .AnyAsync(f => f.ChangeRequestId == cr.Id, cancellationToken);
        if (!hasAffectedFiles)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "يلزم ارتباط ملف متأثر واحد على الأقل قبل إرسال طلب التغيير (W05).",
                messageEn: "At least one affected source file is required before submitting a change request (W05).");
        }

        var changeType = await dbContext.ChangeTypes.AsNoTracking()
            .FirstOrDefaultAsync(ct => ct.Id == cr.ChangeTypeId, cancellationToken);
        if (changeType is null || !changeType.IsActive)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "نوع التغيير المرتبط بالطلب غير فعال.",
                messageEn: "Assigned change type is inactive or missing.");
        }

        await ValidateTargetVersionScopeAsync(
            integration.Id,
            cr.RequiresNewApiVersion,
            cr.TargetVersionLabel,
            excludeChangeRequestId: cr.Id,
            cancellationToken);

        Guid workflowRunId;
        await using (var tx = await dbContext.Database.BeginTransactionAsync(cancellationToken))
        {
            var updated = await dbContext.ChangeRequests
                .Where(c => c.Id == cr.Id &&
                            (c.Status == ChangeRequestStatusValues.Draft || c.Status == ChangeRequestStatusValues.Returned))
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, ChangeRequestStatusValues.Submitted), cancellationToken);

            if (updated == 0)
            {
                throw ApiContractException.Conflict(
                    messageAr: "تم إرسال طلب التغيير بالتزامن بالفعل.",
                    messageEn: "Change request was submitted concurrently.");
            }

            // W06: Launch independent approval workflow run on ChangeType.RouteId
            workflowRunId = await workflowRunStarter.StartChangeRequestWorkflowRunAsync(
                cr.Id,
                changeType.RouteId,
                access.Actor.Id,
                integration.Id,
                cancellationToken);

            await tx.CommitAsync(cancellationToken);
        }

        await serverAuthorization.WriteAuditEventAsync(
            access.Actor.Id,
            "CHANGE_REQUEST_SUBMITTED",
            "CHANGE_REQUEST",
            cr.Id,
            "SUCCESS",
            new { integrationId = integration.Id, workflowRunId, routeId = changeType.RouteId },
            cancellationToken);

        var refreshed = await dbContext.ChangeRequests.AsNoTracking().FirstAsync(c => c.Id == cr.Id, cancellationToken);
        var dtos = await BuildChangeRequestDtosAsync(actorPrincipal, access, [refreshed], integration, traceId, cancellationToken);
        return new SubmitChangeRequestResponse(dtos[0], workflowRunId, traceId);
    }

    private static void EnsureDocumentNotArchived(AuthorizedDocumentAccess access)
    {
        if (string.Equals(access.Document.State, "ARCHIVED", StringComparison.OrdinalIgnoreCase))
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "الوثيقة مؤرشفة؛ لا يُسمح بإنشاء أو تعديل طلبات تغيير.",
                messageEn: "API document is ARCHIVED; change requests cannot be modified.");
        }
    }

    private async Task ValidateChangeTypeAndFileScopeAsync(
        Guid policyId,
        Guid changeTypeId,
        Guid sourceRevisionId,
        IReadOnlyList<Guid> distinctFileIds,
        CancellationToken cancellationToken)
    {
        var typeAllowed = await (
            from cpt in dbContext.ChangePolicyTypes.AsNoTracking()
            join ct in dbContext.ChangeTypes.AsNoTracking() on cpt.ChangeTypeId equals ct.Id
            where cpt.PolicyId == policyId && cpt.ChangeTypeId == changeTypeId && ct.IsActive
            select ct.Id)
            .AnyAsync(cancellationToken);

        if (!typeAllowed)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "نوع التغيير المحدد غير مسموح به ضمن سياسة التغيير المعتمدة لهذه الوثيقة.",
                messageEn: "Selected change type is not allowed by the API document's change policy.");
        }

        var validCount = await dbContext.RevisionFiles.AsNoTracking()
            .CountAsync(rf => rf.RevisionId == sourceRevisionId && distinctFileIds.Contains(rf.Id), cancellationToken);

        if (validCount != distinctFileIds.Count)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "أحد الملفات المتأثرة المحددة لا ينتمي إلى المراجعة المعتمدة المستهدفة (W05).",
                messageEn: "One or more AffectedSourceFileIds do not belong to the target APPROVED source revision (W05).");
        }
    }

    private async Task ValidateTargetVersionScopeAsync(
        Guid integrationId,
        bool requiresNewApiVersion,
        string? targetVersionLabel,
        Guid? excludeChangeRequestId,
        CancellationToken cancellationToken)
    {
        if (!requiresNewApiVersion)
        {
            return;
        }

        if (string.IsNullOrWhiteSpace(targetVersionLabel))
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "يجب تحديد رقم/تسمية الإصدار الجديد المقترح عند اختيار فتح إصدار API جديد.",
                messageEn: "TargetVersionLabel is required when RequiresNewApiVersion is true.");
        }

        var normalizedLower = targetVersionLabel.Trim().ToLowerInvariant();
        var versionExists = await dbContext.ApiVersions.AsNoTracking()
            .AnyAsync(v => v.IntegrationId == integrationId && v.VersionLabel.ToLower() == normalizedLower, cancellationToken);
        if (versionExists)
        {
            throw ApiContractException.Conflict(
                messageAr: $"يوجد إصدار مسجل مسبقًا بنفس التسمية ({targetVersionLabel.Trim()}) لهذا التكامل؛ اختر رقم إصدار جديدًا مختلفًا.",
                messageEn: $"An API version with label '{targetVersionLabel.Trim()}' already exists for this integration.");
        }

        var reservedByOtherCr = await dbContext.ChangeRequests.AsNoTracking()
            .AnyAsync(c =>
                c.IntegrationId == integrationId &&
                (!excludeChangeRequestId.HasValue || c.Id != excludeChangeRequestId.Value) &&
                c.Status != ChangeRequestStatusValues.Rejected &&
                c.RequiresNewApiVersion &&
                c.TargetVersionLabel != null &&
                c.TargetVersionLabel.ToLower() == normalizedLower,
                cancellationToken);
        if (reservedByOtherCr)
        {
            throw ApiContractException.Conflict(
                messageAr: $"تسمية الإصدار المقترح ({targetVersionLabel.Trim()}) محجوزة بالفعل في طلب تغيير آخر لهذا التكامل.",
                messageEn: $"Proposed version label '{targetVersionLabel.Trim()}' is already reserved by another active or approved change request.");
        }
    }

    private async Task<IReadOnlyList<ChangeRequestDto>> BuildChangeRequestDtosAsync(
        ClaimsPrincipal actorPrincipal,
        AuthorizedDocumentAccess access,
        IReadOnlyList<ChangeRequestEntity> crs,
        IntegrationEntity integration,
        string traceId,
        CancellationToken cancellationToken)
    {
        if (crs.Count == 0)
        {
            return [];
        }

        var crIds = crs.Select(c => c.Id).ToList();
        var revIds = crs.Select(c => c.SourceRevisionId).Distinct().ToList();
        var typeIds = crs.Select(c => c.ChangeTypeId).Distinct().ToList();

        var revisions = await (
            from rev in dbContext.DocumentRevisions.AsNoTracking()
            join ver in dbContext.ApiVersions.AsNoTracking() on rev.ApiVersionId equals ver.Id
            where revIds.Contains(rev.Id)
            select new { rev.Id, rev.ApiVersionId, rev.RevisionNumber, ver.VersionLabel })
            .ToDictionaryAsync(x => x.Id, cancellationToken);

        var types = await (
            from ct in dbContext.ChangeTypes.AsNoTracking()
            join route in dbContext.ApprovalRoutes.AsNoTracking() on ct.RouteId equals route.Id
            where typeIds.Contains(ct.Id)
            select new { ct.Id, ct.Name, ct.RouteId, RouteName = route.Name })
            .ToDictionaryAsync(x => x.Id, cancellationToken);

        var routeIds = types.Values.Select(t => t.RouteId).Distinct().ToList();
        var routeStagesByRoute = routeIds.Count == 0
            ? new Dictionary<Guid, List<(int Position, string StageName, Guid RoleId, string RoleName)>>()
            : (await (
                from rs in dbContext.ApprovalRouteStages.AsNoTracking()
                join rl in dbContext.Roles.AsNoTracking() on rs.ResponsibleRoleId equals rl.Id
                where routeIds.Contains(rs.RouteId)
                orderby rs.Position
                select new { rs.RouteId, rs.Position, rs.StageName, rs.ResponsibleRoleId, RoleName = rl.Name })
                .ToListAsync(cancellationToken))
                .GroupBy(x => x.RouteId)
                .ToDictionary(
                    g => g.Key,
                    g => g.Select(x => (x.Position, x.StageName, RoleId: x.ResponsibleRoleId, x.RoleName)).ToList());

        var filesByCr = (await (
            from crf in dbContext.ChangeRequestFiles.AsNoTracking()
            join rf in dbContext.RevisionFiles.AsNoTracking() on crf.SourceRevisionFileId equals rf.Id
            join fo in dbContext.FileObjects.AsNoTracking() on rf.ObjectId equals fo.Id
            join ft in dbContext.FileTypes.AsNoTracking() on rf.FileTypeId equals ft.Id
            where crIds.Contains(crf.ChangeRequestId)
            select new
            {
                crf.ChangeRequestId,
                Dto = new AffectedSourceFileDto(rf.Id, rf.OriginalName, ft.DisplayName, fo.Sha256, fo.SizeBytes)
            })
            .ToListAsync(cancellationToken))
            .GroupBy(x => x.ChangeRequestId)
            .ToDictionary(g => g.Key, g => (IReadOnlyList<AffectedSourceFileDto>)g.Select(x => x.Dto).ToList());

        var latestRunsByCr = (await dbContext.WorkflowRuns.AsNoTracking()
            .Where(r => r.ChangeRequestId.HasValue && crIds.Contains(r.ChangeRequestId.Value))
            .OrderByDescending(r => r.StartedAt)
            .ToListAsync(cancellationToken))
            .GroupBy(r => r.ChangeRequestId!.Value)
            .ToDictionary(g => g.Key, g => g.First());

        var runIds = latestRunsByCr.Values.Select(r => r.Id).ToList();

        var runStagesRows = runIds.Count == 0
            ? []
            : await (
                from st in dbContext.WorkflowRunStages.AsNoTracking()
                join rl in dbContext.Roles.AsNoTracking() on st.ResponsibleRoleIdSnapshot equals rl.Id
                join dec in dbContext.WorkflowDecisions.AsNoTracking() on st.Id equals dec.RunStageId into decGroup
                from dec in decGroup.DefaultIfEmpty()
                orderby st.Position
                where runIds.Contains(st.RunId)
                select new
                {
                    st.Id,
                    st.RunId,
                    st.Position,
                    st.StageNameSnapshot,
                    st.ResponsibleRoleIdSnapshot,
                    RoleName = rl.Name,
                    st.Status,
                    ActorUserId = dec != null ? (Guid?)dec.ActorUserId : null,
                    Decision = dec != null ? dec.Decision : null,
                    Notes = dec != null ? dec.Notes : null,
                    DecidedAt = dec != null ? (DateTimeOffset?)dec.DecidedAt : null
                })
                .ToListAsync(cancellationToken);

        var allUserIds = crs.Select(c => c.RequestedBy)
            .Concat(runStagesRows.Where(s => s.ActorUserId.HasValue).Select(s => s.ActorUserId!.Value))
            .Distinct()
            .ToList();

        var users = await dbContext.Users.AsNoTracking()
            .Where(u => allUserIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.FullName, cancellationToken);

        var hasActiveStages = runStagesRows.Any(s => string.Equals(s.Status, "ACTIVE", StringComparison.OrdinalIgnoreCase));
        var actorActiveRoleSet = hasActiveStages
            ? (await (
                from ur in dbContext.UserRoles.AsNoTracking()
                join rl in dbContext.Roles.AsNoTracking() on ur.RoleId equals rl.Id
                where ur.UserId == access.Actor.Id && rl.IsActive
                select rl.Id)
                .ToListAsync(cancellationToken)).ToHashSet()
            : new HashSet<Guid>();

        bool DocAllows(string code) => access.EffectivePermissions.TryGetValue(code, out var res) && res.Allowed;
        var hasGlobalDecide = hasActiveStages && await serverAuthorization.HasGeneralPermissionAsync(actorPrincipal, "workflows.decide", cancellationToken);
        var hasDocReview = DocAllows(DocumentPermissionCatalog.ReviewApprove) ||
                           DocAllows(DocumentPermissionCatalog.ReviewReturn) ||
                           DocAllows(DocumentPermissionCatalog.ReviewReject);

        var hasRevisionsCreate = await serverAuthorization.HasGeneralPermissionAsync(actorPrincipal, "revisions.create", cancellationToken);
        var hasVersionsCreate = await serverAuthorization.HasGeneralPermissionAsync(actorPrincipal, "versions.create", cancellationToken);
        var notArchived = !string.Equals(access.Document.State, "ARCHIVED", StringComparison.OrdinalIgnoreCase);
        var canUserCreateWorkingCopy = notArchived && hasRevisionsCreate && DocAllows(DocumentPermissionCatalog.RevisionCreate);
        var canUserCreateNewVersionFromCr = canUserCreateWorkingCopy && hasVersionsCreate && DocAllows(DocumentPermissionCatalog.VersionCreate);

        var linkedRevisionsByCr = (await (
            from r in dbContext.DocumentRevisions.AsNoTracking()
            join v in dbContext.ApiVersions.AsNoTracking() on r.ApiVersionId equals v.Id
            where r.ChangeRequestId.HasValue && crIds.Contains(r.ChangeRequestId.Value)
            orderby r.CreatedAt descending, r.RevisionNumber descending
            select new { CrId = r.ChangeRequestId!.Value, r.Id, r.ApiVersionId, v.VersionLabel, r.RevisionNumber, r.Status })
            .ToListAsync(cancellationToken))
            .GroupBy(x => x.CrId)
            .ToDictionary(g => g.Key, g => g.First());

        var existingVersionLabelsLower = (await dbContext.ApiVersions.AsNoTracking()
            .Where(v => v.IntegrationId == integration.Id)
            .Select(v => v.VersionLabel)
            .ToListAsync(cancellationToken))
            .Select(lbl => lbl.ToLowerInvariant())
            .ToHashSet();

        var versionsIds = revisions.Values.Select(v => v.ApiVersionId).Distinct().ToList();
        var versionsWithActiveDraft = versionsIds.Count == 0
            ? new HashSet<Guid>()
            : (await dbContext.DocumentRevisions.AsNoTracking()
                .Where(r => versionsIds.Contains(r.ApiVersionId) &&
                            (r.Status == "DRAFT" || r.Status == "RETURNED" || r.Status == "SUBMITTED" || r.Status == "IN_REVIEW"))
                .Select(r => r.ApiVersionId)
                .Distinct()
                .ToListAsync(cancellationToken)).ToHashSet();

        var sourceRevisionIds = crs.Select(c => c.SourceRevisionId).Distinct().ToList();
        var sourceRevisionsWithSuccessor = sourceRevisionIds.Count == 0
            ? new HashSet<Guid>()
            : (await dbContext.DocumentRevisions.AsNoTracking()
                .Where(r => r.BaseRevisionId.HasValue && sourceRevisionIds.Contains(r.BaseRevisionId.Value) && r.Status != "REJECTED")
                .Select(r => r.BaseRevisionId!.Value)
                .Distinct()
                .ToListAsync(cancellationToken)).ToHashSet();

        var runStagesByRun = runStagesRows
            .GroupBy(x => x.RunId)
            .ToDictionary(g => g.Key, g => g.OrderBy(x => x.Position).ToList());

        var latestNotes = runStagesRows
            .Where(s => !string.IsNullOrWhiteSpace(s.Notes) && s.DecidedAt.HasValue)
            .GroupBy(s => s.RunId)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.DecidedAt).First().Notes!);

        return crs.Select(cr =>
        {
            revisions.TryGetValue(cr.SourceRevisionId, out var revInfo);
            types.TryGetValue(cr.ChangeTypeId, out var typeInfo);
            latestRunsByCr.TryGetValue(cr.Id, out var run);
            linkedRevisionsByCr.TryGetValue(cr.Id, out var linkedRev);

            IReadOnlyList<ChangeRequestApprovalStageDto> stageDtos = [];
            if (run is not null && runStagesByRun.TryGetValue(run.Id, out var rStages))
            {
                var runInProgress = string.Equals(run.Status, "IN_PROGRESS", StringComparison.OrdinalIgnoreCase);
                stageDtos = rStages.Select(s =>
                {
                    var isStageActive = string.Equals(s.Status, "ACTIVE", StringComparison.OrdinalIgnoreCase);
                    var canDecideStage = runInProgress && isStageActive && hasGlobalDecide && hasDocReview &&
                                         actorActiveRoleSet.Contains(s.ResponsibleRoleIdSnapshot);

                    return new ChangeRequestApprovalStageDto(
                        StageId: s.Id,
                        RunId: s.RunId,
                        Position: s.Position,
                        StageName: s.StageNameSnapshot,
                        ResponsibleRoleId: s.ResponsibleRoleIdSnapshot,
                        ResponsibleRoleName: s.RoleName,
                        Status: s.Status,
                        ActorUserId: s.ActorUserId,
                        ActorUserName: s.ActorUserId.HasValue ? users.GetValueOrDefault(s.ActorUserId.Value) : null,
                        Decision: s.Decision,
                        Notes: s.Notes,
                        DecidedAt: s.DecidedAt,
                        CanCurrentUserDecide: canDecideStage);
                }).ToList();
            }
            else if (typeInfo is not null && routeStagesByRoute.TryGetValue(typeInfo.RouteId, out var previewStages))
            {
                stageDtos = previewStages.Select(ps => new ChangeRequestApprovalStageDto(
                    StageId: null,
                    RunId: null,
                    Position: ps.Position,
                    StageName: ps.StageName,
                    ResponsibleRoleId: ps.RoleId,
                    ResponsibleRoleName: ps.RoleName,
                    Status: "NOT_SUBMITTED",
                    ActorUserId: null,
                    ActorUserName: null,
                    Decision: null,
                    Notes: null,
                    DecidedAt: null,
                    CanCurrentUserDecide: false)).ToList();
            }

            var isCrApproved = string.Equals(cr.Status, ChangeRequestStatusValues.Approved, StringComparison.OrdinalIgnoreCase);
            var canOpenWorkingCopy = !cr.RequiresNewApiVersion &&
                                     isCrApproved &&
                                     canUserCreateWorkingCopy &&
                                     linkedRev is null &&
                                     revInfo is not null &&
                                     !versionsWithActiveDraft.Contains(revInfo.ApiVersionId) &&
                                     !sourceRevisionsWithSuccessor.Contains(cr.SourceRevisionId);

            var canCreateNewVersion = cr.RequiresNewApiVersion &&
                                      isCrApproved &&
                                      canUserCreateNewVersionFromCr &&
                                      linkedRev is null &&
                                      revInfo is not null &&
                                      !sourceRevisionsWithSuccessor.Contains(cr.SourceRevisionId) &&
                                      !string.IsNullOrWhiteSpace(cr.TargetVersionLabel) &&
                                      !existingVersionLabelsLower.Contains(cr.TargetVersionLabel.Trim().ToLowerInvariant());

            return new ChangeRequestDto(
                cr.Id,
                cr.IntegrationId,
                integration.DocumentId,
                integration.ReferenceCode,
                cr.SourceRevisionId,
                revInfo?.ApiVersionId ?? Guid.Empty,
                revInfo?.RevisionNumber ?? 0,
                revInfo?.VersionLabel ?? string.Empty,
                cr.ChangeTypeId,
                typeInfo?.Name ?? string.Empty,
                typeInfo?.RouteId ?? Guid.Empty,
                typeInfo?.RouteName ?? string.Empty,
                cr.Reason,
                cr.ConsumerImpact,
                cr.RequiresNewApiVersion,
                cr.TargetVersionLabel,
                cr.Status,
                IsEditableStatus(cr.Status),
                cr.RequestedBy,
                users.GetValueOrDefault(cr.RequestedBy, string.Empty),
                cr.CreatedAt,
                run?.Id,
                run?.Status,
                run is not null && latestNotes.TryGetValue(run.Id, out var note) ? note : null,
                linkedRev?.ApiVersionId,
                linkedRev?.VersionLabel,
                linkedRev?.Id,
                linkedRev?.RevisionNumber,
                linkedRev?.Status,
                canOpenWorkingCopy,
                canCreateNewVersion,
                stageDtos,
                filesByCr.GetValueOrDefault(cr.Id, []),
                traceId);
        }).ToList();
    }

    private async Task<string> BuildDerivedTitleAsync(ApiDocumentEntity doc, CancellationToken cancellationToken)
    {
        var provider = doc.ProviderInternalSystemId.HasValue
            ? await (
                from ips in dbContext.InternalProviderSystems.AsNoTracking()
                join cs in dbContext.CompanySystems.AsNoTracking() on ips.CompanySystemId equals cs.Id
                where ips.Id == doc.ProviderInternalSystemId.Value
                select cs.Name).FirstOrDefaultAsync(cancellationToken) ?? "Provider"
            : doc.ProviderExternalSystemId.HasValue
                ? await dbContext.ExternalProviderSystems.AsNoTracking()
                    .Where(e => e.Id == doc.ProviderExternalSystemId.Value)
                    .Select(e => e.Name).FirstOrDefaultAsync(cancellationToken) ?? "External Provider"
                : "Provider";

        var consumer = doc.ConsumerCompanySystemId.HasValue
            ? await dbContext.CompanySystems.AsNoTracking()
                .Where(c => c.Id == doc.ConsumerCompanySystemId.Value)
                .Select(c => c.Name).FirstOrDefaultAsync(cancellationToken) ?? "Consumer"
            : doc.ConsumerEntityId.HasValue
                ? await dbContext.ConsumerEntities.AsNoTracking()
                    .Where(c => c.Id == doc.ConsumerEntityId.Value)
                    .Select(c => c.Name).FirstOrDefaultAsync(cancellationToken) ?? "Consumer"
                : "Consumer";

        return $"{provider} ← {consumer}";
    }
}
