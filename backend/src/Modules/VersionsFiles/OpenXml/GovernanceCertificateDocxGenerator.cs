using System.Globalization;
using ApiGovernance.Modules.VersionsFiles.Contracts;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;

namespace ApiGovernance.Modules.VersionsFiles.OpenXml;

public interface IGovernanceCertificateDocxGenerator
{
    byte[] Generate(GovernanceCertificateDto certificate, bool isArabic);

    byte[] MergeIntoExistingDocx(
        Stream sourceDocxStream,
        GovernanceCertificateDto certificate,
        bool isArabic);
}

public sealed class OpenXmlGovernanceCertificateDocxGenerator : IGovernanceCertificateDocxGenerator
{
    private const string PrimaryGreen = "1FA64D";
    private const string SubtleRowFill = "EFFAF2";
    private const string BorderGreen = "BDDCC7";
    private const string TextDark = "0F172A";
    private const string TextMuted = "475569";
    private const string FontName = "Arial";

    // A4 width (11906 dxa) minus left/right margins (2 * 1000 dxa) = 9906 dxa
    private const int PageWidthDxa = 11906;
    private const int PageHeightDxa = 16838;
    private const int MarginDxa = 1000;
    private const int ContentWidthDxa = PageWidthDxa - (2 * MarginDxa);

    public byte[] MergeIntoExistingDocx(
        Stream sourceDocxStream,
        GovernanceCertificateDto certificate,
        bool isArabic) =>
        GovernanceDocxTableReplacer.Merge(sourceDocxStream, certificate);

    public byte[] Generate(GovernanceCertificateDto certificate, bool isArabic)
    {
        using var stream = new MemoryStream();
        using (var doc = WordprocessingDocument.Create(stream, WordprocessingDocumentType.Document, true))
        {
            var mainPart = doc.AddMainDocumentPart();
            mainPart.Document = new Document(new Body());
            var body = mainPart.Document.Body!;

            // Top formal header: API Name + Status | Date
            var titleText = isArabic
                ? certificate.ApiName
                : (!string.IsNullOrWhiteSpace(certificate.ApiNameEn) ? certificate.ApiNameEn : certificate.ApiName);
            body.AppendChild(CreateTitleParagraph(titleText, isArabic));
            var statusLabel = isArabic ? "الحالة:" : "Status:";
            var dateLabel = isArabic ? "التاريخ:" : "Date:";
            var metaLine = $"{statusLabel} {LocalizeStatus(certificate.EffectiveStatus, isArabic)}   |   {dateLabel} {FormatDate(certificate.GeneratedAt)}";
            body.AppendChild(CreateMetaParagraph(metaLine, isArabic));

            // Section 1: Document Control
            body.AppendChild(CreateSectionHeading(isArabic ? "1. ضبط الوثيقة" : "1. Document Control", isArabic));
            var dc = certificate.DocumentControl;
            var ownerName = isArabic ? dc.OwnerName : PickEn(dc.OwnerNameEn, dc.OwnerName);
            var ownerDisplay = string.IsNullOrWhiteSpace(dc.OwnerEmail)
                ? ownerName
                : $"{ownerName} ({dc.OwnerEmail})";
            var revisionDisplay = isArabic ? $"المراجعة #{dc.RevisionNumber}" : $"Revision #{dc.RevisionNumber}";

            body.AppendChild(CreateKeyValueTable(
                isArabic,
                isArabic ? "الحقل" : "Field",
                isArabic ? "القيمة" : "Value",
                [
                    (isArabic ? "مزوّد الواجهة" : "API Provider", isArabic ? dc.ProviderName : PickEn(dc.ProviderNameEn, dc.ProviderName)),
                    (isArabic ? "اسم الواجهة" : "API Name(s)", isArabic ? dc.ApiName : PickEn(dc.ApiNameEn, dc.ApiName)),
                    (isArabic ? "الجهة المستهلكة" : "API Consumer(s)", isArabic ? dc.ConsumerName : PickEn(dc.ConsumerNameEn, dc.ConsumerName)),
                    (isArabic ? "مجموعة الواجهات" : "API Group", isArabic ? dc.ApiGroupName : PickEn(dc.ApiGroupNameEn, dc.ApiGroupName)),
                    (isArabic ? "إصدار الواجهة" : "API Version", dc.ApiVersionLabel),
                    (isArabic ? "إصدار الوثيقة (المراجعة)" : "Document Version (Revision)", revisionDisplay),
                    (isArabic ? "حالة الوثيقة" : "Document Status", LocalizeStatus(dc.DocumentStatus, isArabic)),
                    (isArabic ? "تاريخ الحالة" : "Status Date", FormatDate(dc.StatusDate)),
                    (isArabic ? "مالك / مُعدّ الوثيقة" : "Document Owner", ownerDisplay),
                    (isArabic ? "آخر مراجعة" : "Last Reviewed", dc.LastReviewedAt.HasValue ? FormatDate(dc.LastReviewedAt.Value) : "—")
                ]));

            // Section 2: Required Delivery Package
            body.AppendChild(CreateSectionHeading(isArabic ? "2. حزمة التسليم المطلوبة" : "2. Required Delivery Package", isArabic));
            if (certificate.RequiredDeliveryPackage is { Count: > 0 } reqPkg)
            {
                var pkgHeaders = isArabic
                    ? new[] { "المخرج", "المحتوى المطلوب / الانطباق", "مرجع الملف أو القسم" }
                    : new[] { "Deliverable", "Required content / applicability", "File or section reference" };
                var pkgWidths = new[] { 2450, 4056, 3400 };
                var pkgRows = reqPkg.Select(p => new[]
                {
                    isArabic ? p.DeliverableAr : PickEn(p.DeliverableEn, p.DeliverableAr),
                    isArabic ? p.ApplicabilityAr : PickEn(p.ApplicabilityEn, p.ApplicabilityAr),
                    isArabic ? p.FileReferenceAr : PickEn(p.FileReferenceEn, p.FileReferenceAr)
                }).ToList();
                body.AppendChild(CreateDataTable(isArabic, pkgHeaders, pkgWidths, pkgRows, boldFirstColumn: true));
            }
            else
            {
                var delivHeaders = isArabic
                    ? new[] { "المخرج / النوع", "اسم الملف", "الحجم", "رُفع بواسطة", "تاريخ الرفع" }
                    : new[] { "Deliverable", "File Name", "Size", "Uploaded By", "Upload Date" };
                var delivWidths = new[] { 2000, 3406, 1100, 1900, 1500 };
                var delivRows = certificate.Deliverables.Count == 0
                    ? new List<string[]> { new[] { isArabic ? "لا توجد ملفات مرفوعة" : "No uploaded files", "—", "—", "—", "—" } }
                    : certificate.Deliverables.Select(d => new[]
                    {
                        isArabic ? d.DeliverableType : PickEn(d.DeliverableTypeEn, d.DeliverableType),
                        d.FileName,
                        FormatSize(d.SizeBytes),
                        isArabic ? d.UploadedByName : PickEn(d.UploadedByNameEn, d.UploadedByName),
                        FormatDate(d.UploadedAt)
                    }).ToList();
                body.AppendChild(CreateDataTable(isArabic, delivHeaders, delivWidths, delivRows));
            }

            // Section 3: Review and Approval Matrix
            body.AppendChild(CreateSectionHeading(isArabic ? "3. مصفوفة المراجعة والاعتماد" : "3. Review and Approval Matrix", isArabic));
            var appHeaders = isArabic
                ? new[] { "المرحلة / المسؤولية", "الدور", "الاسم", "بيانات التواصل", "الحالة", "التاريخ", "الملاحظات" }
                : new[] { "Responsibility", "Role", "Name", "Contact Information", "Status", "Date", "Notes" };
            var appWidths = new[] { 1650, 1350, 1350, 1750, 950, 1050, 1806 };
            var appRows = certificate.ApprovalMatrix.Count == 0
                ? new List<string[]> { new[] { isArabic ? "لا توجد مراحل اعتماد" : "No approval stages", "—", "—", "—", "—", "—", "—" } }
                : certificate.ApprovalMatrix.Select(s => new[]
                {
                    isArabic ? s.StageName : PickEn(s.StageNameEn, s.StageName),
                    isArabic ? s.RoleName : PickEn(s.RoleNameEn, s.RoleName),
                    isArabic
                        ? (string.IsNullOrWhiteSpace(s.ApproverName) ? "—" : s.ApproverName)
                        : PickEn(s.ApproverNameEn, s.ApproverName ?? "—"),
                    string.IsNullOrWhiteSpace(s.ApproverEmail) ? "—" : s.ApproverEmail,
                    LocalizeStatus(s.Status, isArabic),
                    s.DecidedAt.HasValue ? FormatDate(s.DecidedAt.Value) : "—",
                    string.IsNullOrWhiteSpace(s.Notes) ? "—" : s.Notes
                }).ToList();
            body.AppendChild(CreateDataTable(isArabic, appHeaders, appWidths, appRows));

            // Section 4: Publication Details
            body.AppendChild(CreateSectionHeading(isArabic ? "4. تفاصيل النشر" : "4. Publication Details", isArabic));
            var pub = certificate.PublicationDetails;
            var pubOwnerDisplay = isArabic
                ? (string.IsNullOrWhiteSpace(pub.PublisherName) ? "—" : pub.PublisherName)
                : PickEn(pub.PublisherNameEn, pub.PublisherName ?? "—");
            body.AppendChild(CreateKeyValueTable(
                isArabic,
                isArabic ? "الحقل" : "Field",
                isArabic ? "القيمة" : "Value",
                [
                    (isArabic ? "حالة النشر" : "Publication Status", LocalizeStatus(pub.PublicationState, isArabic)),
                    (isArabic ? "مسؤول النشر" : "Publication Owner", pubOwnerDisplay),
                    (isArabic ? "بيانات التواصل" : "Contact Information", string.IsNullOrWhiteSpace(pub.PublisherEmail) ? "—" : pub.PublisherEmail),
                    (isArabic ? "تاريخ النشر" : "Publication Date", pub.PublishedAt.HasValue ? FormatDate(pub.PublishedAt.Value) : "—"),
                    (isArabic ? "الإصدار النشط للمستهلك" : "Active Consumer Version", pub.IsActiveConsumerVersion ? (isArabic ? "نعم" : "Yes") : (isArabic ? "لا" : "No"))
                ]));

            // Section 5: Change Log
            body.AppendChild(CreateSectionHeading(isArabic ? "5. سجل التغييرات" : "5. Change Log", isArabic));
            var clHeaders = isArabic
                ? new[] { "إصدار الوثيقة", "إصدار الواجهة", "التاريخ", "ملخص التغيير", "النوع", "الأثر / الإجراء", "المعتمد" }
                : new[] { "Doc. Ver.", "API Ver.", "Date", "Change Summary", "Type", "Partner Action / Impact", "Approved By" };
            var clWidths = new[] { 1050, 1050, 1050, 2406, 1300, 1750, 1300 };
            var clRows = certificate.ChangeLog.Count == 0
                ? new List<string[]> { new[] { "—", "—", "—", isArabic ? "لا توجد طلبات تغيير مسجلة" : "No recorded change requests", "—", "—", "—" } }
                : certificate.ChangeLog.Select(c => new[]
                {
                    c.DocumentRevisionNumber.HasValue
                        ? (isArabic ? $"المراجعة #{c.DocumentRevisionNumber.Value}" : $"Rev #{c.DocumentRevisionNumber.Value}")
                        : "—",
                    c.ApiVersionLabel,
                    FormatDate(c.Date),
                    c.Summary,
                    isArabic ? c.ChangeTypeName : PickEn(c.ChangeTypeNameEn, c.ChangeTypeName),
                    string.IsNullOrWhiteSpace(c.ConsumerImpact) ? "—" : c.ConsumerImpact,
                    isArabic
                        ? (string.IsNullOrWhiteSpace(c.ApprovedByName) ? LocalizeStatus(c.Status, isArabic) : c.ApprovedByName)
                        : (!string.IsNullOrWhiteSpace(c.ApprovedByNameEn) ? c.ApprovedByNameEn : (!string.IsNullOrWhiteSpace(c.ApprovedByName) ? c.ApprovedByName : LocalizeStatus(c.Status, isArabic)))
                }).ToList();
            body.AppendChild(CreateDataTable(isArabic, clHeaders, clWidths, clRows));

            // A4 Page Setup
            body.AppendChild(new SectionProperties(
                new PageSize { Width = PageWidthDxa, Height = PageHeightDxa },
                new PageMargin { Top = MarginDxa, Bottom = MarginDxa, Left = MarginDxa, Right = MarginDxa }));

            mainPart.Document.Save();
        }

        return stream.ToArray();
    }

    private static Paragraph CreateTitleParagraph(string text, bool isArabic)
    {
        var pPr = new ParagraphProperties(
            new SpacingBetweenLines { Before = "0", After = "80" },
            new Justification { Val = isArabic ? JustificationValues.Right : JustificationValues.Left });
        if (isArabic)
        {
            pPr.AppendChild(new BiDi());
        }

        var run = CreateRun(text, fontSizeHalfPoints: "32", bold: true, colorHex: PrimaryGreen, isArabic: isArabic);
        return new Paragraph(pPr, run);
    }

    private static Paragraph CreateMetaParagraph(string text, bool isArabic)
    {
        var pPr = new ParagraphProperties(
            new SpacingBetweenLines { Before = "0", After = "200" },
            new ParagraphBorders(new BottomBorder { Val = BorderValues.Single, Color = PrimaryGreen, Size = 12, Space = 6 }),
            new Justification { Val = isArabic ? JustificationValues.Right : JustificationValues.Left });
        if (isArabic)
        {
            pPr.AppendChild(new BiDi());
        }

        var run = CreateRun(text, fontSizeHalfPoints: "20", bold: false, colorHex: TextMuted, isArabic: isArabic);
        return new Paragraph(pPr, run);
    }

    private static Paragraph CreateSectionHeading(string text, bool isArabic)
    {
        var pPr = new ParagraphProperties(
            new KeepNext(),
            new SpacingBetweenLines { Before = "220", After = "100" },
            new Justification { Val = isArabic ? JustificationValues.Right : JustificationValues.Left });
        if (isArabic)
        {
            pPr.AppendChild(new BiDi());
        }

        var run = CreateRun(text, fontSizeHalfPoints: "24", bold: true, colorHex: TextDark, isArabic: isArabic);
        return new Paragraph(pPr, run);
    }

    private static Table CreateKeyValueTable(
        bool isArabic,
        string keyHeader,
        string valueHeader,
        IReadOnlyList<(string Key, string Value)> rows)
    {
        var widths = new[] { 3200, ContentWidthDxa - 3200 };
        var dataRows = rows.Select(r => new[] { r.Key, r.Value }).ToList();
        return CreateDataTable(isArabic, [keyHeader, valueHeader], widths, dataRows, boldFirstColumn: true);
    }

    private static Table CreateDataTable(
        bool isArabic,
        string[] headers,
        int[] columnWidths,
        IReadOnlyList<string[]> rows,
        bool boldFirstColumn = false)
    {
        var tblPr = new TableProperties(
            new TableWidth { Width = ContentWidthDxa.ToString(CultureInfo.InvariantCulture), Type = TableWidthUnitValues.Dxa },
            new TableLayout { Type = TableLayoutValues.Fixed },
            new TableBorders(
                new TopBorder { Val = BorderValues.Single, Color = BorderGreen, Size = 6 },
                new BottomBorder { Val = BorderValues.Single, Color = BorderGreen, Size = 6 },
                new LeftBorder { Val = BorderValues.Single, Color = BorderGreen, Size = 6 },
                new RightBorder { Val = BorderValues.Single, Color = BorderGreen, Size = 6 },
                new InsideHorizontalBorder { Val = BorderValues.Single, Color = BorderGreen, Size = 4 },
                new InsideVerticalBorder { Val = BorderValues.Single, Color = BorderGreen, Size = 4 }),
            new TableCellMarginDefault(
                new TopMargin { Width = "90", Type = TableWidthUnitValues.Dxa },
                new BottomMargin { Width = "90", Type = TableWidthUnitValues.Dxa },
                new LeftMargin { Width = "110", Type = TableWidthUnitValues.Dxa },
                new RightMargin { Width = "110", Type = TableWidthUnitValues.Dxa }));

        if (isArabic)
        {
            tblPr.AppendChild(new BiDiVisual());
        }

        var table = new Table(tblPr);

        var grid = new TableGrid();
        foreach (var w in columnWidths)
        {
            grid.AppendChild(new GridColumn { Width = w.ToString(CultureInfo.InvariantCulture) });
        }
        table.AppendChild(grid);

        // Header row
        var headerRow = new TableRow(new TableRowProperties(new TableHeader(), new CantSplit()));
        for (var i = 0; i < headers.Length; i++)
        {
            headerRow.AppendChild(CreateCell(
                headers[i],
                columnWidths[i],
                fillHex: PrimaryGreen,
                textHex: "FFFFFF",
                bold: true,
                fontSizeHalfPoints: "18",
                isArabic: isArabic));
        }
        table.AppendChild(headerRow);

        // Data rows
        for (var r = 0; r < rows.Count; r++)
        {
            var row = rows[r];
            var fill = (r % 2 == 1) ? SubtleRowFill : "FFFFFF";
            var tr = new TableRow(new TableRowProperties(new CantSplit()));
            for (var c = 0; c < headers.Length; c++)
            {
                var cellText = c < row.Length ? row[c] : "—";
                tr.AppendChild(CreateCell(
                    cellText,
                    columnWidths[c],
                    fillHex: fill,
                    textHex: TextDark,
                    bold: boldFirstColumn && c == 0,
                    fontSizeHalfPoints: "18",
                    isArabic: isArabic));
            }
            table.AppendChild(tr);
        }

        return table;
    }

    private static TableCell CreateCell(
        string text,
        int widthDxa,
        string fillHex,
        string textHex,
        bool bold,
        string fontSizeHalfPoints,
        bool isArabic)
    {
        var tcPr = new TableCellProperties(
            new TableCellWidth { Width = widthDxa.ToString(CultureInfo.InvariantCulture), Type = TableWidthUnitValues.Dxa },
            new Shading { Val = ShadingPatternValues.Clear, Color = "auto", Fill = fillHex },
            new TableCellVerticalAlignment { Val = TableVerticalAlignmentValues.Center });

        var pPr = new ParagraphProperties(
            new SpacingBetweenLines { Before = "0", After = "0" },
            new Justification { Val = isArabic ? JustificationValues.Right : JustificationValues.Left });
        if (isArabic)
        {
            pPr.AppendChild(new BiDi());
        }

        var run = CreateRun(text, fontSizeHalfPoints, bold, textHex, isArabic);
        return new TableCell(tcPr, new Paragraph(pPr, run));
    }

    private static Run CreateRun(string text, string fontSizeHalfPoints, bool bold, string colorHex, bool isArabic)
    {
        var rPr = new RunProperties(
            new RunFonts { Ascii = FontName, HighAnsi = FontName, ComplexScript = FontName },
            new FontSize { Val = fontSizeHalfPoints },
            new FontSizeComplexScript { Val = fontSizeHalfPoints },
            new Color { Val = colorHex });

        if (bold)
        {
            rPr.AppendChild(new Bold());
            rPr.AppendChild(new BoldComplexScript());
        }

        if (isArabic)
        {
            rPr.AppendChild(new RightToLeftText());
        }

        return new Run(rPr, new Text(text ?? string.Empty) { Space = SpaceProcessingModeValues.Preserve });
    }

    private static string FormatDate(DateTimeOffset dt) =>
        dt.UtcDateTime.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static string FormatSize(long bytes)
    {
        if (bytes < 1024) return $"{bytes} B";
        if (bytes < 1024 * 1024) return $"{bytes / 1024.0:0.#} KB";
        return $"{bytes / (1024.0 * 1024.0):0.##} MB";
    }

    private static string LocalizeStatus(string status, bool isArabic)
    {
        var key = (status ?? string.Empty).Trim().ToUpperInvariant();
        if (!isArabic)
        {
            return key switch
            {
                "DRAFT" => "Draft",
                "SUBMITTED" or "IN_REVIEW" or "IN_PROGRESS" => "In Review",
                "PENDING" => "Pending",
                "APPROVED" => "Approved",
                "REJECTED" => "Rejected",
                "RETURNED" => "Returned",
                "PUBLISHED" => "Published",
                "WITHDRAWN" => "Withdrawn",
                "NOT_PUBLISHED" => "Not Published",
                "CANCELLED" => "Cancelled",
                _ => status ?? "—"
            };
        }

        return key switch
        {
            "DRAFT" => "مسودة",
            "SUBMITTED" or "IN_REVIEW" or "IN_PROGRESS" => "قيد المراجعة",
            "PENDING" => "بانتظار القرار",
            "APPROVED" => "معتمد",
            "REJECTED" => "مرفوض",
            "RETURNED" => "مُعاد للتعديل",
            "PUBLISHED" => "منشورة",
            "WITHDRAWN" => "مسحوبة من النشر",
            "NOT_PUBLISHED" => "غير منشورة",
            "CANCELLED" => "ملغاة",
            _ => status ?? "—"
        };
    }

    private static string PickEn(string? valueEn, string? fallbackAr) =>
        !string.IsNullOrWhiteSpace(valueEn)
            ? valueEn.Trim()
            : (!string.IsNullOrWhiteSpace(fallbackAr) ? fallbackAr.Trim() : "—");
}
