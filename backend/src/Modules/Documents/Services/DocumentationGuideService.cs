using ApiGovernance.Modules.VersionsFiles.Storage;
using System.Security.Claims;
using ApiGovernance.Modules.Documents.Contracts;
using ApiGovernance.Shared.Contracts;
using ApiGovernance.Shared.Persistence;
using ApiGovernance.Shared.Security;
using Microsoft.EntityFrameworkCore;

namespace ApiGovernance.Modules.Documents.Services;

public interface IDocumentationGuideService
{
    Task<DocumentationGuideResponse> GetGuideAsync(
        ClaimsPrincipal actorPrincipal,
        Guid? documentId,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<(Stream ContentStream, string FileName, string ContentType, long SizeBytes)> OpenTemplateAsync(
        ClaimsPrincipal actorPrincipal,
        string templateKey,
        CancellationToken cancellationToken = default);
}

public sealed class DocumentationGuideService(
    ApiGovernanceDbContext dbContext,
    IServerAuthorizationService serverAuthorization,
    IDocumentAuthorizationService documentAuthorization, IPrivateFileStore fileStore) : IDocumentationGuideService
{
    private const string DocxContentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    private static readonly Dictionary<string, string> OfficialFiles = new()
    {
        ["blank"] = "04_Blank_API_Integration_Documentation_Template.docx",
        ["structured"] = "02_API_Template_Structured_Preview.docx",
        ["example"] = "03_Completed_API_Documentation_Example.docx",
        ["short"] = "01_Short_API_Documentation_Template.docx",
    };
    internal static bool IsOfficial(string? key) => key != null && OfficialFiles.ContainsKey(key);

    public async Task<DocumentationGuideResponse> GetGuideAsync(
        ClaimsPrincipal actorPrincipal,
        Guid? documentId,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);

        var candidates = await dbContext.ApiDocuments.AsNoTracking()
            .OrderByDescending(d => d.CreatedAt)
            .ToListAsync(cancellationToken);

        var docIds = candidates.Select(d => d.Id).ToList();
        var accessMap = docIds.Count == 0
            ? new Dictionary<Guid, IReadOnlyDictionary<string, DocumentPermissionResolution>>()
            : await documentAuthorization.EvaluateDocumentPermissionsBatchAsync(actor.Id, docIds, cancellationToken);

        // Strict Document-Level ACL visibility (anti-IDOR): only documents where actor holds doc.view
        var visibleDocs = candidates
            .Where(d => accessMap.TryGetValue(d.Id, out var map) &&
                        map.TryGetValue(DocumentPermissionCatalog.View, out var res) &&
                        res.Allowed)
            .ToList();

        var docOptions = await BuildDocumentOptionsAsync(visibleDocs, cancellationToken);

        Guid? selectedId = null;
        if (visibleDocs.Count > 0)
        {
            if (documentId.HasValue && visibleDocs.Any(d => d.Id == documentId.Value))
            {
                selectedId = documentId.Value;
            }
            else if (documentId.HasValue)
            {
                throw ApiContractException.NotFound(
                    messageAr: "الوثيقة المطلوبة غير موجودة أو غير متاحة ضمن صلاحياتك.",
                    messageEn: "The requested API document was not found or is outside your permissions.");
            }
            else
            {
                selectedId = visibleDocs[0].Id;
            }
        }

        DocumentationGuideDocumentContextDto? context = null;
        if (selectedId.HasValue)
        {
            var selectedDoc = visibleDocs.First(d => d.Id == selectedId.Value);
            var selectedOption = docOptions.First(o => o.Id == selectedId.Value);
            context = await BuildDocumentContextAsync(selectedDoc, selectedOption, cancellationToken);
        }

        var content = GuideEditing.Decode((await GuideEditing.Read(dbContext, cancellationToken)).Published);
        var steps = content.Steps.Where(s => s.Visible).ToArray();
        var templates = new List<DocumentationGuideTemplateDto>();
        foreach (var t in content.Templates.Where(t => t.Visible && steps.Any(s => s.Templates)))
        {
            string name;
            long size;
            if (OfficialFiles.TryGetValue(t.Source, out var file))
            {
                name = file;
                var info = new FileInfo(ResolveTemplatePath(file));
                size = info.Exists ? info.Length : 0;
            }
            else
            {
                var asset = await GuideEditing.FindAsset(dbContext, Guid.Parse(t.Source), cancellationToken);
                if (asset?.Status != "CLEAN") continue;
                name = asset.Filename;
                size = asset.SizeBytes;
            }
            templates.Add(new(t.Key, name, t.TitleAr, t.TitleEn, t.BodyAr, t.BodyEn, size));
        }

        return new DocumentationGuideResponse(
            AuthorizedDocuments: docOptions,
            SelectedDocumentId: selectedId,
            DocumentContext: context,
            Templates: templates,
            TraceId: traceId, Steps: steps);
    }

    public async Task<(Stream ContentStream, string FileName, string ContentType, long SizeBytes)> OpenTemplateAsync(
        ClaimsPrincipal actorPrincipal,
        string templateKey,
        CancellationToken cancellationToken = default)
    {
        await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);

        var content = GuideEditing.Decode((await GuideEditing.Read(dbContext, cancellationToken)).Published);
        var template = content.Templates.SingleOrDefault(t => t.Visible && t.Key == templateKey);
        if (template == null || !content.Steps.Any(s => s.Visible && s.Templates))
            throw ApiContractException.NotFound("القالب غير متاح.", "Template unavailable.");
        if (!OfficialFiles.TryGetValue(template.Source, out var fileName))
        {
            var asset = await GuideEditing.FindAsset(dbContext, Guid.Parse(template.Source), cancellationToken);
            if (asset?.Status != "CLEAN") throw ApiContractException.NotFound("القالب غير متاح.", "Template unavailable.");
            var result = await fileStore.OpenVerifiedImmutableObjectReadStreamAsync(asset.StorageKey, asset.Sha256, cancellationToken);
            return (result.Stream, asset.Filename, DocxContentType, result.SizeBytes);
        }
        var fullPath = ResolveTemplatePath(fileName);
        if (!File.Exists(fullPath))
        {
            throw ApiContractException.NotFound(
                messageAr: "ملف القالب غير متوفر على الخادم حالياً.",
                messageEn: "The template file is currently unavailable on the server.");
        }

        var info = new FileInfo(fullPath);
        Stream stream = new FileStream(fullPath, FileMode.Open, FileAccess.Read, FileShare.Read, 64 * 1024, useAsync: true);
        return (stream, fileName, DocxContentType, info.Length);
    }

    private async Task<List<DocumentationGuideDocumentOptionDto>> BuildDocumentOptionsAsync(
        IReadOnlyList<Shared.Persistence.Entities.ApiDocumentEntity> docs,
        CancellationToken cancellationToken)
    {
        if (docs.Count == 0) return [];

        var compIds = docs.SelectMany(d => new[] { d.ProviderInternalSystemId, d.ConsumerCompanySystemId })
            .Where(id => id.HasValue).Select(id => id!.Value).Distinct().ToList();
        var extIds = docs.Where(d => d.ProviderExternalSystemId.HasValue).Select(d => d.ProviderExternalSystemId!.Value).Distinct().ToList();
        var consIds = docs.Where(d => d.ConsumerEntityId.HasValue).Select(d => d.ConsumerEntityId!.Value).Distinct().ToList();
        var groupIds = docs.Select(d => d.ApiGroupId).Distinct().ToList();

        var compMap = compIds.Count == 0
            ? new Dictionary<Guid, (string Ar, string En)>()
            : await dbContext.CompanySystems.AsNoTracking().Where(c => compIds.Contains(c.Id))
                .ToDictionaryAsync(c => c.Id, c => (Ar: c.Name, En: string.IsNullOrWhiteSpace(c.NameEn) ? c.Name : c.NameEn), cancellationToken);
        var extMap = extIds.Count == 0
            ? new Dictionary<Guid, (string Ar, string En)>()
            : await dbContext.ExternalProviderSystems.AsNoTracking().Where(e => extIds.Contains(e.Id))
                .ToDictionaryAsync(e => e.Id, e => (Ar: e.Name, En: string.IsNullOrWhiteSpace(e.NameEn) ? e.Name : e.NameEn), cancellationToken);
        var consMap = consIds.Count == 0
            ? new Dictionary<Guid, (string Ar, string En)>()
            : await dbContext.ConsumerEntities.AsNoTracking().Where(c => consIds.Contains(c.Id))
                .ToDictionaryAsync(c => c.Id, c => (Ar: c.Name, En: string.IsNullOrWhiteSpace(c.NameEn) ? c.Name : c.NameEn), cancellationToken);
        var groupMap = await dbContext.ApiGroups.AsNoTracking().Where(g => groupIds.Contains(g.Id))
            .ToDictionaryAsync(g => g.Id, g => (Ar: g.Name, En: string.IsNullOrWhiteSpace(g.NameEn) ? g.Name : g.NameEn), cancellationToken);

        return docs.Select(d =>
        {
            var prov = d.ProviderInternalSystemId.HasValue
                ? compMap.GetValueOrDefault(d.ProviderInternalSystemId.Value, (Ar: "—", En: "—"))
                : extMap.GetValueOrDefault(d.ProviderExternalSystemId!.Value, (Ar: "—", En: "—"));
            var cons = d.ConsumerCompanySystemId.HasValue
                ? compMap.GetValueOrDefault(d.ConsumerCompanySystemId.Value, (Ar: "—", En: "—"))
                : consMap.GetValueOrDefault(d.ConsumerEntityId!.Value, (Ar: "—", En: "—"));
            var grp = groupMap.GetValueOrDefault(d.ApiGroupId, (Ar: "—", En: "—"));

            return new DocumentationGuideDocumentOptionDto(
                Id: d.Id,
                DerivedTitle: $"{prov.Ar} ← {cons.Ar}",
                DerivedTitleEn: $"{prov.En} → {cons.En}",
                ApiGroupName: grp.Ar,
                ApiGroupNameEn: grp.En,
                State: d.State);
        }).ToList();
    }

    private async Task<DocumentationGuideDocumentContextDto> BuildDocumentContextAsync(
        Shared.Persistence.Entities.ApiDocumentEntity doc,
        DocumentationGuideDocumentOptionDto option,
        CancellationToken cancellationToken)
    {
        var template = await dbContext.FileRequirementTemplates.AsNoTracking()
            .FirstOrDefaultAsync(t => t.Id == doc.RequirementTemplateId, cancellationToken);

        var rawRules = await (
            from r in dbContext.FileRequirementRules.AsNoTracking()
            join ft in dbContext.FileTypes.AsNoTracking() on r.FileTypeId equals ft.Id
            where r.TemplateId == doc.RequirementTemplateId
            orderby r.RequirementMode, ft.DisplayName
            select new
            {
                ft.Id,
                ft.CatalogCode,
                ft.DisplayName,
                ft.DisplayNameEn,
                r.RequirementMode,
                r.MinCount,
                r.MaxCount,
                ft.MaxSizeBytes
            }).ToListAsync(cancellationToken);

        var ftIds = rawRules.Select(x => x.Id).Distinct().ToList();
        var extMap = ftIds.Count == 0
            ? new Dictionary<Guid, List<string>>()
            : (await dbContext.FileTypeExtensions.AsNoTracking()
                .Where(e => ftIds.Contains(e.FileTypeId))
                .OrderBy(e => e.Extension)
                .ToListAsync(cancellationToken))
                .GroupBy(e => e.FileTypeId)
                .ToDictionary(g => g.Key, g => g.Select(x => x.Extension).ToList());

        var fileRules = rawRules.Select(r => new DocumentationGuideFileRuleDto(
            FileTypeId: r.Id,
            CatalogCode: r.CatalogCode,
            DisplayName: r.DisplayName,
            DisplayNameEn: string.IsNullOrWhiteSpace(r.DisplayNameEn) ? r.DisplayName : r.DisplayNameEn,
            RequirementMode: r.RequirementMode,
            MinCount: r.MinCount,
            MaxCount: r.MaxCount,
            MaxSizeBytes: r.MaxSizeBytes,
            Extensions: extMap.GetValueOrDefault(r.Id, []))).ToList();

        var route = await dbContext.ApprovalRoutes.AsNoTracking()
            .FirstOrDefaultAsync(r => r.Id == doc.ApprovalRouteId, cancellationToken);

        var rawStages = await (
            from st in dbContext.ApprovalRouteStages.AsNoTracking()
            join role in dbContext.Roles.AsNoTracking() on st.ResponsibleRoleId equals role.Id
            where st.RouteId == doc.ApprovalRouteId
            orderby st.Position
            select new
            {
                st.Position,
                st.StageName,
                st.StageNameEn,
                RoleName = role.Name,
                RoleNameEn = role.NameEn
            }).ToListAsync(cancellationToken);

        var stages = rawStages.Select((s, idx) => new DocumentationGuideRouteStageDto(
            Position: s.Position,
            StageName: s.StageName,
            StageNameEn: string.IsNullOrWhiteSpace(s.StageNameEn) ? s.StageName : s.StageNameEn,
            RoleName: s.RoleName,
            RoleNameEn: string.IsNullOrWhiteSpace(s.RoleNameEn) ? s.RoleName : s.RoleNameEn,
            IsFinalStage: idx == rawStages.Count - 1)).ToList();

        var policy = await dbContext.ChangePolicies.AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == doc.ChangePolicyId, cancellationToken);

        var changeTypes = await (
            from cpt in dbContext.ChangePolicyTypes.AsNoTracking()
            join ct in dbContext.ChangeTypes.AsNoTracking() on cpt.ChangeTypeId equals ct.Id
            join r in dbContext.ApprovalRoutes.AsNoTracking() on ct.RouteId equals r.Id
            where cpt.PolicyId == doc.ChangePolicyId && ct.IsActive
            orderby ct.Name
            select new DocumentationGuideChangeTypeDto(
                ct.Id,
                ct.Name,
                string.IsNullOrWhiteSpace(ct.NameEn) ? ct.Name : ct.NameEn,
                r.Name,
                string.IsNullOrWhiteSpace(r.NameEn) ? r.Name : r.NameEn))
            .ToListAsync(cancellationToken);

        return new DocumentationGuideDocumentContextDto(
            DocumentId: doc.Id,
            DerivedTitle: option.DerivedTitle,
            DerivedTitleEn: option.DerivedTitleEn,
            RequirementTemplateName: template?.Name ?? "—",
            RequirementTemplateNameEn: string.IsNullOrWhiteSpace(template?.NameEn) ? (template?.Name ?? "—") : template!.NameEn,
            FileRules: fileRules,
            ApprovalRouteName: route?.Name ?? "—",
            ApprovalRouteNameEn: string.IsNullOrWhiteSpace(route?.NameEn) ? (route?.Name ?? "—") : route!.NameEn,
            ApprovalStages: stages,
            ChangePolicyName: policy?.Name ?? "—",
            ChangePolicyNameEn: string.IsNullOrWhiteSpace(policy?.NameEn) ? (policy?.Name ?? "—") : policy!.NameEn,
            ChangeTypes: changeTypes);
    }

    private static string ResolveTemplatePath(string fileName)
        => Path.Combine(AppContext.BaseDirectory, "Resources", "Templates", fileName);
}
