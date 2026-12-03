using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Npgsql;
using TypingLab.Web.Data;

namespace TypingLab.Web.Controllers;

[ApiController]
[Authorize]
[Route("api/v1/challenges")]
public sealed class ChallengesController(TypingLabDbContext db, IMemoryCache active) : ControllerBase
{
    private Guid PlayerId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet("difficulties")]
    public async Task<Difficulty[]> Difficulties(CancellationToken cancellationToken) =>
        await db.Questions.Where(question => question.Mode == PracticeMode.Passage)
            .Select(question => question.Difficulty).Distinct().OrderBy(value => value).ToArrayAsync(cancellationToken);

    [HttpPost]
    public async Task<IActionResult> Start(StartInput input, CancellationToken cancellationToken)
    {
        if (!Enum.IsDefined(input.Difficulty)) return BadRequest();
        var session = new PracticeSession(input.Difficulty, User.IsInRole("Student"));
        var question = await SelectQuestion(input.Difficulty, session.Seen, cancellationToken);
        if (question is null) return Conflict(new { message = "目前沒有可用的短文。" });

        var id = Guid.NewGuid();
        session.Questions.Add(question);
        active.Set((PlayerId, id), session);
        return Ok(new { id, passage = question.Text, canSave = session.CanSave, accountId = PlayerId });
    }

    [HttpPost("{id:guid}/next")]
    public async Task<IActionResult> Next(Guid id, NextInput input, CancellationToken cancellationToken)
    {
        if (!active.TryGetValue<PracticeSession>((PlayerId, id), out var session) || session is null)
            return NotFound();
        await session.Gate.WaitAsync(cancellationToken);
        try
        {
            if (session.Closed || input.Sequence <= 0 || input.Sequence > session.Questions.Count) return Conflict();
            if (input.Sequence < session.Questions.Count)
                return Ok(new { passage = session.Questions[input.Sequence].Text });
            if (!IsComplete(session.Questions[^1].Text, input.Text)) return BadRequest();

            var next = await SelectQuestion(session.Difficulty, session.Seen, cancellationToken);
            if (next is null) return Ok(new { passage = (string?)null });
            session.Questions.Add(next);
            return Ok(new { passage = next.Text });
        }
        finally { session.Gate.Release(); }
    }

    [HttpPut("{id:guid}/result")]
    public async Task<IActionResult> Finish(Guid id, FinishInput input, CancellationToken cancellationToken)
    {
        if (!active.TryGetValue<PracticeSession>((PlayerId, id), out var session) || session is null)
        {
            var saved = await db.Challenges.AsNoTracking().SingleOrDefaultAsync(
                row => row.Id == id && row.PlayerId == PlayerId, cancellationToken);
            return saved is null ? NotFound() : Ok(Result(saved, true));
        }

        await session.Gate.WaitAsync(cancellationToken);
        try
        {
            if (session.Result is not null) return Ok(session.Result);
            if (session.Closed || input.EffectiveSeconds < 0 || input.Passages.Length != session.Questions.Count)
                return BadRequest();

            var challenge = new Challenge
            {
                Id = id, PlayerId = PlayerId, Mode = PracticeMode.Passage, Difficulty = session.Difficulty,
                EndedAtUtc = DateTimeOffset.UtcNow, EffectiveSeconds = input.EffectiveSeconds
            };
            var practiced = 0;
            var correct = 0;
            var mistakes = 0;
            for (var index = 0; index < session.Questions.Count; index++)
            {
                var question = session.Questions[index];
                var submission = input.Passages[index];
                if (submission is null || submission.Text is null || submission.Mistakes is null) return BadRequest();
                var expected = Characters(question.Text);
                var actual = Characters(submission.Text);
                if (submission.Reached < actual.Length || submission.Reached > expected.Length
                    || (index < session.Questions.Count - 1 && !IsComplete(question.Text, submission.Text)))
                    return BadRequest();

                var passage = new ChallengePassage { ChallengeId = id, Sequence = index + 1, QuestionId = question.Id };
                var positions = new HashSet<int>();
                foreach (var mistake in submission.Mistakes)
                {
                    if (mistake is null || mistake.Actual is null || mistake.Position < 0
                        || mistake.Position >= submission.Reached || !positions.Add(mistake.Position))
                        return BadRequest();
                    var incorrect = Characters(mistake.Actual);
                    if (incorrect.Length != 1 || incorrect[0].Value == 0 || !IsHan(expected[mistake.Position])
                        || Fold(expected[mistake.Position]) == Fold(incorrect[0])) return BadRequest();
                    passage.Mistakes.Add(new Mistake
                    {
                        Position = mistake.Position, ExpectedCharacter = expected[mistake.Position].ToString(),
                        FirstIncorrectCharacter = mistake.Actual
                    });
                }
                for (var position = 0; position < submission.Reached; position++)
                {
                    if (!IsHan(expected[position])) continue;
                    practiced++;
                    if (position >= actual.Length) continue;
                    if (Fold(expected[position]) == Fold(actual[position])) correct++;
                    else if (!positions.Contains(position)) return BadRequest();
                }
                mistakes += positions.Count;
                challenge.Passages.Add(passage);
            }

            challenge.CorrectCharactersPerMinute = input.EffectiveSeconds == 0 ? 0
                : Math.Round(correct * 60m / input.EffectiveSeconds, 2, MidpointRounding.AwayFromZero);
            challenge.AccuracyPercentage = practiced == 0 ? 0
                : Math.Round((practiced - mistakes) * 100m / practiced, 2, MidpointRounding.AwayFromZero);
            var save = session.CanSave && input.EffectiveSeconds > 0;
            if (save)
            {
                db.Challenges.Add(challenge);
                try
                {
                    await db.SaveChangesAsync(cancellationToken);
                }
                catch (DbUpdateException error) when (error.InnerException is PostgresException
                    { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "PK_Challenges" })
                {
                    var saved = await db.Challenges.AsNoTracking().SingleOrDefaultAsync(
                        row => row.Id == id && row.PlayerId == PlayerId, cancellationToken);
                    if (saved is null) return NotFound();
                    challenge = saved;
                }
            }
            session.Result = Result(challenge, save);
            session.Closed = true;
            active.Remove((PlayerId, id));
            return Ok(session.Result);
        }
        finally { session.Gate.Release(); }
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Abandon(Guid id, CancellationToken cancellationToken)
    {
        if (active.TryGetValue<PracticeSession>((PlayerId, id), out var session) && session is not null)
        {
            await session.Gate.WaitAsync(cancellationToken);
            try
            {
                session.Closed = true;
                active.Remove((PlayerId, id));
            }
            finally { session.Gate.Release(); }
        }
        return NoContent();
    }

    [HttpGet("history")]
    public async Task<IActionResult> History(PracticeMode? mode, Difficulty? difficulty, CancellationToken cancellationToken)
    {
        if ((mode.HasValue && !Enum.IsDefined(mode.Value))
            || (difficulty.HasValue && !Enum.IsDefined(difficulty.Value))) return BadRequest();
        var rows = await db.Challenges.AsNoTracking().Where(row => row.PlayerId == PlayerId
                && (!mode.HasValue || row.Mode == mode)
                && (!difficulty.HasValue || row.Difficulty == difficulty))
            .OrderByDescending(row => row.EndedAtUtc).Include(row => row.Passages)
            .ToListAsync(cancellationToken);
        return Ok(rows.Select(row => new
        {
            row.Id, row.Mode, row.Difficulty, row.EndedAtUtc, row.EffectiveSeconds,
            row.CorrectCharactersPerMinute, row.AccuracyPercentage,
            passages = row.Passages.OrderBy(passage => passage.Sequence).Select(passage => new
            {
                passage.Sequence, mistakes = passage.Mistakes.OrderBy(mistake => mistake.Position)
            })
        }));
    }

    private async Task<Question?> SelectQuestion(
        Difficulty difficulty, HashSet<Guid> seen, CancellationToken cancellationToken)
    {
        var questions = await db.Questions.AsNoTracking()
            .Where(row => row.Mode == PracticeMode.Passage && row.Difficulty == difficulty)
            .ToListAsync(cancellationToken);
        if (questions.Count == 0) return null;
        var available = questions.Where(question => !seen.Contains(question.Id)).ToArray();
        if (available.Length == 0)
        {
            seen.Clear();
            available = questions.ToArray();
        }
        var chosen = available[Random.Shared.Next(available.Length)];
        seen.Add(chosen.Id);
        return chosen;
    }

    private static object Result(Challenge row, bool saved) => new
    {
        saved, row.EffectiveSeconds, row.CorrectCharactersPerMinute, row.AccuracyPercentage
    };

    private static bool IsComplete(string expected, string actual) =>
        expected.EnumerateRunes().Select(Fold).SequenceEqual(actual.EnumerateRunes().Select(Fold));

    private static System.Text.Rune[] Characters(string text) => text.EnumerateRunes().ToArray();

    private static int Fold(System.Text.Rune character) => character.Value switch
    {
        0x3000 => ' ',
        >= 0xff01 and <= 0xff5e => character.Value - 0xfee0,
        _ => character.Value
    };

    private static bool IsHan(System.Text.Rune character) => character.Value is
        0x3007 or >= 0x3400 and <= 0x4dbf or >= 0x4e00 and <= 0x9fff
        or >= 0xf900 and <= 0xfaff or >= 0x20000 and <= 0x2fa1f
        or >= 0x30000 and <= 0x3347f;

    private sealed class PracticeSession(Difficulty difficulty, bool canSave)
    {
        public Difficulty Difficulty { get; } = difficulty;
        public bool CanSave { get; } = canSave;
        public List<Question> Questions { get; } = [];
        public HashSet<Guid> Seen { get; } = [];
        public SemaphoreSlim Gate { get; } = new(1);
        public bool Closed { get; set; }
        public object? Result { get; set; }
    }

    public sealed record StartInput(Difficulty Difficulty);
    public sealed record NextInput(int Sequence, string Text);
    public sealed record FinishInput(int EffectiveSeconds, PassageInput[] Passages);
    public sealed record PassageInput(string Text, int Reached, MistakeInput[] Mistakes);
    public sealed record MistakeInput(int Position, string Actual);
}
