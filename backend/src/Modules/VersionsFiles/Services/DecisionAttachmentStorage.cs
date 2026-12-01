using ApiGovernance.Modules.VersionsFiles.Configuration;
using ApiGovernance.Modules.VersionsFiles.Contracts;
using ApiGovernance.Modules.VersionsFiles.Scanning;
using ApiGovernance.Modules.VersionsFiles.Storage;
using ApiGovernance.Modules.VersionsFiles.Validation;
using ApiGovernance.Shared.Contracts;
using ApiGovernance.Shared.Persistence;
using ApiGovernance.Shared.Persistence.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace ApiGovernance.Modules.VersionsFiles.Services;

public sealed class DecisionAttachmentStorage(IPrivateFileStore store, FileUploadContentValidator validator,
    IFileSecurityScanner scanner, IOptions<FileStorageOptions> options, IServiceScopeFactory scopes,
    ILogger<DecisionAttachmentStorage> logger) : IDecisionAttachmentStorage
{
    public async Task<PreparedDecisionAttachment> PrepareAsync(DecisionAttachmentUpload upload, FileTypeEntity fileType,
        IReadOnlyCollection<string> extensions, CancellationToken ct)
    {
        var name = validator.ValidateFilenameAndExtension(upload.File.FileName, extensions.ToList());
        if (!name.IsValid) throw ApiContractException.UnprocessableEntity(name.MessageAr!, name.MessageEn!);
        var limit = Math.Min(fileType.MaxSizeBytes, options.Value.MaxUploadBytesCeiling);
        if (limit <= 0 || upload.File.Length > limit) throw ApiContractException.PayloadTooLarge();
        await using var input = upload.File.OpenReadStream();
        var staged = await store.StageStreamAsync(input, limit, ct);
        string? committedKey = null;
        try
        {
            var content = await validator.ValidateStagedContentAsync(staged.StagedFilePath, name.NormalizedFileName!,
                name.Extension!, fileType.CatalogCode, ct);
            if (!content.IsValid) throw ApiContractException.UnprocessableEntity(content.MessageAr!, content.MessageEn!);
            var verdict = await scanner.ScanStagedFileAsync(staged.StagedFilePath, name.NormalizedFileName!, ct);
            if (verdict.ScanStatus is FileScanStatusValues.Infected or FileScanStatusValues.Invalid)
                throw ApiContractException.UnprocessableEntity("المرفق غير آمن ولا يمكن إرساله.", "Attachment rejected by security scanning.");
            var id = Guid.NewGuid();
            var status = verdict.ScanStatus == FileScanStatusValues.Clean ? FileScanStatusValues.Clean : FileScanStatusValues.PendingScan;
            committedKey = status == FileScanStatusValues.Clean
                ? await store.CommitImmutableObjectAsync(staged.StagedFilePath, id, staged.Sha256, ct)
                : await store.MoveToQuarantineAsync(staged.StagedFilePath, id, ct);
            return new(new FileObjectEntity { Id = id, StorageKey = committedKey, Sha256 = staged.Sha256,
                SizeBytes = staged.SizeBytes, MediaType = content.CanonicalMediaType,
                ScanStatus = status, CreatedAt = DateTimeOffset.UtcNow }, name.NormalizedFileName!, upload.FileTypeId);
        }
        finally
        {
            if (committedKey is null) await store.DeleteFileIfExistsAsync(staged.StagedFilePath, CancellationToken.None);
        }
    }

    public async Task<FileObjectEntity> RescanAsync(FileObjectEntity pending, string originalName, CancellationToken ct)
    {
        if (pending.ScanStatus != FileScanStatusValues.PendingScan)
            throw ApiContractException.UnprocessableEntity("إعادة الفحص متاحة للمرفقات المعلقة فقط.", "Only pending attachments can be rescanned.");
        var path = store.ResolveQuarantineFullPath(pending.StorageKey);
        if (await store.ComputeFileSha256Async(path, ct) != pending.Sha256)
            throw ApiContractException.UnprocessableEntity("فشل التحقق من سلامة المرفق.", "Attachment integrity verification failed.");
        var verdict = await scanner.ScanStagedFileAsync(path, originalName, ct);
        if (verdict.ScanStatus != FileScanStatusValues.Clean)
            return new FileObjectEntity { Id = pending.Id, StorageKey = pending.StorageKey, Sha256 = pending.Sha256,
                SizeBytes = pending.SizeBytes, MediaType = pending.MediaType, CreatedAt = pending.CreatedAt,
                ScanStatus = verdict.ScanStatus == FileScanStatusValues.Infected ? FileScanStatusValues.Infected : FileScanStatusValues.PendingScan };
        // Keep the quarantined original until the new database reference commits.
        await using var source = File.OpenRead(path);
        var staged = await store.StageStreamAsync(source, pending.SizeBytes, ct);
        var newId = Guid.NewGuid();
        try
        {
            var key = await store.CommitImmutableObjectAsync(staged.StagedFilePath, newId, pending.Sha256, ct);
            return new FileObjectEntity { Id = newId, StorageKey = key, Sha256 = pending.Sha256, SizeBytes = pending.SizeBytes,
                MediaType = pending.MediaType, ScanStatus = FileScanStatusValues.Clean, CreatedAt = DateTimeOffset.UtcNow };
        }
        finally { await store.DeleteFileIfExistsAsync(staged.StagedFilePath, CancellationToken.None); }
    }

    public async Task DeleteUnreferencedAsync(FileObjectEntity file, CancellationToken ct)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<ApiGovernanceDbContext>();
            // A failed/cancelled COMMIT can have succeeded on the database. Never delete a referenced object.
            if (await db.FileObjects.AsNoTracking().AnyAsync(x => x.Id == file.Id, ct)) return;
            var root = Path.GetFullPath(store.RootDirectory) + Path.DirectorySeparatorChar;
            var full = Path.GetFullPath(Path.Combine(root, file.StorageKey.Replace('/', Path.DirectorySeparatorChar)));
            if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Invalid private key.");
            await store.DeleteFileIfExistsAsync(full, ct);
        }
        catch (Exception ex) { logger.LogWarning(ex, "Could not clean unreferenced decision object {ObjectId}.", file.Id); }
    }
}
