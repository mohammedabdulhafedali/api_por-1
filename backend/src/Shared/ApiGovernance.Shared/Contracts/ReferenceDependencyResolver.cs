using ApiGovernance.Shared.Persistence;
using ApiGovernance.Shared.Persistence.Entities;
using Microsoft.EntityFrameworkCore;

namespace ApiGovernance.Shared.Contracts;

/// <summary>
/// Represents a grouped set of blocking entity references returned inside RFC 9457 Problem Details
/// (details.blockingDependencies) whenever deletion or deactivation is prevented by referential governance rules.
/// </summary>
public sealed record BlockingDependencyGroupDto(
    string KindCode,
    string LabelAr,
    string LabelEn,
    string? ScreenNavId,
    string? ScreenLabelAr,
    string? ScreenLabelEn,
    int TotalCount,
    IReadOnlyList<string> Items);

public sealed record BlockingDependenciesDetailsDto(
    IReadOnlyList<BlockingDependencyGroupDto> BlockingDependencies);

/// <summary>
/// Shared query helper that resolves human-readable names of linked entities (e.g., derived API document titles,
/// users, roles, routes, templates, policies, versions, change requests) when an operation is blocked.
/// </summary>
public static class ReferenceDependencyResolver
{
    public const int MaxSampleItemsPerGroup = 10;

    public static BlockingDependenciesDetailsDto Wrap(params IEnumerable<BlockingDependencyGroupDto?> groups)
    {
        var nonEmpty = groups
            .Where(g => g is not null && g.TotalCount > 0)
            .Select(g => g!)
            .ToList();

        return new BlockingDependenciesDetailsDto(nonEmpty);
    }

    public static BlockingDependencyGroupDto? BuildGroup(
        string kindCode,
        string labelAr,
        string labelEn,
        string? screenNavId,
        string? screenLabelAr,
        string? screenLabelEn,
        IReadOnlyCollection<string> allNames,
        int? explicitTotalCount = null)
    {
        var total = explicitTotalCount ?? allNames.Count;
        if (total <= 0)
        {
            return null;
        }

        var sample = allNames
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(MaxSampleItemsPerGroup)
            .ToList();

        return new BlockingDependencyGroupDto(
            KindCode: kindCode,
            LabelAr: labelAr,
            LabelEn: labelEn,
            ScreenNavId: screenNavId,
            ScreenLabelAr: screenLabelAr,
            ScreenLabelEn: screenLabelEn,
            TotalCount: total,
            Items: sample);
    }

    /// <summary>
    /// Resolves human-readable derived titles ("Provider ← Consumer (Group)") for a set of ApiDocumentEntity rows.
    /// </summary>
    public static async Task<List<string>> FormatDocumentTitlesAsync(
        ApiGovernanceDbContext dbContext,
        IReadOnlyCollection<ApiDocumentEntity> docs,
        CancellationToken cancellationToken = default)
    {
        if (docs.Count == 0)
        {
            return [];
        }

        var compIds = docs
            .SelectMany(d => new[] { d.ProviderInternalSystemId, d.ConsumerCompanySystemId })
            .Where(id => id.HasValue)
            .Select(id => id!.Value)
            .Distinct()
            .ToList();

        var extIds = docs
            .Where(d => d.ProviderExternalSystemId.HasValue)
            .Select(d => d.ProviderExternalSystemId!.Value)
            .Distinct()
            .ToList();

        var consIds = docs
            .Where(d => d.ConsumerEntityId.HasValue)
            .Select(d => d.ConsumerEntityId!.Value)
            .Distinct()
            .ToList();

        var grpIds = docs.Select(d => d.ApiGroupId).Distinct().ToList();

        var compMap = compIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await dbContext.CompanySystems.AsNoTracking()
                .Where(s => compIds.Contains(s.Id))
                .ToDictionaryAsync(s => s.Id, s => s.Name, cancellationToken);

        var extMap = extIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await dbContext.ExternalProviderSystems.AsNoTracking()
                .Where(e => extIds.Contains(e.Id))
                .ToDictionaryAsync(e => e.Id, e => e.Name, cancellationToken);

        var consMap = consIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await dbContext.ConsumerEntities.AsNoTracking()
                .Where(c => consIds.Contains(c.Id))
                .ToDictionaryAsync(c => c.Id, c => c.Name, cancellationToken);

        var grpMap = grpIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await dbContext.ApiGroups.AsNoTracking()
                .Where(g => grpIds.Contains(g.Id))
                .ToDictionaryAsync(g => g.Id, g => g.Name, cancellationToken);

        return docs
            .OrderByDescending(d => d.CreatedAt)
            .Select(d =>
            {
                var prov = d.ProviderInternalSystemId.HasValue
                    ? compMap.GetValueOrDefault(d.ProviderInternalSystemId.Value, "—")
                    : (d.ProviderExternalSystemId.HasValue
                        ? extMap.GetValueOrDefault(d.ProviderExternalSystemId.Value, "—")
                        : "—");

                var cons = d.ConsumerCompanySystemId.HasValue
                    ? compMap.GetValueOrDefault(d.ConsumerCompanySystemId.Value, "—")
                    : (d.ConsumerEntityId.HasValue
                        ? consMap.GetValueOrDefault(d.ConsumerEntityId.Value, "—")
                        : "—");

                var grp = grpMap.GetValueOrDefault(d.ApiGroupId, string.Empty);
                return string.IsNullOrWhiteSpace(grp)
                    ? $"{prov} ← {cons}"
                    : $"{prov} ← {cons} ({grp})";
            })
            .ToList();
    }
}
