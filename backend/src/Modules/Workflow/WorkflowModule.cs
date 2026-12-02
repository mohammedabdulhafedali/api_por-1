using ApiGovernance.Modules.Workflow.Contracts;
using ApiGovernance.Modules.Workflow.Services;
using ApiGovernance.Shared.Contracts;
using ApiGovernance.Shared.Modularity;
using ApiGovernance.Shared.Security;
using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace ApiGovernance.Modules.Workflow;

/// <summary>
/// Module 8: Sequential Approval Workflow Engine (Sprint S10: W01–W04).
/// Enforces immutable stage snapshots at submission time, role-based single-member atomic decisions,
/// ordered stage transitions, and return-for-rework / rejection trail with mandatory notes.
/// </summary>
public sealed class WorkflowModule : IBackendModule
{
    public ModuleDescriptor Descriptor { get; } = new(
        Code: "Workflow",
        Name: "Sequential Approval Workflow Engine",
        PlannedTasks: "W01, W02, W03, W04");

    public void RegisterServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddScoped<WorkflowEngineService>();
        services.AddScoped<IWorkflowEngineService>(sp => sp.GetRequiredService<WorkflowEngineService>());
        services.AddScoped<IWorkflowRunStarter>(sp => sp.GetRequiredService<WorkflowEngineService>());
    }

    public void MapEndpoints(IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/workflows")
            .WithTags("Approval Workflows (W01-W04)")
            .RequireAuthorization();

        endpoints.MapGroup("/integrations")
            .WithTags("Approval Workflows (W01-W04)")
            .RequireAuthorization()
            .MapGet("/{integrationId:guid}/workflows", async (
                Guid integrationId,
                HttpContext httpContext,
                IWorkflowEngineService service,
                CancellationToken cancellationToken) =>
            {
                var result = await service.GetIntegrationWorkflowRunsAsync(
                    httpContext.User, integrationId, httpContext.TraceIdentifier, cancellationToken);
                return Results.Ok(result);
            })
            .RequireGeneralPermission("workflows.view", "WORKFLOW_LIST_DENIED", "INTEGRATION")
            .WithName("GetIntegrationWorkflowRuns")
            .Produces<IntegrationWorkflowRunsResponse>(StatusCodes.Status200OK);

        group.MapGet("/{runId:guid}/attachment-types", async (Guid runId, HttpContext context,
                IWorkflowEngineService service, CancellationToken ct) =>
            Results.Ok(await service.GetAttachmentTypesAsync(context.User, runId, ct)))
            .RequireGeneralPermission("workflows.decide", "DECISION_ATTACHMENT_TYPES_DENIED", "WORKFLOW_RUN");

        group.MapPost("/{runId:guid}/stages/{stageId:guid}/decisions-with-files", async (
            Guid runId, Guid stageId, HttpContext context, IWorkflowEngineService service, CancellationToken ct) =>
        {
            if (!context.Request.HasFormContentType) throw ApiContractException.BadRequest("صيغة الملفات غير صالحة.", "Multipart form data is required.");
            const long bodyLimit = 101L * 1024 * 1024;
            var feature = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
            if (feature is { IsReadOnly: false }) feature.MaxRequestBodySize = bodyLimit;
            IFormCollection form;
            try { form = await context.Request.ReadFormAsync(ct); }
            catch (BadHttpRequestException ex) when (ex.StatusCode == StatusCodes.Status413PayloadTooLarge)
            { throw ApiContractException.PayloadTooLarge(); }
            catch (InvalidDataException)
            { throw ApiContractException.BadRequest("تعذر قراءة الملفات المرسلة أو تجاوزت حدود الرفع.", "Invalid multipart form or upload limits exceeded."); }
            var typeIds = form["fileTypeIds"];
            if (form.Files.Count > 10 || typeIds.Count != form.Files.Count)
                throw ApiContractException.BadRequest("حدد نوع كل مرفق، بحد أقصى 10 ملفات.", "A type is required for each attachment, up to 10 files.");
            var uploads = new List<DecisionAttachmentUpload>();
            for (var i = 0; i < form.Files.Count; i++)
            {
                if (!Guid.TryParse(typeIds[i], out var typeId)) throw ApiContractException.BadRequest("نوع مرفق غير صالح.", "Invalid attachment type.");
                uploads.Add(new(typeId, form.Files[i]));
            }
            var request = new SubmitStageDecisionRequest { Decision = form["decision"].ToString(), Notes = form["notes"].ToString(), Uploads = uploads };
            var errors = new List<ValidationResult>();
            if (!Validator.TryValidateObject(request, new ValidationContext(request), errors, true))
                throw ApiContractException.BadRequest(string.Join(" ", errors.Select(x => x.ErrorMessage)), "Invalid decision or notes.");
            return Results.Ok(await service.SubmitStageDecisionAsync(context.User, runId, stageId, request, context.TraceIdentifier, ct));
        }).WithCsrfValidation()
            .RequireGeneralPermission("workflows.decide", "WORKFLOW_DECISION_DENIED", "WORKFLOW_STAGE");

        group.MapGet("/{runId:guid}/decisions/{decisionId:guid}/attachments/{attachmentId:guid}/download", async (
            Guid runId, Guid decisionId, Guid attachmentId, HttpContext context, IWorkflowEngineService service, CancellationToken ct) =>
        {
            var file = await service.DownloadAttachmentAsync(context.User, runId, decisionId, attachmentId, ct);
            context.Response.Headers["X-Content-Type-Options"] = "nosniff";
            context.Response.Headers["Content-Security-Policy"] = "sandbox";
            context.Response.Headers["X-File-SHA256"] = file.Sha256;
            context.Response.Headers["Cache-Control"] = "no-store";
            return Results.File(file.Stream, file.MediaType, file.Name, enableRangeProcessing: false);
        }).RequireGeneralPermission("workflows.view", "WORKFLOW_RUN_READ_DENIED", "WORKFLOW_RUN")
          .RequireGeneralPermission("files.download", "DECISION_ATTACHMENT_DOWNLOAD_DENIED", "WORKFLOW_DECISION");

        group.MapPost("/{runId:guid}/decisions/{decisionId:guid}/attachments/{attachmentId:guid}/rescan", async (
            Guid runId, Guid decisionId, Guid attachmentId, HttpContext context, IWorkflowEngineService service, CancellationToken ct) =>
            Results.Ok(await service.RescanAttachmentAsync(context.User, runId, decisionId, attachmentId, ct)))
            .WithCsrfValidation().RequireGeneralPermission("workflows.decide", "DECISION_ATTACHMENT_RESCAN_DENIED", "WORKFLOW_DECISION");

        group.MapGet("/inbox", async (
                HttpContext httpContext,
                IWorkflowEngineService service,
                CancellationToken cancellationToken) =>
            {
                var result = await service.GetInboxAsync(
                    httpContext.User, httpContext.TraceIdentifier, cancellationToken);
                return Results.Ok(result);
            })
            .RequireGeneralPermission("workflows.view", "WORKFLOW_INBOX_DENIED", "WORKFLOW_RUN")
            .WithName("GetWorkflowApprovalInbox")
            .Produces<WorkflowInboxResponse>(StatusCodes.Status200OK);

        group.MapGet("/{runId:guid}", async (
                Guid runId,
                HttpContext httpContext,
                IWorkflowEngineService service,
                CancellationToken cancellationToken) =>
            {
                var result = await service.GetWorkflowRunDetailsAsync(
                    httpContext.User, runId, httpContext.TraceIdentifier, cancellationToken);
                return Results.Ok(result);
            })
            .RequireGeneralPermission("workflows.view", "WORKFLOW_RUN_READ_DENIED", "WORKFLOW_RUN")
            .WithName("GetWorkflowRunDetails")
            .Produces<WorkflowRunDetailsDto>(StatusCodes.Status200OK);

        group.MapGet("/{runId:guid}/history", async (
                Guid runId,
                HttpContext httpContext,
                IWorkflowEngineService service,
                CancellationToken cancellationToken) =>
            {
                var result = await service.GetWorkflowHistoryAsync(
                    httpContext.User, runId, httpContext.TraceIdentifier, cancellationToken);
                return Results.Ok(result);
            })
            .RequireGeneralPermission("workflows.view", "WORKFLOW_HISTORY_DENIED", "WORKFLOW_RUN")
            .WithName("GetWorkflowHistory")
            .Produces<WorkflowHistoryResponse>(StatusCodes.Status200OK);

        group.MapPost("/{runId:guid}/stages/{stageId:guid}/decisions", async (
                Guid runId,
                Guid stageId,
                SubmitStageDecisionRequest request,
                HttpContext httpContext,
                IWorkflowEngineService service,
                CancellationToken cancellationToken) =>
            {
                var result = await service.SubmitStageDecisionAsync(
                    httpContext.User, runId, stageId, request, httpContext.TraceIdentifier, cancellationToken);
                return Results.Ok(result);
            })
            .WithCsrfValidation()
            .RequireGeneralPermission("workflows.decide", "WORKFLOW_DECISION_DENIED", "WORKFLOW_STAGE")
            .WithRequestValidation<SubmitStageDecisionRequest>()
            .WithName("SubmitWorkflowStageDecision")
            .Produces<SubmitStageDecisionResponse>(StatusCodes.Status200OK);
    }
}
