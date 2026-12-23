# @elements/payroll-gusto

The Gusto provider for `@elements/payroll`. It reads Gusto's payroll data
export, an `.xlsx` file with the sheets `payrolls`, `earnings`, `taxes` and
`deductions`, and returns one pay run for each payroll in the file.

## Integration

Each block below is copied from the `saas` reference app, where the build
type checks it.

### Install

```bash Terminal
elements install @elements/payroll-gusto
```

`@elements/payroll` is a peer dependency, so `elements install` installs
payroll too when the app does not have it. Add payroll to the app first,
from the "Integration" section of its README.

### Config Keys

The package reads no key of `config.jsoc`. It calls no outside service, so
it needs no value in development or in production: a person downloads the
payroll data export from Gusto and drops the file on the payroll page.

### Setup

The package has no `configure` function. The app passes the package's
`provider` to `payroll.configure` in `setup/packages.ts`. The `saas` app
passes the ADP provider and the Gusto provider, and an app that uses Gusto
alone writes `providers: [gusto]`.

```ts setup/packages.ts
import config from "#config";
import * as payroll from "@elements/payroll";
import { provider as adp } from "@elements/payroll-adp";
import { provider as gusto } from "@elements/payroll-gusto";
import { postPayRun, repostPayRun } from "#app/shared/books/pay-runs";
import { authorizePayroll } from "#app/shared/guard";

payroll.configure(config.payroll, {
  providers: [adp, gusto],
  authorize: authorizePayroll,
  onPayRun: postPayRun,
  onPayRunChanged: (run) => repostPayRun(run),
});
```

### Routes

The package has no route and no page. A person drops a Gusto file on the
payroll page of `@elements/payroll`.

### Menu

The package adds no menu entry.

### Hooks

The package has no hook of its own. It connects to `@elements/payroll`
through the `providers` hook of `payroll.configure`, shown above: payroll
gives each dropped file to the first provider that recognizes the file. The
README of `@elements/payroll` has the other hooks of that call.

## Tables

The package has no table. `@elements/payroll` stores the pay runs.

## Exports

The package exports one value:

```ts
export const provider: PayrollProvider;   // provider.vendor is "gusto"
```

## File Format

The first row of each sheet holds the column headings, and the provider finds
each column by its heading. `provider.read` returns
`{ report: "Payroll data export", payRuns }`, and each pay run has the vendor
`gusto`.

| Sheet | Columns read | Where they go |
|---|---|---|
| `payrolls` | Id, Employee id, Check date, Payment period start, Payment period end, Payment method, Gross pay, Net pay | One pay run for each Id: `vendorId` (the Id), `paidOn` (the Check date), `periodStartsOn`, `periodEndsOn`, `grossCents`, `netPayCents`, `details.employees` |
| `earnings` | Payroll id, Type, Amount | `details.earnings`, by Type |
| `taxes` | Payroll id, Tax, Type, Amount | Type `Employee`: `employeeTaxesCents` and `details.employeeTaxes`. Type `Employer`: `employerTaxesCents` and `details.employerTaxes`. Both by Tax. |
| `deductions` | Payroll id, Name, Employee deduction, Employer contribution | `deductionsCents` and `details.deductions`, `benefitsEmployerCents` and `details.employerBenefits`, by Name |

The `payrolls` sheet has one row for each person paid in a payroll. Rows with
the same Id are added into one pay run. A row of another sheet whose Payroll
id is not on the `payrolls` sheet makes the provider refuse the file.

An amount written as text in parentheses, such as `(420.00)`, is negative.
Other text in an amount column is refused with the sheet, the row and the
text. A Payment method other than `Direct Deposit` or `Check` is refused with
the row and the word.

`vendorId` is Gusto's own id for the payroll, so `@elements/payroll` finds a
stored Gusto pay run by it. A corrected export with other amounts for the
same Id changes the stored pay run, and does not add a second one.

## Totals

`totalCents` is the net pay with the payment method `Direct Deposit`, plus
employee taxes and employer taxes. Gusto takes that amount from the bank as two
debits, and `details.withdrawals` lists them: `WithdrawalKind.NetPay` and
`WithdrawalKind.Taxes`.

- Net pay with the payment method `Check` is not in the total, because Gusto
  does not take a check's amount from the bank.
- Deductions and employer contributions are not in the total. The file does
  not say that Gusto takes them from the bank.
- A payroll that only corrects taxes can have a total of 0 or a negative
  total. `@elements/payroll` stores a pay run with a total of 0 with the
  status `none`.
