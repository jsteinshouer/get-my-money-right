using static Api.Features.Import.Import;
using static Api.Features.Transactions.Transactions;

namespace Api.Tests.Features.Import;

/// <summary>
/// The corrections a confirm carries: each names a real place in the file, a real Need/Want, and
/// no row twice — two corrections to one row would leave which one is written to chance.
/// </summary>
public class ConfirmValidatorTests
{
    private readonly Confirm.Validator _validator = new();

    [Fact]
    public void NoCorrections_IsAccepted()
    {
        Assert.True(_validator.Validate(new Confirm.Command(null)).IsValid);
        Assert.True(_validator.Validate(new Confirm.Command([])).IsValid);
    }

    [Fact]
    public void ACorrectionPerRow_IsAccepted()
    {
        var command = new Confirm.Command(
            [new Confirm.Override(0, 1, NeedWant.Need, [2]), new Confirm.Override(3, null, NeedWant.Want, null)]);

        Assert.True(_validator.Validate(command).IsValid);
    }

    [Fact]
    public void TwoCorrectionsToOneRow_AreRejected()
    {
        var command = new Confirm.Command(
            [new Confirm.Override(0, null, NeedWant.Need, []), new Confirm.Override(0, null, NeedWant.Want, [])]);

        Assert.False(_validator.Validate(command).IsValid);
    }

    [Fact]
    public void ARowBeforeTheFileStarts_IsRejected()
    {
        Assert.False(_validator.Validate(new Confirm.Command([new Confirm.Override(-1, null, NeedWant.Need, [])])).IsValid);
    }

    [Fact]
    public void ANeedWantThatIsNeither_IsRejected()
    {
        Assert.False(_validator.Validate(new Confirm.Command([new Confirm.Override(0, null, (NeedWant)7, [])])).IsValid);
    }
}
