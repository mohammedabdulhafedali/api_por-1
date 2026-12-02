using System.Security.Claims;
using ApiGovernance.Modules.MasterData.Contracts;
using ApiGovernance.Shared.Contracts;
using ApiGovernance.Shared.Persistence;
using ApiGovernance.Shared.Persistence.Entities;
using ApiGovernance.Shared.Security;
using Microsoft.EntityFrameworkCore;

namespace ApiGovernance.Modules.MasterData.Services;

public interface IMasterDataService
{
    Task<PagedResult<CompanySystemDto>> GetCompanySystemsAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        string? usageType,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<CompanySystemDto> CreateCompanySystemAsync(
        ClaimsPrincipal actorPrincipal,
        CreateCompanySystemRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<CompanySystemDto> UpdateCompanySystemAsync(
        ClaimsPrincipal actorPrincipal,
        Guid systemId,
        UpdateCompanySystemRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task DeleteCompanySystemAsync(
        ClaimsPrincipal actorPrincipal,
        Guid systemId,
        CancellationToken cancellationToken = default);

    Task<PagedResult<InternalProviderDto>> GetInternalProvidersAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<InternalProviderDto> CreateInternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        CreateInternalProviderRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<InternalProviderDto> UpdateInternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        Guid providerId,
        UpdateInternalProviderRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task DeleteInternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        Guid providerId,
        CancellationToken cancellationToken = default);

    Task<PagedResult<ExternalProviderDto>> GetExternalProvidersAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ExternalProviderDto> CreateExternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        CreateExternalProviderRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ExternalProviderDto> UpdateExternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        Guid providerId,
        UpdateExternalProviderRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task DeleteExternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        Guid providerId,
        CancellationToken cancellationToken = default);

    Task<PagedResult<ConsumerCategoryDto>> GetConsumerCategoriesAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ConsumerCategoryDto> CreateConsumerCategoryAsync(
        ClaimsPrincipal actorPrincipal,
        CreateConsumerCategoryRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ConsumerCategoryDto> UpdateConsumerCategoryAsync(
        ClaimsPrincipal actorPrincipal,
        Guid categoryId,
        UpdateConsumerCategoryRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task DeleteConsumerCategoryAsync(
        ClaimsPrincipal actorPrincipal,
        Guid categoryId,
        CancellationToken cancellationToken = default);

    Task<PagedResult<ConsumerDto>> GetConsumersAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        Guid? categoryId,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ConsumerDto> CreateConsumerAsync(
        ClaimsPrincipal actorPrincipal,
        CreateConsumerRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ConsumerDto> UpdateConsumerAsync(
        ClaimsPrincipal actorPrincipal,
        Guid consumerId,
        UpdateConsumerRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task DeleteConsumerAsync(
        ClaimsPrincipal actorPrincipal,
        Guid consumerId,
        CancellationToken cancellationToken = default);

    Task<PagedResult<ApiGroupDto>> GetApiGroupsAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ApiGroupDto> CreateApiGroupAsync(
        ClaimsPrincipal actorPrincipal,
        CreateApiGroupRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<ApiGroupDto> UpdateApiGroupAsync(
        ClaimsPrincipal actorPrincipal,
        Guid groupId,
        UpdateApiGroupRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task DeleteApiGroupAsync(
        ClaimsPrincipal actorPrincipal,
        Guid groupId,
        CancellationToken cancellationToken = default);
}

/// <summary>
/// Implements Sprint S04 Master Data (M01 Company Systems with derived usage types,
/// M02 non-duplicated Internal Providers and independent External Providers,
/// M03 flat Consumer Categories and Consumer Entities, and M04 API Groups).
/// </summary>
public sealed class MasterDataService(
    ApiGovernanceDbContext dbContext,
    IServerAuthorizationService serverAuthorization) : IMasterDataService
{
    private const string ArchivedState = "ARCHIVED";

    // ========================================================================
    // M01 • Company Systems & Computed Usage Types
    // ========================================================================
    public async Task<PagedResult<CompanySystemDto>> GetCompanySystemsAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        string? usageType,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var query = dbContext.CompanySystems.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(s =>
                s.Name.ToLower().Contains(term) ||
                s.NameEn.ToLower().Contains(term) ||
                (s.Description != null && s.Description.ToLower().Contains(term)));
        }
        if (isActive is not null)
        {
            query = query.Where(s => s.IsActive == isActive.Value);
        }

        var systems = await query.OrderBy(s => s.Name).ToListAsync(cancellationToken);
        var dtos = await BuildCompanySystemDtosAsync(systems, traceId, cancellationToken);

        if (!string.IsNullOrWhiteSpace(usageType))
        {
            var normalizedUsage = usageType.Trim().ToUpperInvariant();
            dtos = dtos.Where(d => string.Equals(d.ComputedUsageType, normalizedUsage, StringComparison.OrdinalIgnoreCase)).ToList();
        }

        var totalCount = dtos.Count;
        var (_, safePageSize, totalPages, normalizedPage) = PaginationHelper.Compute(page, pageSize, totalCount);
        var pagedItems = dtos.Skip((normalizedPage - 1) * safePageSize).Take(safePageSize).ToList();

        return new PagedResult<CompanySystemDto>(pagedItems, normalizedPage, safePageSize, totalCount, totalPages);
    }

    public async Task<CompanySystemDto> CreateCompanySystemAsync(
        ClaimsPrincipal actorPrincipal,
        CreateCompanySystemRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var trimmedName = request.Name.Trim();
        var upperName = trimmedName.ToUpperInvariant();

        if (await dbContext.CompanySystems.AsNoTracking().AnyAsync(s => s.Name.ToUpper() == upperName, cancellationToken))
        {
            throw ApiContractException.Conflict(
                messageAr: "يوجد نظام شركة آخر مسجل بالاسم نفسه.",
                messageEn: "A company system with this name already exists.");
        }

        var entity = new CompanySystemEntity
        {
            Id = Guid.NewGuid(),
            Name = trimmedName,
            NameEn = ResolveEnglishName(trimmedName, request.NameEn),
            Description = NormalizeOptionalText(request.Description),
            IsActive = true
        };

        dbContext.CompanySystems.Add(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "COMPANY_SYSTEM_CREATED",
            "COMPANY_SYSTEM",
            entity.Id,
            "SUCCESS",
            new { entity.Name, entity.IsActive },
            cancellationToken);

        return (await BuildCompanySystemDtosAsync([entity], traceId, cancellationToken)).Single();
    }

    public async Task<CompanySystemDto> UpdateCompanySystemAsync(
        ClaimsPrincipal actorPrincipal,
        Guid systemId,
        UpdateCompanySystemRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.CompanySystems.FirstOrDefaultAsync(s => s.Id == systemId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "نظام الشركة المطلوب غير موجود.",
                messageEn: "The requested company system was not found.");
        }

        if (request.Name is not null)
        {
            var trimmedName = request.Name.Trim();
            var upperName = trimmedName.ToUpperInvariant();
            if (await dbContext.CompanySystems.AsNoTracking().AnyAsync(s => s.Id != systemId && s.Name.ToUpper() == upperName, cancellationToken))
            {
                throw ApiContractException.Conflict(
                    messageAr: "اسم النظام مستخدم بالفعل لنظام شركة آخر.",
                    messageEn: "Another company system already uses this name.");
            }
            entity.Name = trimmedName;
        }

        if (request.NameEn is not null)
        {
            entity.NameEn = request.NameEn.Trim();
        }

        if (request.ClearDescription)
        {
            entity.Description = null;
        }
        else if (request.Description is not null)
        {
            entity.Description = NormalizeOptionalText(request.Description);
        }

        var wasActive = entity.IsActive;
        if (request.IsActive is not null && entity.IsActive && !request.IsActive.Value)
        {
            var hasActiveProvider = await dbContext.InternalProviderSystems.AsNoTracking()
                .AnyAsync(p => p.CompanySystemId == systemId && p.IsActive, cancellationToken);
            var activeDocs = await dbContext.ApiDocuments.AsNoTracking()
                .Where(d => d.State != ArchivedState &&
                            (d.ConsumerCompanySystemId == systemId || d.ProviderInternalSystemId == systemId))
                .ToListAsync(cancellationToken);

            if (hasActiveProvider || activeDocs.Count > 0)
            {
                var docTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, activeDocs, cancellationToken);
                var depDetails = ReferenceDependencyResolver.Wrap([
                    hasActiveProvider
                        ? ReferenceDependencyResolver.BuildGroup("INTERNAL_PROVIDERS", "المزوّدون الداخليون الفعّالون", "Active Internal Providers", "UI-03", "الأنظمة المزودة", "Provider Systems", [entity.Name])
                        : null,
                    ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API النشطة", "Active API Documents", "UI-21", "وثائق API", "API Documents", docTitles)
                ]);

                throw ApiContractException.UnprocessableEntity(
                    messageAr: "لا يمكن تعطيل نظام الشركة لارتباطه بالعناصر النشطة الموضحة أدناه (حماية المراجع).",
                    messageEn: "Cannot deactivate company system because it is referenced by the active items listed below.",
                    details: depDetails);
            }
        }

        if (request.IsActive is not null)
        {
            entity.IsActive = request.IsActive.Value;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        var op = wasActive && !entity.IsActive
            ? "COMPANY_SYSTEM_DEACTIVATED"
            : (!wasActive && entity.IsActive ? "COMPANY_SYSTEM_ACTIVATED" : "COMPANY_SYSTEM_UPDATED");

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            op,
            "COMPANY_SYSTEM",
            entity.Id,
            "SUCCESS",
            new { entity.Name, entity.IsActive },
            cancellationToken);

        return (await BuildCompanySystemDtosAsync([entity], traceId, cancellationToken)).Single();
    }

    // ========================================================================
    // M02 • Internal & External Provider Systems
    // ========================================================================
    public async Task<PagedResult<InternalProviderDto>> GetInternalProvidersAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var query =
            from ip in dbContext.InternalProviderSystems.AsNoTracking()
            join cs in dbContext.CompanySystems.AsNoTracking() on ip.CompanySystemId equals cs.Id
            select new { Provider = ip, CompanySystem = cs };

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(x =>
                x.CompanySystem.Name.ToLower().Contains(term) ||
                x.CompanySystem.NameEn.ToLower().Contains(term) ||
                (x.CompanySystem.Description != null && x.CompanySystem.Description.ToLower().Contains(term)));
        }
        if (isActive is not null)
        {
            query = query.Where(x => x.Provider.IsActive == isActive.Value);
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var (_, safePageSize, totalPages, normalizedPage) = PaginationHelper.Compute(page, pageSize, totalCount);

        var rows = await query
            .OrderBy(x => x.CompanySystem.Name)
            .Skip((normalizedPage - 1) * safePageSize)
            .Take(safePageSize)
            .ToListAsync(cancellationToken);

        var companySystemIds = rows.Select(x => x.CompanySystem.Id).ToList();
        var docCounts = companySystemIds.Count == 0
            ? new Dictionary<Guid, int>()
            : await dbContext.ApiDocuments.AsNoTracking()
                .Where(d => d.ProviderInternalSystemId != null && companySystemIds.Contains(d.ProviderInternalSystemId.Value))
                .GroupBy(d => d.ProviderInternalSystemId!.Value)
                .Select(g => new { Id = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Id, x => x.Count, cancellationToken);

        var items = rows.Select(x => new InternalProviderDto(
            x.Provider.Id,
            x.CompanySystem.Id,
            x.CompanySystem.Name,
            x.CompanySystem.Description,
            x.CompanySystem.IsActive,
            x.Provider.IsActive,
            docCounts.GetValueOrDefault(x.CompanySystem.Id, 0),
            traceId,
            x.CompanySystem.NameEn)).ToList();

        return new PagedResult<InternalProviderDto>(items, normalizedPage, safePageSize, totalCount, totalPages);
    }

    public async Task<InternalProviderDto> CreateInternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        CreateInternalProviderRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);

        var companySystem = await dbContext.CompanySystems.AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == request.CompanySystemId, cancellationToken);
        if (companySystem is null || !companySystem.IsActive)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "نظام الشركة المحدد غير موجود أو معطّل.",
                messageEn: "The selected company system does not exist or is inactive.");
        }

        if (await dbContext.InternalProviderSystems.AsNoTracking().AnyAsync(ip => ip.CompanySystemId == request.CompanySystemId, cancellationToken))
        {
            throw ApiContractException.Conflict(
                messageAr: "نظام الشركة مفعّل بالفعل كمزوّد داخلي (يُمنع التكرار).",
                messageEn: "This company system is already registered as an internal provider.");
        }

        var entity = new InternalProviderSystemEntity
        {
            Id = Guid.NewGuid(),
            CompanySystemId = request.CompanySystemId,
            IsActive = true
        };

        dbContext.InternalProviderSystems.Add(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "INTERNAL_PROVIDER_CREATED",
            "INTERNAL_PROVIDER",
            entity.Id,
            "SUCCESS",
            new { entity.CompanySystemId, companySystem.Name },
            cancellationToken);

        return new InternalProviderDto(
            entity.Id,
            companySystem.Id,
            companySystem.Name,
            companySystem.Description,
            companySystem.IsActive,
            entity.IsActive,
            0,
            traceId,
            companySystem.NameEn);
    }

    public async Task<InternalProviderDto> UpdateInternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        Guid providerId,
        UpdateInternalProviderRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);

        var provider = await dbContext.InternalProviderSystems.FirstOrDefaultAsync(p => p.Id == providerId, cancellationToken);
        if (provider is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "المزوّد الداخلي المطلوب غير موجود.",
                messageEn: "The requested internal provider was not found.");
        }

        var companySystem = await dbContext.CompanySystems.AsNoTracking()
            .FirstAsync(s => s.Id == provider.CompanySystemId, cancellationToken);

        if (request.IsActive && !companySystem.IsActive)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن إعادة تفعيل مزوّد داخلي ما دام نظام الشركة الأصلي معطّلًا.",
                messageEn: "Cannot activate an internal provider while its underlying company system is inactive.");
        }

        if (provider.IsActive && !request.IsActive)
        {
            var activeDocs = await dbContext.ApiDocuments.AsNoTracking()
                .Where(d => d.ProviderInternalSystemId == provider.CompanySystemId && d.State != ArchivedState)
                .ToListAsync(cancellationToken);
            if (activeDocs.Count > 0)
            {
                var docTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, activeDocs, cancellationToken);
                var depDetails = ReferenceDependencyResolver.Wrap([
                    ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API النشطة المرتبطة بالمزوّد", "Active Linked API Documents", "UI-21", "وثائق API", "API Documents", docTitles)
                ]);

                throw ApiContractException.UnprocessableEntity(
                    messageAr: "لا يمكن تعطيل المزوّد الداخلي لارتباطه بوثائق API النشطة الموضحة أدناه (حماية المراجع).",
                    messageEn: "Cannot deactivate internal provider because it is referenced by the active API documents listed below.",
                    details: depDetails);
            }
        }

        var wasActive = provider.IsActive;
        provider.IsActive = request.IsActive;
        await dbContext.SaveChangesAsync(cancellationToken);

        var docCount = await dbContext.ApiDocuments.AsNoTracking()
            .CountAsync(d => d.ProviderInternalSystemId == provider.CompanySystemId, cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            wasActive && !provider.IsActive ? "INTERNAL_PROVIDER_DEACTIVATED" : "INTERNAL_PROVIDER_ACTIVATED",
            "INTERNAL_PROVIDER",
            provider.Id,
            "SUCCESS",
            new { provider.CompanySystemId, provider.IsActive },
            cancellationToken);

        return new InternalProviderDto(
            provider.Id,
            companySystem.Id,
            companySystem.Name,
            companySystem.Description,
            companySystem.IsActive,
            provider.IsActive,
            docCount,
            traceId,
            companySystem.NameEn);
    }

    public async Task<PagedResult<ExternalProviderDto>> GetExternalProvidersAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var query = dbContext.ExternalProviderSystems.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(e =>
                e.Name.ToLower().Contains(term) ||
                e.NameEn.ToLower().Contains(term) ||
                (e.Description != null && e.Description.ToLower().Contains(term)));
        }
        if (isActive is not null)
        {
            query = query.Where(e => e.IsActive == isActive.Value);
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var (_, safePageSize, totalPages, normalizedPage) = PaginationHelper.Compute(page, pageSize, totalCount);

        var rows = await query
            .OrderBy(e => e.Name)
            .Skip((normalizedPage - 1) * safePageSize)
            .Take(safePageSize)
            .ToListAsync(cancellationToken);

        var ids = rows.Select(r => r.Id).ToList();
        var docCounts = ids.Count == 0
            ? new Dictionary<Guid, int>()
            : await dbContext.ApiDocuments.AsNoTracking()
                .Where(d => d.ProviderExternalSystemId != null && ids.Contains(d.ProviderExternalSystemId.Value))
                .GroupBy(d => d.ProviderExternalSystemId!.Value)
                .Select(g => new { Id = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Id, x => x.Count, cancellationToken);

        var items = rows.Select(e => new ExternalProviderDto(
            e.Id,
            e.Name,
            e.Description,
            e.IsActive,
            docCounts.GetValueOrDefault(e.Id, 0),
            traceId,
            e.NameEn)).ToList();

        return new PagedResult<ExternalProviderDto>(items, normalizedPage, safePageSize, totalCount, totalPages);
    }

    public async Task<ExternalProviderDto> CreateExternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        CreateExternalProviderRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var trimmedName = request.Name.Trim();
        var upperName = trimmedName.ToUpperInvariant();

        if (await dbContext.ExternalProviderSystems.AsNoTracking().AnyAsync(e => e.Name.ToUpper() == upperName, cancellationToken))
        {
            throw ApiContractException.Conflict(
                messageAr: "يوجد مزوّد خارجي آخر مسجل بالاسم نفسه.",
                messageEn: "An external provider with this name already exists.");
        }

        var entity = new ExternalProviderSystemEntity
        {
            Id = Guid.NewGuid(),
            Name = trimmedName,
            NameEn = ResolveEnglishName(trimmedName, request.NameEn),
            Description = NormalizeOptionalText(request.Description),
            IsActive = true
        };

        dbContext.ExternalProviderSystems.Add(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "EXTERNAL_PROVIDER_CREATED",
            "EXTERNAL_PROVIDER",
            entity.Id,
            "SUCCESS",
            new { entity.Name, entity.NameEn, entity.IsActive },
            cancellationToken);

        return new ExternalProviderDto(entity.Id, entity.Name, entity.Description, entity.IsActive, 0, traceId, entity.NameEn);
    }

    public async Task<ExternalProviderDto> UpdateExternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        Guid providerId,
        UpdateExternalProviderRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.ExternalProviderSystems.FirstOrDefaultAsync(e => e.Id == providerId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "المزوّد الخارجي المطلوب غير موجود.",
                messageEn: "The requested external provider was not found.");
        }

        if (request.Name is not null)
        {
            var trimmedName = request.Name.Trim();
            var upperName = trimmedName.ToUpperInvariant();
            if (await dbContext.ExternalProviderSystems.AsNoTracking().AnyAsync(e => e.Id != providerId && e.Name.ToUpper() == upperName, cancellationToken))
            {
                throw ApiContractException.Conflict(
                    messageAr: "اسم المزوّد الخارجي مستخدم بالفعل لمزوّد آخر.",
                    messageEn: "Another external provider already uses this name.");
            }
            entity.Name = trimmedName;
        }

        if (request.NameEn is not null)
        {
            entity.NameEn = request.NameEn.Trim();
        }

        if (request.ClearDescription)
        {
            entity.Description = null;
        }
        else if (request.Description is not null)
        {
            entity.Description = NormalizeOptionalText(request.Description);
        }

        var wasActive = entity.IsActive;
        if (request.IsActive is not null && entity.IsActive && !request.IsActive.Value)
        {
            var activeDocs = await dbContext.ApiDocuments.AsNoTracking()
                .Where(d => d.ProviderExternalSystemId == providerId && d.State != ArchivedState)
                .ToListAsync(cancellationToken);
            if (activeDocs.Count > 0)
            {
                var docTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, activeDocs, cancellationToken);
                var depDetails = ReferenceDependencyResolver.Wrap([
                    ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API النشطة المرتبطة بالمزوّد", "Active Linked API Documents", "UI-21", "وثائق API", "API Documents", docTitles)
                ]);

                throw ApiContractException.UnprocessableEntity(
                    messageAr: "لا يمكن تعطيل المزوّد الخارجي لارتباطه بوثائق API النشطة الموضحة أدناه (حماية المراجع).",
                    messageEn: "Cannot deactivate external provider because it is referenced by the active API documents listed below.",
                    details: depDetails);
            }
        }

        if (request.IsActive is not null)
        {
            entity.IsActive = request.IsActive.Value;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        var docCount = await dbContext.ApiDocuments.AsNoTracking()
            .CountAsync(d => d.ProviderExternalSystemId == providerId, cancellationToken);

        var op = wasActive && !entity.IsActive
            ? "EXTERNAL_PROVIDER_DEACTIVATED"
            : (!wasActive && entity.IsActive ? "EXTERNAL_PROVIDER_ACTIVATED" : "EXTERNAL_PROVIDER_UPDATED");

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            op,
            "EXTERNAL_PROVIDER",
            entity.Id,
            "SUCCESS",
            new { entity.Name, entity.IsActive },
            cancellationToken);

        return new ExternalProviderDto(entity.Id, entity.Name, entity.Description, entity.IsActive, docCount, traceId, entity.NameEn);
    }

    // ========================================================================
    // M03 • Consumer Categories & Consumer Entities
    // ========================================================================
    public async Task<PagedResult<ConsumerCategoryDto>> GetConsumerCategoriesAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var query = dbContext.ConsumerCategories.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(c => c.Name.ToLower().Contains(term) || c.NameEn.ToLower().Contains(term));
        }
        if (isActive is not null)
        {
            query = query.Where(c => c.IsActive == isActive.Value);
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var (_, safePageSize, totalPages, normalizedPage) = PaginationHelper.Compute(page, pageSize, totalCount);

        var rows = await query
            .OrderBy(c => c.Name)
            .Skip((normalizedPage - 1) * safePageSize)
            .Take(safePageSize)
            .ToListAsync(cancellationToken);

        var catIds = rows.Select(r => r.Id).ToList();
        var consumerCounts = catIds.Count == 0
            ? new Dictionary<Guid, int>()
            : await dbContext.ConsumerEntities.AsNoTracking()
                .Where(c => catIds.Contains(c.CategoryId))
                .GroupBy(c => c.CategoryId)
                .Select(g => new { Id = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Id, x => x.Count, cancellationToken);

        var items = rows.Select(c => new ConsumerCategoryDto(
            c.Id,
            c.Name,
            c.IsActive,
            consumerCounts.GetValueOrDefault(c.Id, 0),
            traceId,
            c.NameEn)).ToList();

        return new PagedResult<ConsumerCategoryDto>(items, normalizedPage, safePageSize, totalCount, totalPages);
    }

    public async Task<ConsumerCategoryDto> CreateConsumerCategoryAsync(
        ClaimsPrincipal actorPrincipal,
        CreateConsumerCategoryRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var trimmedName = request.Name.Trim();
        var upperName = trimmedName.ToUpperInvariant();

        if (await dbContext.ConsumerCategories.AsNoTracking().AnyAsync(c => c.Name.ToUpper() == upperName, cancellationToken))
        {
            throw ApiContractException.Conflict(
                messageAr: "يوجد تصنيف جهات مستهلكة آخر بالاسم نفسه.",
                messageEn: "A consumer category with this name already exists.");
        }

        var entity = new ConsumerCategoryEntity
        {
            Id = Guid.NewGuid(),
            Name = trimmedName,
            NameEn = ResolveEnglishName(trimmedName, request.NameEn),
            IsActive = true
        };

        dbContext.ConsumerCategories.Add(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "CONSUMER_CATEGORY_CREATED",
            "CONSUMER_CATEGORY",
            entity.Id,
            "SUCCESS",
            new { entity.Name, entity.NameEn, entity.IsActive },
            cancellationToken);

        return new ConsumerCategoryDto(entity.Id, entity.Name, entity.IsActive, 0, traceId, entity.NameEn);
    }

    public async Task<ConsumerCategoryDto> UpdateConsumerCategoryAsync(
        ClaimsPrincipal actorPrincipal,
        Guid categoryId,
        UpdateConsumerCategoryRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.ConsumerCategories.FirstOrDefaultAsync(c => c.Id == categoryId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "تصنيف الجهات المطلوب غير موجود.",
                messageEn: "The requested consumer category was not found.");
        }

        if (request.Name is not null)
        {
            var trimmedName = request.Name.Trim();
            var upperName = trimmedName.ToUpperInvariant();
            if (await dbContext.ConsumerCategories.AsNoTracking().AnyAsync(c => c.Id != categoryId && c.Name.ToUpper() == upperName, cancellationToken))
            {
                throw ApiContractException.Conflict(
                    messageAr: "اسم التصنيف مستخدم بالفعل لتصنيف آخر.",
                    messageEn: "Another consumer category already uses this name.");
            }
            entity.Name = trimmedName;
        }

        if (request.NameEn is not null)
        {
            entity.NameEn = request.NameEn.Trim();
        }

        var wasActive = entity.IsActive;
        if (request.IsActive is not null && entity.IsActive && !request.IsActive.Value)
        {
            var activeConsumers = await dbContext.ConsumerEntities.AsNoTracking()
                .Where(ce => ce.CategoryId == categoryId && ce.IsActive)
                .OrderBy(ce => ce.Name)
                .Select(ce => ce.Name)
                .ToListAsync(cancellationToken);
            if (activeConsumers.Count > 0)
            {
                var depDetails = ReferenceDependencyResolver.Wrap([
                    ReferenceDependencyResolver.BuildGroup("CONSUMERS", "الجهات المستهلكة الفعّالة ضمن التصنيف", "Active Consumer Entities in Category", "UI-02", "الجهات المستهلكة", "Consumer Entities", activeConsumers)
                ]);

                throw ApiContractException.UnprocessableEntity(
                    messageAr: "لا يمكن تعطيل التصنيف لاحتوائه على الجهات المستهلكة الفعّالة الموضحة أدناه (حماية المراجع).",
                    messageEn: "Cannot deactivate consumer category because it contains the active consumer entities listed below.",
                    details: depDetails);
            }
        }

        if (request.IsActive is not null)
        {
            entity.IsActive = request.IsActive.Value;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        var count = await dbContext.ConsumerEntities.AsNoTracking()
            .CountAsync(ce => ce.CategoryId == categoryId, cancellationToken);

        var op = wasActive && !entity.IsActive
            ? "CONSUMER_CATEGORY_DEACTIVATED"
            : (!wasActive && entity.IsActive ? "CONSUMER_CATEGORY_ACTIVATED" : "CONSUMER_CATEGORY_UPDATED");

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            op,
            "CONSUMER_CATEGORY",
            entity.Id,
            "SUCCESS",
            new { entity.Name, entity.IsActive },
            cancellationToken);

        return new ConsumerCategoryDto(entity.Id, entity.Name, entity.IsActive, count, traceId, entity.NameEn);
    }

    public async Task<PagedResult<ConsumerDto>> GetConsumersAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        Guid? categoryId,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var query =
            from ce in dbContext.ConsumerEntities.AsNoTracking()
            join cat in dbContext.ConsumerCategories.AsNoTracking() on ce.CategoryId equals cat.Id
            select new { Consumer = ce, Category = cat };

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(x =>
                x.Consumer.Name.ToLower().Contains(term) ||
                x.Consumer.NameEn.ToLower().Contains(term) ||
                x.Category.Name.ToLower().Contains(term) ||
                x.Category.NameEn.ToLower().Contains(term));
        }
        if (isActive is not null)
        {
            query = query.Where(x => x.Consumer.IsActive == isActive.Value);
        }
        if (categoryId is not null)
        {
            query = query.Where(x => x.Consumer.CategoryId == categoryId.Value);
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var (_, safePageSize, totalPages, normalizedPage) = PaginationHelper.Compute(page, pageSize, totalCount);

        var rows = await query
            .OrderBy(x => x.Category.Name)
            .ThenBy(x => x.Consumer.Name)
            .Skip((normalizedPage - 1) * safePageSize)
            .Take(safePageSize)
            .ToListAsync(cancellationToken);

        var ids = rows.Select(x => x.Consumer.Id).ToList();
        var docCounts = ids.Count == 0
            ? new Dictionary<Guid, int>()
            : await dbContext.ApiDocuments.AsNoTracking()
                .Where(d => d.ConsumerEntityId != null && ids.Contains(d.ConsumerEntityId.Value))
                .GroupBy(d => d.ConsumerEntityId!.Value)
                .Select(g => new { Id = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Id, x => x.Count, cancellationToken);

        var userCounts = ids.Count == 0
            ? new Dictionary<Guid, int>()
            : await dbContext.Users.AsNoTracking()
                .Where(u => u.ConsumerEntityId != null && ids.Contains(u.ConsumerEntityId.Value))
                .GroupBy(u => u.ConsumerEntityId!.Value)
                .Select(g => new { Id = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Id, x => x.Count, cancellationToken);

        var items = rows.Select(x => new ConsumerDto(
            x.Consumer.Id,
            x.Category.Id,
            x.Category.Name,
            x.Category.IsActive,
            x.Consumer.Name,
            x.Consumer.IsActive,
            docCounts.GetValueOrDefault(x.Consumer.Id, 0),
            userCounts.GetValueOrDefault(x.Consumer.Id, 0),
            traceId,
            x.Consumer.NameEn,
            x.Category.NameEn)).ToList();

        return new PagedResult<ConsumerDto>(items, normalizedPage, safePageSize, totalCount, totalPages);
    }

    public async Task<ConsumerDto> CreateConsumerAsync(
        ClaimsPrincipal actorPrincipal,
        CreateConsumerRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);

        var category = await dbContext.ConsumerCategories.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == request.CategoryId, cancellationToken);
        if (category is null || !category.IsActive)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "تصنيف الجهة المحدد غير موجود أو معطّل.",
                messageEn: "The selected consumer category does not exist or is inactive.");
        }

        var trimmedName = request.Name.Trim();
        var upperName = trimmedName.ToUpperInvariant();
        if (await dbContext.ConsumerEntities.AsNoTracking().AnyAsync(c => c.Name.ToUpper() == upperName, cancellationToken))
        {
            throw ApiContractException.Conflict(
                messageAr: "توجد جهة مستهلكة أخرى مسجلة بالاسم نفسه.",
                messageEn: "A consumer entity with this name already exists.");
        }

        var entity = new ConsumerEntityRecord
        {
            Id = Guid.NewGuid(),
            CategoryId = category.Id,
            Name = trimmedName,
            NameEn = ResolveEnglishName(trimmedName, request.NameEn),
            IsActive = true
        };

        dbContext.ConsumerEntities.Add(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "CONSUMER_CREATED",
            "CONSUMER_ENTITY",
            entity.Id,
            "SUCCESS",
            new { entity.Name, entity.NameEn, entity.CategoryId },
            cancellationToken);

        return new ConsumerDto(
            entity.Id,
            category.Id,
            category.Name,
            category.IsActive,
            entity.Name,
            entity.IsActive,
            0,
            0,
            traceId,
            entity.NameEn,
            category.NameEn);
    }

    public async Task<ConsumerDto> UpdateConsumerAsync(
        ClaimsPrincipal actorPrincipal,
        Guid consumerId,
        UpdateConsumerRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.ConsumerEntities.FirstOrDefaultAsync(c => c.Id == consumerId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "الجهة المستهلكة المطلوبة غير موجودة.",
                messageEn: "The requested consumer entity was not found.");
        }

        if (request.CategoryId is not null && request.CategoryId.Value != entity.CategoryId)
        {
            var nextCat = await dbContext.ConsumerCategories.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == request.CategoryId.Value, cancellationToken);
            if (nextCat is null || !nextCat.IsActive)
            {
                throw ApiContractException.UnprocessableEntity(
                    messageAr: "التصنيف المحدد غير موجود أو معطّل.",
                    messageEn: "The target consumer category does not exist or is inactive.");
            }
            entity.CategoryId = nextCat.Id;
        }

        if (request.Name is not null)
        {
            var trimmedName = request.Name.Trim();
            var upperName = trimmedName.ToUpperInvariant();
            if (await dbContext.ConsumerEntities.AsNoTracking().AnyAsync(c => c.Id != consumerId && c.Name.ToUpper() == upperName, cancellationToken))
            {
                throw ApiContractException.Conflict(
                    messageAr: "اسم الجهة المستهلكة مستخدم بالفعل لجهة أخرى.",
                    messageEn: "Another consumer entity already uses this name.");
            }
            entity.Name = trimmedName;
        }

        if (request.NameEn is not null)
        {
            entity.NameEn = request.NameEn.Trim();
        }

        var category = await dbContext.ConsumerCategories.AsNoTracking()
            .FirstAsync(c => c.Id == entity.CategoryId, cancellationToken);

        if (request.IsActive == true && !category.IsActive)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن تفعيل الجهة المستهلكة ما دام تصنيفها معطّلًا.",
                messageEn: "Cannot activate a consumer entity while its category is inactive.");
        }

        var wasActive = entity.IsActive;
        if (request.IsActive is not null && entity.IsActive && !request.IsActive.Value)
        {
            var activeUsers = await dbContext.Users.AsNoTracking()
                .Where(u => u.ConsumerEntityId == consumerId && u.IsActive)
                .OrderBy(u => u.FullName)
                .Select(u => $"{u.FullName} ({u.Username})")
                .ToListAsync(cancellationToken);
            var activeDocs = await dbContext.ApiDocuments.AsNoTracking()
                .Where(d => d.ConsumerEntityId == consumerId && d.State != ArchivedState)
                .ToListAsync(cancellationToken);

            if (activeUsers.Count > 0 || activeDocs.Count > 0)
            {
                var docTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, activeDocs, cancellationToken);
                var depDetails = ReferenceDependencyResolver.Wrap([
                    ReferenceDependencyResolver.BuildGroup("USERS", "مستخدمو الجهة الفعّالون", "Active Linked Users", "UI-15", "المستخدمون", "Users", activeUsers),
                    ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API النشطة", "Active API Documents", "UI-21", "وثائق API", "API Documents", docTitles)
                ]);

                throw ApiContractException.UnprocessableEntity(
                    messageAr: "لا يمكن تعطيل الجهة المستهلكة لارتباطها بالعناصر النشطة الموضحة أدناه (حماية المراجع).",
                    messageEn: "Cannot deactivate consumer entity because it is referenced by the active items listed below.",
                    details: depDetails);
            }
        }

        if (request.IsActive is not null)
        {
            entity.IsActive = request.IsActive.Value;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        var docCount = await dbContext.ApiDocuments.AsNoTracking().CountAsync(d => d.ConsumerEntityId == consumerId, cancellationToken);
        var userCount = await dbContext.Users.AsNoTracking().CountAsync(u => u.ConsumerEntityId == consumerId, cancellationToken);

        var op = wasActive && !entity.IsActive
            ? "CONSUMER_DEACTIVATED"
            : (!wasActive && entity.IsActive ? "CONSUMER_ACTIVATED" : "CONSUMER_UPDATED");

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            op,
            "CONSUMER_ENTITY",
            entity.Id,
            "SUCCESS",
            new { entity.Name, entity.CategoryId, entity.IsActive },
            cancellationToken);

        return new ConsumerDto(
            entity.Id,
            category.Id,
            category.Name,
            category.IsActive,
            entity.Name,
            entity.IsActive,
            docCount,
            userCount,
            traceId,
            entity.NameEn,
            category.NameEn);
    }

    // ========================================================================
    // M04 • API Groups
    // ========================================================================
    public async Task<PagedResult<ApiGroupDto>> GetApiGroupsAsync(
        int? page,
        int? pageSize,
        string? search,
        bool? isActive,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var query = dbContext.ApiGroups.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(g =>
                g.Name.ToLower().Contains(term) ||
                g.NameEn.ToLower().Contains(term) ||
                (g.Description != null && g.Description.ToLower().Contains(term)));
        }
        if (isActive is not null)
        {
            query = query.Where(g => g.IsActive == isActive.Value);
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var (_, safePageSize, totalPages, normalizedPage) = PaginationHelper.Compute(page, pageSize, totalCount);

        var rows = await query
            .OrderBy(g => g.Name)
            .Skip((normalizedPage - 1) * safePageSize)
            .Take(safePageSize)
            .ToListAsync(cancellationToken);

        var ids = rows.Select(r => r.Id).ToList();
        var docCounts = ids.Count == 0
            ? new Dictionary<Guid, int>()
            : await dbContext.ApiDocuments.AsNoTracking()
                .Where(d => ids.Contains(d.ApiGroupId))
                .GroupBy(d => d.ApiGroupId)
                .Select(g => new { Id = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Id, x => x.Count, cancellationToken);

        var items = rows.Select(g => new ApiGroupDto(
            g.Id,
            g.Name,
            g.Description,
            g.IsActive,
            docCounts.GetValueOrDefault(g.Id, 0),
            traceId,
            g.NameEn)).ToList();

        return new PagedResult<ApiGroupDto>(items, normalizedPage, safePageSize, totalCount, totalPages);
    }

    public async Task<ApiGroupDto> CreateApiGroupAsync(
        ClaimsPrincipal actorPrincipal,
        CreateApiGroupRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var trimmedName = request.Name.Trim();
        var upperName = trimmedName.ToUpperInvariant();

        if (await dbContext.ApiGroups.AsNoTracking().AnyAsync(g => g.Name.ToUpper() == upperName, cancellationToken))
        {
            throw ApiContractException.Conflict(
                messageAr: "توجد مجموعة API أخرى مسجلة بالاسم نفسه.",
                messageEn: "An API group with this name already exists.");
        }

        var entity = new ApiGroupEntity
        {
            Id = Guid.NewGuid(),
            Name = trimmedName,
            NameEn = ResolveEnglishName(trimmedName, request.NameEn),
            Description = NormalizeOptionalText(request.Description),
            IsActive = true
        };

        dbContext.ApiGroups.Add(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "API_GROUP_CREATED",
            "API_GROUP",
            entity.Id,
            "SUCCESS",
            new { entity.Name, entity.NameEn, entity.IsActive },
            cancellationToken);

        return new ApiGroupDto(entity.Id, entity.Name, entity.Description, entity.IsActive, 0, traceId, entity.NameEn);
    }

    public async Task<ApiGroupDto> UpdateApiGroupAsync(
        ClaimsPrincipal actorPrincipal,
        Guid groupId,
        UpdateApiGroupRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.ApiGroups.FirstOrDefaultAsync(g => g.Id == groupId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "مجموعة API المطلوبة غير موجودة.",
                messageEn: "The requested API group was not found.");
        }

        if (request.Name is not null || request.Description is not null || request.ClearDescription)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن تعديل بيانات مجموعة واجهات API بعد حفظها؛ يمكنك إنشاء مجموعة جديدة بدلاً من ذلك.",
                messageEn: "API Group details cannot be modified after saving; please create a new API group instead.");
        }

        if (request.NameEn is not null)
        {
            entity.NameEn = request.NameEn.Trim();
        }

        var wasActive = entity.IsActive;
        if (request.IsActive is not null && entity.IsActive && !request.IsActive.Value)
        {
            var activeDocs = await dbContext.ApiDocuments.AsNoTracking()
                .Where(d => d.ApiGroupId == groupId && d.State != ArchivedState)
                .ToListAsync(cancellationToken);
            if (activeDocs.Count > 0)
            {
                var docTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, activeDocs, cancellationToken);
                var depDetails = ReferenceDependencyResolver.Wrap([
                    ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API النشطة ضمن المجموعة", "Active API Documents in Group", "UI-21", "وثائق API", "API Documents", docTitles)
                ]);

                throw ApiContractException.UnprocessableEntity(
                    messageAr: "لا يمكن تعطيل مجموعة API لارتباطها بوثائق API النشطة الموضحة أدناه (حماية المراجع).",
                    messageEn: "Cannot deactivate API group because it is referenced by the active API documents listed below.",
                    details: depDetails);
            }
        }

        if (request.IsActive is not null)
        {
            entity.IsActive = request.IsActive.Value;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        var docCount = await dbContext.ApiDocuments.AsNoTracking()
            .CountAsync(d => d.ApiGroupId == groupId, cancellationToken);

        var op = wasActive && !entity.IsActive
            ? "API_GROUP_DEACTIVATED"
            : (!wasActive && entity.IsActive ? "API_GROUP_ACTIVATED" : "API_GROUP_UPDATED");

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            op,
            "API_GROUP",
            entity.Id,
            "SUCCESS",
            new { entity.Name, entity.NameEn, entity.IsActive },
            cancellationToken);

        return new ApiGroupDto(entity.Id, entity.Name, entity.Description, entity.IsActive, docCount, traceId, entity.NameEn);
    }

    public async Task DeleteCompanySystemAsync(
        ClaimsPrincipal actorPrincipal,
        Guid systemId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.CompanySystems.FirstOrDefaultAsync(s => s.Id == systemId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "نظام الشركة المطلوب غير موجود.",
                messageEn: "The requested company system was not found.");
        }

        var hasInternalProvider = await dbContext.InternalProviderSystems.AsNoTracking()
            .AnyAsync(p => p.CompanySystemId == systemId, cancellationToken);
        var linkedDocs = await dbContext.ApiDocuments.AsNoTracking()
            .Where(d => d.ConsumerCompanySystemId == systemId || d.ProviderInternalSystemId == systemId)
            .ToListAsync(cancellationToken);

        if (linkedDocs.Count > 0)
        {
            var docTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, linkedDocs, cancellationToken);
            var depDetails = ReferenceDependencyResolver.Wrap([
                hasInternalProvider
                    ? ReferenceDependencyResolver.BuildGroup("INTERNAL_PROVIDERS", "سجل المزوّد الداخلي", "Internal Provider Registration", "UI-03", "الأنظمة المزودة", "Provider Systems", [entity.Name])
                    : null,
                ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API المرتبطة بنظام الشركة", "Linked API Documents", "UI-21", "وثائق API", "API Documents", docTitles)
            ]);

            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن حذف نظام الشركة لارتباطه بوثائق API الموضحة أدناه.",
                messageEn: "Cannot delete company system because it is linked to the API documents listed below.",
                details: depDetails);
        }

        var internalProviders = await dbContext.InternalProviderSystems
            .Where(p => p.CompanySystemId == systemId)
            .ToListAsync(cancellationToken);
        if (internalProviders.Count > 0)
        {
            dbContext.InternalProviderSystems.RemoveRange(internalProviders);
        }

        dbContext.CompanySystems.Remove(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "COMPANY_SYSTEM_DELETED",
            "COMPANY_SYSTEM",
            systemId,
            "SUCCESS",
            new { entity.Name },
            cancellationToken);
    }

    public async Task DeleteApiGroupAsync(
        ClaimsPrincipal actorPrincipal,
        Guid groupId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.ApiGroups.FirstOrDefaultAsync(g => g.Id == groupId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "مجموعة واجهات API المطلوبة غير موجودة.",
                messageEn: "The requested API group was not found.");
        }

        var linkedDocs = await dbContext.ApiDocuments.AsNoTracking()
            .Where(d => d.ApiGroupId == groupId)
            .ToListAsync(cancellationToken);

        if (linkedDocs.Count > 0)
        {
            var docTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, linkedDocs, cancellationToken);
            var depDetails = ReferenceDependencyResolver.Wrap([
                ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API المصنفة ضمن المجموعة", "Linked API Documents", "UI-21", "وثائق API", "API Documents", docTitles)
            ]);

            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن حذف مجموعة واجهات API لارتباطها بوثائق API الموضحة أدناه.",
                messageEn: "Cannot delete API group because it is linked to the API documents listed below.",
                details: depDetails);
        }

        dbContext.ApiGroups.Remove(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "API_GROUP_DELETED",
            "API_GROUP",
            groupId,
            "SUCCESS",
            new { entity.Name },
            cancellationToken);
    }

    public async Task DeleteConsumerCategoryAsync(
        ClaimsPrincipal actorPrincipal,
        Guid categoryId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.ConsumerCategories.FirstOrDefaultAsync(c => c.Id == categoryId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "تصنيف الجهات المطلوب غير موجود.",
                messageEn: "The requested consumer category was not found.");
        }

        var linkedConsumers = await dbContext.ConsumerEntities.AsNoTracking()
            .Where(ce => ce.CategoryId == categoryId)
            .OrderBy(ce => ce.Name)
            .Select(ce => ce.Name)
            .ToListAsync(cancellationToken);
        if (linkedConsumers.Count > 0)
        {
            var depDetails = ReferenceDependencyResolver.Wrap([
                ReferenceDependencyResolver.BuildGroup("CONSUMERS", "الجهات المستهلكة المرتبطة بالتصنيف", "Linked Consumer Entities", "UI-02", "الجهات المستهلكة", "Consumer Entities", linkedConsumers)
            ]);

            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن حذف التصنيف لاحتوائه على الجهات المستهلكة الموضحة أدناه.",
                messageEn: "Cannot delete consumer category because it contains the consumer entities listed below.",
                details: depDetails);
        }

        dbContext.ConsumerCategories.Remove(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "CONSUMER_CATEGORY_DELETED",
            "CONSUMER_CATEGORY",
            categoryId,
            "SUCCESS",
            new { entity.Name },
            cancellationToken);
    }

    public async Task DeleteConsumerAsync(
        ClaimsPrincipal actorPrincipal,
        Guid consumerId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.ConsumerEntities.FirstOrDefaultAsync(c => c.Id == consumerId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "الجهة المستهلكة المطلوبة غير موجودة.",
                messageEn: "The requested consumer entity was not found.");
        }

        var linkedDocs = await dbContext.ApiDocuments.AsNoTracking()
            .Where(d => d.ConsumerEntityId == consumerId)
            .ToListAsync(cancellationToken);
        var linkedUsers = await dbContext.Users.AsNoTracking()
            .Where(u => u.ConsumerEntityId == consumerId)
            .OrderBy(u => u.FullName)
            .Select(u => $"{u.FullName} ({u.Username})")
            .ToListAsync(cancellationToken);

        if (linkedDocs.Count > 0 || linkedUsers.Count > 0)
        {
            var docTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, linkedDocs, cancellationToken);
            var depDetails = ReferenceDependencyResolver.Wrap([
                ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API المرتبطة بالجهة", "Linked API Documents", "UI-21", "وثائق API", "API Documents", docTitles),
                ReferenceDependencyResolver.BuildGroup("USERS", "المستخدمون المرتبطون بالجهة", "Linked User Accounts", "UI-15", "المستخدمون", "Users", linkedUsers)
            ]);

            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن حذف الجهة المستهلكة لارتباطها بالعناصر الموضحة أدناه.",
                messageEn: "Cannot delete consumer entity because it is linked to the items listed below.",
                details: depDetails);
        }

        dbContext.ConsumerEntities.Remove(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "CONSUMER_DELETED",
            "CONSUMER_ENTITY",
            consumerId,
            "SUCCESS",
            new { entity.Name },
            cancellationToken);
    }

    public async Task DeleteInternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        Guid providerId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.InternalProviderSystems.FirstOrDefaultAsync(p => p.Id == providerId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "سجل المزوّد الداخلي غير موجود.",
                messageEn: "The requested internal provider record was not found.");
        }

        var linkedDocs = await dbContext.ApiDocuments.AsNoTracking()
            .Where(d => d.ProviderInternalSystemId == entity.CompanySystemId)
            .ToListAsync(cancellationToken);
        if (linkedDocs.Count > 0)
        {
            var docTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, linkedDocs, cancellationToken);
            var depDetails = ReferenceDependencyResolver.Wrap([
                ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API المرتبطة بالمزوّد الداخلي", "Linked API Documents", "UI-21", "وثائق API", "API Documents", docTitles)
            ]);

            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن حذف المزوّد الداخلي لارتباطه بوثائق API الموضحة أدناه.",
                messageEn: "Cannot delete internal provider because it is linked to the API documents listed below.",
                details: depDetails);
        }

        dbContext.InternalProviderSystems.Remove(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "INTERNAL_PROVIDER_DELETED",
            "INTERNAL_PROVIDER",
            providerId,
            "SUCCESS",
            new { entity.CompanySystemId },
            cancellationToken);
    }

    public async Task DeleteExternalProviderAsync(
        ClaimsPrincipal actorPrincipal,
        Guid providerId,
        CancellationToken cancellationToken = default)
    {
        var actor = await serverAuthorization.RequireActiveAuthenticatedUserAsync(actorPrincipal, cancellationToken);
        var entity = await dbContext.ExternalProviderSystems.FirstOrDefaultAsync(p => p.Id == providerId, cancellationToken);
        if (entity is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "سجل المزوّد الخارجي غير موجود.",
                messageEn: "The requested external provider record was not found.");
        }

        var linkedDocs = await dbContext.ApiDocuments.AsNoTracking()
            .Where(d => d.ProviderExternalSystemId == providerId)
            .ToListAsync(cancellationToken);
        if (linkedDocs.Count > 0)
        {
            var docTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, linkedDocs, cancellationToken);
            var depDetails = ReferenceDependencyResolver.Wrap([
                ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API المرتبطة بالمزوّد الخارجي", "Linked API Documents", "UI-21", "وثائق API", "API Documents", docTitles)
            ]);

            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن حذف المزوّد الخارجي لارتباطه بوثائق API الموضحة أدناه.",
                messageEn: "Cannot delete external provider because it is linked to the API documents listed below.",
                details: depDetails);
        }

        dbContext.ExternalProviderSystems.Remove(entity);
        await dbContext.SaveChangesAsync(cancellationToken);

        await serverAuthorization.WriteAuditEventAsync(
            actor.Id,
            "EXTERNAL_PROVIDER_DELETED",
            "EXTERNAL_PROVIDER",
            providerId,
            "SUCCESS",
            new { entity.Name },
            cancellationToken);
    }

    // ========================================================================
    // Helpers
    // ========================================================================
    private async Task<List<CompanySystemDto>> BuildCompanySystemDtosAsync(
        IReadOnlyList<CompanySystemEntity> systems,
        string traceId,
        CancellationToken cancellationToken)
    {
        if (systems.Count == 0)
        {
            return [];
        }

        var systemIds = systems.Select(s => s.Id).ToList();

        var internalProviderSystemIds = await dbContext.InternalProviderSystems.AsNoTracking()
            .Where(ip => systemIds.Contains(ip.CompanySystemId))
            .Select(ip => ip.CompanySystemId)
            .ToHashSetAsync(cancellationToken);

        var providerDocCountsBySystem = await dbContext.ApiDocuments.AsNoTracking()
            .Where(d => d.ProviderInternalSystemId != null && systemIds.Contains(d.ProviderInternalSystemId.Value))
            .GroupBy(d => d.ProviderInternalSystemId!.Value)
            .Select(g => new { SystemId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.SystemId, x => x.Count, cancellationToken);

        var consumerDocCountsBySystem = await dbContext.ApiDocuments.AsNoTracking()
            .Where(d => d.ConsumerCompanySystemId != null && systemIds.Contains(d.ConsumerCompanySystemId.Value))
            .GroupBy(d => d.ConsumerCompanySystemId!.Value)
            .Select(g => new { SystemId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.SystemId, x => x.Count, cancellationToken);

        return systems.Select(sys =>
        {
            var provDocs = providerDocCountsBySystem.GetValueOrDefault(sys.Id, 0);
            var consDocs = consumerDocCountsBySystem.GetValueOrDefault(sys.Id, 0);
            var isRegisteredProvider = internalProviderSystemIds.Contains(sys.Id);

            var computedUsage = (provDocs > 0, consDocs > 0) switch
            {
                (true, true) => CompanySystemUsageTypes.Both,
                (true, false) => CompanySystemUsageTypes.Provider,
                (false, true) => CompanySystemUsageTypes.Consumer,
                _ => CompanySystemUsageTypes.None
            };

            return new CompanySystemDto(
                sys.Id,
                sys.Name,
                sys.Description,
                sys.IsActive,
                computedUsage,
                isRegisteredProvider,
                provDocs,
                consDocs,
                traceId,
                sys.NameEn);
        }).ToList();
    }

    private static string? NormalizeOptionalText(string? value)
        => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static string ResolveEnglishName(string primaryName, string? explicitNameEn)
        => !string.IsNullOrWhiteSpace(explicitNameEn)
            ? explicitNameEn.Trim()
            : (!primaryName.Any(ch => ch is >= '\u0600' and <= '\u06FF') ? primaryName : string.Empty);
}
