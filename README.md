# @elements/payroll-gusto

The Gusto provider for `@elements/payroll`. It reads Gusto's payroll data
export, an `.xlsx` file with the sheets `payrolls`, `earnings`, `taxes` and
`deductions`, and returns one pay run for each payroll in the file.

## Integration

### Install

```bash Terminal
elements install @elements/payroll-gusto
```

`@elements/payroll` is a peer dependency. Add it to the app from the
"Integration" section of its README, which has the page a person drops a
Gusto file on.

### Config Keys

The package reads no key of `config.jsoc`. It calls no Gusto API and
downloads no file: a person downloads the export from Gusto and drops it on
payroll's page.

### Setup

The package has no `configure` function. The app passes the package's
`provider` to `payroll.configure`.

```ts setup/packages.ts
import * as payroll from "@elements/payroll";
import { provider as gusto } from "@elements/payroll-gusto";

payroll.configure({}, {
  providers: [gusto],
  authorize: () => true,
});
```

### Routes

The package has no route and no page.

### Menu

The package adds no menu entry.

### Hooks

The package has no hook. `providers` of `payroll.configure` takes more than
one provider, such as `providers: [adp, gusto]`, and payroll gives each
dropped file to the first provider that recognizes the file.

`elements scaffold show saas` describes the saas scaffold, which uses this
package in `setup/packages.ts` and `app/pages/payroll/template.ehtml`.

## Exports

```ts
export const provider: PayrollProvider;   // provider.vendor is "gusto"
```

The package has no table. `@elements/payroll` stores the pay runs.

## File Format

The first row of each sheet holds the column headings, and the provider finds
each column by its heading. `provider.read` returns
`{ report: "Payroll data export", payRuns }`.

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
- An amount written as text in parentheses, such as `(420.00)`, is negative.
  Other text in an amount column is refused with the sheet, the row and the
  text.
- A Payment method other than `Direct Deposit` or `Check` is refused with
  the row and the word.
- `vendorId` is Gusto's own id for the payroll, so a corrected export with
  other amounts for the same Id changes the stored pay run and does not add
  a second one.

## Totals

- `totalCents` is the net pay with the payment method `Direct Deposit`, plus
  employee taxes and employer taxes. Gusto takes that amount from the bank as
  two debits, and `details.withdrawals` lists them: `WithdrawalKind.NetPay`
  and `WithdrawalKind.Taxes`.
- Net pay with the payment method `Check` is not in the total, because Gusto
  does not take a check's amount from the bank.
- Deductions and employer contributions are not in the total. The file does
  not say that Gusto takes them from the bank.
- A payroll that only corrects taxes can have a total of 0 or a negative
  total. `@elements/payroll` stores a pay run with a total of 0 with the
  status `none`.
