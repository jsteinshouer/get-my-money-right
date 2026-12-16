using System.Net;
using Api.Tests.Fixtures;
using static Api.Features.Import.Import;
using static Api.Features.Transactions.Transactions;
using static Api.Tests.Features.Import.ImportTestHelpers;

namespace Api.Tests.Features.Import;

/// <summary>
/// The one path by which a rule touches the ledger (ADR-0002): it fills an absent category, unions
/// tags, and corrects Need/Want only where the transaction has no category — a guess, not anyone's
/// judgment. The number it reports is the number the count promised, and the number that moved.
/// Every rule here is scoped to its test's own account.
/// </summary>
public class ApplyToExistingTests : IClassFixture<BudgetApiFactory>
{
    private readonly BudgetApiFactory _factory;

    public ApplyToExistingTests(BudgetApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task Apply_ChangesExactlyAsManyTransactionsAsTheCountReported()
    {
        var client = await LoggedInClientAsync(_factory);
        var accountId = await CreateAccountAsync(client, $"Apply Count {Guid.NewGuid():N}");
        var stored = await ImportSignedAmountAsync(client, accountId);
        var dining = await CreateCategoryAsync(client, $"Dining {Guid.NewGuid():N}");
        var groceries = await CreateCategoryAsync(client, $"Groceries {Guid.NewGuid():N}");
        var tracked = await CreateTagAsync(client, $"Tracked {Guid.NewGuid():N}");
        await FileAsync(client, stored.Single(t => t.Description == "KROGER #442"), dining, NeedWant.Need);
        await FileAsync(client, stored.Single(t => t.Description == "BOOKS, ETC"), dining, NeedWant.Want);
        // Filed and already carrying the rule's tag: it matches, and nothing about it would change.
        await TagAsync(client, stored.Single(t => t.Description == "KROGER #442").Id, tracked);
        var rule = await CreateAssignmentRuleAsync(client, new CreateAssignmentRule.Command(
            accountId, "O", IgnoreMatchType.Contains, groceries, NeedWant.Need, [tracked]));
        var before = await TransactionsOnAsync(client, accountId);

        var count = await CountExistingMatchesAsync(client, rule.Id);
        var result = await ApplyToExistingAsync(client, rule.Id);

        var after = await TransactionsOnAsync(client, accountId);
        var moved = after.Count(a => !SameReading(a, before.Single(b => b.Id == a.Id)));
        Assert.Equal(new CountExistingMatches.Response(5, 4), count);
        Assert.Equal(count.WouldChange, result.Changed);
        Assert.Equal(result.Changed, moved);
        // Applied once, there is nothing left for it to do.
        Assert.Equal(new CountExistingMatches.Response(5, 0), await CountExistingMatchesAsync(client, rule.Id));
    }

    [Fact]
    public async Task Apply_FillsAnAbsentCategory_AndLeavesTheGuessedWantWhenTheRuleSaysNothingOfIt()
    {
        var client = await LoggedInClientAsync(_factory);
        var accountId = await CreateAccountAsync(client, $"Apply Category {Guid.NewGuid():N}");
        await ImportSignedAmountAsync(client, accountId);
        var groceries = await CreateCategoryAsync(client, $"Groceries {Guid.NewGuid():N}");
        var rule = await CreateAssignmentRuleAsync(client, new CreateAssignmentRule.Command(
            accountId, "KROGER", IgnoreMatchType.Contains, groceries, null, []));

        var result = await ApplyToExistingAsync(client, rule.Id);

        var after = await TransactionsOnAsync(client, accountId);
        var kroger = after.Single(t => t.Description == "KROGER #442");
        Assert.Equal(1, result.Changed);
        Assert.Equal(groceries, kroger.CategoryId);
        Assert.Equal(NeedWant.Want, kroger.NeedWant);
        // Only the matching row left the review queue.
        Assert.Equal(5, after.Count(t => t.CategoryId is null));
    }

    [Fact]
    public async Task Apply_NeverReplacesACategorySomeoneChose()
    {
        var client = await LoggedInClientAsync(_factory);
        var accountId = await CreateAccountAsync(client, $"Apply Keep Category {Guid.NewGuid():N}");
        var stored = await ImportSignedAmountAsync(client, accountId);
        var fuel = await CreateCategoryAsync(client, $"Fuel {Guid.NewGuid():N}");
        var groceries = await CreateCategoryAsync(client, $"Groceries {Guid.NewGuid():N}");
        await FileAsync(client, stored.Single(t => t.Description == "SHELL OIL 5578"), fuel, NeedWant.Need);
        var rule = await CreateAssignmentRuleAsync(client, new CreateAssignmentRule.Command(
            accountId, "SHELL", IgnoreMatchType.Contains, groceries, null, []));

        var result = await ApplyToExistingAsync(client, rule.Id);

        Assert.Equal(0, result.Changed);
        var shell = (await TransactionsOnAsync(client, accountId)).Single(t => t.Description == "SHELL OIL 5578");
        Assert.Equal(fuel, shell.CategoryId);
    }

    [Fact]
    public async Task Apply_UnionsTagsOntoTransactionsThatAlreadyCarryOthers()
    {
        var client = await LoggedInClientAsync(_factory);
        var accountId = await CreateAccountAsync(client, $"Apply Tags {Guid.NewGuid():N}");
        var stored = await ImportSignedAmountAsync(client, accountId);
        var coffee = stored.Single(t => t.Description == "BLUE BOTTLE COFFEE");
        var fuel = await CreateCategoryAsync(client, $"Fuel {Guid.NewGuid():N}");
        var vacation = await CreateTagAsync(client, $"Vacation {Guid.NewGuid():N}");
        var deductible = await CreateTagAsync(client, $"Deductible {Guid.NewGuid():N}");
        await FileAsync(client, coffee, fuel, NeedWant.Want);
        await TagAsync(client, coffee.Id, deductible);
        var rule = await CreateAssignmentRuleAsync(client, new CreateAssignmentRule.Command(
            accountId, "BLUE BOTTLE", IgnoreMatchType.StartsWith, null, null, [vacation]));

        var result = await ApplyToExistingAsync(client, rule.Id);

        Assert.Equal(1, result.Changed);
        var after = (await TransactionsOnAsync(client, accountId)).Single(t => t.Id == coffee.Id);
        Assert.Equal(new[] { deductible, vacation }.Order(), after.TagIds.Order());
        // A tag lands on a filed transaction too — it is additive, and its filing stays as it was.
        Assert.Equal(fuel, after.CategoryId);
        Assert.Equal(NeedWant.Want, after.NeedWant);
    }

    [Fact]
    public async Task Apply_CorrectsNeedWantOnUncategorizedTransactionsOnly()
    {
        var client = await LoggedInClientAsync(_factory);
        var accountId = await CreateAccountAsync(client, $"Apply Need {Guid.NewGuid():N}");
        var stored = await ImportSignedAmountAsync(client, accountId);
        var utilities = await CreateCategoryAsync(client, $"Utilities {Guid.NewGuid():N}");
        // Two rows the rule matches: one still in the queue with the import's guessed Want, one a
        // person filed as a Want on purpose.
        await FileAsync(client, stored.Single(t => t.Description == "SHELL OIL 5578"), utilities, NeedWant.Want);
        var rule = await CreateAssignmentRuleAsync(client, new CreateAssignmentRule.Command(
            accountId, "L", IgnoreMatchType.Contains, null, NeedWant.Need, []));

        var result = await ApplyToExistingAsync(client, rule.Id);

        var after = await TransactionsOnAsync(client, accountId);
        // BLUE BOTTLE COFFEE and CITY UTILITIES were guesses; SHELL OIL was someone's judgment.
        Assert.Equal(2, result.Changed);
        Assert.Equal(NeedWant.Need, after.Single(t => t.Description == "BLUE BOTTLE COFFEE").NeedWant);
        Assert.Equal(NeedWant.Need, after.Single(t => t.Description == "CITY UTILITIES").NeedWant);
        Assert.Equal(NeedWant.Want, after.Single(t => t.Description == "SHELL OIL 5578").NeedWant);
    }

    [Fact]
    public async Task Apply_LeavesACategorizedTransactionsNeedWantUntouched_EvenWhileTaggingIt()
    {
        var client = await LoggedInClientAsync(_factory);
        var accountId = await CreateAccountAsync(client, $"Apply Survives {Guid.NewGuid():N}");
        var stored = await ImportSignedAmountAsync(client, accountId);
        var groceries = await CreateCategoryAsync(client, $"Groceries {Guid.NewGuid():N}");
        var treats = await CreateCategoryAsync(client, $"Treats {Guid.NewGuid():N}");
        var weekly = await CreateTagAsync(client, $"Weekly shop {Guid.NewGuid():N}");
        var kroger = stored.Single(t => t.Description == "KROGER #442");
        await FileAsync(client, kroger, treats, NeedWant.Want);
        var rule = await CreateAssignmentRuleAsync(client, new CreateAssignmentRule.Command(
            accountId, "KROGER", IgnoreMatchType.Contains, groceries, NeedWant.Need, [weekly]));

        var result = await ApplyToExistingAsync(client, rule.Id);

        Assert.Equal(1, result.Changed);
        var after = (await TransactionsOnAsync(client, accountId)).Single(t => t.Id == kroger.Id);
        Assert.Equal(treats, after.CategoryId);
        Assert.Equal(NeedWant.Want, after.NeedWant);
        Assert.Equal([weekly], after.TagIds);
    }

    [Fact]
    public async Task Apply_ForARuleThatDoesNotExist_ReturnsNotFound()
    {
        var client = await LoggedInClientAsync(_factory);

        var response = await PostApplyToExistingAsync(client, 987654);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    private static bool SameReading(
        Api.Features.Transactions.Transactions.FetchAll.Response a,
        Api.Features.Transactions.Transactions.FetchAll.Response b) =>
        a.CategoryId == b.CategoryId && a.NeedWant == b.NeedWant && a.TagIds.Order().SequenceEqual(b.TagIds.Order());
}
