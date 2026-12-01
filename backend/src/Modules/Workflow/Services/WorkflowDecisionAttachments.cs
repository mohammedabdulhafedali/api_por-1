using System.Security.Claims;
using ApiGovernance.Modules.Workflow.Contracts;
using ApiGovernance.Shared.Contracts;
using ApiGovernance.Shared.Persistence.Entities;
using ApiGovernance.Shared.Security;
using Microsoft.EntityFrameworkCore;

namespace ApiGovernance.Modules.Workflow.Services;

public interface IWorkflowDecisionAttachments
{
    Task<IReadOnlyList<DecisionAttachmentTypeDto>> GetAttachmentTypesAsync(ClaimsPrincipal principal, Guid runId, CancellationToken ct);
    Task<(Stream Stream, string Name, string MediaType, long Size, string Sha256)> DownloadAttachmentAsync(
        ClaimsPrincipal principal, Guid runId, Guid decisionId, Guid attachmentId, CancellationToken ct);
    Task<DecisionAttachmentDto> RescanAttachmentAsync(ClaimsPrincipal principal, Guid runId, Guid decisionId, Guid attachmentId, CancellationToken ct);
}

public sealed partial class WorkflowEngineService
{
    private static string DecisionPermission(string decision) => decision switch
    {
        WorkflowDecisionValues.Approve => DocumentPermissionCatalog.ReviewApprove,
        WorkflowDecisionValues.Return => DocumentPermissionCatalog.ReviewReturn,
        _ => DocumentPermissionCatalog.ReviewReject
    };

    private async Task<List<Guid>> GetAllowedAttachmentTypeIdsAsync(ResolvedWorkflowContext context, CancellationToken ct)
    {
        var snapshot = context.Revision is null ? [] : await dbContext.RevisionFileRequirements.AsNoTracking()
            .Where(x => x.RevisionId == context.Revision.Id).Select(x => x.FileTypeId).ToListAsync(ct);
        if (snapshot.Count > 0) return snapshot;
        return await dbContext.FileRequirementRules.AsNoTracking()
            .Where(x => x.TemplateId == context.Document.RequirementTemplateId).Select(x => x.FileTypeId).ToListAsync(ct);
    }

    public async Task<IReadOnlyList<DecisionAttachmentTypeDto>> GetAttachmentTypesAsync(ClaimsPrincipal principal, Guid runId, CancellationToken ct)
    {
        var context = await ResolveAuthorizedWorkflowRunAsync(principal, runId, DocumentPermissionCatalog.View, "DECISION_ATTACHMENT_TYPES_DENIED", ct);
        var ids = await GetAllowedAttachmentTypeIdsAsync(context, ct);
        var types = await dbContext.FileTypes.AsNoTracking().Where(x => ids.Contains(x.Id) && x.IsActive).OrderBy(x => x.DisplayName).ToListAsync(ct);
        var extensions = await dbContext.FileTypeExtensions.AsNoTracking().Where(x => ids.Contains(x.FileTypeId)).ToListAsync(ct);
        return types.Select(x => new DecisionAttachmentTypeDto(x.Id, x.DisplayName, x.MaxSizeBytes,
            extensions.Where(e => e.FileTypeId == x.Id).Select(e => e.Extension).ToList())).ToList();
    }

    private async Task PrepareDecisionAttachmentsAsync(ResolvedWorkflowContext context, SubmitStageDecisionRequest request,
        List<PreparedDecisionAttachment> prepared, CancellationToken ct)
    {
        if (request.Uploads.Count > 10 || request.Uploads.Any(x => x.File.Length <= 0)
            || request.Uploads.Sum(x => x.File.Length) > 100L * 1024 * 1024)
            throw ApiContractException.PayloadTooLarge("أقصى عدد للمرفقات 10 وبإجمالي 100 ميجابايت، ولا تُقبل الملفات الفارغة.",
                "Attachments are limited to 10 files and 100 MB in total; empty files are rejected.");
        if (request.Uploads.Count == 0) return;
        var allowedIds = await GetAllowedAttachmentTypeIdsAsync(context, ct);
        var ids = request.Uploads.Select(x => x.FileTypeId).Distinct().ToList();
        var types = await dbContext.FileTypes.AsNoTracking().Where(x => ids.Contains(x.Id) && x.IsActive).ToDictionaryAsync(x => x.Id, ct);
        if (ids.Any(id => !allowedIds.Contains(id) || !types.ContainsKey(id)))
            throw ApiContractException.UnprocessableEntity("نوع المرفق غير متاح ضمن ملفات هذه الوثيقة.", "Attachment type is not allowed for this document.");
        var extensions = await dbContext.FileTypeExtensions.AsNoTracking().Where(x => ids.Contains(x.FileTypeId)).ToListAsync(ct);
        foreach (var upload in request.Uploads)
            prepared.Add(await attachmentStorage.PrepareAsync(upload, types[upload.FileTypeId],
                extensions.Where(x => x.FileTypeId == upload.FileTypeId).Select(x => x.Extension).ToList(), ct));
    }

    private async Task<Dictionary<Guid, IReadOnlyList<DecisionAttachmentDto>>> LoadAttachmentDtosAsync(
        ClaimsPrincipal principal, Guid documentId, IReadOnlyCollection<Guid> decisionIds, CancellationToken ct)
    {
        if (decisionIds.Count == 0) return [];
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(principal, ct);
        var acl = (await documentAuthorization.EvaluateDocumentPermissionsBatchAsync(actor.Id, [documentId], ct))[documentId];
        var canDownload = acl[DocumentPermissionCatalog.FilesDownload].Allowed
            && await serverAuthorization.HasGeneralPermissionAsync(principal, "files.download", ct)
            && await serverAuthorization.HasGeneralPermissionAsync(principal, "workflows.view", ct);
        var canDecide = await serverAuthorization.HasGeneralPermissionAsync(principal, "workflows.decide", ct);
        var rows = await (from a in dbContext.DecisionAttachments.AsNoTracking()
            join f in dbContext.FileObjects.AsNoTracking() on a.ObjectId equals f.Id
            join t in dbContext.FileTypes.AsNoTracking() on a.FileTypeId equals t.Id
            join d in dbContext.WorkflowDecisions.AsNoTracking() on a.DecisionId equals d.Id
            where decisionIds.Contains(a.DecisionId)
            select new { a, f, t.DisplayName, d.ActorUserId, d.Decision }).ToListAsync(ct);
        return rows.GroupBy(x => x.a.DecisionId).ToDictionary(g => g.Key, g => (IReadOnlyList<DecisionAttachmentDto>)g
            .OrderBy(x => x.a.OriginalName).ThenBy(x => x.a.Id)
            .Select(x => new DecisionAttachmentDto(x.a.Id, x.a.FileTypeId, x.DisplayName, x.a.OriginalName,
                x.f.SizeBytes, x.f.Sha256, x.f.ScanStatus, canDownload && x.f.ScanStatus == "CLEAN",
                x.f.ScanStatus == "PENDING_SCAN" && canDecide && (acl[DocumentPermissionCatalog.AccessManage].Allowed
                    || (actor.Id == x.ActorUserId && acl[DecisionPermission(x.Decision)].Allowed)))).ToList());
    }

    private async Task<(DecisionAttachmentEntity Attachment, FileObjectEntity File, WorkflowDecisionEntity Decision)> FindAttachmentAsync(
        Guid runId, Guid decisionId, Guid attachmentId, bool tracked, CancellationToken ct)
    {
        var validDecision = await (from d in dbContext.WorkflowDecisions.AsNoTracking()
            join s in dbContext.WorkflowRunStages.AsNoTracking() on d.RunStageId equals s.Id
            where d.Id == decisionId && s.RunId == runId select d).FirstOrDefaultAsync(ct)
            ?? throw ApiContractException.NotFound();
        var attachment = await (tracked ? dbContext.DecisionAttachments : dbContext.DecisionAttachments.AsNoTracking())
            .FirstOrDefaultAsync(x => x.Id == attachmentId && x.DecisionId == decisionId, ct) ?? throw ApiContractException.NotFound();
        var file = await (tracked ? dbContext.FileObjects : dbContext.FileObjects.AsNoTracking())
            .FirstAsync(x => x.Id == attachment.ObjectId, ct);
        return (attachment, file, validDecision);
    }

    public async Task<(Stream Stream, string Name, string MediaType, long Size, string Sha256)> DownloadAttachmentAsync(
        ClaimsPrincipal principal, Guid runId, Guid decisionId, Guid attachmentId, CancellationToken ct)
    {
        var context = await ResolveAuthorizedWorkflowRunAsync(principal, runId, DocumentPermissionCatalog.FilesDownload, "DECISION_ATTACHMENT_DOWNLOAD_DENIED", ct);
        var (attachment, file, _) = await FindAttachmentAsync(runId, decisionId, attachmentId, false, ct);
        if (file.ScanStatus != "CLEAN") throw ApiContractException.UnprocessableEntity(
            "المرفق لم يجتز الفحص الأمني ولا يمكن تنزيله.", "Attachment has not passed security scanning.");
        var content = await objectReadAccessor.OpenVerifiedObjectStreamAsync(file.StorageKey, file.Sha256, ct);
        try
        {
            await serverAuthorization.WriteAuditEventAsync(context.Actor.Id, "DECISION_ATTACHMENT_DOWNLOADED", "WORKFLOW_DECISION", decisionId,
                "SUCCESS", new { runId, attachmentId, file.Sha256 }, ct);
            return (content.Stream, attachment.OriginalName, file.MediaType ?? "application/octet-stream", content.SizeBytes, file.Sha256);
        }
        catch { await content.Stream.DisposeAsync(); throw; }
    }

    public async Task<DecisionAttachmentDto> RescanAttachmentAsync(ClaimsPrincipal principal, Guid runId, Guid decisionId, Guid attachmentId, CancellationToken ct)
    {
        var context = await ResolveAuthorizedWorkflowRunAsync(principal, runId, DocumentPermissionCatalog.View, "DECISION_ATTACHMENT_RESCAN_DENIED", ct);
        FileObjectEntity? created = null;
        try
        {
            await using var tx = await dbContext.Database.BeginTransactionAsync(ct);
            await dbContext.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM decision_attachments WHERE id = {attachmentId} FOR UPDATE", ct);
            var (attachment, file, decision) = await FindAttachmentAsync(runId, decisionId, attachmentId, true, ct);
            var acl = (await documentAuthorization.EvaluateDocumentPermissionsBatchAsync(context.Actor.Id, [context.Document.Id], ct))[context.Document.Id];
            if (!acl[DocumentPermissionCatalog.AccessManage].Allowed
                && !(decision.ActorUserId == context.Actor.Id && acl[DecisionPermission(decision.Decision)].Allowed))
                throw ApiContractException.Forbidden();
            if (file.ScanStatus == "PENDING_SCAN")
            {
                created = await attachmentStorage.RescanAsync(file, attachment.OriginalName, ct);
                if (created.Id == file.Id) file.ScanStatus = created.ScanStatus;
                else { dbContext.FileObjects.Add(created); attachment.ObjectId = created.Id; }
                await dbContext.SaveChangesAsync(ct);
                await serverAuthorization.WriteAuditEventAsync(context.Actor.Id, "DECISION_ATTACHMENT_RESCANNED", "WORKFLOW_DECISION", decisionId,
                    "SUCCESS", new { attachmentId, created.ScanStatus }, ct);
            }
            await tx.CommitAsync(ct);
        }
        finally { if (created is not null) await attachmentStorage.DeleteUnreferencedAsync(created, CancellationToken.None); }
        return (await LoadAttachmentDtosAsync(principal, context.Document.Id, [decisionId], ct))[decisionId].Single(x => x.Id == attachmentId);
    }
}
