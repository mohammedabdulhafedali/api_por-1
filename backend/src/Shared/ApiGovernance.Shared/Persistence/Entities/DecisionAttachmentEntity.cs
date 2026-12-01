namespace ApiGovernance.Shared.Persistence.Entities;

public sealed class DecisionAttachmentEntity
{
    public Guid Id { get; set; }
    public Guid DecisionId { get; set; }
    public Guid FileTypeId { get; set; }
    public Guid ObjectId { get; set; }
    public string OriginalName { get; set; } = string.Empty;
}
