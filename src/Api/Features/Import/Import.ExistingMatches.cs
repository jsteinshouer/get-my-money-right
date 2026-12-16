using Api.Data;
using Microsoft.EntityFrameworkCore;
using static Api.Features.Tags.Tags;
using static Api.Features.Transactions.Transactions;

namespace Api.Features.Import;

public static partial class Import
{
    /// <summary>
    /// An assignment rule held up against the ledger — the one place it ever is (ADR-0002). The count
    /// the household is shown and the change it accepts are both read from <see cref="ReadAsync"/>
    /// and <see cref="WouldChange"/>, so the number accepted is the number that moves.
    /// </summary>
    public static class ExistingMatches
    {
        /// <summary>A stored transaction the rule matches, and the rule's tags it already carries.</summary>
        public record class Match(Transaction Transaction, IReadOnlySet<int> RuleTagsCarried);

        public record class Reading(ImportAssignmentRule Rule, IReadOnlyList<int> RuleTagIds, IReadOnlyList<Match> Matches)
        {
            public IReadOnlyList<Match> Changing() => Matches.Where(m => WouldChange(this, m)).ToList();
        }

        /// <returns>Null when there is no such rule. The transactions come back tracked.</returns>
        public static async Task<Reading?> ReadAsync(BudgetDbContext db, int ruleId, CancellationToken cancellationToken)
        {
            var rule = await db.ImportAssignmentRules.FirstOrDefaultAsync(r => r.Id == ruleId, cancellationToken);
            if (rule is null)
            {
                return null;
            }

            var ruleTagIds = await db.ImportAssignmentRuleTags
                .Where(rt => rt.RuleId == ruleId)
                .Select(rt => rt.TagId)
                .ToListAsync(cancellationToken);

            // Matched here rather than in SQL so "contains" means exactly what it means at import —
            // SQLite's LIKE folds case for ASCII only — and against the description normalised the
            // way an imported row's is, which is the text the rule was written from.
            var inScope = await db.Transactions
                .Where(t => rule.AccountId == null || t.AccountId == rule.AccountId)
                .ToListAsync(cancellationToken);
            var matching = inScope
                .Where(t => Csv.NormaliseDescription(t.Description) is { } description && RuleMatching.Matches(rule, description))
                .ToList();

            var matchingIds = matching.Select(t => t.Id).ToHashSet();
            var carried = (await db.TransactionTags
                    .Where(tt => ruleTagIds.Contains(tt.TagId))
                    .ToListAsync(cancellationToken))
                .Where(tt => matchingIds.Contains(tt.TransactionId))
                .ToLookup(tt => tt.TransactionId, tt => tt.TagId);

            return new Reading(
                rule,
                ruleTagIds,
                matching.Select(t => new Match(t, carried[t.Id].ToHashSet())).ToList());
        }

        /// <summary>
        /// Whether applying the rule would change this transaction: a category to fill, a tag to add,
        /// or a Need/Want to correct — the last only while the transaction has no category, because
        /// until then its Need/Want is the import's guess and after it is someone's judgment.
        /// </summary>
        public static bool WouldChange(Reading reading, Match match)
        {
            var (rule, transaction) = (reading.Rule, match.Transaction);
            var uncategorized = transaction.CategoryId is null;
            return (uncategorized && rule.CategoryId is not null)
                || (uncategorized && rule.NeedWant is { } needWant && transaction.NeedWant != needWant)
                || reading.RuleTagIds.Any(tagId => !match.RuleTagsCarried.Contains(tagId));
        }

        /// <summary>Writes the change <see cref="WouldChange"/> describes onto a tracked transaction.</summary>
        public static void Apply(BudgetDbContext db, Reading reading, Match match)
        {
            var (rule, transaction) = (reading.Rule, match.Transaction);
            if (transaction.CategoryId is null)
            {
                transaction.NeedWant = rule.NeedWant ?? transaction.NeedWant;
                transaction.CategoryId = rule.CategoryId;
            }

            db.TransactionTags.AddRange(reading.RuleTagIds
                .Where(tagId => !match.RuleTagsCarried.Contains(tagId))
                .Select(tagId => new TransactionTag { TransactionId = transaction.Id, TagId = tagId }));
        }
    }
}
