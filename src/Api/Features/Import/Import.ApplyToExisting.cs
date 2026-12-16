using Api.Data;

namespace Api.Features.Import;

public static partial class Import
{
    /// <summary>
    /// The only path by which a rule touches stored transactions (ADR-0002), offered once, when a
    /// rule is written from a correction on the transactions page. One request and one save, so the
    /// backlog moves together or not at all; it changes exactly what <see cref="CountExistingMatches"/>
    /// counts and says how many it changed.
    /// </summary>
    public static class ApplyToExisting
    {
        public record class Response(int Changed);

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
                if (reading is null)
                {
                    return null;
                }

                var changing = reading.Changing();
                foreach (var match in changing)
                {
                    ExistingMatches.Apply(_db, reading, match);
                }

                await _db.SaveChangesAsync(cancellationToken);
                return new Response(changing.Count);
            }
        }
    }

    public static IServiceCollection AddApplyToExisting(this IServiceCollection services) => services
        .AddScoped<ApplyToExisting.Handler>();

    public static IEndpointRouteBuilder MapApplyToExisting(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/assignment-rules/{id:int}/apply-to-existing", async (
            int id, ApplyToExisting.Handler handler, CancellationToken ct) =>
        {
            var result = await handler.HandleAsync(id, ct);
            return result is not null ? Results.Ok(result) : Results.NotFound();
        });
        return endpoints;
    }
}
