using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace TypingLab.Web.Data;

public sealed class TypingLabDbContext(DbContextOptions<TypingLabDbContext> options)
    : IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>(options)
{
    public DbSet<Question> Questions => Set<Question>();
    public DbSet<Challenge> Challenges => Set<Challenge>();
    public DbSet<ChallengePassage> ChallengePassages => Set<ChallengePassage>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        builder.Entity<ApplicationUser>().Property(user => user.Email).IsRequired();
        builder.Entity<ApplicationUser>().Property(user => user.NormalizedEmail).IsRequired();
        builder.Entity<ApplicationUser>().HasIndex(user => user.NormalizedEmail).IsUnique();
        builder.Entity<IdentityRole<Guid>>().HasData(new IdentityRole<Guid>
        {
            Id = new Guid("18eedbac-732d-47b0-96ba-1724366c1e2d"),
            Name = "Student",
            NormalizedName = "STUDENT",
            ConcurrencyStamp = "18eedbac-732d-47b0-96ba-1724366c1e2d"
        });

        builder.Entity<Question>(question =>
        {
            question.HasData(PracticeQuestions.Initial);
            question.HasIndex(value => new { value.Mode, value.Difficulty });
            question.ToTable(table =>
            {
                table.HasCheckConstraint("CK_Questions_Mode", "\"Mode\" IN (1, 2)");
                table.HasCheckConstraint("CK_Questions_Difficulty", "\"Difficulty\" IN (1, 2, 3)");
                table.HasCheckConstraint("CK_Questions_Text", "char_length(btrim(\"Text\")) > 0");
            });
        });

        builder.Entity<Challenge>(challenge =>
        {
            challenge.Property(value => value.Id).ValueGeneratedNever();
            challenge.HasOne<ApplicationUser>().WithMany().HasForeignKey(value => value.PlayerId)
                .OnDelete(DeleteBehavior.Restrict);
            challenge.HasIndex(value => new { value.PlayerId, value.EndedAtUtc });
            challenge.ToTable(table =>
            {
                table.HasCheckConstraint("CK_Challenges_Mode", "\"Mode\" IN (1, 2)");
                table.HasCheckConstraint("CK_Challenges_Difficulty", "\"Difficulty\" IN (1, 2, 3)");
                table.HasCheckConstraint("CK_Challenges_EffectiveSeconds", "\"EffectiveSeconds\" > 0");
                table.HasCheckConstraint("CK_Challenges_Speed", "\"CorrectCharactersPerMinute\" >= 0");
                table.HasCheckConstraint("CK_Challenges_Accuracy", "\"AccuracyPercentage\" BETWEEN 0 AND 100");
            });
        });

        builder.Entity<ChallengePassage>(passage =>
        {
            passage.HasKey(value => new { value.ChallengeId, value.Sequence });
            passage.HasOne<Challenge>().WithMany(value => value.Passages).HasForeignKey(value => value.ChallengeId);
            passage.HasOne<Question>().WithMany().HasForeignKey(value => value.QuestionId)
                .OnDelete(DeleteBehavior.Restrict);
            passage.ToTable(table => table.HasCheckConstraint("CK_ChallengePassages_Sequence", "\"Sequence\" > 0"));
            passage.OwnsMany(value => value.Mistakes, mistake =>
            {
                mistake.ToTable("Mistakes", table =>
                {
                    table.HasCheckConstraint("CK_Mistakes_Position", "\"Position\" >= 0");
                    table.HasCheckConstraint("CK_Mistakes_Characters",
                        "char_length(\"ExpectedCharacter\") = 1 AND char_length(\"FirstIncorrectCharacter\") = 1");
                });
                mistake.WithOwner().HasForeignKey("ChallengeId", "PassageSequence");
                mistake.HasKey("ChallengeId", "PassageSequence", nameof(Mistake.Position));
                mistake.Property(value => value.Position).ValueGeneratedNever();
                mistake.Property(value => value.ExpectedCharacter).HasMaxLength(1);
                mistake.Property(value => value.FirstIncorrectCharacter).HasMaxLength(1);
            });
        });
    }
}
