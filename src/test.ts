import { ValidationError, test, equal } from "@elements/app";
import { Cell, NewSheet, PayrollFile, WithdrawalKind, readWorkbook, writeWorkbook } from "@elements/payroll";
import { provider } from "./provider";

function text(value: string): Cell {
  return { type: "string", value };
}

function dollars(value: number): Cell {
  return { type: "number", value };
}

function day(value: string): Cell {
  return { type: "date", value };
}

function headings(...names: string[]): Cell[] {
  return names.map(text);
}

function payrollRow(id: string, employee: string, check: string, method: string, gross: number, net: number): Cell[] {
  return [text(id), text(employee), text("Example, Person"), day(check), day("2031-06-01"), day("2031-06-15"), text(method), dollars(gross), dollars(net)];
}

function taxRow(id: string, employee: string, tax: string, paidBy: string, amount: number): Cell[] {
  return [text(employee), text("Example, Person"), text(id), day("2031-06-13"), text("2031-06-01 - 2031-06-15"), text(tax), text(paidBy), dollars(amount), dollars(0), dollars(0)];
}

/* A file in the layout of Gusto's payroll data export, with invented people and amounts. */
function exportFile(sheets: NewSheet[] = SHEETS): PayrollFile {
  const bytes = writeWorkbook(sheets);

  return { name: "gusto.xlsx", bytes, workbook: readWorkbook(bytes) };
}

const SHEETS: NewSheet[] = [
  { name: "employees", rows: [headings("Id", "First name", "Last name")] },
  {
    name: "payrolls",
    rows: [
      headings("Id", "Employee id", "Employee name", "Check date", "Payment period start", "Payment period end", "Payment method", "Gross pay", "Net pay"),
      payrollRow("payrolls_b", "emp1", "2031-06-30", "Direct Deposit", 3000, 2300),
      payrollRow("payrolls_a", "emp1", "2031-06-13", "Direct Deposit", 3000, 2250.5),
      payrollRow("payrolls_a", "emp2", "2031-06-13", "Check", 2000, 1600),
    ],
  },
  {
    name: "earnings",
    rows: [
      headings("Employee id", "Employee name", "Payroll id", "Payroll check date", "Payroll payment period", "Type", "Job title", "Hours", "Rate", "Amount"),
      [text("emp1"), text("Example, Person"), text("payrolls_a"), day("2031-06-13"), text(""), text("Regular"), text("Baker"), dollars(80), dollars(37.5), dollars(3000)],
      [text("emp2"), text("Example, Person"), text("payrolls_a"), day("2031-06-13"), text(""), text("Regular"), text("Baker"), dollars(80), dollars(20), dollars(1600)],
      [text("emp2"), text("Example, Person"), text("payrolls_a"), day("2031-06-13"), text(""), text("Bonus"), text("Baker"), dollars(0), dollars(0), dollars(400)],
      [text("emp1"), text("Example, Person"), text("payrolls_b"), day("2031-06-30"), text(""), text("Regular"), text("Baker"), dollars(80), dollars(37.5), dollars(3000)],
    ],
  },
  {
    name: "taxes",
    rows: [
      headings("Employee id", "Employee name", "Payroll id", "Payroll check date", "Payroll payment period", "Tax", "Type", "Amount", "Subject wage", "Gross subject wage"),
      taxRow("payrolls_a", "emp1", "Federal Income Tax", "Employee", 420),
      taxRow("payrolls_a", "emp1", "Social Security", "Employee", 186),
      taxRow("payrolls_a", "emp1", "Social Security", "Employer", 186),
      taxRow("payrolls_a", "emp2", "Federal Income Tax", "Employee", 226),
      taxRow("payrolls_a", "emp2", "Social Security", "Employee", 124),
      taxRow("payrolls_a", "emp2", "Social Security", "Employer", 124),
      taxRow("payrolls_a", "emp2", "FUTA", "Employer", 12.6),
      taxRow("payrolls_b", "emp1", "Federal Income Tax", "Employee", 514),
      taxRow("payrolls_b", "emp1", "Social Security", "Employee", 186),
      taxRow("payrolls_b", "emp1", "Social Security", "Employer", 186),
    ],
  },
  {
    name: "deductions",
    rows: [
      headings("Employee id", "Employee name", "Payroll id", "Payroll check date", "Payroll payment period", "Name", "Type", "Employee deduction", "Employer contribution"),
      [text("emp1"), text("Example, Person"), text("payrolls_a"), day("2031-06-13"), text(""), text("Retirement Plan"), text("Retirement"), dollars(143.5), dollars(90)],
      [text("emp2"), text("Example, Person"), text("payrolls_a"), day("2031-06-13"), text(""), text("Retirement Plan"), text("Retirement"), dollars(50), dollars(50)],
    ],
  },
];

/*
 * The reason the provider refuses a file, or "" when it reads the file. The
 * provider refuses with a ValidationError: payroll shows that class's text to
 * the person who dropped the file, and the text of no other error.
 */
function refusal(file: PayrollFile): string {
  try {
    provider.read(file);
  }
  catch (error) {
    return error instanceof ValidationError ? error.message : `not a ValidationError: ${(error as Error).message}`;
  }

  return "";
}

test("payroll-gusto", () => {
  test("recognizes a workbook with the four payroll sheets and nothing else", () => {
    equal(provider.recognizes(exportFile()), true);
    equal(provider.recognizes(exportFile(SHEETS.filter((sheet) => sheet.name !== "taxes"))), false);
    equal(provider.recognizes({ name: "gusto.csv", bytes: new Uint8Array(), text: "Id,Check date" }), false);
  });

  test("each payroll id is one pay run, with taxes and deductions from their sheets", () => {
    const read = provider.read(exportFile());
    const payRuns = read.payRuns;

    equal(provider.vendor, "gusto");
    equal(read.report, "Payroll data export");
    equal(payRuns.map((payRun) => payRun.vendor), ["gusto", "gusto"]);
    equal(payRuns.map((payRun) => payRun.vendorId), ["payrolls_a", "payrolls_b"]);

    const first = payRuns[0];

    equal(first.paidOn, "2031-06-13");
    equal(first.periodStartsOn, "2031-06-01");
    equal(first.periodEndsOn, "2031-06-15");
    equal(first.grossCents, 500000);
    equal(first.netPayCents, 385050);
    equal(first.employeeTaxesCents, 95600);
    equal(first.employerTaxesCents, 32260);
    equal(first.deductionsCents, 19350);
    equal(first.benefitsEmployerCents, 14000);
    equal(first.details.employees, 2);
    equal(first.details.earnings, { Regular: 460000, Bonus: 40000 });
    equal(first.details.employeeTaxes, { "Federal Income Tax": 64600, "Social Security": 31000 });
    equal(first.details.employerTaxes, { "Social Security": 31000, FUTA: 1260 });
    equal(first.details.deductions, { "Retirement Plan": 19350 });
    equal(first.details.employerBenefits, { "Retirement Plan": 14000 });
  });

  test("the total is the direct deposit net pay and the taxes, as two withdrawals", () => {
    const payRuns = provider.read(exportFile()).payRuns;

    /* The second person of the first run was paid by check, which Gusto does not take from the bank. */
    equal(payRuns[0].totalCents, 225050 + 95600 + 32260);
    equal(payRuns[0].details.withdrawals, [
      { kind: WithdrawalKind.NetPay, amountCents: 225050 },
      { kind: WithdrawalKind.Taxes, amountCents: 127860 },
    ]);
    equal(payRuns[0].details.notes.length, 2);

    equal(payRuns[1].totalCents, 230000 + 70000 + 18600);
    equal(payRuns[1].details.notes, []);
  });

  test("a tax row for a payroll that is not on the payrolls sheet is refused", () => {
    const sheets = SHEETS.map((sheet) => {
      if (sheet.name !== "taxes") {
        return sheet;
      }

      return { name: "taxes", rows: [...sheet.rows, taxRow("payrolls_z", "emp1", "FUTA", "Employer", 1)] };
    });

    equal(
      refusal(exportFile(sheets)),
      "The taxes sheet of the Gusto export has a row for a payroll that is not on the payrolls sheet.",
    );
  });

  test("a payment method other than Direct Deposit or Check is refused, with the row and the word", () => {
    const file = exportFile();

    /* Row 4 of the payrolls sheet is the second person of payrolls_a. Column G is Payment method. */
    file.workbook!.sheets[1].rows[3]![6] = text("Wire");

    equal(
      refusal(file),
      'The payrolls sheet of the Gusto export has the payment method "Wire" in row 4. The methods it reads are Direct Deposit and Check.',
    );
  });

  test("an amount written as text that is not a number is refused, with the row and the text", () => {
    const file = exportFile();

    /* Row 3 of the taxes sheet is the second tax row. Column H is Amount. */
    file.workbook!.sheets[3].rows[2]![7] = text("pending");

    equal(
      refusal(file),
      'The taxes sheet of the Gusto export has "pending" in the Amount column of row 3, and that text is not an amount.',
    );
  });

  test("an amount written with the cents after a comma is refused, never stored as another amount", () => {
    /* Row 3 of the taxes sheet is the second tax row, 186.00 of Social Security. Column H is Amount. */
    for (const written of ["1.234,56", "1 234,56", "1234,56", "1.234", "12,34.56"]) {
      const file = exportFile();

      file.workbook!.sheets[3].rows[2]![7] = text(written);

      equal(
        refusal(file),
        `The taxes sheet of the Gusto export has "${written}" in the Amount column of row 3, and that text is not an amount.`,
      );
    }

    /* The same amount written with a point before the cents is read, with or without the commas, and an empty cell is 0. */
    for (const [written, cents] of [["1,234.56", 123456], ["1234.56", 123456], ["$1,234.56", 123456], ["-1234.5", -123450], ["", 0]] as [string, number][]) {
      const file = exportFile();

      file.workbook!.sheets[3].rows[2]![7] = text(written);

      equal([written, provider.read(file).payRuns[0].details.employeeTaxes["Social Security"] ?? 0], [written, 12400 + cents]);
    }
  });

  test("a tax, an earning or a deduction named __proto__ or constructor is a line like any other", () => {
    const file = exportFile();

    /* Row 2 of the taxes sheet is 420.00 of Federal Income Tax for payrolls_a. Column F is Tax. */
    file.workbook!.sheets[3].rows[1]![5] = text("__proto__");

    /* Row 3 is 186.00 of Social Security, also withheld from the employee. */
    file.workbook!.sheets[3].rows[2]![5] = text("constructor");

    const june = provider.read(file).payRuns[0];

    equal(Object.entries(june.details.employeeTaxes).toSorted(([a], [b]) => a.localeCompare(b)), [
      ["__proto__", 42000],
      ["constructor", 18600],
      ["Federal Income Tax", 22600],
      ["Social Security", 12400],
    ]);

    /* The tax is in the pay run's sum and in what Gusto takes from the bank. */
    equal(june.employeeTaxesCents, 42000 + 18600 + 22600 + 12400);
    equal(Object.getPrototypeOf(june.details.employeeTaxes) === Object.prototype, true);
  });

  test("a sheet with rows the file leaves out is read: the rows it has are added up", () => {
    const file = exportFile();
    const taxes = file.workbook!.sheets[3].rows;

    /* Row 3 of the taxes sheet, 186.00 of Social Security withheld from emp1, is left out: no row is at its place. */
    delete taxes[2];

    equal(taxes[2], undefined);
    equal(provider.read(file).payRuns[0].details.employeeTaxes, { "Federal Income Tax": 64600, "Social Security": 12400 });
  });

  test("a negative amount in parentheses is read as negative", () => {
    const file = exportFile();

    /* The first tax row of payrolls_a is 420.00 of Federal Income Tax. Written as (420.00) it is a refund of the tax. */
    file.workbook!.sheets[3].rows[1]![7] = text("(420.00)");

    equal(provider.read(file).payRuns[0].details.employeeTaxes["Federal Income Tax"], 22600 - 42000);
  });
});
