using ApiGovernance.Shared.Contracts;
using ApiGovernance.Shared.Persistence;
using ApiGovernance.Shared.Persistence.Entities;
using ApiGovernance.Shared.Security;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;

namespace ApiGovernance.Modules.PublishingPortal;

internal static class GuideVersionPermissions
{
    internal sealed record Change(Guid ApiVersionId, bool Selected);

    internal static void Map(IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/users/{userId:guid}/guide-versions").RequireAuthorization();
        group.MapGet("", async (Guid userId, HttpContext http, ApiGovernanceDbContext db,
            IServerAuthorizationService auth, IDocumentAuthorizationService acl, CancellationToken ct) =>
        {
            var actor = await auth.RequireGeneralPermissionAsync(http.User, "permissions.manage",
                "GUIDE_GRANTS_READ", userId, "USER", ct);
            var active = db.ActivePublishedGuideVersions();
            var options = await (from v in active
                join i in db.Integrations on v.IntegrationId equals i.Id
                where active.Any(other => other.IntegrationId == i.Id && other.Id != v.Id)
                orderby i.ReferenceCode, v.VersionLabel
                select new { apiVersionId = v.Id, v.VersionLabel, i.DocumentId, i.ReferenceCode,
                    selected = db.GuideVersionGrants.Any(g => g.UserId == userId && g.ApiVersionId == v.Id) }
            ).ToListAsync(ct);
            var rights = await acl.EvaluateDocumentPermissionsBatchAsync(actor.User.Id,
                options.Select(v => v.DocumentId).Distinct().ToList(), ct);
            return Results.Ok(options.Where(v => rights.TryGetValue(v.DocumentId, out var doc) &&
                doc.GetValueOrDefault(DocumentPermissionCatalog.View)?.Allowed == true &&
                doc.GetValueOrDefault(DocumentPermissionCatalog.AccessManage)?.Allowed == true));
        }).RequireGeneralPermission("permissions.manage", "GUIDE_GRANTS_READ", "USER");

        group.MapPatch("", async (Guid userId, Change[] changes, HttpContext http, ApiGovernanceDbContext db,
            IServerAuthorizationService auth, IDocumentAuthorizationService acl, CancellationToken ct) =>
        {
            var actor = await auth.RequireGeneralPermissionAsync(http.User, "permissions.manage",
                "GUIDE_GRANTS_UPDATE", userId, "USER", ct);
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT id FROM users WHERE id = {userId} FOR UPDATE", ct);
            if (!await db.Users.AnyAsync(u => u.Id == userId, ct)) return Results.NotFound();
            var ids = changes.Select(c => c.ApiVersionId).ToArray();
            var versions = await (from v in db.ActivePublishedGuideVersions()
                join i in db.Integrations on v.IntegrationId equals i.Id
                where ids.Contains(v.Id)
                select new { v.Id, i.DocumentId }).ToListAsync(ct);
            if (versions.Count != changes.Length)
                throw ApiContractException.UnprocessableEntity("تحقق من الإصدارات المحددة.", "Check the selected versions.");
            foreach (var docId in versions.Select(v => v.DocumentId).Distinct())
                await acl.RequireDocumentPermissionAsync(http.User, docId, DocumentPermissionCatalog.AccessManage,
                    "GUIDE_GRANTS_UPDATE", ct);
            var grants = await db.GuideVersionGrants.Where(g => g.UserId == userId && ids.Contains(g.ApiVersionId))
                .ToDictionaryAsync(g => g.ApiVersionId, ct);
            foreach (var change in changes)
            {
                var grant = grants.GetValueOrDefault(change.ApiVersionId);
                if (change.Selected && grant is null)
                    db.GuideVersionGrants.Add(new GuideVersionGrantEntity { UserId = userId, ApiVersionId = change.ApiVersionId });
                if (!change.Selected && grant is not null) db.GuideVersionGrants.Remove(grant);
            }
            await db.SaveChangesAsync(ct);
            await auth.WriteAuditEventAsync(actor.User.Id, "GUIDE_GRANTS_UPDATED", "USER", userId,
                "SUCCESS", new { changes }, ct);
            await tx.CommitAsync(ct);
            return Results.NoContent();
        }).WithCsrfValidation().RequireGeneralPermission("permissions.manage", "GUIDE_GRANTS_UPDATE", "USER");
    }
}
