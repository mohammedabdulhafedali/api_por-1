using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ApiGovernance.Shared.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddDecisionAttachments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "decision_attachments",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    decision_id = table.Column<Guid>(type: "uuid", nullable: false),
                    file_type_id = table.Column<Guid>(type: "uuid", nullable: false),
                    object_id = table.Column<Guid>(type: "uuid", nullable: false),
                    original_name = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_decision_attachments", x => x.id);
                    table.ForeignKey(
                        name: "FK_decision_attachments_file_objects_object_id",
                        column: x => x.object_id,
                        principalTable: "file_objects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_decision_attachments_file_types_file_type_id",
                        column: x => x.file_type_id,
                        principalTable: "file_types",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_decision_attachments_workflow_decisions_decision_id",
                        column: x => x.decision_id,
                        principalTable: "workflow_decisions",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_decision_attachments_decision_id_object_id",
                table: "decision_attachments",
                columns: new[] { "decision_id", "object_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_decision_attachments_file_type_id",
                table: "decision_attachments",
                column: "file_type_id");

            migrationBuilder.CreateIndex(
                name: "IX_decision_attachments_object_id",
                table: "decision_attachments",
                column: "object_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "decision_attachments");
        }
    }
}
