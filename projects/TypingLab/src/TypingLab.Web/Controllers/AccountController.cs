using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using TypingLab.Web.Data;

namespace TypingLab.Web.Controllers;

[ApiController]
[Route("api/v1/account")]
public sealed class AccountController(
    TypingLabDbContext db, UserManager<ApplicationUser> users, SignInManager<ApplicationUser> signIn) : ControllerBase
{
    [HttpGet("session")]
    public IActionResult Session([FromServices] IAntiforgery antiforgery)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(new
        {
            csrfToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken,
            email = User.Identity?.Name,
            accountId = users.GetUserId(User)
        });
    }

    [HttpPost("register")]
    public async Task<IActionResult> Register(Credentials input, CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var account = new ApplicationUser { Email = input.Email, UserName = input.Email };
        var created = await users.CreateAsync(account, input.Password);
        if (!created.Succeeded)
            return BadRequest(new { message = "無法註冊。請確認信箱未使用，密碼至少 6 碼且包含大小寫、數字與符號。" });

        var assigned = await users.AddToRoleAsync(account, "Student");
        if (!assigned.Succeeded) return Problem("無法指派初始角色。");
        await transaction.CommitAsync(cancellationToken);
        return StatusCode(StatusCodes.Status201Created);
    }

    [HttpPost("login")]
    public async Task<IActionResult> Login(Credentials input)
    {
        var result = await signIn.PasswordSignInAsync(input.Email, input.Password, false, lockoutOnFailure: true);
        return result.Succeeded ? NoContent() : Unauthorized(new { message = "信箱或密碼無法登入。" });
    }

    [Authorize]
    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        await signIn.SignOutAsync();
        return NoContent();
    }

    public sealed record Credentials(
        [Required, EmailAddress, MaxLength(254)] string Email,
        [Required, MaxLength(128)] string Password);
}
