using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ApiGovernance.Shared.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddChangeRequestVersionScope : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "requires_new_api_version",
                table: "change_requests",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "target_version_label",
                table: "change_requests",
                type: "character varying(120)",
                maxLength: 120,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "requires_new_api_version",
                table: "change_requests");

            migrationBuilder.DropColumn(
                name: "target_version_label",
                table: "change_requests");
        }
    }
}
