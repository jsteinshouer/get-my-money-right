using Api.Data;

namespace Api.Features.Import;

public static partial class Import
{
    /// <summary>
    /// Count first, change second. Two numbers, because they differ exactly where someone has already
    /// filed a transaction: it matches the rule and is left alone. Writes nothing.
    /// </summary>
    public static class CountExistingMatches
    {
        public record class Response(int Matching, int WouldChange);

        public class Handler
        {
            private readonly BudgetDbContext _db;

            public Handler(BudgetDbContext db)
            {
                _db = db ?? throw new ArgumentNullException(nameof(db));
            }

            /// <returns>Null when there is no such rule.</returns>
            public async Task<Response?> HandleAsync(int ruleId, CancellationToken cancellationToken)
            {
                var reading = await ExistingMatches.ReadAsync(_db, ruleId, cancellationToken);
                return reading is null ? null : new Response(reading.Matches.Count, reading.Changing().Count);
            }
        }
    }

    public static IServiceCollection AddCountExistingMatches(this IServiceCollection services) => services
        .AddScoped<CountExistingMatches.Handler>();

    public static IEndpointRouteBuilder MapCountExistingMatches(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/assignment-rules/{id:int}/existing-matches", async (
            int id, CountExistingMatches.Handler handler, CancellationToken ct) =>
        {
            var result = await handler.HandleAsync(id, ct);
            return result is not null ? Results.Ok(result) : Results.NotFound();
        });
        return endpoints;
    }
}
