using Microsoft.AspNetCore.Identity;

namespace TypingLab.Web.Data;

public sealed class ApplicationUser : IdentityUser<Guid>;

public enum PracticeMode
{
    Passage = 1,
    Vocabulary = 2
}

public enum Difficulty
{
    Beginner = 1,
    Intermediate = 2,
    Advanced = 3
}

public sealed class Question
{
    public Guid Id { get; set; }
    public PracticeMode Mode { get; set; }
    public Difficulty Difficulty { get; set; }
    public required string Text { get; set; }
}

// Only challenges eligible for history have a row here.
public sealed class Challenge
{
    public Guid Id { get; set; }
    public Guid PlayerId { get; set; }
    public PracticeMode Mode { get; set; }
    public Difficulty Difficulty { get; set; }
    public DateTimeOffset EndedAtUtc { get; set; }
    public int EffectiveSeconds { get; set; }
    public decimal CorrectCharactersPerMinute { get; set; }
    public decimal AccuracyPercentage { get; set; }
    public List<ChallengePassage> Passages { get; } = [];
}

public sealed class ChallengePassage
{
    public Guid ChallengeId { get; set; }
    public int Sequence { get; set; }
    public Guid QuestionId { get; set; }
    public List<Mistake> Mistakes { get; } = [];
}

public sealed class Mistake
{
    public int Position { get; set; }
    public required string ExpectedCharacter { get; set; }
    public required string FirstIncorrectCharacter { get; set; }
}
