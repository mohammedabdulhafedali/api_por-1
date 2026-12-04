using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ApiGovernance.Shared.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class GuideVersionGrants : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "guide_version_grants",
                columns: table => new
                {
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    api_version_id = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_guide_version_grants", x => new { x.user_id, x.api_version_id });
                    table.ForeignKey(
                        name: "FK_guide_version_grants_api_versions_api_version_id",
                        column: x => x.api_version_id,
                        principalTable: "api_versions",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_guide_version_grants_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_guide_version_grants_api_version_id",
                table: "guide_version_grants",
                column: "api_version_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "guide_version_grants");
        }
    }
}
