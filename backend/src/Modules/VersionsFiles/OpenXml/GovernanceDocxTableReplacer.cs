using System.Text.RegularExpressions;
using ApiGovernance.Modules.VersionsFiles.Contracts;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;

namespace ApiGovernance.Modules.VersionsFiles.OpenXml;

/// <summary>
/// Replaces all 5 static/manual governance tables inside an uploaded .docx copy:
/// 1. Document control
/// 2. Required Delivery Package
/// 3. Review and Approval Matrix
/// 4. Publication Details
/// 5. Change History
/// Always outputs governed tables in English (using NameEn/FullNameEn and falling back
/// cleanly to the Arabic value if an item has no English name), using the Ultimate Pay
/// green palette (#1FA64D / #EFFAF2 / #BDDCC7) without mutating the stored FileObject (OP-03).
/// </summary>
internal static partial class GovernanceDocxTableReplacer
{
    private const string PrimaryGreen = "1FA64D";
    private const string SubtleRowFill = "EFFAF2";
    private const string WhiteFill = "FFFFFF";
    private const string BorderGreen = "BDDCC7";
    private const string TextDark = "0F172A";
    private const string FontName = "Arial";
    private const int ContentWidthDxa = 9906;

    private enum GovernanceTableKind
    {
        None = 0,
        DocumentControl,
        RequiredDeliveryPackage,
        ApprovalMatrix,
        PublicationDetails,
        ChangeHistory
    }

    public static byte[] Merge(
        Stream sourceDocxStream,
        GovernanceCertificateDto certificate)
    {
        using var ms = new MemoryStream();
        sourceDocxStream.CopyTo(ms);
        ms.Position = 0;

        try
        {
            using (var doc = WordprocessingDocument.Open(ms, isEditable: true))
            {
                var body = doc.MainDocumentPart?.Document?.Body;
                if (body is null)
                {
                    return ms.ToArray();
                }

                var topLevelTables = body.Descendants<Table>()
                    .Where(t => !t.Ancestors<Table>().Any())
                    .ToList();

                var replacedAny = false;

                foreach (var table in topLevelTables)
                {
                    var kind = DetectGovernanceTable(table);
                    if (kind == GovernanceTableKind.None)
                    {
                        continue;
                    }

                    // Always render replaced governance tables in English (with graceful Arabic fallback for values lacking English)
                    var replacement = kind switch
                    {
                        GovernanceTableKind.DocumentControl => BuildDocumentControlTable(certificate),
                        GovernanceTableKind.RequiredDeliveryPackage => BuildRequiredDeliveryPackageTable(certificate),
                        GovernanceTableKind.ApprovalMatrix => BuildApprovalMatrixTable(certificate),
                        GovernanceTableKind.PublicationDetails => BuildPublicationDetailsTable(certificate),
                        GovernanceTableKind.ChangeHistory => BuildChangeHistoryTable(certificate),
                        _ => null
                    };

                    if (replacement is not null && table.Parent is not null)
                    {
                        table.Parent.ReplaceChild(replacement, table);
                        replacedAny = true;
                    }
                }

                if (replacedAny)
                {
                    doc.Save();
                }
            }

            return ms.ToArray();
        }
        catch
        {
            return ms.ToArray();
        }
    }

    private static GovernanceTableKind DetectGovernanceTable(Table table)
    {
        var rows = table.Elements<TableRow>().ToList();
        if (rows.Count == 0)
        {
            return GovernanceTableKind.None;
        }

        var firstRowCells = rows[0].Elements<TableCell>()
            .Select(c => NormalizeText(c.InnerText))
            .ToList();

        var firstRowJoined = string.Join(" | ", firstRowCells);

        // 1. Two-column Key/Value governance tables (Document Control / Publication Details)
        if (firstRowCells.Count == 2)
        {
            var col0 = firstRowCells[0];
            var secondRowCol0 = rows.Count > 1
                ? NormalizeText(rows[1].Elements<TableCell>().FirstOrDefault()?.InnerText ?? string.Empty)
                : string.Empty;

            if (col0.Contains("document control")
                || col0.Contains("ضبط الوثيقة")
                || col0.Contains("api provider")
                || col0.Contains("مزود الواجهة")
                || secondRowCol0.Contains("api provider")
                || secondRowCol0.Contains("مزود الواجهة"))
            {
                return GovernanceTableKind.DocumentControl;
            }

            if (col0.Contains("publication detail")
                || col0.Contains("تفاصيل النشر")
                || secondRowCol0.Contains("publication channel")
                || secondRowCol0.Contains("قناة النشر"))
            {
                return GovernanceTableKind.PublicationDetails;
            }
        }

        // 2. Three-column Required Delivery Package table
        if (firstRowCells.Count == 3)
        {
            var col0 = firstRowCells[0];
            var isDeliveryPkg =
                (col0.Contains("deliverable") || col0.Contains("المخرج"))
                && (firstRowJoined.Contains("applicability")
                    || firstRowJoined.Contains("required content")
                    || firstRowJoined.Contains("file or section")
                    || firstRowJoined.Contains("انطباق")
                    || firstRowJoined.Contains("مرجع الملف"));

            if (isDeliveryPkg)
            {
                return GovernanceTableKind.RequiredDeliveryPackage;
            }
        }

        // 3. Review & Approval Matrix
        if (firstRowCells.Count >= 4)
        {
            var isEnglishMatrix =
                firstRowJoined.Contains("role")
                && (firstRowJoined.Contains("responsibility") || firstRowJoined.Contains("stage"))
                && (firstRowJoined.Contains("status") || firstRowJoined.Contains("date"));

            var isArabicMatrix =
                (firstRowJoined.Contains("الدور") || firstRowJoined.Contains("المرحلة"))
                && firstRowJoined.Contains("الحالة");

            if (isEnglishMatrix || isArabicMatrix)
            {
                return GovernanceTableKind.ApprovalMatrix;
            }
        }

        // 4. Change History
        if (firstRowCells.Count >= 5)
        {
            var isEnglishHistory =
                (firstRowJoined.Contains("doc. ver") || firstRowJoined.Contains("api ver") || firstRowJoined.Contains("doc ver"))
                && (firstRowJoined.Contains("endpoint") || firstRowJoined.Contains("compatibility") || firstRowJoined.Contains("approved by"));

            var isArabicHistory =
                (firstRowJoined.Contains("إصدار الوثيقة") || firstRowJoined.Contains("إصدار الواجهة"))
                && (firstRowJoined.Contains("التغيير") || firstRowJoined.Contains("التوافقية") || firstRowJoined.Contains("الحالة"));

            if (isEnglishHistory || isArabicHistory)
            {
                return GovernanceTableKind.ChangeHistory;
            }
        }

        return GovernanceTableKind.None;
    }

    private static Table BuildDocumentControlTable(GovernanceCertificateDto certificate)
    {
        var dc = certificate.DocumentControl;
        var providerEn = PickEn(dc.ProviderNameEn, dc.ProviderName);
        var apiNameEn = PickEn(dc.ApiNameEn, dc.ApiName);
        var consumerEn = PickEn(dc.ConsumerNameEn, dc.ConsumerName);
        var apiGroupEn = PickEn(dc.ApiGroupNameEn, dc.ApiGroupName);
        var ownerNameEn = PickEn(dc.OwnerNameEn, dc.OwnerName);
        var ownerDisplay = string.IsNullOrWhiteSpace(dc.OwnerEmail)
            ? ownerNameEn
            : $"{ownerNameEn} ({dc.OwnerEmail})";

        var rows = new List<(string Key, string Value)>
        {
            ("API Provider", providerEn),
            ("API Name(s)", apiNameEn),
            ("API Consumer(s)", consumerEn),
            ("API Group", apiGroupEn),
            ("Document version", $"Revision #{dc.RevisionNumber}"),
            ("Document Status", LocalizeStatusEn(dc.DocumentStatus)),
            ("Status Date", FormatDate(dc.StatusDate)),
            ("API version", dc.ApiVersionLabel),
            ("Document Owner / Technical Owner", ownerDisplay),
            ("Last reviewed", FormatDate(dc.LastReviewedAt)),
            ("Classification", certificate.PublicationDetails.IsPublished
                ? "Confidential — authorized partner distribution"
                : "Confidential — controlled partner distribution after approval")
        };

        return CreateKeyValueTable("Document control", "Value", rows);
    }

    private static Table BuildRequiredDeliveryPackageTable(GovernanceCertificateDto certificate)
    {
        var headers = new[] { "Deliverable", "Required content / applicability", "File or section reference" };
        var widths = new[] { 2450, 4056, 3400 };

        var pkg = certificate.RequiredDeliveryPackage;
        List<string[]> rows;

        if (pkg is { Count: > 0 })
        {
            rows = pkg.Select(p => new[]
            {
                PickEn(p.DeliverableEn, p.DeliverableAr),
                PickEn(p.ApplicabilityEn, p.ApplicabilityAr),
                PickEn(p.FileReferenceEn, p.FileReferenceAr)
            }).ToList();
        }
        else if (certificate.Deliverables.Count > 0)
        {
            rows = certificate.Deliverables.Select(d => new[]
            {
                PickEn(d.DeliverableTypeEn, d.DeliverableType),
                "Governed deliverable in revision package.",
                $"{d.FileName} (Verified CLEAN)"
            }).ToList();
        }
        else
        {
            rows =
            [
                ["Partner Integration Guide", "Mandatory deliverable", "Pending file upload."]
            ];
        }

        return CreateDataTable(headers, widths, rows, boldFirstColumn: true);
    }

    private static Table BuildApprovalMatrixTable(GovernanceCertificateDto certificate)
    {
        var headers = new[]
        {
            "Role",
            "Responsibility",
            "Name",
            "Contact Information",
            "Status",
            "Date",
            "Notes / evidence"
        };

        var widths = new[] { 1300, 1750, 1300, 1550, 950, 1000, 2056 };
        var rows = new List<string[]>();

        var dc = certificate.DocumentControl;
        var ownerNameEn = PickEn(dc.OwnerNameEn, dc.OwnerName);
        rows.Add([
            "Document Owner",
            "Completeness and document version",
            ownerNameEn,
            string.IsNullOrWhiteSpace(dc.OwnerEmail) ? "—" : dc.OwnerEmail,
            string.Equals(dc.DocumentStatus, "DRAFT", StringComparison.OrdinalIgnoreCase) ? "Draft" : "Prepared",
            FormatDate(dc.StatusDate),
            "Package authored and registered in governance platform."
        ]);

        foreach (var s in certificate.ApprovalMatrix)
        {
            var roleEn = PickEn(s.RoleNameEn, s.RoleName);
            var stageEn = PickEn(s.StageNameEn, s.StageName);
            var approverEn = !string.IsNullOrWhiteSpace(s.ApproverNameEn)
                ? s.ApproverNameEn
                : (!string.IsNullOrWhiteSpace(s.ApproverName) ? s.ApproverName : "Assigned during review");

            rows.Add([
                roleEn,
                stageEn,
                approverEn,
                string.IsNullOrWhiteSpace(s.ApproverEmail) ? "Assigned during review" : s.ApproverEmail,
                LocalizeStatusEn(s.Status),
                FormatDate(s.DecidedAt),
                string.IsNullOrWhiteSpace(s.Notes)
                    ? (s.DecidedAt.HasValue ? "Verified and recorded in workflow." : "Awaiting independent review/approval.")
                    : s.Notes
            ]);
        }

        var pub = certificate.PublicationDetails;
        var pubNameEn = !string.IsNullOrWhiteSpace(pub.PublisherNameEn)
            ? pub.PublisherNameEn
            : (!string.IsNullOrWhiteSpace(pub.PublisherName) ? pub.PublisherName : "Publication Operations");

        rows.Add([
            "Publication Owner",
            "Distributes the approved guide",
            pubNameEn,
            string.IsNullOrWhiteSpace(pub.PublisherEmail) ? "Assigned upon approval" : pub.PublisherEmail,
            LocalizeStatusEn(pub.PublicationState),
            FormatDate(pub.PublishedAt),
            pub.IsPublished
                ? "Approved package published to authorized consumer."
                : "Distribution subject to final governance approval."
        ]);

        return CreateDataTable(headers, widths, rows, boldFirstColumn: true);
    }

    private static Table BuildPublicationDetailsTable(GovernanceCertificateDto certificate)
    {
        var dc = certificate.DocumentControl;
        var pub = certificate.PublicationDetails;
        var pubOwnerEn = !string.IsNullOrWhiteSpace(pub.PublisherNameEn)
            ? pub.PublisherNameEn
            : pub.PublisherName;
        var publisherDisplay = string.IsNullOrWhiteSpace(pubOwnerEn)
            ? "—"
            : string.IsNullOrWhiteSpace(pub.PublisherEmail)
                ? pubOwnerEn
                : $"{pubOwnerEn} ({pub.PublisherEmail})";

        var providerEn = PickEn(dc.ProviderNameEn, dc.ProviderName);
        var groupEn = PickEn(dc.ApiGroupNameEn, dc.ApiGroupName);

        var rows = new List<(string Key, string Value)>
        {
            ("Publication Channel", "Controlled partner documentation repository (API Governance Portal)"),
            ("Publication Status", LocalizeStatusEn(pub.PublicationState)),
            ("External Sharing Authorization", pub.IsPublished
                ? "Authorized for approved partner distribution"
                : "Not authorized while review/publication is pending"),
            ("Repository Reference", $"{providerEn} / {groupEn} / {dc.ApiVersionLabel} (Rev #{dc.RevisionNumber})"),
            ("Active Consumer Version", pub.IsActiveConsumerVersion ? "Yes — currently active" : "No"),
            ("Publication Owner & Date", pub.PublishedAt.HasValue
                ? $"{publisherDisplay} — {FormatDate(pub.PublishedAt)}"
                : publisherDisplay),
            ("Distribution Restrictions", "Only the approved partner-facing package may be distributed.")
        };

        return CreateKeyValueTable("Publication Detail", "Value / completion requirement", rows);
    }

    private static Table BuildChangeHistoryTable(GovernanceCertificateDto certificate)
    {
        var headers = new[]
        {
            "Doc. ver.",
            "API ver.",
            "Date",
            "Endpoint / field and change",
            "Compatibility",
            "Partner action / effective date",
            "Approved by"
        };

        var widths = new[] { 850, 900, 1050, 2600, 1450, 1550, 1506 };

        var rows = certificate.ChangeLog.Count > 0
            ? certificate.ChangeLog.Select(c =>
            {
                var typeEn = PickEn(c.ChangeTypeNameEn, c.ChangeTypeName);
                var approverEn = !string.IsNullOrWhiteSpace(c.ApprovedByNameEn)
                    ? c.ApprovedByNameEn
                    : (!string.IsNullOrWhiteSpace(c.ApprovedByName) ? c.ApprovedByName : LocalizeStatusEn(c.Status));
                return new[]
                {
                    c.DocumentRevisionNumber.HasValue ? $"Rev #{c.DocumentRevisionNumber.Value}" : "—",
                    c.ApiVersionLabel,
                    FormatDate(c.Date),
                    string.IsNullOrWhiteSpace(c.Summary) ? typeEn : $"{typeEn}: {c.Summary}",
                    string.IsNullOrWhiteSpace(c.ConsumerImpact) ? "Non-breaking / Governed" : c.ConsumerImpact,
                    LocalizeStatusEn(c.Status),
                    approverEn
                };
            }).ToList()
            : new List<string[]>
            {
                new[]
                {
                    $"Rev #{certificate.DocumentControl.RevisionNumber}",
                    certificate.DocumentControl.ApiVersionLabel,
                    FormatDate(certificate.DocumentControl.StatusDate),
                    "Baseline partner-facing integration contract revision",
                    "Baseline contract; no breaking change",
                    LocalizeStatusEn(certificate.DocumentControl.DocumentStatus),
                    PickEn(certificate.DocumentControl.OwnerNameEn, certificate.DocumentControl.OwnerName)
                }
            };

        return CreateDataTable(headers, widths, rows, boldFirstColumn: false);
    }

    private static Table CreateKeyValueTable(
        string keyHeader,
        string valueHeader,
        IReadOnlyList<(string Key, string Value)> rows)
    {
        var tableRows = rows.Select(r => new[] { r.Key, r.Value }).ToList();
        return CreateDataTable(
            [keyHeader, valueHeader],
            [3300, ContentWidthDxa - 3300],
            tableRows,
            boldFirstColumn: true);
    }

    private static Table CreateDataTable(
        string[] headers,
        int[] columnWidths,
        IReadOnlyList<string[]> rows,
        bool boldFirstColumn)
    {
        var table = new Table();
        var props = new TableProperties(
            new TableWidth { Width = ContentWidthDxa.ToString(), Type = TableWidthUnitValues.Dxa },
            new TableLayout { Type = TableLayoutValues.Fixed },
            new TableBorders(
                new TopBorder { Val = BorderValues.Single, Size = 6, Color = BorderGreen },
                new BottomBorder { Val = BorderValues.Single, Size = 6, Color = BorderGreen },
                new LeftBorder { Val = BorderValues.Single, Size = 6, Color = BorderGreen },
                new RightBorder { Val = BorderValues.Single, Size = 6, Color = BorderGreen },
                new InsideHorizontalBorder { Val = BorderValues.Single, Size = 4, Color = BorderGreen },
                new InsideVerticalBorder { Val = BorderValues.Single, Size = 4, Color = BorderGreen }));

        table.AppendChild(props);

        var grid = new TableGrid();
        foreach (var w in columnWidths)
        {
            grid.AppendChild(new GridColumn { Width = w.ToString() });
        }

        table.AppendChild(grid);

        var headerRow = new TableRow(new TableRowProperties(new TableHeader(), new CantSplit()));
        for (var i = 0; i < headers.Length; i++)
        {
            headerRow.AppendChild(CreateCell(
                headers[i],
                columnWidths[i],
                bold: true,
                textColor: "FFFFFF",
                fillColor: PrimaryGreen,
                fontSizeHalfPoints: "18"));
        }

        table.AppendChild(headerRow);

        for (var r = 0; r < rows.Count; r++)
        {
            var row = new TableRow(new TableRowProperties(new CantSplit()));
            var fill = r % 2 == 1 ? SubtleRowFill : WhiteFill;
            var cells = rows[r];

            for (var c = 0; c < headers.Length; c++)
            {
                var value = c < cells.Length ? cells[c] : "—";
                row.AppendChild(CreateCell(
                    value,
                    columnWidths[c],
                    bold: boldFirstColumn && c == 0,
                    textColor: TextDark,
                    fillColor: fill,
                    fontSizeHalfPoints: "18"));
            }

            table.AppendChild(row);
        }

        return table;
    }

    private static TableCell CreateCell(
        string text,
        int widthDxa,
        bool bold,
        string textColor,
        string fillColor,
        string fontSizeHalfPoints)
    {
        var pPr = new ParagraphProperties(
            new SpacingBetweenLines { Before = "40", After = "40", Line = "260", LineRule = LineSpacingRuleValues.Auto },
            new Justification { Val = JustificationValues.Left });

        var rPr = new RunProperties(
            new RunFonts { Ascii = FontName, HighAnsi = FontName, ComplexScript = FontName },
            new Color { Val = textColor },
            new FontSize { Val = fontSizeHalfPoints },
            new FontSizeComplexScript { Val = fontSizeHalfPoints });

        if (bold)
        {
            rPr.AppendChild(new Bold());
            rPr.AppendChild(new BoldComplexScript());
        }

        var paragraph = new Paragraph(pPr, new Run(rPr, new Text(text ?? "—") { Space = SpaceProcessingModeValues.Preserve }));

        return new TableCell(
            new TableCellProperties(
                new TableCellWidth { Width = widthDxa.ToString(), Type = TableWidthUnitValues.Dxa },
                new Shading { Val = ShadingPatternValues.Clear, Color = "auto", Fill = fillColor },
                new TableCellMargin(
                    new TopMargin { Width = "90", Type = TableWidthUnitValues.Dxa },
                    new BottomMargin { Width = "90", Type = TableWidthUnitValues.Dxa },
                    new LeftMargin { Width = "120", Type = TableWidthUnitValues.Dxa },
                    new RightMargin { Width = "120", Type = TableWidthUnitValues.Dxa }),
                new TableCellVerticalAlignment { Val = TableVerticalAlignmentValues.Center }),
            paragraph);
    }

    private static string FormatDate(DateTimeOffset? value) =>
        value.HasValue ? value.Value.ToString("yyyy-MM-dd") : "—";

    private static string LocalizeStatusEn(string? status)
    {
        var normalized = (status ?? string.Empty).Trim().ToUpperInvariant();
        return normalized switch
        {
            "DRAFT" => "Draft",
            "IN_REVIEW" => "In Review",
            "ACTIVE" => "In Review",
            "APPROVED" => "Approved",
            "APPROVE" => "Approved",
            "REJECTED" => "Rejected",
            "REJECT" => "Rejected",
            "RETURNED" => "Returned",
            "RETURN" => "Returned",
            "PUBLISHED" => "Published",
            "WITHDRAWN" => "Withdrawn",
            "NOT_PUBLISHED" => "Pending Approval",
            "PENDING" => "Pending",
            "CANCELLED" => "Cancelled",
            "IMPLEMENTED" => "Implemented",
            _ => string.IsNullOrWhiteSpace(status) ? "—" : status
        };
    }

    private static string PickEn(string? valueEn, string? fallbackAr) =>
        !string.IsNullOrWhiteSpace(valueEn)
            ? valueEn.Trim()
            : (!string.IsNullOrWhiteSpace(fallbackAr) ? fallbackAr.Trim() : "—");

    private static string NormalizeText(string? value) =>
        WhitespaceRegex().Replace((value ?? string.Empty).Trim(), " ").ToLowerInvariant();

    [GeneratedRegex(@"\s+")]
    private static partial Regex WhitespaceRegex();
}
