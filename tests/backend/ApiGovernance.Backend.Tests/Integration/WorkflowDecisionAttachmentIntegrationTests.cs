using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using ApiGovernance.Modules.VersionsFiles.Configuration;
using ApiGovernance.Shared.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Xunit;

namespace ApiGovernance.Backend.Tests.Integration;

public sealed partial class WorkflowS10IntegrationTests
{
    private static async Task<(HttpStatusCode Status, JsonDocument? Body)> SendDecisionFilesAsync(HttpClient client, string? csrf,
        Guid runId, Guid stageId, string decision, params (Guid TypeId, string Name, byte[] Bytes)[] files)
    {
        using var form = new MultipartFormDataContent();
        form.Add(new StringContent(decision), "decision");
        form.Add(new StringContent("Synthetic reviewer notes"), "notes");
        foreach (var file in files)
        {
            form.Add(new StringContent(file.TypeId.ToString()), "fileTypeIds");
            form.Add(new ByteArrayContent(file.Bytes), "files", file.Name);
        }
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/v1/workflows/{runId}/stages/{stageId}/decisions-with-files") { Content = form };
        if (csrf is not null) request.Headers.Add("X-CSRF-TOKEN", csrf);
        using var response = await client.SendAsync(request);
        var raw = await response.Content.ReadAsStringAsync();
        return (response.StatusCode, string.IsNullOrWhiteSpace(raw) ? null : JsonDocument.Parse(raw));
    }

    [Theory]
    [InlineData("APPROVE")]
    [InlineData("RETURN")]
    [InlineData("REJECT")]
    public async Task DecisionAttachments_AreOptionalIndependentAndAudited_ForEveryDecision(string decision)
    {
        await ResetIsolatedDatabaseAsync();
        await using var scanner = new EmbeddedCleanClamAvServer();
        var (factory, spy, dpDir, storageDir) = CreateFactory(scanner.Port);
        try
        {
            var (adminId, admin, adminCsrf) = await BootstrapAndLoginAdminAsync(factory);
            var seed = await SeedTwoStageWorkflowScenarioAsync(admin, adminCsrf, adminId, "ATT");
            var (reviewerId, reviewer, reviewerCsrf) = await CreateAndLoginUserAsync(factory, spy, admin, adminCsrf,
                "decision-reviewer@api-governance.local", "Synthetic Reviewer", [seed.RoleAId]);
            var (_, outsider, outsiderCsrf) = await CreateAndLoginUserAsync(factory, spy, admin, adminCsrf,
                "decision-outsider@api-governance.local", "Synthetic Outsider", [seed.RoleAId]);
            await SetDocumentAccessAsync(admin, adminCsrf, seed.DocumentId, adminId, [],
                [(reviewerId, "doc.view", "GRANT"), (reviewerId, "doc.review", "GRANT")]);
            var (_, revisionBody) = await SendJsonAsync(admin, adminCsrf, HttpMethod.Post, $"/api/v1/versions/{seed.VersionId}/revisions");
            var revisionId = revisionBody!.RootElement.GetProperty("id").GetGuid();
            Assert.Equal(HttpStatusCode.Created, (await UploadMultipartAsync(admin, adminCsrf,
                $"/api/v1/revisions/{revisionId}/files", seed.JsonFtId, "original.json", Encoding.UTF8.GetBytes("{\"openapi\":\"3.1.0\"}"))).Status);
            var (_, submitted) = await SendJsonAsync(admin, adminCsrf, HttpMethod.Post, $"/api/v1/revisions/{revisionId}/submit");
            var runId = submitted!.RootElement.GetProperty("workflowRunId").GetGuid();
            var (_, run) = await SendJsonAsync(reviewer, reviewerCsrf, HttpMethod.Get, $"/api/v1/workflows/{runId}");
            var stageId = run!.RootElement.GetProperty("stages")[0].GetProperty("id").GetGuid();
            var payload = (seed.MdFtId, "review-notes.md", Encoding.UTF8.GetBytes("# Synthetic reviewer file\nAn optional attachment."));
            Assert.Equal(HttpStatusCode.Forbidden, (await SendDecisionFilesAsync(reviewer, null, runId, stageId, decision, payload)).Status);
            Assert.Equal(HttpStatusCode.NotFound, (await SendDecisionFilesAsync(outsider, outsiderCsrf, runId, stageId, decision, payload)).Status);
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SendDecisionFilesAsync(reviewer, reviewerCsrf, runId, stageId, decision,
                (Guid.NewGuid(), "other.md", payload.Item3))).Status);
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SendDecisionFilesAsync(reviewer, reviewerCsrf, runId, stageId, decision,
                payload, (seed.MdFtId, "bad.exe.md", payload.Item3))).Status);
            Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await SendDecisionFilesAsync(reviewer, reviewerCsrf, runId, stageId, decision,
                (seed.MdFtId, "large.md", new byte[204801]))).Status);

            scanner.RejectFiles = true;
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SendDecisionFilesAsync(reviewer, reviewerCsrf, runId, stageId, decision, payload)).Status);
            scanner.RejectFiles = false;
            // All failed attempts leave the stage active, without a decision or stray objects.
            await using (var scope = factory.Services.CreateAsyncScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<ApiGovernanceDbContext>();
                Assert.False(await db.WorkflowDecisions.AnyAsync(x => x.RunStageId == stageId));
                Assert.Equal(1, await db.FileObjects.CountAsync());
                Assert.Equal(1, await db.RevisionFiles.CountAsync(x => x.RevisionId == revisionId));
                Assert.Single(Directory.GetFiles(storageDir, "*", SearchOption.AllDirectories));
            }
            var options = factory.Services.GetRequiredService<IOptions<FileScanningOptions>>().Value;
            options.Provider = "Unavailable";
            var contenders = await Task.WhenAll(
                SendDecisionFilesAsync(reviewer, reviewerCsrf, runId, stageId, decision, payload),
                SendDecisionFilesAsync(reviewer, reviewerCsrf, runId, stageId, decision, payload));
            Assert.Single(contenders, x => x.Status == HttpStatusCode.OK);
            Assert.Single(contenders, x => x.Status == HttpStatusCode.Conflict);
            var (status, saved) = contenders.Single(x => x.Status == HttpStatusCode.OK);
            Assert.Equal(HttpStatusCode.OK, status);
            var savedDecision = saved!.RootElement.GetProperty("decision");
            var decisionId = savedDecision.GetProperty("id").GetGuid();
            var attachment = savedDecision.GetProperty("attachments")[0];
            var attachmentId = attachment.GetProperty("id").GetGuid();
            Assert.Equal("PENDING_SCAN", attachment.GetProperty("scanStatus").GetString());
            Assert.False(attachment.GetProperty("canDownload").GetBoolean());
            Assert.Equal(1, savedDecision.GetProperty("attachments").GetArrayLength());
            var path = $"/api/v1/workflows/{runId}/decisions/{decisionId}/attachments/{attachmentId}";
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await admin.GetAsync(path + "/download")).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await SendDecisionFilesAsync(reviewer, reviewerCsrf, runId, stageId, decision, payload)).Status);
            Assert.Equal(HttpStatusCode.NotFound, (await SendJsonAsync(outsider, outsiderCsrf, HttpMethod.Post, path + "/rescan")).Status);
            options.Provider = "ClamAv";
            var (rescanStatus, rescanned) = await SendJsonAsync(reviewer, reviewerCsrf, HttpMethod.Post, path + "/rescan");
            Assert.Equal(HttpStatusCode.OK, rescanStatus);
            Assert.Equal("CLEAN", rescanned!.RootElement.GetProperty("scanStatus").GetString());
            using (var download = await admin.GetAsync(path + "/download"))
            {
                Assert.Equal(HttpStatusCode.OK, download.StatusCode);
                Assert.Equal(payload.Item3, await download.Content.ReadAsByteArrayAsync());
                Assert.Equal("nosniff", download.Headers.GetValues("X-Content-Type-Options").Single());
            }
            Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/v1/workflows/{Guid.NewGuid()}/decisions/{decisionId}/attachments/{attachmentId}/download")).StatusCode);
            var (_, history) = await SendJsonAsync(reviewer, reviewerCsrf, HttpMethod.Get, $"/api/v1/workflows/{runId}/history");
            Assert.Equal(attachmentId, history!.RootElement.GetProperty("entries")[0].GetProperty("decision").GetProperty("attachments")[0].GetProperty("id").GetGuid());
            await using (var scope = factory.Services.CreateAsyncScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<ApiGovernanceDbContext>();
                Assert.Equal(1, await db.RevisionFiles.CountAsync(x => x.RevisionId == revisionId));
                Assert.Equal(1, await db.DecisionAttachments.CountAsync(x => x.DecisionId == decisionId));
                Assert.Contains(await db.AuditEvents.Select(x => x.Operation).ToListAsync(), x => x == "DECISION_ATTACHMENT_DOWNLOADED");
            }
        }
        finally
        {
            await factory.DisposeAsync();
            if (Directory.Exists(dpDir)) Directory.Delete(dpDir, true);
            if (Directory.Exists(storageDir)) Directory.Delete(storageDir, true);
        }
    }
}
