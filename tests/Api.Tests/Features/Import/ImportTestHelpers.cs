using System.Net.Http.Headers;
using System.Net.Http.Json;
using Api.Tests.Fixtures;
using static Api.Features.Accounts.Accounts;
using static Api.Features.Import.Import;
using TransactionsFeature = Api.Features.Transactions.Transactions;
using CategoriesFeature = Api.Features.Categories.Categories;
using TagsFeature = Api.Features.Tags.Tags;

namespace Api.Tests.Features.Import;

public static class ImportTestHelpers
{
    /// <summary>The sample CSVs live beside the test assembly; see Api.Tests.csproj.</summary>
    public static string FixturePath(string fileName) =>
        Path.Combine(AppContext.BaseDirectory, "Fixtures", "Csv", fileName);

    public static async Task<int> CreateAccountAsync(HttpClient client, string name)
    {
        var response = await client.PostAsJsonAsync(
            "/api/accounts", new Create.Command(name, AccountType.CreditCard), TestClientExtensions.JsonOptions);
        response.EnsureSuccessStatusCode();
        var account = await response.Content.ReadFromJsonAsync<Create.Response>(TestClientExtensions.JsonOptions);
        return account!.Id;
    }

    public static Task<HttpResponseMessage> UploadAsync(HttpClient client, int accountId, string fixtureFileName) =>
        UploadBytesAsync(client, accountId, fixtureFileName, File.ReadAllBytes(FixturePath(fixtureFileName)));

    public static async Task<HttpResponseMessage> UploadBytesAsync(
        HttpClient client, int accountId, string fileName, byte[] content)
    {
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(content);
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        form.Add(file, "file", fileName);
        form.Add(new StringContent(accountId.ToString()), "accountId");
        return await client.PostAsync("/api/import/preview", form);
    }

    public static async Task<UploadPreview.Response> UploadOkAsync(
        HttpClient client, int accountId, string fixtureFileName)
    {
        var response = await UploadAsync(client, accountId, fixtureFileName);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<UploadPreview.Response>(TestClientExtensions.JsonOptions))!;
    }

    public static Task<HttpResponseMessage> PostIgnoreRuleAsync(
        HttpClient client, int? accountId, string matchText, IgnoreMatchType matchType) =>
        client.PostAsJsonAsync(
            "/api/import/ignore-rules",
            new CreateIgnoreRule.Command(accountId, matchText, matchType),
            TestClientExtensions.JsonOptions);

    public static async Task<CreateIgnoreRule.Response> CreateIgnoreRuleAsync(
        HttpClient client, int? accountId, string matchText, IgnoreMatchType matchType)
    {
        var response = await PostIgnoreRuleAsync(client, accountId, matchText, matchType);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<CreateIgnoreRule.Response>(TestClientExtensions.JsonOptions))!;
    }

    public static Task<HttpResponseMessage> PostAssignmentRuleAsync(
        HttpClient client, CreateAssignmentRule.Command command) =>
        client.PostAsJsonAsync("/api/import/assignment-rules", command, TestClientExtensions.JsonOptions);

    public static async Task<CreateAssignmentRule.Response> CreateAssignmentRuleAsync(
        HttpClient client, CreateAssignmentRule.Command command)
    {
        var response = await PostAssignmentRuleAsync(client, command);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<CreateAssignmentRule.Response>(TestClientExtensions.JsonOptions))!;
    }

    public static async Task<int> CreateCategoryAsync(HttpClient client, string name)
    {
        var response = await client.PostAsJsonAsync("/api/categories", new CategoriesFeature.Create.Command(name));
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<CategoriesFeature.Create.Response>())!.Id;
    }

    public static async Task<int> CreateTagAsync(HttpClient client, string name)
    {
        var response = await client.PostAsJsonAsync("/api/tags", new TagsFeature.Create.Command(name));
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<TagsFeature.Create.Response>())!.Id;
    }

    /// <summary>How signed-amount.csv and its siblings name their columns.</summary>
    public static SaveMapping.Command SignedAmountMapping() =>
        new("Posted Date", "Payee", "Amount", null, null, "MM/dd/yyyy", ",", true);

    public static async Task SaveMappingAsync(HttpClient client, int accountId, SaveMapping.Command command)
    {
        var response = await client.PutAsJsonAsync(
            $"/api/import/mappings/{accountId}", command, TestClientExtensions.JsonOptions);
        response.EnsureSuccessStatusCode();
    }

    /// <summary>
    /// Six uncategorized Wants on the account — KROGER #442, SHELL OIL 5578, "BOOKS, ETC", AUTOPAY
    /// THANK YOU, BLUE BOTTLE COFFEE, CITY UTILITIES — by the only route that makes them: an import.
    /// </summary>
    public static async Task<List<TransactionsFeature.FetchAll.Response>> ImportSignedAmountAsync(HttpClient client, int accountId)
    {
        await SaveMappingAsync(client, accountId, SignedAmountMapping());
        var preview = await UploadOkAsync(client, accountId, "signed-amount.csv");
        (await client.PostAsync($"/api/import/previews/{preview.Token}/confirm", null)).EnsureSuccessStatusCode();
        return await TransactionsOnAsync(client, accountId);
    }

    public static async Task<List<TransactionsFeature.FetchAll.Response>> TransactionsOnAsync(HttpClient client, int accountId) =>
        (await client.GetFromJsonAsync<List<TransactionsFeature.FetchAll.Response>>(
            $"/api/transactions?accountId={accountId}", TestClientExtensions.JsonOptions))!;

    /// <summary>A household member filing a transaction by hand: a category and a judged Need/Want.</summary>
    public static async Task FileAsync(HttpClient client, TransactionsFeature.FetchAll.Response transaction, int categoryId, TransactionsFeature.NeedWant needWant)
    {
        var response = await client.PutAsJsonAsync(
            $"/api/transactions/{transaction.Id}",
            new TransactionsFeature.Update.Command(transaction.AccountId, categoryId, transaction.Date, transaction.Amount, transaction.Description, needWant),
            TestClientExtensions.JsonOptions);
        response.EnsureSuccessStatusCode();
    }

    public static async Task TagAsync(HttpClient client, int transactionId, int tagId) =>
        (await client.PutAsync($"/api/transactions/{transactionId}/tags/{tagId}", null)).EnsureSuccessStatusCode();

    public static async Task<CountExistingMatches.Response> CountExistingMatchesAsync(HttpClient client, int ruleId) =>
        (await client.GetFromJsonAsync<CountExistingMatches.Response>(
            $"/api/import/assignment-rules/{ruleId}/existing-matches", TestClientExtensions.JsonOptions))!;

    public static Task<HttpResponseMessage> PostApplyToExistingAsync(HttpClient client, int ruleId) =>
        client.PostAsync($"/api/import/assignment-rules/{ruleId}/apply-to-existing", null);

    public static async Task<ApplyToExisting.Response> ApplyToExistingAsync(HttpClient client, int ruleId)
    {
        var response = await PostApplyToExistingAsync(client, ruleId);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<ApplyToExisting.Response>(TestClientExtensions.JsonOptions))!;
    }

    public static async Task<HttpClient> LoggedInClientAsync(BudgetApiFactory factory)
    {
        var client = factory.CreateClient();
        await client.LoginAsync(BudgetApiFactory.SeededUser1Email, BudgetApiFactory.SeededUser1Password);
        return client;
    }

    /// <summary>The household's other member, at the same desk or on their own device.</summary>
    public static async Task<HttpClient> SecondMemberClientAsync(BudgetApiFactory factory)
    {
        var client = factory.CreateClient();
        await client.LoginAsync(BudgetApiFactory.SeededUser2Email, BudgetApiFactory.SeededUser2Password);
        return client;
    }
}
