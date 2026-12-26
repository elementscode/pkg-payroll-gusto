# @elements/payroll-gusto

The Gusto provider for `@elements/payroll`. It reads Gusto's payroll data
export, an `.xlsx` file with the sheets `payrolls`, `earnings`, `taxes` and
`deductions`, and returns one pay run for each payroll in the file.

Install [Elements](https://elements.dev), then add this package to your app:

```bash Terminal
elements install @elements/payroll-gusto
```

Or tell your agent to add `@elements/payroll-gusto` to your app.

## Integration

### Install

```bash Terminal
elements install @elements/payroll-gusto
```

`@elements/payroll` is a peer dependency. Set it up first, from Integration
in its README, which has the page a person drops a Gusto file on.

### Config Keys

None. The package reads the file a person downloaded from Gusto.

### Setup

The app passes the package's `provider` to `payroll.configure`.

```ts setup/packages.ts
import * as auth from "@elements/auth";
import * as payroll from "@elements/payroll";
import { PayrollAction } from "@elements/payroll/models";
import { provider as gusto } from "@elements/payroll-gusto";

payroll.configure({}, {
  providers: [gusto],
  authorize: (action) => {
    switch (action) {
      case PayrollAction.Read:
      case PayrollAction.Import:
        auth.requireRoles(["finance"]);

        return true;

      default:
        return false;
    }
  },
});
```

### Routes

The Pay Runs page of `@elements/payroll` is where a person drops the file.

### Menu

The menu entry is the Pay Runs page of `@elements/payroll`.

### Hooks

`providers` takes more than one provider, such as
`providers: [adp, gusto]`, and payroll gives each dropped file to the first
provider that recognizes the file.
`elements scaffold show saas` describes an app with
`@elements/payroll-gusto`.

## Exports

`provider: PayrollProvider`, whose `vendor` is `"gusto"`.
`@elements/payroll` stores the pay runs.

## File Format

`provider.read` returns `{ report: "Payroll data export", payRuns }`. The
provider finds each column by its heading in the first row of its sheet.

| Sheet | Columns read | Where they go |
|---|---|---|
| `payrolls` | Id, Employee id, Check date, Payment period start, Payment period end, Payment method, Gross pay, Net pay | One pay run for each Id: `vendorId` (the Id), `paidOn` (the Check date), `periodStartsOn`, `periodEndsOn`, `grossCents`, `netPayCents`, `details.employees` |
| `earnings` | Payroll id, Type, Amount | `details.earnings`, by Type |
| `taxes` | Payroll id, Tax, Type, Amount | Type `Employee`: `employeeTaxesCents` and `details.employeeTaxes`. Type `Employer`: `employerTaxesCents` and `details.employerTaxes`. Both by Tax. |
| `deductions` | Payroll id, Name, Employee deduction, Employer contribution | `deductionsCents` and `details.deductions`, `benefitsEmployerCents` and `details.employerBenefits`, by Name |

- The `payrolls` sheet has one row for each person paid in a payroll. Rows
  with the same Id are added into one pay run.
- A row of another sheet whose Payroll id is not on the `payrolls` sheet
  makes the provider refuse the file.
- An amount written as text has a `.` before the cents and may have a `$`
  and a comma between groups of three digits: `1,234.56`. In parentheses or
  after a `-`, such as `(420.00)`, it is negative, and an empty cell is 0.
  Other text in an amount column, such as `1.234,56`, is refused with the
  sheet, the row and the text.
- A Payment method other than `Direct Deposit` or `Check` is refused with
  the row and the word.
- A corrected export with other amounts for the same Id changes the stored
  pay run and does not add a second one.

## Totals

- `totalCents` is the net pay with the payment method `Direct Deposit`, plus
  employee taxes and employer taxes. Gusto takes that amount from the bank as
  two debits, and `details.withdrawals` lists them: `WithdrawalKind.NetPay`
  and `WithdrawalKind.Taxes`.
- Net pay with the payment method `Check`, deductions and employer
  contributions are not in the total, because Gusto does not take them from
  the bank.
- A payroll that only corrects taxes can have a total of 0 or a negative
  total. `@elements/payroll` stores a pay run with a total of 0 with the
  status `none`.
