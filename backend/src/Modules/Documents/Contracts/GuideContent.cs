namespace ApiGovernance.Modules.Documents.Contracts;

public record GuideText(string Key, string TitleAr, string TitleEn, string BodyAr, string BodyEn, bool Visible);
public sealed record GuideStep(string Key, string TitleAr, string TitleEn, string BodyAr, string BodyEn, bool Visible, bool Templates)
    : GuideText(Key, TitleAr, TitleEn, BodyAr, BodyEn, Visible);
public sealed record GuideTemplate(string Key, string TitleAr, string TitleEn, string BodyAr, string BodyEn, bool Visible, string Source)
    : GuideText(Key, TitleAr, TitleEn, BodyAr, BodyEn, Visible);
public sealed record GuideContent(GuideStep[] Steps, GuideTemplate[] Templates);
public sealed record GuideChange(long Revision, GuideContent? Content);
