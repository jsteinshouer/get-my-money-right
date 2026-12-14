using System.Security.Claims;
using Api.Data;
using FluentValidation;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using static Api.Features.Tags.Tags;
using static Api.Features.Transactions.Transactions;

namespace Api.Features.Import;

public static partial class Import
{
    /// <summary>
    /// The import itself: the held file read through the account's saved mapping and the
    /// <see cref="Pipeline"/>, and every row that survives it written as a transaction carrying what
    /// the assignment rules decided for it. Whatever no rule decided arrives uncategorized and as a
    /// Want (ADR-0001): uncategorized is the review queue, and a guessed Want overstates
    /// discretionary spending where a guessed Need would quietly hide it.
    ///
    /// The household's one-off corrections from the preview ride along as <see cref="Override"/>s and
    /// are written in place of what the rules decided for those rows. They belong to this import
    /// alone: nothing here touches a rule.
    /// </summary>
    public static partial class Confirm
    {
        /// <summary>The corrections made in the preview; none is the same as an empty list.</summary>
        public record class Command(IReadOnlyList<Override>? Overrides);

        /// <summary>
        /// What one row is to be written as instead of what the rules decided: the whole of it, so a
        /// null <paramref name="CategoryId"/> means "no category" — sent to the review queue on
        /// purpose. <paramref name="Row"/> is the row's place in the file, as the preview printed it.
        /// An override on a row that is no longer going in — a rule has struck it since — is moot.
        /// </summary>
        public record class Override(int Row, int? CategoryId, NeedWant NeedWant, IReadOnlyList<int>? TagIds);

        public record class Response(int Imported, int SkippedIgnored, int SkippedDuplicate);

        public class Validator : AbstractValidator<Command>
        {
            public Validator()
            {
                RuleForEach(x => x.Overrides).ChildRules(o =>
                {
                    o.RuleFor(x => x.Row).GreaterThanOrEqualTo(0);
                    o.RuleFor(x => x.NeedWant).IsInEnum();
                });

                // Two corrections to one row would leave which of them is written to chance.
                RuleFor(x => x.Overrides)
                    .Must(overrides => overrides is null || overrides.Select(o => o.Row).Distinct().Count() == overrides.Count)
                    .WithMessage("Each row can be corrected only once.");
            }
        }

        public class Handler
        {
            /// <summary>
            /// Both household members may import the same export at once. The duplicate check is
            /// only true until the next insert, so confirms run one at a time.
            /// </summary>
            private static readonly SemaphoreSlim Gate = new(1, 1);

            private readonly BudgetDbContext _db;
            private readonly PreviewCache _cache;
            private readonly Pipeline _pipeline;

            public Handler(BudgetDbContext db, PreviewCache cache, Pipeline pipeline)
            {
                _db = db ?? throw new ArgumentNullException(nameof(db));
                _cache = cache ?? throw new ArgumentNullException(nameof(cache));
                _pipeline = pipeline ?? throw new ArgumentNullException(nameof(pipeline));
            }

            public async Task<Results<Ok<Response>, NotFound, ValidationProblem>> HandleAsync(
                string token, Command command, string createdByUserId, CancellationToken cancellationToken)
            {
                var overrides = (command.Overrides ?? []).ToDictionary(o => o.Row);
                await Gate.WaitAsync(cancellationToken);
                try
                {
                    // Read inside the gate, so a second confirm of the same file finds it already
                    // consumed rather than importing it twice.
                    var entry = _cache.Find(token);
                    if (entry is null)
                    {
                        return TypedResults.NotFound();
                    }

                    // The saved mapping, not whatever the client last previewed with: the mapping is
                    // remembered so that the next export from this bank imports the same way.
                    var saved = await _db.CsvImportMappings
                        .AsNoTracking()
                        .FirstOrDefaultAsync(m => m.AccountId == entry.AccountId, cancellationToken);
                    if (saved is null)
                    {
                        return Problem("Save the column mapping for this account before importing.");
                    }

                    var mapping = new RowReader.Mapping(
                        saved.Delimiter,
                        saved.HasHeaderRow,
                        saved.DateFormat,
                        saved.DateColumn,
                        saved.DescriptionColumn,
                        saved.AmountColumn,
                        saved.DebitColumn,
                        saved.CreditColumn);

                    // Checked before anything is read or written, so a correction naming a category or
                    // tag deleted since the preview leaves the file held for another try.
                    if (!await NamesStillExistAsync(overrides.Values, cancellationToken))
                    {
                        return Problem("A category or tag one of your corrections names no longer exists. Read the file again and correct the row.");
                    }

                    var rows = await _pipeline.ReadAsync(entry.AccountId, entry.Text, mapping, cancellationToken);

                    // Refused rather than imported around: counts that leave rows unaccounted for
                    // are not counts the household can check against the file.
                    var unreadable = rows.Count(r => r.Outcome == Pipeline.Outcome.Unreadable);
                    if (unreadable > 0)
                    {
                        return Problem(unreadable == 1
                            ? "1 row could not be read. Fix the mapping, or write a rule that skips it, then import."
                            : $"{unreadable} rows could not be read. Fix the mapping, or write a rule that skips them, then import.");
                    }

                    // What each row going in is written as: the household's correction where they
                    // made one, otherwise what the rules decided.
                    var goingIn = rows
                        .Select((row, index) => (Row: row, Written: overrides.TryGetValue(index, out var o)
                            ? new Written(o.CategoryId, o.NeedWant, (o.TagIds ?? []).Distinct().ToList())
                            : new Written(row.Assigned?.CategoryId, row.Assigned?.NeedWant ?? NeedWant.Want, row.Assigned?.TagIds ?? [])))
                        .Where(pair => pair.Row.Outcome == Pipeline.Outcome.Import)
                        .ToList();
                    var imported = goingIn
                        .Select(pair => new Transaction
                        {
                            AccountId = entry.AccountId,
                            CategoryId = pair.Written.CategoryId,
                            Date = pair.Row.Date!.Value,
                            Amount = pair.Row.Amount!.Value,
                            Description = pair.Row.Description!,
                            NeedWant = pair.Written.NeedWant,
                            CreatedByUserId = createdByUserId,
                        })
                        .ToList();

                    // The tags need the transactions' ids, so they are written second; one database
                    // transaction keeps an import from landing without the tags its rules gave it.
                    await using var write = await _db.Database.BeginTransactionAsync(cancellationToken);
                    _db.Transactions.AddRange(imported);
                    await _db.SaveChangesAsync(cancellationToken);

                    _db.TransactionTags.AddRange(goingIn
                        .Zip(imported)
                        .SelectMany(pair => pair.First.Written.TagIds
                            .Select(tagId => new TransactionTag { TransactionId = pair.Second.Id, TagId = tagId })));
                    await _db.SaveChangesAsync(cancellationToken);
                    await write.CommitAsync(cancellationToken);

                    // The file has done its job; confirming it again would only re-run the dedupe.
                    _cache.Remove(token);

                    return TypedResults.Ok(new Response(
                        imported.Count,
                        rows.Count(r => r.Outcome == Pipeline.Outcome.Ignored),
                        rows.Count(r => r.Outcome == Pipeline.Outcome.Duplicate)));
                }
                finally
                {
                    Gate.Release();
                }
            }

            private async Task<bool> NamesStillExistAsync(
                IEnumerable<Override> overrides, CancellationToken cancellationToken)
            {
                var categoryIds = overrides.Select(o => o.CategoryId).OfType<int>().Distinct().ToList();
                var tagIds = overrides.SelectMany(o => o.TagIds ?? []).Distinct().ToList();
                var categories = await _db.Categories.CountAsync(c => categoryIds.Contains(c.Id), cancellationToken);
                var tags = await _db.Tags.CountAsync(t => tagIds.Contains(t.Id), cancellationToken);
                return categories == categoryIds.Count && tags == tagIds.Count;
            }

            private record class Written(int? CategoryId, NeedWant NeedWant, IReadOnlyList<int> TagIds);

            private static ValidationProblem Problem(string message) =>
                TypedResults.ValidationProblem(new Dictionary<string, string[]> { ["file"] = [message] });
        }
    }

    public static IServiceCollection AddConfirm(this IServiceCollection services) => services
        .AddScoped<Confirm.Handler>();

    public static IEndpointRouteBuilder MapConfirm(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/previews/{token}/confirm", async (
            string token, [FromBody] Confirm.Command? command, ClaimsPrincipal user, Confirm.Handler handler,
            CancellationToken ct) =>
        {
            var userId = user.FindFirstValue(ClaimTypes.NameIdentifier)!;
            // No body is no corrections: the import as the rules read it.
            return await handler.HandleAsync(token, command ?? new Confirm.Command(null), userId, ct);
        });
        return endpoints;
    }
}
