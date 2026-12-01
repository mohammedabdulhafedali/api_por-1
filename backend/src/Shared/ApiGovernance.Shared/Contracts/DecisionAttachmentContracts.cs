using ApiGovernance.Shared.Persistence.Entities;
using Microsoft.AspNetCore.Http;

namespace ApiGovernance.Shared.Contracts;

public sealed record DecisionAttachmentUpload(Guid FileTypeId, IFormFile File);
public sealed record PreparedDecisionAttachment(FileObjectEntity Object, string OriginalName, Guid FileTypeId);

/// <summary>Private file validation and scanning supplied by VersionsFiles, without a module dependency.</summary>
public interface IDecisionAttachmentStorage
{
    Task<PreparedDecisionAttachment> PrepareAsync(DecisionAttachmentUpload upload, FileTypeEntity fileType,
        IReadOnlyCollection<string> extensions, CancellationToken ct);
    Task<FileObjectEntity> RescanAsync(FileObjectEntity pending, string originalName, CancellationToken ct);
    Task DeleteUnreferencedAsync(FileObjectEntity file, CancellationToken ct);
}
