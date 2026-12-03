using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TypingLab.Web.Data;

var connection = Environment.GetEnvironmentVariable("ConnectionStrings__TypingLab")
    ?? throw new InvalidOperationException("Set ConnectionStrings__TypingLab for the local test database.");
var options = new DbContextOptionsBuilder<TypingLabDbContext>().UseNpgsql(connection).Options;
await using var db = new TypingLabDbContext(options);
Require(!db.Database.HasPendingModelChanges(), "migration snapshot matches the model");
Require(!(await db.Database.GetPendingMigrationsAsync()).Any(), "all migrations are applied");

// Verification data stays inside this transaction and is rolled back on disposal.
await using var transaction = await db.Database.BeginTransactionAsync();
var studentRole = await db.Roles.SingleAsync(role => role.NormalizedName == "STUDENT");
var email = $"typinglab-{Guid.NewGuid():N}@example.test";
var user = new ApplicationUser
{
    Id = Guid.NewGuid(),
    Email = email,
    UserName = email,
    NormalizedEmail = email.ToUpperInvariant(),
    NormalizedUserName = email.ToUpperInvariant()
};
var hasher = new PasswordHasher<ApplicationUser>();
const string testPassword = "TypingLab-Fixture!123";
user.PasswordHash = hasher.HashPassword(user, testPassword);
db.Users.Add(user);
db.UserRoles.Add(new IdentityUserRole<Guid> { UserId = user.Id, RoleId = studentRole.Id });
await db.SaveChangesAsync();
var storedUser = await db.Users.AsNoTracking().SingleAsync(row => row.Id == user.Id);
Require(storedUser.PasswordHash is { } hash
    && hasher.VerifyHashedPassword(storedUser, hash, testPassword) == PasswordVerificationResult.Success
    && await db.UserRoles.AnyAsync(row => row.UserId == user.Id && row.RoleId == studentRole.Id),
    "student identity, password hash and role association persist");

db.Users.Add(new ApplicationUser { Id = Guid.NewGuid(), Email = email, NormalizedEmail = user.NormalizedEmail });
await ExpectDatabaseError(PostgresErrorCodes.UniqueViolation, "EmailIndex",
    "normalized email is unique");

var question = new Question
{
    Id = Guid.NewGuid(),
    Mode = PracticeMode.Passage,
    Difficulty = Difficulty.Beginner,
    Text = "今天我們一起練習。"
};
var challenge = new Challenge
{
    Id = Guid.NewGuid(),
    PlayerId = user.Id,
    Mode = question.Mode,
    Difficulty = question.Difficulty,
    EndedAtUtc = DateTimeOffset.UtcNow,
    EffectiveSeconds = 12,
    CorrectCharactersPerMinute = 40,
    AccuracyPercentage = 87.5m
};
var first = new ChallengePassage { ChallengeId = challenge.Id, Sequence = 1, QuestionId = question.Id };
first.Mistakes.Add(new Mistake { Position = 0, ExpectedCharacter = "今", FirstIncorrectCharacter = "金" });
var second = new ChallengePassage { ChallengeId = challenge.Id, Sequence = 2, QuestionId = question.Id };
second.Mistakes.Add(new Mistake { Position = 0, ExpectedCharacter = "今", FirstIncorrectCharacter = "京" });
challenge.Passages.AddRange([first, second]);
db.AddRange(question, challenge);
await db.SaveChangesAsync();
db.ChangeTracker.Clear();

var updatedQuestion = await db.Questions.SingleAsync(row => row.Id == question.Id);
updatedQuestion.Text = "明天我們一起練習。";
await db.SaveChangesAsync();
var history = await db.Challenges.AsNoTracking()
    .Include(row => row.Passages)
    .SingleAsync(row => row.PlayerId == user.Id && row.Mode == PracticeMode.Passage);
var orderedPassages = history.Passages.OrderBy(row => row.Sequence).ToArray();
Require(history.EffectiveSeconds == 12 && history.AccuracyPercentage == 87.5m
    && history.CorrectCharactersPerMinute == 40 && history.EndedAtUtc.Offset == TimeSpan.Zero
    && orderedPassages.Length == 2 && orderedPassages.All(row => row.QuestionId == question.Id)
    && orderedPassages[0].Mistakes.Single() is { ExpectedCharacter: "今", FirstIncorrectCharacter: "金" }
    && orderedPassages[1].Mistakes.Single() is { ExpectedCharacter: "今", FirstIncorrectCharacter: "京" },
    "history, repeated question per passage and first mistakes survive question edits");

db.Challenges.Add(new Challenge
{
    Id = challenge.Id, PlayerId = user.Id, Mode = question.Mode, Difficulty = question.Difficulty,
    EndedAtUtc = DateTimeOffset.UtcNow, EffectiveSeconds = 1
});
await ExpectDatabaseError(PostgresErrorCodes.UniqueViolation, "PK_Challenges", "duplicate challenge ID is rejected");

db.Challenges.Add(new Challenge
{
    Id = Guid.NewGuid(), PlayerId = user.Id, Mode = question.Mode, Difficulty = question.Difficulty,
    EndedAtUtc = DateTimeOffset.UtcNow, EffectiveSeconds = 0
});
await ExpectDatabaseError(PostgresErrorCodes.CheckViolation, "CK_Challenges_EffectiveSeconds",
    "zero effective seconds is rejected");

var persistedPassage = await db.ChallengePassages.SingleAsync(row =>
    row.ChallengeId == challenge.Id && row.Sequence == 1);
// Use SQL to bypass EF's identity map and exercise the positional database key.
var duplicatePosition = new Mistake { Position = 0, ExpectedCharacter = "今", FirstIncorrectCharacter = "京" };
await transaction.CreateSavepointAsync("verify_position");
try
{
    await db.Database.ExecuteSqlInterpolatedAsync($"""
        INSERT INTO "Mistakes" ("ChallengeId", "PassageSequence", "Position", "ExpectedCharacter", "FirstIncorrectCharacter")
        VALUES ({persistedPassage.ChallengeId}, {persistedPassage.Sequence}, {duplicatePosition.Position},
                {duplicatePosition.ExpectedCharacter}, {duplicatePosition.FirstIncorrectCharacter})
        """);
    throw new InvalidOperationException("FAIL: duplicate character position was accepted");
}
catch (PostgresException exception) when (exception is
    { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "PK_Mistakes" })
{
    await transaction.RollbackToSavepointAsync("verify_position");
    Console.WriteLine("PASS: duplicate character position is rejected");
}
await transaction.RollbackAsync();
Console.WriteLine("PASS: verification transaction rolled back");

async Task ExpectDatabaseError(string sqlState, string constraint, string description)
{
    try
    {
        await db.SaveChangesAsync();
    }
    catch (DbUpdateException exception) when (exception.InnerException is PostgresException postgres
        && postgres.SqlState == sqlState && postgres.ConstraintName == constraint)
    {
        db.ChangeTracker.Clear();
        Console.WriteLine($"PASS: {description}");
        return;
    }

    throw new InvalidOperationException($"FAIL: {description}");
}

static void Require(bool condition, string description)
{
    if (!condition) throw new InvalidOperationException($"FAIL: {description}");
    Console.WriteLine($"PASS: {description}");
}
