using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace ApiGovernance.Shared.Persistence.Migrations;

[DbContext(typeof(ApiGovernanceDbContext))]
[Migration("20261205130000_DocumentationGuideContent")]
public sealed class DocumentationGuideContent : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        CREATE TABLE documentation_guide_content (
            singleton boolean PRIMARY KEY CHECK (singleton),
            revision bigint NOT NULL DEFAULT 1,
            published jsonb NOT NULL, draft jsonb, previous jsonb);
        CREATE TABLE documentation_guide_assets (
            id uuid PRIMARY KEY, filename text NOT NULL, storage_key text NOT NULL,
            sha256 text NOT NULL, size_bytes bigint NOT NULL, status text NOT NULL);
        INSERT INTO documentation_guide_content(singleton,published) VALUES (true,
        '        {
          "steps": [
            {
              "key": "1",
              "titleAr": "اختر الوثيقة والتكامل",
              "titleEn": "Choose the document and integration",
              "bodyAr": "اختر الوثيقة أعلاه، ثم من القائمة الجانبية افتح «التكاملات» ← «التكاملات» واضغط «التفاصيل» أمام التكامل المرتبط بها.",
              "bodyEn": "Choose the document above. In the sidebar, open Integrations → Integrations and select Details for its integration.",
              "visible": true,
              "templates": false
            },
            {
              "key": "2",
              "titleAr": "اقرأ ملفات التوثيق",
              "titleEn": "Read the documentation files",
              "bodyAr": "",
              "bodyEn": "",
              "visible": true,
              "templates": true
            },
            {
              "key": "3",
              "titleAr": "جهّز ملفات التوثيق",
              "titleEn": "Prepare the documentation files",
              "bodyAr": "عبّئ القالب الفارغ ببيانات API الفعلية. استعن بالقالب المنظّم والمثال المكتمل، واستخدم بيانات تجريبية في الأمثلة.",
              "bodyEn": "Complete the blank template with the actual API details. Consult the structured template and completed example, and use synthetic example data.",
              "visible": true,
              "templates": false
            },
            {
              "key": "4",
              "titleAr": "أنشئ نسخة التوثيق وارفع الملفات",
              "titleEn": "Create a documentation revision and upload files",
              "bodyAr": "في تفاصيل التكامل افتح «الإصدارات»، واختر «ملفات هذا الإصدار». عند الحاجة أنشئ مسودة توثيق، ثم اضغط «رفع ملف جديد» وأكمل «رفع وفحص وحفظ الملف». انتظر نتيجة الفحص وارفع الملفات المطلوبة.",
              "bodyEn": "In the integration details, open Versions and select Open Version Files. Create a documentation draft if needed, then choose Upload File and Upload, Scan & Store. Wait for the scan and upload the required files.",
              "visible": true,
              "templates": false
            },
            {
              "key": "5",
              "titleAr": "أرسل للاعتماد وتابع المراجعة",
              "titleEn": "Submit and follow the review",
              "bodyAr": "في تفاصيل التكامل راجع نسخة التوثيق وملفاتها، ثم اضغط «إرسال التوثيق للاعتماد». افتح تبويب «المراجعات والاعتمادات» لمتابعة «المرحلة الحالية» والدور المسؤول.\n\nإذا كنت مؤهلاً لاتخاذ القرار في المرحلة الحالية وتملك الصلاحية، اضغط «اتخاذ قرار» ثم اختر القرار واضغط «تأكيد وتسجيل القرار». عند الإعادة للعمل أو الرفض، اكتب الملاحظات المطلوبة. إذا أُعيدت النسخة إليك، راجع الملاحظات وعدّل الملفات ثم أعد إرسالها.",
              "bodyEn": "In the integration details, review the documentation revision and files, then select Submit Revision. Open Approval Workflows to follow the Active Stage and responsible role.\n\nIf you are eligible and have permission for the current stage, select Decide, choose a decision and select Confirm & Submit Decision. Add the required notes when returning or rejecting. If the revision is returned to you, review the notes, update the files and resubmit.",
              "visible": true,
              "templates": false
            }
          ],
          "templates": [
            {
              "source": "short",
              "fileName": "01_Short_API_Documentation_Template.docx",
              "titleAr": "القالب المختصر السريع",
              "titleEn": "Short API Documentation Template",
              "bodyAr": "نسخة مختصرة من 10 أقسام للتكاملات البسيطة.",
              "bodyEn": "Concise 10-section template for straightforward API integrations.",
              "key": "short",
              "visible": true
            },
            {
              "source": "structured",
              "fileName": "02_API_Template_Structured_Preview.docx",
              "titleAr": "القالب المنظّم وقواعد التعبئة",
              "titleEn": "Structured Template & Completion Rules",
              "bodyAr": "يوضح قواعد الإلزام (M / C / O / N/A) وضوابط التسليم لكل حقل.",
              "bodyEn": "Explains completion rules (M / C / O / N/A) and mandatory submission controls per field.",
              "key": "structured",
              "visible": true
            },
            {
              "source": "example",
              "fileName": "03_Completed_API_Documentation_Example.docx",
              "titleAr": "مثال تطبيقي مكتمل (Meridian ERP)",
              "titleEn": "Completed API Documentation Example (Meridian ERP)",
              "bodyAr": "نموذج مكتمل يوضّح للمطور كيفية كتابة الأقسام والأمثلة والأخطاء بشكل عملي.",
              "bodyEn": "Completed reference example showing how to document endpoints, payloads, errors, and policies.",
              "key": "example",
              "visible": true
            },
            {
              "source": "blank",
              "fileName": "04_Blank_API_Integration_Documentation_Template.docx",
              "titleAr": "القالب الفارغ الرسمي للتوثيق",
              "titleEn": "Blank API Integration Documentation Template",
              "bodyAr": "القالب الكامل الفارغ الجاهز للتعبئة بجميع الجداول والأعمدة المعتمدة.",
              "bodyEn": "Official blank Word template ready to be filled with all required tables and columns.",
              "key": "blank",
              "visible": true
            }
          ]
        }'::jsonb);
        """);

    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        DROP TABLE documentation_guide_assets;
        DROP TABLE documentation_guide_content;
        """);
}
