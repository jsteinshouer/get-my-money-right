using System.Net;
using Api.Tests.Fixtures;
using static Api.Features.Import.Import;
using static Api.Features.Transactions.Transactions;
using static Api.Tests.Features.Import.ImportTestHelpers;

namespace Api.Tests.Features.Import;

/// <summary>
/// Before a rule touches the ledger the household is told two numbers: how many stored transactions
/// it matches, and how many of those it would actually change. They differ exactly where someone has
/// already filed a transaction — that is ADR-0002 made visible. Every rule here is scoped to its
/// test's own account, so transactions written by other tests can never be counted.
/// </summary>
public class CountExistingMatchesTests : IClassFixture<BudgetApiFactory>
{
    private readonly BudgetApiFactory _factory;

    public CountExistingMatchesTests(BudgetApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task Count_SeparatesWhatMatchesFromWhatWouldChange()
    {
        var client = await LoggedInClientAsync(_factory);
        var accountId = await CreateAccountAsync(client, $"Count {Guid.NewGuid():N}");
        var stored = await ImportSignedAmountAsync(client, accountId);
        var dining = await CreateCategoryAsync(client, $"Dining {Guid.NewGuid():N}");
        var groceries = await CreateCategoryAsync(client, $"Groceries {Guid.NewGuid():N}");
        // Filed by hand already: the rule matches them, but a filed transaction keeps its own reading.
        await FileAsync(client, stored.Single(t => t.Description == "KROGER #442"), dining, NeedWant.Need);
        await FileAsync(client, stored.Single(t => t.Description == "BOOKS, ETC"), dining, NeedWant.Want);
        var rule = await CreateAssignmentRuleAsync(client, new CreateAssignmentRule.Command(
            accountId, "O", IgnoreMatchType.Contains, groceries, NeedWant.Need, []));

        var count = await CountExistingMatchesAsync(client, rule.Id);

        // KROGER, SHELL OIL, BOOKS, AUTOPAY and BLUE BOTTLE carry an O; CITY UTILITIES does not.
        Assert.Equal(new CountExistingMatches.Response(5, 3), count);
    }

    [Fact]
    public async Task Count_MatchesWithoutRegardToCase()
    {
        var client = await LoggedInClientAsync(_factory);
        var accountId = await CreateAccountAsync(client, $"Count Case {Guid.NewGuid():N}");
        await ImportSignedAmountAsync(client, accountId);
        var groceries = await CreateCategoryAsync(client, $"Groceries {Guid.NewGuid():N}");
        var rule = await CreateAssignmentRuleAsync(client, new CreateAssignmentRule.Command(
            accountId, "kroger", IgnoreMatchType.StartsWith, groceries, null, []));

        var count = await CountExistingMatchesAsync(client, rule.Id);

        Assert.Equal(new CountExistingMatches.Response(1, 1), count);
    }

    [Fact]
    public async Task Count_WhenEveryMatchIsAlreadyFiled_ReportsMatchesButNothingToChange()
    {
        var client = await LoggedInClientAsync(_factory);
        var accountId = await CreateAccountAsync(client, $"Count Filed {Guid.NewGuid():N}");
        var stored = await ImportSignedAmountAsync(client, accountId);
        var fuel = await CreateCategoryAsync(client, $"Fuel {Guid.NewGuid():N}");
        var groceries = await CreateCategoryAsync(client, $"Groceries {Guid.NewGuid():N}");
        await FileAsync(client, stored.Single(t => t.Description == "SHELL OIL 5578"), fuel, NeedWant.Want);
        var rule = await CreateAssignmentRuleAsync(client, new CreateAssignmentRule.Command(
            accountId, "SHELL", IgnoreMatchType.Contains, groceries, NeedWant.Need, []));

        var count = await CountExistingMatchesAsync(client, rule.Id);

        Assert.Equal(new CountExistingMatches.Response(1, 0), count);
    }

    [Fact]
    public async Task Count_ForARuleScopedToAnotherAccount_MatchesNothingHere()
    {
        var client = await LoggedInClientAsync(_factory);
        var accountId = await CreateAccountAsync(client, $"Count Here {Guid.NewGuid():N}");
        var otherAccountId = await CreateAccountAsync(client, $"Count There {Guid.NewGuid():N}");
        await ImportSignedAmountAsync(client, accountId);
        var groceries = await CreateCategoryAsync(client, $"Groceries {Guid.NewGuid():N}");
        var rule = await CreateAssignmentRuleAsync(client, new CreateAssignmentRule.Command(
            otherAccountId, "KROGER", IgnoreMatchType.Contains, groceries, null, []));

        var count = await CountExistingMatchesAsync(client, rule.Id);

        Assert.Equal(new CountExistingMatches.Response(0, 0), count);
    }

    [Fact]
    public async Task Count_ForARuleThatDoesNotExist_ReturnsNotFound()
    {
        var client = await LoggedInClientAsync(_factory);

        var response = await client.GetAsync("/api/import/assignment-rules/987654/existing-matches");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }
}
