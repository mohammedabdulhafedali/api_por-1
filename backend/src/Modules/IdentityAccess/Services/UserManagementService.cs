using System.Security.Claims;
using ApiGovernance.Modules.IdentityAccess.Configuration;
using ApiGovernance.Modules.IdentityAccess.Contracts;
using ApiGovernance.Modules.IdentityAccess.Identity;
using ApiGovernance.Shared.Contracts;
using ApiGovernance.Shared.Persistence;
using ApiGovernance.Shared.Persistence.Entities;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace ApiGovernance.Modules.IdentityAccess.Services;

public interface IUserManagementService
{
    Task<PagedUsersResponse> GetUsersAsync(
        ClaimsPrincipal actorPrincipal,
        int page,
        int pageSize,
        string? search,
        bool? isActive,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<UserSummaryDto> CreateUserAsync(
        ClaimsPrincipal actorPrincipal,
        CreateUserRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task<UserSummaryDto> UpdateUserAsync(
        ClaimsPrincipal actorPrincipal,
        Guid targetUserId,
        UpdateUserRequest request,
        string traceId,
        CancellationToken cancellationToken = default);

    Task DeleteUserAsync(
        ClaimsPrincipal actorPrincipal,
        Guid targetUserId,
        CancellationToken cancellationToken = default);
}

/// <summary>
/// Implements Task I02 MVP user lifecycle operations (list, create, edit, activate/deactivate)
/// backed by existing PostgreSQL 'users' table with strict ADR-01 permission checks,
/// immediate session revocation upon deactivation, and OP-01 audit events.
/// </summary>
public sealed class UserManagementService(
    ApiGovernanceDbContext dbContext,
    UserManager<UserEntity> userManager,
    ISessionRevocationService sessionRevocationService,
    IAuthTokenDeliveryChannel tokenDeliveryChannel,
    IdentityAccessAuthorizationHelper authHelper,
    IOptions<AuthenticationPolicyOptions> policyOptions) : IUserManagementService
{
    private readonly AuthenticationPolicyOptions _policy = policyOptions.Value;

    public async Task<PagedUsersResponse> GetUsersAsync(
        ClaimsPrincipal actorPrincipal,
        int page,
        int pageSize,
        string? search,
        bool? isActive,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        await authHelper.RequireGeneralPermissionAsync(
            actorPrincipal,
            UserPermissionCodes.UsersView,
            "USERS_LIST_DENIED",
            cancellationToken: cancellationToken);

        var safePage = Math.Max(1, page);
        var safePageSize = Math.Clamp(pageSize, 1, 100);

        var query = dbContext.Users.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(u =>
                u.FullName.ToLower().Contains(term) ||
                u.FullNameEn.ToLower().Contains(term) ||
                u.Username.ToLower().Contains(term) ||
                u.Email.ToLower().Contains(term));
        }

        if (isActive is not null)
        {
            query = query.Where(u => u.IsActive == isActive.Value);
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var totalPages = Math.Max(1, (int)Math.Ceiling(totalCount / (double)safePageSize));
        var normalizedPage = Math.Min(safePage, totalPages);

        var users = await query
            .OrderByDescending(u => u.CreatedAt)
            .ThenBy(u => u.FullName)
            .Skip((normalizedPage - 1) * safePageSize)
            .Take(safePageSize)
            .ToListAsync(cancellationToken);

        var rolesMap = await authHelper.ResolveRolesAndEffectivePermissionsBatchAsync(
            users.Select(u => u.Id).ToList(),
            cancellationToken);

        var now = DateTimeOffset.UtcNow;
        var items = users.Select(u => MapToSummaryDto(u, rolesMap[u.Id].Roles, traceId, now)).ToList();

        return new PagedUsersResponse(
            Items: items,
            Page: normalizedPage,
            PageSize: safePageSize,
            TotalCount: totalCount,
            TotalPages: totalPages,
            TraceId: traceId);
    }

    public async Task<UserSummaryDto> CreateUserAsync(
        ClaimsPrincipal actorPrincipal,
        CreateUserRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await authHelper.RequireGeneralPermissionAsync(
            actorPrincipal,
            UserPermissionCodes.UsersCreate,
            "USER_CREATE_DENIED",
            cancellationToken: cancellationToken);

        if (request.TriggerActivationToken)
        {
            await authHelper.RequireGeneralPermissionAsync(
                actorPrincipal,
                UserPermissionCodes.UsersPasswordReset,
                "USER_CREATE_ACTIVATION_DENIED",
                cancellationToken: cancellationToken);
        }

        var distinctRoleIds = (request.RoleIds ?? []).Distinct().ToList();
        var validatedRoles = new List<RoleEntity>();
        if (distinctRoleIds.Count > 0)
        {
            await authHelper.RequireGeneralPermissionAsync(
                actorPrincipal,
                UserPermissionCodes.UsersAssignRoles,
                "USER_CREATE_ROLES_DENIED",
                cancellationToken: cancellationToken);

            validatedRoles = await dbContext.Roles.AsNoTracking()
                .Where(r => distinctRoleIds.Contains(r.Id))
                .ToListAsync(cancellationToken);

            if (validatedRoles.Count != distinctRoleIds.Count || validatedRoles.Any(r => !r.IsActive))
            {
                throw ApiContractException.UnprocessableEntity(
                    messageAr: "أحد الأدوار المحددة غير موجود أو معطّل.",
                    messageEn: "One or more selected roles do not exist or are inactive.");
            }
        }

        var email = request.Email.Trim();
        var normalizedEmail = userManager.NormalizeEmail(email) ?? email.ToUpperInvariant();

        var emailExists = await dbContext.Users.AsNoTracking()
            .AnyAsync(u => u.NormalizedEmail == normalizedEmail, cancellationToken);
        if (emailExists)
        {
            throw ApiContractException.Conflict(
                messageAr: "يوجد حساب مستخدم مسجل مسبقًا بهذا البريد الإلكتروني.",
                messageEn: "A user account with this email address already exists.");
        }

        var userId = Guid.NewGuid();
        var hasExplicitUsername = !string.IsNullOrWhiteSpace(request.Username);
        var username = hasExplicitUsername
            ? request.Username!.Trim()
            : PlatformUserStore.DeriveDefaultUsername(email, userId);
        var normalizedUsername = userManager.NormalizeName(username) ?? username.ToUpperInvariant();

        var usernameExists = await dbContext.Users.AsNoTracking()
            .AnyAsync(u => u.NormalizedUsername == normalizedUsername, cancellationToken);
        if (usernameExists)
        {
            if (hasExplicitUsername)
            {
                throw ApiContractException.Conflict(
                    messageAr: "يوجد حساب مستخدم مسجل مسبقًا باسم المستخدم هذا.",
                    messageEn: "A user account with this username already exists.");
            }

            username = $"{username}-{userId.ToString("N")[..6]}";
            if (username.Length > 100)
            {
                username = username[..100];
            }
            normalizedUsername = userManager.NormalizeName(username) ?? username.ToUpperInvariant();
        }

        await ValidateConsumerEntityIfProvidedAsync(request.ConsumerEntityId, cancellationToken);

        var trimmedFullName = request.FullName.Trim();
        var resolvedFullNameEn = !string.IsNullOrWhiteSpace(request.FullNameEn)
            ? request.FullNameEn.Trim()
            : (!trimmedFullName.Any(ch => ch is >= '\u0600' and <= '\u06FF') ? trimmedFullName : string.Empty);

        var user = new UserEntity
        {
            Id = userId,
            FullName = trimmedFullName,
            FullNameEn = resolvedFullNameEn,
            Username = username,
            NormalizedUsername = normalizedUsername,
            Email = email,
            NormalizedEmail = normalizedEmail,
            PasswordHash = null, // New account requires owner activation via single-use token (04_Authentication.md)
            SecurityStamp = Guid.NewGuid().ToString("N"),
            ConcurrencyStamp = Guid.NewGuid().ToString("N"),
            LockoutEnabled = true,
            IsActive = true,
            ConsumerEntityId = request.ConsumerEntityId,
            CreatedAt = DateTimeOffset.UtcNow
        };

        var hasInitialPassword = !string.IsNullOrEmpty(request.InitialPassword);
        var createResult = hasInitialPassword
            ? await userManager.CreateAsync(user, request.InitialPassword!)
            : await userManager.CreateAsync(user);
        if (!createResult.Succeeded)
        {
            if (hasInitialPassword)
            {
                var errors = string.Join("; ", createResult.Errors.Select(e => e.Description));
                throw ApiContractException.UnprocessableEntity(
                    messageAr: $"كلمة المرور الأولية لا تستوفي سياسة الأمان: {errors}",
                    messageEn: $"Initial password does not meet security policy: {errors}");
            }

            throw ApiContractException.Conflict(
                messageAr: "تعذر إنشاء حساب المستخدم لتعارض بياناته مع حساب قائم.",
                messageEn: "Unable to create user account due to a conflicting record.");
        }

        if (distinctRoleIds.Count > 0)
        {
            foreach (var roleId in distinctRoleIds)
            {
                dbContext.UserRoles.Add(new UserRoleEntity
                {
                    Id = Guid.NewGuid(),
                    UserId = user.Id,
                    RoleId = roleId
                });
            }
            await dbContext.SaveChangesAsync(cancellationToken);
        }

        await authHelper.WriteAuditEventAsync(
            actorUserId: actor.Id,
            operation: "USER_CREATED",
            resourceKind: "USER",
            resourceId: user.Id,
            result: "SUCCESS",
            summary: new
            {
                isActive = user.IsActive,
                isActivated = false,
                hasConsumerScope = user.ConsumerEntityId is not null,
                triggerActivationToken = request.TriggerActivationToken,
                assignedRoleIds = distinctRoleIds
            },
            cancellationToken);

        if (request.TriggerActivationToken)
        {
            var token = await userManager.GeneratePasswordResetTokenAsync(user);
            var expiresAt = DateTimeOffset.UtcNow.AddMinutes(Math.Max(1, _policy.ResetTokenLifespanMinutes));

            await tokenDeliveryChannel.DeliverPasswordResetTokenAsync(
                new AuthTokenDeliveryContext(
                    TargetUserId: user.Id,
                    TargetEmail: user.Email,
                    TargetFullName: user.FullName,
                    Purpose: "ACCOUNT_ACTIVATION",
                    SingleUseToken: token,
                    ExpiresAtUtc: expiresAt,
                    InitiatedByUserId: actor.Id),
                cancellationToken);

            await authHelper.WriteAuditEventAsync(
                actorUserId: actor.Id,
                operation: "AUTH_PASSWORD_RESET_INITIATED",
                resourceKind: "USER",
                resourceId: user.Id,
                result: "SUCCESS",
                summary: new { purpose = "ACCOUNT_ACTIVATION", deliveryChannel = tokenDeliveryChannel.ChannelCode },
                cancellationToken);
        }

        var assignedRoleSummaries = validatedRoles
            .OrderBy(r => r.Name)
            .Select(r => new RoleSummaryDto(r.Id, r.Name, r.NameEn))
            .ToList();

        return MapToSummaryDto(user, assignedRoleSummaries, traceId, DateTimeOffset.UtcNow);
    }

    public async Task<UserSummaryDto> UpdateUserAsync(
        ClaimsPrincipal actorPrincipal,
        Guid targetUserId,
        UpdateUserRequest request,
        string traceId,
        CancellationToken cancellationToken = default)
    {
        var actor = await authHelper.RequireGeneralPermissionAsync(
            actorPrincipal,
            UserPermissionCodes.UsersEdit,
            "USER_EDIT_DENIED",
            targetResourceId: targetUserId,
            cancellationToken: cancellationToken);

        var targetUser = await dbContext.Users.FirstOrDefaultAsync(u => u.Id == targetUserId, cancellationToken);
        if (targetUser is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "حساب المستخدم المطلوب غير موجود.",
                messageEn: "Target user account was not found.");
        }

        if (request.ConsumerEntityId is not null)
        {
            await ValidateConsumerEntityIfProvidedAsync(request.ConsumerEntityId, cancellationToken);
        }

        var wasActive = targetUser.IsActive;
        var deactivating = wasActive && request.IsActive == false;
        var reactivating = !wasActive && request.IsActive == true;

        if (deactivating)
        {
            if (actor.Id == targetUser.Id)
            {
                throw ApiContractException.UnprocessableEntity(
                    messageAr: "لا يمكنك تعطيل حسابك النشط الحالي.",
                    messageEn: "You cannot deactivate your own active account.");
            }

            // Prevent locking out the entire platform by deactivating the last active account with users.edit
            var hasAnotherActiveAdmin = await HasAnotherActiveUserWithPermissionAsync(
                excludedUserId: targetUser.Id,
                permissionCode: UserPermissionCodes.UsersEdit,
                cancellationToken);

            if (!hasAnotherActiveAdmin)
            {
                throw ApiContractException.UnprocessableEntity(
                    messageAr: "لا يمكن تعطيل آخر حساب فعّال يملك صلاحية إدارة المستخدمين.",
                    messageEn: "Cannot deactivate the last active user holding user-management permission.");
            }
        }

        if (request.FullName is not null)
        {
            targetUser.FullName = request.FullName.Trim();
        }

        if (request.FullNameEn is not null)
        {
            targetUser.FullNameEn = request.FullNameEn.Trim();
        }

        if (!string.IsNullOrWhiteSpace(request.Username))
        {
            var nextUsername = request.Username.Trim();
            var nextNormalizedUsername = userManager.NormalizeName(nextUsername) ?? nextUsername.ToUpperInvariant();
            if (!string.Equals(targetUser.NormalizedUsername, nextNormalizedUsername, StringComparison.Ordinal))
            {
                var exists = await dbContext.Users.AsNoTracking()
                    .AnyAsync(u => u.Id != targetUser.Id && u.NormalizedUsername == nextNormalizedUsername, cancellationToken);
                if (exists)
                {
                    throw ApiContractException.Conflict(
                        messageAr: "يوجد حساب مستخدم آخر مسجل باسم المستخدم هذا.",
                        messageEn: "Another user account with this username already exists.");
                }

                targetUser.Username = nextUsername;
                targetUser.NormalizedUsername = nextNormalizedUsername;
            }
        }

        if (request.ClearConsumerEntity)
        {
            targetUser.ConsumerEntityId = null;
        }
        else if (request.ConsumerEntityId is not null)
        {
            targetUser.ConsumerEntityId = request.ConsumerEntityId;
        }

        if (request.IsActive is not null)
        {
            targetUser.IsActive = request.IsActive.Value;
        }

        var updateResult = await userManager.UpdateAsync(targetUser);
        if (!updateResult.Succeeded)
        {
            throw ApiContractException.Conflict(
                messageAr: "تعذر تحديث بيانات المستخدم بسبب تعارض متزامن.",
                messageEn: "Unable to update user due to a concurrent modification.");
        }

        if (deactivating)
        {
            await userManager.UpdateSecurityStampAsync(targetUser);
            await sessionRevocationService.RevokeAllUserSessionsAsync(targetUser.Id, cancellationToken);
        }

        var operation = deactivating
            ? "USER_DEACTIVATED"
            : reactivating
                ? "USER_ACTIVATED"
                : "USER_UPDATED";

        await authHelper.WriteAuditEventAsync(
            actorUserId: actor.Id,
            operation: operation,
            resourceKind: "USER",
            resourceId: targetUser.Id,
            result: "SUCCESS",
            summary: new
            {
                isActive = targetUser.IsActive,
                sessionsRevoked = deactivating,
                consumerScopeChanged = request.ClearConsumerEntity || request.ConsumerEntityId is not null
            },
            cancellationToken);

        var (roles, _) = await authHelper.ResolveRolesAndEffectivePermissionsAsync(targetUser.Id, cancellationToken);
        return MapToSummaryDto(targetUser, roles, traceId, DateTimeOffset.UtcNow);
    }

    public async Task DeleteUserAsync(
        ClaimsPrincipal actorPrincipal,
        Guid targetUserId,
        CancellationToken cancellationToken = default)
    {
        var actor = await authHelper.RequireGeneralPermissionAsync(
            actorPrincipal,
            UserPermissionCodes.UsersDelete,
            "USER_DELETE_DENIED",
            targetResourceId: targetUserId,
            cancellationToken: cancellationToken);

        var targetUser = await dbContext.Users.FirstOrDefaultAsync(u => u.Id == targetUserId, cancellationToken);
        if (targetUser is null)
        {
            throw ApiContractException.NotFound(
                messageAr: "حساب المستخدم المطلوب غير موجود.",
                messageEn: "Target user account was not found.");
        }

        if (actor.Id == targetUser.Id)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكنك حذف حسابك النشط الحالي.",
                messageEn: "You cannot delete your own active account.");
        }

        var hasAnotherActiveAdmin = await HasAnotherActiveUserWithPermissionAsync(
            excludedUserId: targetUser.Id,
            permissionCode: UserPermissionCodes.UsersEdit,
            cancellationToken);
        if (!hasAnotherActiveAdmin)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن حذف آخر حساب فعّال يملك صلاحية إدارة المستخدمين.",
                messageEn: "Cannot delete the last active user holding user-management permission.");
        }

        var createdDocs = await dbContext.ApiDocuments.AsNoTracking()
            .Where(d => d.CreatedBy == targetUserId)
            .ToListAsync(cancellationToken);
        var devDocIds = await dbContext.DocumentDevelopers.AsNoTracking()
            .Where(dd => dd.UserId == targetUserId)
            .Select(dd => dd.DocumentId)
            .Distinct()
            .ToListAsync(cancellationToken);
        var aclDocIds = await dbContext.DocumentUserPermissions.AsNoTracking()
            .Where(d => d.UserId == targetUserId)
            .Select(d => d.DocumentId)
            .Distinct()
            .ToListAsync(cancellationToken);

        var allLinkedDocIds = createdDocs.Select(d => d.Id)
            .Concat(devDocIds)
            .Concat(aclDocIds)
            .Distinct()
            .ToList();
        var allLinkedDocs = allLinkedDocIds.Count == 0
            ? []
            : await dbContext.ApiDocuments.AsNoTracking()
                .Where(d => allLinkedDocIds.Contains(d.Id))
                .ToListAsync(cancellationToken);
        var linkedDocTitles = await ReferenceDependencyResolver.FormatDocumentTitlesAsync(dbContext, allLinkedDocs, cancellationToken);

        var linkedIntCodes = await (
            from i in dbContext.Integrations.AsNoTracking()
            where i.CreatedBy == targetUserId ||
                  dbContext.IntegrationDevelopers.Any(idv => idv.IntegrationId == i.Id && idv.UserId == targetUserId)
            orderby i.CreatedAt descending
            select i.ReferenceCode)
            .ToListAsync(cancellationToken);

        var revCount = await dbContext.DocumentRevisions.AsNoTracking().CountAsync(r => r.CreatedBy == targetUserId, cancellationToken);
        var fileCount = await dbContext.RevisionFiles.AsNoTracking().CountAsync(rf => rf.UploadedBy == targetUserId, cancellationToken);
        var crCount = await dbContext.ChangeRequests.AsNoTracking().CountAsync(cr => cr.RequestedBy == targetUserId, cancellationToken);
        var wfRunCount = await dbContext.WorkflowRuns.AsNoTracking().CountAsync(wr => wr.SubmittedBy == targetUserId, cancellationToken);
        var wfDecCount = await dbContext.WorkflowDecisions.AsNoTracking().CountAsync(wd => wd.ActorUserId == targetUserId, cancellationToken);
        var pubCount = await dbContext.Publications.AsNoTracking().CountAsync(p => p.PublishedBy == targetUserId, cancellationToken);
        var usageCount = await dbContext.ConsumerVersionUsage.AsNoTracking().CountAsync(c => c.AssignedBy == targetUserId, cancellationToken);
        var relHistCount = await dbContext.ReleaseHistoryEvents.AsNoTracking().CountAsync(r => r.ActorUserId == targetUserId, cancellationToken);
        var wordCount = await dbContext.WordDerivativeRecords.AsNoTracking().CountAsync(w => w.CreatedBy == targetUserId, cancellationToken);

        var txBullets = new List<string>();
        if (revCount > 0) txBullets.Add($"Revisions ({revCount})");
        if (fileCount > 0) txBullets.Add($"Uploaded Files ({fileCount})");
        if (crCount > 0) txBullets.Add($"Change Requests ({crCount})");
        if (wfRunCount + wfDecCount > 0) txBullets.Add($"Workflow Submissions/Decisions ({wfRunCount + wfDecCount})");
        if (pubCount + usageCount + relHistCount > 0) txBullets.Add($"Publications/Releases ({pubCount + usageCount + relHistCount})");
        if (wordCount > 0) txBullets.Add($"Word Derivatives ({wordCount})");

        var auditOpsCount = await dbContext.AuditEvents.AsNoTracking()
            .CountAsync(a => a.ActorUserId == targetUserId, cancellationToken);
        var auditSample = auditOpsCount == 0
            ? []
            : await dbContext.AuditEvents.AsNoTracking()
                .Where(a => a.ActorUserId == targetUserId)
                .OrderByDescending(a => a.RecordedAt)
                .Take(5)
                .Select(a => $"{a.Operation} ({a.RecordedAt:yyyy-MM-dd HH:mm})")
                .ToListAsync(cancellationToken);

        if (linkedDocTitles.Count > 0 || linkedIntCodes.Count > 0 || txBullets.Count > 0 || auditOpsCount > 0)
        {
            var depDetails = ReferenceDependencyResolver.Wrap([
                ReferenceDependencyResolver.BuildGroup("API_DOCUMENTS", "وثائق API المرتبطة (إنشاء / مطور / صلاحية)", "Linked API Documents (Creator / Developer / ACL)", "UI-21", "وثائق API", "API Documents", linkedDocTitles),
                ReferenceDependencyResolver.BuildGroup("INTEGRATIONS", "التكاملات المرتبطة", "Linked Integrations", "UI-22", "التكاملات", "Integrations", linkedIntCodes),
                ReferenceDependencyResolver.BuildGroup("TRANSACTIONS", "المعاملات والملفات والاعتمادات المسجلة", "Recorded Revisions, Files & Workflow Actions", "UI-22", "التكاملات", "Integrations", txBullets),
                ReferenceDependencyResolver.BuildGroup("AUDIT_EVENTS", "سجلات التدقيق التاريخية غير القابلة للحذف (OP-01)", "Immutable Audit Trail Events (OP-01)", "UI-16", "سجل التدقيق", "Audit Log", auditSample, auditOpsCount)
            ]);

            throw ApiContractException.UnprocessableEntity(
                messageAr: "لا يمكن حذف حساب المستخدم لارتباطه بالعناصر والسجلات الموضحة أدناه؛ يمكنك تعطيل الحساب بدلًا من حذفه.",
                messageEn: "Cannot delete user account because it is referenced by the items and immutable records listed below; deactivate the account instead.",
                details: depDetails);
        }

        await using var tx = await dbContext.Database.BeginTransactionAsync(cancellationToken);

        var sessions = await dbContext.AuthSessions.Where(s => s.UserId == targetUserId).ToListAsync(cancellationToken);
        if (sessions.Count > 0) dbContext.AuthSessions.RemoveRange(sessions);

        var roles = await dbContext.UserRoles.Where(r => r.UserId == targetUserId).ToListAsync(cancellationToken);
        if (roles.Count > 0) dbContext.UserRoles.RemoveRange(roles);

        var overrides = await dbContext.UserPermissionOverrides.Where(o => o.UserId == targetUserId).ToListAsync(cancellationToken);
        if (overrides.Count > 0) dbContext.UserPermissionOverrides.RemoveRange(overrides);

        var notifications = await dbContext.Notifications.Where(n => n.UserId == targetUserId).ToListAsync(cancellationToken);
        if (notifications.Count > 0) dbContext.Notifications.RemoveRange(notifications);

        dbContext.Users.Remove(targetUser);
        await dbContext.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        await authHelper.WriteAuditEventAsync(
            actorUserId: actor.Id,
            operation: "USER_DELETED",
            resourceKind: "USER",
            resourceId: targetUser.Id,
            result: "SUCCESS",
            summary: new { targetUser.FullName, targetUser.Email },
            cancellationToken);
    }

    private async Task ValidateConsumerEntityIfProvidedAsync(
        Guid? consumerEntityId,
        CancellationToken cancellationToken)
    {
        if (consumerEntityId is null)
        {
            return;
        }

        var entity = await dbContext.ConsumerEntities.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == consumerEntityId.Value, cancellationToken);
        if (entity is null || !entity.IsActive)
        {
            throw ApiContractException.UnprocessableEntity(
                messageAr: "الجهة المستهلكة المحددة غير موجودة أو غير فعّالة.",
                messageEn: "The specified consumer entity does not exist or is inactive.");
        }
    }

    private async Task<bool> HasAnotherActiveUserWithPermissionAsync(
        Guid excludedUserId,
        string permissionCode,
        CancellationToken cancellationToken)
    {
        var activeCandidateIds = await dbContext.Users.AsNoTracking()
            .Where(u => u.Id != excludedUserId && u.IsActive && u.PasswordHash != null)
            .Select(u => u.Id)
            .ToListAsync(cancellationToken);

        if (activeCandidateIds.Count == 0)
        {
            return false;
        }

        var resolved = await authHelper.ResolveRolesAndEffectivePermissionsBatchAsync(
            activeCandidateIds,
            cancellationToken);

        return resolved.Values.Any(v =>
            v.Permissions.Contains(permissionCode, StringComparer.OrdinalIgnoreCase));
    }

    private static UserSummaryDto MapToSummaryDto(
        UserEntity user,
        IReadOnlyList<RoleSummaryDto> roles,
        string traceId,
        DateTimeOffset now)
    {
        var isLockedOut = user.LockoutEnd is not null && user.LockoutEnd > now;
        return new UserSummaryDto(
            Id: user.Id,
            FullName: user.FullName,
            Email: user.Email,
            IsActive: user.IsActive,
            IsActivated: !string.IsNullOrEmpty(user.PasswordHash),
            IsLockedOut: isLockedOut,
            LockoutEnd: isLockedOut ? user.LockoutEnd : null,
            ConsumerEntityId: user.ConsumerEntityId,
            CreatedAt: user.CreatedAt,
            Roles: roles,
            TraceId: traceId,
            Username: user.Username,
            FullNameEn: user.FullNameEn);
    }
}

