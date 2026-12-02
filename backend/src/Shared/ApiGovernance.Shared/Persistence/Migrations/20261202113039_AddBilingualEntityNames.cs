using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ApiGovernance.Shared.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddBilingualEntityNames : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "stage_name_en_snapshot",
                table: "workflow_run_stages",
                type: "character varying(160)",
                maxLength: 160,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "full_name_en",
                table: "users",
                type: "character varying(200)",
                maxLength: 200,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "name_en",
                table: "roles",
                type: "character varying(120)",
                maxLength: 120,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "display_name_en",
                table: "file_types",
                type: "character varying(140)",
                maxLength: 140,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "name_en",
                table: "file_requirement_templates",
                type: "character varying(200)",
                maxLength: 200,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "name_en",
                table: "external_provider_systems",
                type: "character varying(200)",
                maxLength: 200,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "name_en",
                table: "consumer_entities",
                type: "character varying(200)",
                maxLength: 200,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "name_en",
                table: "consumer_categories",
                type: "character varying(160)",
                maxLength: 160,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "name_en",
                table: "company_systems",
                type: "character varying(200)",
                maxLength: 200,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "name_en",
                table: "change_types",
                type: "character varying(160)",
                maxLength: 160,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "name_en",
                table: "change_policies",
                type: "character varying(160)",
                maxLength: 160,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "name_en",
                table: "approval_routes",
                type: "character varying(200)",
                maxLength: 200,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "stage_name_en",
                table: "approval_route_stages",
                type: "character varying(160)",
                maxLength: 160,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "name_en",
                table: "api_groups",
                type: "character varying(180)",
                maxLength: 180,
                nullable: false,
                defaultValue: "");

            migrationBuilder.Sql(@"
                -- 1. Users
                UPDATE users SET full_name_en = CASE
                    WHEN username = 'admin' THEN 'System Administrator'
                    WHEN username = 'owner.demo' OR full_name = 'أحمد مالك الوثيقة' THEN 'Ahmed Al-Mansoor'
                    WHEN username = 'dev.demo' OR full_name = 'سالم مطور الواجهات' THEN 'Salem Al-Harbi'
                    WHEN username = 'security.demo' OR full_name = 'نورة مراجع الأمن' THEN 'Noura Al-Qahtani'
                    WHEN username = 'qa.demo' OR full_name = 'عمر مراجع الجودة' THEN 'Omar Al-Zahrani'
                    WHEN username = 'approver.demo' OR full_name = 'خالد المعتمد النهائي' THEN 'Khaled Al-Otaibi'
                    WHEN username = 'publisher.demo' OR full_name = 'ريم مسؤول النشر' THEN 'Reem Al-Shehri'
                    ELSE full_name
                END WHERE full_name_en = '';

                -- 2. Roles
                UPDATE roles SET name_en = CASE
                    WHEN name LIKE '%SystemAdmin%' OR name = 'مدير النظام' THEN 'System Administrator'
                    WHEN name = 'مالك الوثيقة' THEN 'Document Owner'
                    WHEN name = 'مطور الواجهات' THEN 'API Developer'
                    WHEN name = 'مراجع أمن المعلومات' THEN 'Information Security Reviewer'
                    WHEN name = 'مراجع الجودة والاختبار' THEN 'Quality & Testing Reviewer'
                    WHEN name = 'المعتمد النهائي' THEN 'Final Approver'
                    WHEN name = 'مسؤول النشر' THEN 'Publication Owner'
                    ELSE name
                END WHERE name_en = '';

                -- 3. Company Systems
                UPDATE company_systems SET name_en = CASE
                    WHEN name = 'تحصيل' THEN 'Tahseel Platform'
                    WHEN name = 'تنترة' THEN 'Tantra System'
                    ELSE name
                END WHERE name_en = '';

                -- 4. External Providers
                UPDATE external_provider_systems SET name_en = CASE
                    WHEN LOWER(name) = 'aml' THEN 'AML Provider'
                    ELSE name
                END WHERE name_en = '';

                -- 5. Consumer Categories
                UPDATE consumer_categories SET name_en = CASE
                    WHEN name = 'انظمة التجار ERP' THEN 'Merchant ERP Systems'
                    WHEN name = 'بنوك' THEN 'Banks & Financial Institutions'
                    ELSE name
                END WHERE name_en = '';

                -- 6. Consumer Entities
                UPDATE consumer_entities SET name_en = CASE
                    WHEN name = 'الاونكس' THEN 'Onyx ERP'
                    WHEN name = 'الكريمي' THEN 'Al-Kuraimi Bank'
                    ELSE name
                END WHERE name_en = '';

                -- 7. API Groups
                UPDATE api_groups SET name_en = CASE
                    WHEN name = 'مجموعة api المؤسسات المالية' THEN 'Financial Institutions APIs'
                    WHEN name = 'مجموعة واجهات الاستعلام عن الدفع انضمة التجار' THEN 'Merchant Payment Inquiry APIs'
                    ELSE name
                END WHERE name_en = '';

                -- 8. File Types (by canonical catalog_code)
                UPDATE file_types SET display_name_en = CASE catalog_code
                    WHEN 'WORD_DOC' THEN 'Partner Integration Guide (Word)'
                    WHEN 'OPENAPI_SPEC' THEN 'OpenAPI / Swagger 3.x'
                    WHEN 'POSTMAN_COLLECTION' THEN 'Postman Collection + Environment'
                    WHEN 'JSON_SCHEMA' THEN 'JSON Schema / Data Dictionary'
                    WHEN 'PDF_DOC' THEN 'PDF Specification Document'
                    WHEN 'EXCEL_SHEET' THEN 'Excel Data Dictionary / Mapping'
                    WHEN 'MARKDOWN_DOC' THEN 'Markdown Documentation'
                    WHEN 'ARCHIVE_ZIP' THEN 'ZIP Package Archive'
                    ELSE display_name
                END WHERE display_name_en = '';

                -- 9. File Requirement Templates
                UPDATE file_requirement_templates SET name_en = CASE
                    WHEN name = 'الافتراضي' THEN 'Default API Delivery Template'
                    WHEN name = 'اااا' THEN 'Standard Documentation Template'
                    ELSE name
                END WHERE name_en = '';

                -- 10. Approval Routes
                UPDATE approval_routes SET name_en = CASE
                    WHEN name = 'مسار اعتماد توثيق API الرسمي' THEN 'Official API Documentation Approval Route'
                    WHEN name = 'تتتت' THEN 'Secondary Review Route'
                    ELSE name
                END WHERE name_en = '';

                -- 11. Approval Route Stages
                UPDATE approval_route_stages SET stage_name_en = CASE
                    WHEN stage_name = 'مراجعة التطوير' THEN 'Deployed API and examples accuracy'
                    WHEN stage_name = 'مراجعة أمن المعلومات' THEN 'Auth, sensitive data and shareability'
                    WHEN stage_name = 'مراجعة الجودة والاختبار' THEN 'Functional and negative-test evidence'
                    WHEN stage_name = 'الاعتماد النهائي' THEN 'Authorizes approved guide version'
                    WHEN stage_name = 'مطور النظام' THEN 'System Developer Review'
                    WHEN stage_name = 'مراجع الجودو' THEN 'Quality Assurance Review'
                    WHEN stage_name = 'المعتمد' THEN 'Final Approval'
                    ELSE stage_name
                END WHERE stage_name_en = '';

                -- 12. Historical Workflow Run Stage Snapshots
                UPDATE workflow_run_stages SET stage_name_en_snapshot = CASE
                    WHEN stage_name_snapshot = 'مراجعة التطوير' THEN 'Deployed API and examples accuracy'
                    WHEN stage_name_snapshot = 'مراجعة أمن المعلومات' THEN 'Auth, sensitive data and shareability'
                    WHEN stage_name_snapshot = 'مراجعة الجودة والاختبار' THEN 'Functional and negative-test evidence'
                    WHEN stage_name_snapshot = 'الاعتماد النهائي' THEN 'Authorizes approved guide version'
                    WHEN stage_name_snapshot = 'مطور النظام' THEN 'System Developer Review'
                    WHEN stage_name_snapshot = 'مراجع الجودو' THEN 'Quality Assurance Review'
                    WHEN stage_name_snapshot = 'المعتمد' THEN 'Final Approval'
                    ELSE stage_name_snapshot
                END WHERE stage_name_en_snapshot = '';

                -- 13. Change Types
                UPDATE change_types SET name_en = CASE
                    WHEN name = 'إضافة ميزة جديدة' THEN 'New Feature Addition'
                    WHEN name = 'تحديث في اليات المصادقة' THEN 'Authentication Mechanism Update'
                    WHEN name = 'تصحيح نصوص توثيقي أو أمثلة' THEN 'Documentation Text or Examples Fix'
                    WHEN name = 'تعديل في بنية api' THEN 'API Contract / Schema Modification'
                    ELSE name
                END WHERE name_en = '';

                -- 14. Change Policies
                UPDATE change_policies SET name_en = CASE
                    WHEN name = 'سياسة التحديثات الاولة' THEN 'Initial Updates Policy'
                    WHEN name = 'سياسة التغيير القياسية للواجهات الخارجية' THEN 'Standard External APIs Change Policy'
                    ELSE name
                END WHERE name_en = '';
            ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "stage_name_en_snapshot",
                table: "workflow_run_stages");

            migrationBuilder.DropColumn(
                name: "full_name_en",
                table: "users");

            migrationBuilder.DropColumn(
                name: "name_en",
                table: "roles");

            migrationBuilder.DropColumn(
                name: "display_name_en",
                table: "file_types");

            migrationBuilder.DropColumn(
                name: "name_en",
                table: "file_requirement_templates");

            migrationBuilder.DropColumn(
                name: "name_en",
                table: "external_provider_systems");

            migrationBuilder.DropColumn(
                name: "name_en",
                table: "consumer_entities");

            migrationBuilder.DropColumn(
                name: "name_en",
                table: "consumer_categories");

            migrationBuilder.DropColumn(
                name: "name_en",
                table: "company_systems");

            migrationBuilder.DropColumn(
                name: "name_en",
                table: "change_types");

            migrationBuilder.DropColumn(
                name: "name_en",
                table: "change_policies");

            migrationBuilder.DropColumn(
                name: "name_en",
                table: "approval_routes");

            migrationBuilder.DropColumn(
                name: "stage_name_en",
                table: "approval_route_stages");

            migrationBuilder.DropColumn(
                name: "name_en",
                table: "api_groups");
        }
    }
}
