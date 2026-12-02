using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ApiGovernance.Shared.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AllowMultipleActiveConsumerVersions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_consumer_version_usage_active_integration_id",
                table: "consumer_version_usage");

            migrationBuilder.CreateIndex(
                name: "ix_consumer_version_usage_integration_id",
                table: "consumer_version_usage",
                column: "integration_id");

            migrationBuilder.CreateIndex(
                name: "ux_consumer_version_usage_active_integration_version",
                table: "consumer_version_usage",
                columns: new[] { "integration_id", "api_version_id" },
                unique: true,
                filter: "valid_to IS NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_consumer_version_usage_integration_id",
                table: "consumer_version_usage");

            migrationBuilder.DropIndex(
                name: "ux_consumer_version_usage_active_integration_version",
                table: "consumer_version_usage");

            migrationBuilder.CreateIndex(
                name: "ux_consumer_version_usage_active_integration_id",
                table: "consumer_version_usage",
                column: "integration_id",
                unique: true,
                filter: "valid_to IS NULL");
        }
    }
}
