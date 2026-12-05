using System.Text.Json;
using ApiGovernance.Modules.Documents.Contracts;
using ApiGovernance.Modules.VersionsFiles.Configuration;
using ApiGovernance.Modules.VersionsFiles.Scanning;
using ApiGovernance.Modules.VersionsFiles.Storage;
using ApiGovernance.Modules.VersionsFiles.Validation;
using ApiGovernance.Shared.Contracts;
using ApiGovernance.Shared.Persistence;
using ApiGovernance.Shared.Security;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace ApiGovernance.Modules.Documents.Services;

internal static class GuideEditing
{
    internal sealed record State(long Revision, string Published, string? Draft, string? Previous);
    internal sealed record Asset(Guid Id, string Filename, string StorageKey, string Sha256, long SizeBytes, string Status);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    internal static GuideContent Decode(string json) => JsonSerializer.Deserialize<GuideContent>(json, Json)!;
    internal static Task<State> Read(ApiGovernanceDbContext db, CancellationToken ct) =>
        db.Database.SqlQuery<State>($"""
            SELECT revision AS "Revision", published::text AS "Published", draft::text AS "Draft", previous::text AS "Previous"
            FROM documentation_guide_content
            """).SingleAsync(ct);

    internal static Task<Asset?> FindAsset(ApiGovernanceDbContext db, Guid id, CancellationToken ct) =>
        db.Database.SqlQuery<Asset>($"""
            SELECT id AS "Id", filename AS "Filename", storage_key AS "StorageKey", sha256 AS "Sha256",
                   size_bytes AS "SizeBytes", status AS "Status" FROM documentation_guide_assets WHERE id = {id}
            """).SingleOrDefaultAsync(ct);

    private static object EditorState(State s) => new { s.Revision, Content = Decode(s.Draft ?? s.Published),
        HasDraft = s.Draft != null, CanRollback = s.Previous != null };

    internal static void Map(RouteGroupBuilder guide)
    {
        var editor = guide.MapGroup("/editor");
        editor.MapGet("/", async (ApiGovernanceDbContext db, CancellationToken ct) => Results.Ok(EditorState(await Read(db, ct)))).RequireGeneralPermission("documentation_guide.manage", "GUIDE_EDIT_DENIED", "DOCUMENTATION_GUIDE");
        editor.MapPost("/assets/upload", Upload).WithCsrfValidation().RequireGeneralPermission("documentation_guide.manage", "GUIDE_EDIT_DENIED", "DOCUMENTATION_GUIDE");
        editor.MapPost("/{action}", Change).WithCsrfValidation().RequireGeneralPermission("documentation_guide.manage", "GUIDE_EDIT_DENIED", "DOCUMENTATION_GUIDE");
    }

    private static async Task<IResult> Change(string action, GuideChange change, ApiGovernanceDbContext db, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var revision = change.Revision;
        int count;
        if (action == "draft" && change.Content is {} content)
        {
            if (content.Steps is not { Length: > 0 and <= 80 } || content.Templates is not { Length: <= 80 } ||
                !Valid(content.Steps) || !Valid(content.Templates) || content.Steps.Count(s => s.Templates) != 1)
                throw ApiContractException.BadRequest("تحقق من العناوين والنصوص وقسم القوالب.", "Invalid guide titles, text or template section.");
            foreach (var template in content.Templates)
                if (!DocumentationGuideService.IsOfficial(template.Source) &&
                    (!Guid.TryParse(template.Source, out var id) || await FindAsset(db,id,ct) == null))
                    throw ApiContractException.BadRequest("ملف القالب غير متاح.", "Template source is unavailable.");
            var json = JsonSerializer.Serialize(content, Json);
            count = await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE documentation_guide_content SET draft=CAST({json} AS jsonb), revision=revision+1 WHERE revision={revision}", ct);
        }
        else if (action == "publish")
        {
            var state = await Read(db, ct);
            if (state.Draft != null)
                foreach (var template in Decode(state.Draft).Templates.Where(t => t.Visible))
                    if (Guid.TryParse(template.Source, out var id) && (await FindAsset(db,id,ct))?.Status != "CLEAN")
                        throw ApiContractException.Conflict("يلزم اجتياز فحص ملفات القوالب قبل النشر.", "Template files must pass scanning before publication.");
            count = await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE documentation_guide_content SET previous=published,published=draft,draft=NULL,revision=revision+1 WHERE revision={revision} AND draft IS NOT NULL",ct);
        }
        else if (action == "rollback")
            count = await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE documentation_guide_content SET published=previous,previous=published,revision=revision+1 WHERE revision={revision} AND previous IS NOT NULL",ct);
        else return Results.BadRequest();
        if (count != 1) throw ApiContractException.Conflict("تغيّر الدليل. أعد فتح المحرر.", "Guide changed. Reopen the editor.");
        var result = EditorState(await Read(db, ct));
        await tx.CommitAsync(ct);
        return Results.Ok(result);
    }

    private static bool Valid(IEnumerable<GuideText> items) =>
        items.All(t => t != null && !string.IsNullOrWhiteSpace(t.Key) && t.Key.Length <= 80 &&
            !string.IsNullOrWhiteSpace(t.TitleAr) && t.TitleAr.Length <= 250 &&
            !string.IsNullOrWhiteSpace(t.TitleEn) && t.TitleEn.Length <= 250 &&
            t.BodyAr is { Length: <= 12000 } && t.BodyEn is { Length: <= 12000 }) &&
        items.Select(t => t.Key).Distinct().Count() == items.Count();

    private static async Task<IResult> Upload(HttpRequest request, ApiGovernanceDbContext db, IPrivateFileStore store,
        FileUploadContentValidator validator, IFileSecurityScanner scanner, IOptions<FileStorageOptions> options, CancellationToken ct)
    {
        var file = (await request.ReadFormAsync(ct)).Files.GetFile("file");
        if (file == null) return Results.BadRequest();
        var name = validator.ValidateFilenameAndExtension(file.FileName, [".docx"]);
        if (!name.IsValid) throw ApiContractException.BadRequest(name.MessageAr!, name.MessageEn!);
        var limit = Math.Min(10 * 1024 * 1024, options.Value.MaxUploadBytesCeiling);
        if (file.Length > limit) throw ApiContractException.PayloadTooLarge();
        await using var stream = file.OpenReadStream();
        var staged = await store.StageStreamAsync(stream, limit, ct);
        try
        {
            var content = await validator.ValidateStagedContentAsync(staged.StagedFilePath,name.NormalizedFileName!,name.Extension!,"DOCX",ct);
            if (!content.IsValid) throw ApiContractException.BadRequest(content.MessageAr!, content.MessageEn!);
            var verdict = await scanner.ScanStagedFileAsync(staged.StagedFilePath,name.NormalizedFileName!,ct);
            if (verdict.ScanStatus is "INFECTED" or "INVALID") throw ApiContractException.BadRequest(verdict.MessageAr,verdict.MessageEn);
            var id = Guid.NewGuid();
            var status = verdict.ScanStatus == "CLEAN" ? "CLEAN" : "PENDING_SCAN";
            var key = status == "CLEAN" ? await store.CommitImmutableObjectAsync(staged.StagedFilePath,id,staged.Sha256,ct)
                : await store.MoveToQuarantineAsync(staged.StagedFilePath,id,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO documentation_guide_assets VALUES ({id},{name.NormalizedFileName},{key},{staged.Sha256},{staged.SizeBytes},{status})",ct);
            return Results.Ok(new { source = id, status, fileName = name.NormalizedFileName });
        }
        finally { await store.DeleteFileIfExistsAsync(staged.StagedFilePath,CancellationToken.None); }
    }
}
