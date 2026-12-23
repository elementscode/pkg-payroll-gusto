import { Cell, PayRunInput, PayrollFile, PayrollProvider, PayrollReport, Sheet, WithdrawalKind, Workbook, cellCents, cellText, sheetNamed } from "@elements/payroll";

/* The vendor's name as payroll stores it. */
const VENDOR = "gusto";

/* What Gusto calls the file on its export page. */
const REPORT = "Payroll data export";

/* The sheets of the export that hold pay runs. The file has others, for people and places. */
const PAYROLLS = "payrolls";
const EARNINGS = "earnings";
const TAXES = "taxes";
const DEDUCTIONS = "deductions";

/* Net pay with this payment method is sent by Gusto, which takes it from the bank. A check is not. */
const DIRECT_DEPOSIT = "Direct Deposit";

function isExport(workbook: Workbook): boolean {
  return [PAYROLLS, EARNINGS, TAXES, DEDUCTIONS].every((name) => sheetNamed(workbook, name) !== undefined);
}

/* A sheet whose first row is its column headings, read by heading. */
class Table {
  private columns = new Map<string, number>();

  constructor(private sheet: Sheet) {
    (sheet.rows[0] ?? []).forEach((cell: Cell, column: number) => {
      this.columns.set(cellText(cell).trim(), column);
    });
  }

  /* The rows under the headings that have a cell in them. */
  get rows(): Cell[][] {
    return this.sheet.rows.slice(1).filter((row) => row.some((cell) => cell !== null));
  }

  cell(row: Cell[], heading: string): Cell | undefined {
    const column = this.columns.get(heading);

    if (column === undefined) {
      throw new Error(`The ${this.sheet.name} sheet of the Gusto export has no ${heading} column.`);
    }

    return row[column];
  }

  text(row: Cell[], heading: string): string {
    return cellText(this.cell(row, heading)).trim();
  }

  cents(row: Cell[], heading: string): number {
    return cellCents(this.cell(row, heading));
  }
}

/* A date cell as a calendar day. Gusto writes dates as date cells, and a text cell as 2031-06-13 is read too. */
function dayOf(cell: Cell | undefined): string | undefined {
  if (!cell) {
    return undefined;
  }

  if (cell.type === "date") {
    return cell.value;
  }

  const match = /^(\d{4})[-/](\d{2})[-/](\d{2})/.exec(cellText(cell).trim());

  if (!match) {
    return undefined;
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
}

/* One payroll of the file while its rows are added up. */
interface Run {
  id: string;
  checkDate: string;
  periodStart?: string;
  periodEnd?: string;
  employees: Set<string>;
  grossCents: number;
  netPayCents: number;

  /* The part of net pay Gusto sends by direct deposit. */
  depositedCents: number;
  earnings: Record<string, number>;
  employeeTaxes: Record<string, number>;
  employerTaxes: Record<string, number>;
  deductions: Record<string, number>;
  employerBenefits: Record<string, number>;
}

function add(sums: Record<string, number>, name: string, cents: number): void {
  if (cents !== 0) {
    sums[name] = (sums[name] ?? 0) + cents;
  }
}

function sumOf(sums: Record<string, number>): number {
  return Object.values(sums).reduce((total, cents) => total + cents, 0);
}

function toPayRun(run: Run): PayRunInput {
  const employeeTaxesCents = sumOf(run.employeeTaxes);
  const employerTaxesCents = sumOf(run.employerTaxes);
  const taxesCents = employeeTaxesCents + employerTaxesCents;
  const notes: string[] = [];

  if (run.depositedCents !== run.netPayCents) {
    notes.push("Part of net pay was paid by check. Gusto does not take a check's amount from the bank, so it is not in the total.");
  }

  if (sumOf(run.deductions) + sumOf(run.employerBenefits) !== 0) {
    notes.push("Deductions and employer contributions are not in the total: the file does not say that Gusto takes them from the bank.");
  }

  /* Gusto takes net pay and taxes as two debits. A side with nothing to take has no debit. */
  const withdrawals = [
    { kind: WithdrawalKind.NetPay, amountCents: run.depositedCents },
    { kind: WithdrawalKind.Taxes, amountCents: taxesCents },
  ].filter((withdrawal) => withdrawal.amountCents !== 0);

  return {
    vendor: VENDOR,
    vendorId: run.id,
    paidOn: run.checkDate,
    periodStartsOn: run.periodStart,
    periodEndsOn: run.periodEnd,
    grossCents: run.grossCents,
    employeeTaxesCents,
    employerTaxesCents,
    benefitsEmployerCents: sumOf(run.employerBenefits),
    deductionsCents: sumOf(run.deductions),
    netPayCents: run.netPayCents,
    totalCents: run.depositedCents + taxesCents,
    details: {
      employees: run.employees.size,
      earnings: run.earnings,
      employeeTaxes: run.employeeTaxes,
      employerTaxes: run.employerTaxes,
      deductions: run.deductions,
      employerBenefits: run.employerBenefits,
      withdrawals,
      notes,
    },
  };
}

/* The pay runs of a Gusto export: one for each payroll id on the payrolls sheet. */
function readExport(workbook: Workbook): PayRunInput[] {
  const payrolls = new Table(sheetNamed(workbook, PAYROLLS)!);
  const earnings = new Table(sheetNamed(workbook, EARNINGS)!);
  const taxes = new Table(sheetNamed(workbook, TAXES)!);
  const deductions = new Table(sheetNamed(workbook, DEDUCTIONS)!);
  const runs = new Map<string, Run>();

  /* A row of another sheet names its payroll by id. Every id is on the payrolls sheet. */
  function runOf(sheet: string, id: string): Run {
    const run = runs.get(id);

    if (!run) {
      throw new Error(`The ${sheet} sheet of the Gusto export has a row for a payroll that is not on the payrolls sheet.`);
    }

    return run;
  }

  /* The payrolls sheet has one row for each person paid in a payroll. */
  for (const row of payrolls.rows) {
    const id = payrolls.text(row, "Id");
    const checkDate = dayOf(payrolls.cell(row, "Check date"));

    if (id === "" || !checkDate) {
      throw new Error("A row of the payrolls sheet of the Gusto export has no id or no check date.");
    }

    let run = runs.get(id);

    if (!run) {
      run = {
        id,
        checkDate,
        periodStart: dayOf(payrolls.cell(row, "Payment period start")),
        periodEnd: dayOf(payrolls.cell(row, "Payment period end")),
        employees: new Set<string>(),
        grossCents: 0,
        netPayCents: 0,
        depositedCents: 0,
        earnings: {},
        employeeTaxes: {},
        employerTaxes: {},
        deductions: {},
        employerBenefits: {},
      };

      runs.set(id, run);
    }

    const netPayCents = payrolls.cents(row, "Net pay");

    run.employees.add(payrolls.text(row, "Employee id"));
    run.grossCents += payrolls.cents(row, "Gross pay");
    run.netPayCents += netPayCents;

    if (payrolls.text(row, "Payment method") === DIRECT_DEPOSIT) {
      run.depositedCents += netPayCents;
    }
  }

  for (const row of earnings.rows) {
    add(runOf(EARNINGS, earnings.text(row, "Payroll id")).earnings, earnings.text(row, "Type"), earnings.cents(row, "Amount"));
  }

  for (const row of taxes.rows) {
    const run = runOf(TAXES, taxes.text(row, "Payroll id"));
    const paidBy = taxes.text(row, "Type");

    if (paidBy !== "Employee" && paidBy !== "Employer") {
      throw new Error(`The taxes sheet of the Gusto export has a tax whose Type is ${paidBy}, not Employee or Employer.`);
    }

    add(paidBy === "Employee" ? run.employeeTaxes : run.employerTaxes, taxes.text(row, "Tax"), taxes.cents(row, "Amount"));
  }

  for (const row of deductions.rows) {
    const run = runOf(DEDUCTIONS, deductions.text(row, "Payroll id"));
    const name = deductions.text(row, "Name");

    add(run.deductions, name, deductions.cents(row, "Employee deduction"));
    add(run.employerBenefits, name, deductions.cents(row, "Employer contribution"));
  }

  return [...runs.values()]
    .toSorted((a, b) => a.checkDate.localeCompare(b.checkDate) || a.id.localeCompare(b.id))
    .map(toPayRun);
}

/**
 * Reads Gusto's payroll data export, an .xlsx with the sheets payrolls,
 * earnings, taxes and deductions. Each payroll in the file is one pay run.
 * Pass it to payroll:
 *
 *   payroll.configure(config.payroll, { providers: [gusto.provider] });
 */
export const provider: PayrollProvider = {
  vendor: VENDOR,

  recognizes(file: PayrollFile): boolean {
    return file.workbook !== undefined && isExport(file.workbook);
  },

  read(file: PayrollFile): PayrollReport {
    if (!file.workbook || !isExport(file.workbook)) {
      throw new Error("The file is not a Gusto payroll data export.");
    }

    return { report: REPORT, payRuns: readExport(file.workbook) };
  },
};
