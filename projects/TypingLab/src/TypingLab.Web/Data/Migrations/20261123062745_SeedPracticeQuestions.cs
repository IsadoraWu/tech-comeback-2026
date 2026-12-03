using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace TypingLab.Web.Data.Migrations
{
    /// <inheritdoc />
    public partial class SeedPracticeQuestions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.InsertData(
                table: "Questions",
                columns: new[] { "Id", "Difficulty", "Mode", "Text" },
                values: new object[,]
                {
                    { new Guid("fb96d5c6-3dc1-40b6-b58c-000000000001"), 1, 1, "今天老師說：Typing 123，請慢慢練習。" },
                    { new Guid("fb96d5c6-3dc1-40b6-b58c-000000000002"), 1, 1, "明天早上見，請記得帶鉛筆。" },
                    { new Guid("fb96d5c6-3dc1-40b6-b58c-000000000003"), 2, 1, "放學後，我和同學一起走到圖書館。我們坐在靠窗的位置，專心閱讀自己喜歡的書。" },
                    { new Guid("fb96d5c6-3dc1-40b6-b58c-000000000004"), 2, 1, "今天的天氣很好，我們沿著河邊慢慢散步。一路上看見白鷺鷥，也聽見風吹過樹葉的聲音。" },
                    { new Guid("fb96d5c6-3dc1-40b6-b58c-000000000005"), 3, 1, "星期六的早晨，爸爸帶我到市場買菜。攤販親切地介紹當季的蔬果，我挑了幾顆紅番茄和一袋青菜。回家的路上，我們順道到麵包店買吐司，打算明天一起做一頓簡單又好吃的早餐。" },
                    { new Guid("fb96d5c6-3dc1-40b6-b58c-000000000006"), 3, 1, "傍晚的公園十分熱鬧，有人在草地上練習跳舞，也有人牽著小狗散步。我坐在長椅上翻開筆記本，記下今天遇到的幾件有趣的事。等到路燈亮起，我才慢慢收拾東西，沿著熟悉的小路回家。" }
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DeleteData(
                table: "Questions",
                keyColumn: "Id",
                keyValue: new Guid("fb96d5c6-3dc1-40b6-b58c-000000000001"));

            migrationBuilder.DeleteData(
                table: "Questions",
                keyColumn: "Id",
                keyValue: new Guid("fb96d5c6-3dc1-40b6-b58c-000000000002"));

            migrationBuilder.DeleteData(
                table: "Questions",
                keyColumn: "Id",
                keyValue: new Guid("fb96d5c6-3dc1-40b6-b58c-000000000003"));

            migrationBuilder.DeleteData(
                table: "Questions",
                keyColumn: "Id",
                keyValue: new Guid("fb96d5c6-3dc1-40b6-b58c-000000000004"));

            migrationBuilder.DeleteData(
                table: "Questions",
                keyColumn: "Id",
                keyValue: new Guid("fb96d5c6-3dc1-40b6-b58c-000000000005"));

            migrationBuilder.DeleteData(
                table: "Questions",
                keyColumn: "Id",
                keyValue: new Guid("fb96d5c6-3dc1-40b6-b58c-000000000006"));
        }
    }
}
