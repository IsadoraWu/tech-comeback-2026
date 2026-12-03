using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TypingLab.Web.Components;
using TypingLab.Web.Data;

var builder = WebApplication.CreateBuilder(args);
var connectionString = builder.Configuration.GetConnectionString("TypingLab")
    ?? throw new InvalidOperationException("Set ConnectionStrings__TypingLab before starting TypingLab.");

builder.Services.AddDbContext<TypingLabDbContext>(options => options.UseNpgsql(connectionString));
builder.Services.AddIdentity<ApplicationUser, IdentityRole<Guid>>(options =>
    options.User.RequireUniqueEmail = true)
    .AddEntityFrameworkStores<TypingLabDbContext>()
    .AddDefaultTokenProviders();
builder.Services.AddAntiforgery(options => options.HeaderName = "X-CSRF-TOKEN");
builder.Services.AddControllersWithViews(options => options.Filters.Add(new AutoValidateAntiforgeryTokenAttribute()));
builder.Services.AddOpenApi();
builder.Services.AddRazorComponents();
builder.Services.AddMemoryCache();

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();
app.UseAntiforgery();
app.MapControllers();
app.MapStaticAssets();
app.MapRazorComponents<App>();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapGet("/health/ready", async Task<IResult> (
        TypingLabDbContext db, CancellationToken cancellationToken) =>
    {
        try
        {
            if (await db.Database.CanConnectAsync(cancellationToken)
                && !(await db.Database.GetPendingMigrationsAsync(cancellationToken)).Any())
            {
                return Results.Ok(new { status = "ready" });
            }
        }
        catch (NpgsqlException)
        {
            // The database may become unavailable between the two checks.
        }

        return Results.Json(new { status = "not_ready" }, statusCode: 503);
    });
}

app.Run();
