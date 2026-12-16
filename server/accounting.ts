import type {
  ChartAccount,
  DashboardSummary,
  ErpDatabase,
  ExpenseRecord,
  IncomeRecord,
  JournalEntry,
  JournalLine,
  SiteFinancialSummary,
  VatTreatment,
} from '../src/types/erp.ts';

export function round2(val: number): number {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

export function computeVat(
  amountBeforeVat: number,
  vatTreatment: VatTreatment,
  configuredRate: number
): { vatRate: number; vatAmount: number; totalAmount: number } {
  const base = round2(Math.max(0, amountBeforeVat));
  const effectiveRate = vatTreatment === 'Standard Rated (15%)' ? configuredRate : 0;
  const vatAmount = round2(base * (effectiveRate / 100));
  const totalAmount = round2(base + vatAmount);
  return { vatRate: effectiveRate, vatAmount, totalAmount };
}

export function validateJournalLines(
  lines: Array<{ accountId: string; description: string; debit: number; credit: number }>,
  accounts: ChartAccount[]
): { valid: boolean; error?: string; totalDebit: number; totalCredit: number; resolvedLines: Omit<JournalLine, 'id' | 'journalId'>[] } {
  if (!Array.isArray(lines) || lines.length < 2) {
    return { valid: false, error: 'A journal entry requires at least two lines.', totalDebit: 0, totalCredit: 0, resolvedLines: [] };
  }

  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  let totalDebit = 0;
  let totalCredit = 0;
  const resolvedLines: Omit<JournalLine, 'id' | 'journalId'>[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const acc = accountMap.get(line.accountId);
    if (!acc) {
      return { valid: false, error: `Line ${i + 1}: Selected account does not exist in Chart of Accounts.`, totalDebit: 0, totalCredit: 0, resolvedLines: [] };
    }
    if (!acc.isActive) {
      return { valid: false, error: `Line ${i + 1}: Account "${acc.code} - ${acc.name}" is inactive.`, totalDebit: 0, totalCredit: 0, resolvedLines: [] };
    }
    const debit = round2(Number(line.debit) || 0);
    const credit = round2(Number(line.credit) || 0);
    if (debit < 0 || credit < 0) {
      return { valid: false, error: `Line ${i + 1}: Debit and credit amounts cannot be negative.`, totalDebit: 0, totalCredit: 0, resolvedLines: [] };
    }
    if (debit > 0 && credit > 0) {
      return { valid: false, error: `Line ${i + 1}: A single line cannot have both debit and credit values.`, totalDebit: 0, totalCredit: 0, resolvedLines: [] };
    }
    if (debit === 0 && credit === 0) {
      return { valid: false, error: `Line ${i + 1}: Enter either a debit or credit amount greater than zero.`, totalDebit: 0, totalCredit: 0, resolvedLines: [] };
    }
    totalDebit = round2(totalDebit + debit);
    totalCredit = round2(totalCredit + credit);
    resolvedLines.push({
      accountId: acc.id,
      accountCode: acc.code,
      accountName: acc.name,
      description: String(line.description || '').trim(),
      debit,
      credit,
    });
  }

  if (totalDebit <= 0) {
    return { valid: false, error: 'Journal total must be greater than SAR 0.00.', totalDebit, totalCredit, resolvedLines };
  }
  if (Math.abs(totalDebit - totalCredit) > 0.005) {
    return {
      valid: false,
      error: `Journal is out of balance: Total Debit (SAR ${totalDebit.toFixed(2)}) must equal Total Credit (SAR ${totalCredit.toFixed(2)}).`,
      totalDebit,
      totalCredit,
      resolvedLines,
    };
  }

  return { valid: true, totalDebit, totalCredit, resolvedLines };
}

export function buildJournalFromIncome(
  income: IncomeRecord,
  journalNumber: string,
  accounts: ChartAccount[],
  actorId: string,
  actorName: string
): JournalEntry {
  const bankOrCashAcc =
    accounts.find((a) => a.id === income.bankCashAccountId) ||
    accounts.find((a) => a.subType === (income.paymentMethod === 'Cash' ? 'Cash' : 'Bank')) ||
    accounts[0];
  const revAcc =
    accounts.find((a) => a.id === income.revenueAccountId) ||
    accounts.find((a) => a.classification === 'Revenue') ||
    accounts[0];
  const outputVatAcc = accounts.find((a) => a.subType === 'OutputVAT');

  const lines: JournalLine[] = [
    {
      id: `${journalNumber}-L1`,
      journalId: journalNumber,
      accountId: bankOrCashAcc.id,
      accountCode: bankOrCashAcc.code,
      accountName: bankOrCashAcc.name,
      description: `Receipt from ${income.customerName} (${income.id})`,
      debit: round2(income.totalAmount),
      credit: 0,
    },
    {
      id: `${journalNumber}-L2`,
      journalId: journalNumber,
      accountId: revAcc.id,
      accountCode: revAcc.code,
      accountName: revAcc.name,
      description: `${income.category}: ${income.description}`,
      debit: 0,
      credit: round2(income.amountBeforeVat),
    },
  ];

  if (income.vatAmount > 0 && outputVatAcc) {
    lines.push({
      id: `${journalNumber}-L3`,
      journalId: journalNumber,
      accountId: outputVatAcc.id,
      accountCode: outputVatAcc.code,
      accountName: outputVatAcc.name,
      description: `Output VAT (${income.vatRate}%) on ${income.id}`,
      debit: 0,
      credit: round2(income.vatAmount),
    });
  }

  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
  const now = new Date().toISOString();

  return {
    id: journalNumber,
    journalNumber,
    date: income.date,
    referenceNumber: income.referenceNumber || income.id,
    narration: `Auto-posted Income ${income.id} — ${income.customerName}${income.siteOrderNumber ? ` [${income.siteOrderNumber}]` : ''}`,
    sourceType: 'Income',
    sourceId: income.id,
    siteOrderNumber: income.siteOrderNumber,
    totalDebit,
    totalCredit,
    attachment: null,
    createdBy: actorId,
    createdByName: actorName,
    approvedBy: actorName,
    approvedAt: now,
    status: 'Posted',
    reversedByJournalId: '',
    reversesJournalId: '',
    lines,
    createdAt: now,
    updatedAt: now,
  };
}

export function buildJournalFromExpense(
  expense: ExpenseRecord,
  journalNumber: string,
  accounts: ChartAccount[],
  actorId: string,
  actorName: string
): JournalEntry {
  const bankOrCashAcc =
    accounts.find((a) => a.id === expense.bankCashAccountId) ||
    accounts.find((a) => a.subType === (expense.paymentMethod === 'Cash' ? 'Cash' : 'Bank')) ||
    accounts[0];
  const expAcc =
    accounts.find((a) => a.id === expense.expenseAccountId) ||
    accounts.find((a) => a.classification === 'Expenses') ||
    accounts[0];
  const inputVatAcc = accounts.find((a) => a.subType === 'InputVAT');

  const recoverableVat =
    expense.vatAmount > 0 && expense.vatRecoverability === 'Recoverable' && inputVatAcc
      ? round2(expense.vatAmount)
      : 0;
  const expenseDebitAmount = round2(expense.totalAmount - recoverableVat);

  const lines: JournalLine[] = [
    {
      id: `${journalNumber}-L1`,
      journalId: journalNumber,
      accountId: expAcc.id,
      accountCode: expAcc.code,
      accountName: expAcc.name,
      description: `${expense.category}: ${expense.description}${recoverableVat === 0 && expense.vatAmount > 0 ? ' (incl. non-recoverable VAT)' : ''}`,
      debit: expenseDebitAmount,
      credit: 0,
    },
  ];

  if (recoverableVat > 0 && inputVatAcc) {
    lines.push({
      id: `${journalNumber}-L2`,
      journalId: journalNumber,
      accountId: inputVatAcc.id,
      accountCode: inputVatAcc.code,
      accountName: inputVatAcc.name,
      description: `Recoverable Input VAT (${expense.vatRate}%) on ${expense.id}`,
      debit: recoverableVat,
      credit: 0,
    });
  }

  lines.push({
    id: `${journalNumber}-L3`,
    journalId: journalNumber,
    accountId: bankOrCashAcc.id,
    accountCode: bankOrCashAcc.code,
    accountName: bankOrCashAcc.name,
    description: `Payment to ${expense.vendorName} (${expense.id})`,
    debit: 0,
    credit: round2(expense.totalAmount),
  });

  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
  const now = new Date().toISOString();

  return {
    id: journalNumber,
    journalNumber,
    date: expense.date,
    referenceNumber: expense.referenceNumber || expense.id,
    narration: `Auto-posted Expense ${expense.id} — ${expense.vendorName}${expense.siteOrderNumber ? ` [${expense.siteOrderNumber}]` : ''}`,
    sourceType: 'Expense',
    sourceId: expense.id,
    siteOrderNumber: expense.siteOrderNumber,
    totalDebit,
    totalCredit,
    attachment: null,
    createdBy: actorId,
    createdByName: actorName,
    approvedBy: actorName,
    approvedAt: now,
    status: 'Posted',
    reversedByJournalId: '',
    reversesJournalId: '',
    lines,
    createdAt: now,
    updatedAt: now,
  };
}

function inDateRange(date: string, startDate?: string, endDate?: string, year?: string): boolean {
  if (year && year !== 'All' && !date.startsWith(year)) return false;
  if (startDate && date < startDate) return false;
  if (endDate && date > endDate) return false;
  return true;
}

export function computeDashboardSummary(
  db: ErpDatabase,
  filters: { startDate?: string; endDate?: string; year?: string }
): DashboardSummary {
  const { startDate, endDate, year } = filters;
  const accountMap = new Map(db.chartOfAccounts.map((a) => [a.id, a]));

  const postedJournals = db.journals.filter(
    (j) => (j.status === 'Posted' || j.status === 'Reversed') && inDateRange(j.date, startDate, endDate, year)
  );

  let totalIncome = 0;
  let totalExpenses = 0;
  let totalCashInflow = 0;
  let totalCashOutflow = 0;
  let outputVatFromLedger = 0;
  let eligibleInputVatFromLedger = 0;

  const monthlyMap = new Map<
    string,
    {
      month: string;
      label: string;
      income: number;
      expenses: number;
      profit: number;
      vatCollected: number;
      vatPaid: number;
      eligibleInputVat: number;
      netVat: number;
    }
  >();

  const ensureMonth = (dateStr: string) => {
    const month = dateStr.slice(0, 7);
    if (!monthlyMap.has(month)) {
      const [y, m] = month.split('-');
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const label = `${monthNames[Math.max(0, Number(m) - 1)] || m} ${y}`;
      monthlyMap.set(month, {
        month,
        label,
        income: 0,
        expenses: 0,
        profit: 0,
        vatCollected: 0,
        vatPaid: 0,
        eligibleInputVat: 0,
        netVat: 0,
      });
    }
    return monthlyMap.get(month)!;
  };

  for (const j of postedJournals) {
    const bucket = ensureMonth(j.date);
    for (const line of j.lines) {
      const acc = accountMap.get(line.accountId);
      if (!acc) continue;
      if (acc.classification === 'Revenue') {
        const net = line.credit - line.debit;
        totalIncome += net;
        bucket.income += net;
      } else if (acc.classification === 'Expenses') {
        const net = line.debit - line.credit;
        totalExpenses += net;
        bucket.expenses += net;
      } else if (acc.subType === 'Cash' || acc.subType === 'Bank') {
        totalCashInflow += line.debit;
        totalCashOutflow += line.credit;
      } else if (acc.subType === 'OutputVAT') {
        const net = line.credit - line.debit;
        outputVatFromLedger += net;
        bucket.vatCollected += net;
      } else if (acc.subType === 'InputVAT') {
        const net = line.debit - line.credit;
        eligibleInputVatFromLedger += net;
        bucket.eligibleInputVat += net;
      }
    }
  }

  const postedIncomes = db.incomes.filter(
    (i) => i.status === 'Posted' && inDateRange(i.date, startDate, endDate, year)
  );
  const postedExpenses = db.expenses.filter(
    (e) => e.status === 'Posted' && inDateRange(e.date, startDate, endDate, year)
  );

  let totalVatPaidAll = 0;
  for (const exp of postedExpenses) {
    totalVatPaidAll += exp.vatAmount;
    const bucket = ensureMonth(exp.date);
    bucket.vatPaid += exp.vatAmount;
  }

  const incomeCatMap = new Map<string, { category: string; amount: number; count: number }>();
  for (const inc of postedIncomes) {
    const existing = incomeCatMap.get(inc.category) || { category: inc.category, amount: 0, count: 0 };
    existing.amount = round2(existing.amount + inc.amountBeforeVat);
    existing.count += 1;
    incomeCatMap.set(inc.category, existing);
  }

  const expenseCatMap = new Map<string, { category: string; amount: number; count: number }>();
  for (const exp of postedExpenses) {
    const existing = expenseCatMap.get(exp.category) || { category: exp.category, amount: 0, count: 0 };
    const effectiveExp = exp.vatRecoverability === 'Recoverable' ? exp.amountBeforeVat : exp.totalAmount;
    existing.amount = round2(existing.amount + effectiveExp);
    existing.count += 1;
    expenseCatMap.set(exp.category, existing);
  }

  const monthlySeries = Array.from(monthlyMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({
      ...m,
      income: round2(m.income),
      expenses: round2(m.expenses),
      profit: round2(m.income - m.expenses),
      vatCollected: round2(m.vatCollected),
      vatPaid: round2(m.vatPaid),
      eligibleInputVat: round2(m.eligibleInputVat),
      netVat: round2(m.vatCollected - m.eligibleInputVat),
    }));

  const allTransactions = [
    ...postedIncomes.map((i) => ({
      id: i.id,
      type: 'Income' as const,
      date: i.date,
      party: i.customerName,
      category: i.category,
      totalAmount: i.totalAmount,
      status: i.status,
      siteOrderNumber: i.siteOrderNumber,
      createdAt: i.createdAt,
    })),
    ...postedExpenses.map((e) => ({
      id: e.id,
      type: 'Expense' as const,
      date: e.date,
      party: e.vendorName,
      category: e.category,
      totalAmount: e.totalAmount,
      status: e.status,
      siteOrderNumber: e.siteOrderNumber,
      createdAt: e.createdAt,
    })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 8)
    .map(({ createdAt: _c, ...rest }) => rest);

  const yearsSet = new Set<string>();
  const currentYear = new Date().getFullYear().toString();
  yearsSet.add(currentYear);
  for (const j of db.journals) yearsSet.add(j.date.slice(0, 4));
  for (const i of db.incomes) yearsSet.add(i.date.slice(0, 4));
  for (const e of db.expenses) yearsSet.add(e.date.slice(0, 4));
  for (const s of db.siteOrders) yearsSet.add(s.orderDate.slice(0, 4));

  return {
    kpis: {
      totalIncome: round2(totalIncome),
      totalExpenses: round2(totalExpenses),
      netProfit: round2(totalIncome - totalExpenses),
      totalCashInflow: round2(totalCashInflow),
      totalCashOutflow: round2(totalCashOutflow),
      totalVatCollected: round2(outputVatFromLedger),
      totalVatPaid: round2(totalVatPaidAll),
      eligibleInputVat: round2(eligibleInputVatFromLedger),
      netVatPayable: round2(outputVatFromLedger - eligibleInputVatFromLedger),
    },
    monthlySeries,
    incomeByCategory: Array.from(incomeCatMap.values()).sort((a, b) => b.amount - a.amount),
    expenseByCategory: Array.from(expenseCatMap.values()).sort((a, b) => b.amount - a.amount),
    recentTransactions: allTransactions,
    recentJournals: [...db.journals]
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
      .slice(0, 6),
    recentSiteOrders: [...db.siteOrders]
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate) || b.createdAt.localeCompare(a.createdAt))
      .slice(0, 6),
    availableYears: Array.from(yearsSet).filter(Boolean).sort((a, b) => b.localeCompare(a)),
  };
}

export function computeSiteFinancialSummary(db: ErpDatabase, siteOrderNumber: string): SiteFinancialSummary | null {
  const order = db.siteOrders.find((s) => s.siteOrderNumber === siteOrderNumber);
  if (!order) return null;

  const linkedIncomes = db.incomes.filter((i) => i.siteOrderNumber === siteOrderNumber);
  const linkedExpenses = db.expenses.filter((e) => e.siteOrderNumber === siteOrderNumber);

  const postedIncomes = linkedIncomes.filter((i) => i.status === 'Posted');
  const postedExpenses = linkedExpenses.filter((e) => e.status === 'Posted');

  const incomeReceivedExVat = round2(postedIncomes.reduce((s, i) => s + i.amountBeforeVat, 0));
  const incomeReceivedTotal = round2(postedIncomes.reduce((s, i) => s + i.totalAmount, 0));
  const vatCollected = round2(postedIncomes.reduce((s, i) => s + i.vatAmount, 0));

  const totalExpensesExVat = round2(
    postedExpenses.reduce(
      (s, e) => s + (e.vatRecoverability === 'Recoverable' ? e.amountBeforeVat : e.totalAmount),
      0
    )
  );
  const totalExpensesTotal = round2(postedExpenses.reduce((s, e) => s + e.totalAmount, 0));
  const vatPaid = round2(postedExpenses.reduce((s, e) => s + e.vatAmount, 0));
  const recoverableInputVat = round2(
    postedExpenses
      .filter((e) => e.vatRecoverability === 'Recoverable')
      .reduce((s, e) => s + e.vatAmount, 0)
  );

  const outstandingAmount = round2(Math.max(0, order.totalOrderAmount - incomeReceivedTotal));
  const netProjectProfitability = round2(incomeReceivedExVat - totalExpensesExVat);

  return {
    siteOrderNumber,
    originalOrderValue: order.orderAmount,
    originalVatAmount: order.vatAmount,
    totalOrderValue: order.totalOrderAmount,
    incomeReceivedExVat,
    incomeReceivedTotal,
    outstandingAmount,
    totalExpensesExVat,
    totalExpensesTotal,
    vatCollected,
    vatPaid,
    recoverableInputVat,
    netProjectProfitability,
    linkedIncomes,
    linkedExpenses,
  };
}

export function computeFinancialReports(
  db: ErpDatabase,
  filters: { startDate?: string; endDate?: string; year?: string; accountId?: string; siteOrderNumber?: string }
) {
  const { startDate, endDate, year, accountId, siteOrderNumber } = filters;

  const postedJournals = db.journals
    .filter((j) => j.status === 'Posted' || j.status === 'Reversed')
    .filter((j) => inDateRange(j.date, startDate, endDate, year))
    .filter((j) => !siteOrderNumber || j.siteOrderNumber === siteOrderNumber)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  // Balance Sheet is cumulative as of endDate (or end of selected year)
  const bsCutoff = endDate || (year && year !== 'All' ? `${year}-12-31` : undefined);
  const cumulativeJournals = db.journals.filter(
    (j) => (j.status === 'Posted' || j.status === 'Reversed') && (!bsCutoff || j.date <= bsCutoff)
  );

  // 1. Trial Balance (for period) & Cumulative Balances (for Balance Sheet)
  const tbMap = new Map<string, { account: ChartAccount; debit: number; credit: number }>();
  for (const acc of db.chartOfAccounts) {
    tbMap.set(acc.id, { account: acc, debit: 0, credit: 0 });
  }
  for (const j of postedJournals) {
    for (const line of j.lines) {
      const row = tbMap.get(line.accountId);
      if (row) {
        row.debit = round2(row.debit + line.debit);
        row.credit = round2(row.credit + line.credit);
      }
    }
  }
  const trialBalanceRows = Array.from(tbMap.values())
    .filter((r) => r.debit > 0 || r.credit > 0)
    .map((r) => {
      const isDebitNormal =
        r.account.classification === 'Assets' || r.account.classification === 'Expenses';
      const net = isDebitNormal ? r.debit - r.credit : r.credit - r.debit;
      return {
        accountId: r.account.id,
        code: r.account.code,
        name: r.account.name,
        classification: r.account.classification,
        totalDebit: round2(r.debit),
        totalCredit: round2(r.credit),
        closingDebit: isDebitNormal && net >= 0 ? round2(net) : !isDebitNormal && net < 0 ? round2(Math.abs(net)) : 0,
        closingCredit: !isDebitNormal && net >= 0 ? round2(net) : isDebitNormal && net < 0 ? round2(Math.abs(net)) : 0,
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  // 2. Profit & Loss (from posted ledger entries in period)
  const revenueRows = trialBalanceRows
    .filter((r) => r.classification === 'Revenue')
    .map((r) => ({ ...r, amount: round2(r.totalCredit - r.totalDebit) }));
  const expenseRows = trialBalanceRows
    .filter((r) => r.classification === 'Expenses')
    .map((r) => ({ ...r, amount: round2(r.totalDebit - r.totalCredit) }));
  const totalRevenue = round2(revenueRows.reduce((s, r) => s + r.amount, 0));
  const totalExpenses = round2(expenseRows.reduce((s, r) => s + r.amount, 0));
  const netProfit = round2(totalRevenue - totalExpenses);

  // 3. Balance Sheet (cumulative from posted ledger entries up to bsCutoff)
  const bsMap = new Map<string, { account: ChartAccount; debit: number; credit: number }>();
  for (const acc of db.chartOfAccounts) {
    bsMap.set(acc.id, { account: acc, debit: 0, credit: 0 });
  }
  for (const j of cumulativeJournals) {
    for (const line of j.lines) {
      const row = bsMap.get(line.accountId);
      if (row) {
        row.debit = round2(row.debit + line.debit);
        row.credit = round2(row.credit + line.credit);
      }
    }
  }
  const assets: Array<{ code: string; name: string; balance: number }> = [];
  const liabilities: Array<{ code: string; name: string; balance: number }> = [];
  const equity: Array<{ code: string; name: string; balance: number }> = [];
  let cumulativeRevenue = 0;
  let cumulativeExpenses = 0;

  for (const { account, debit, credit } of bsMap.values()) {
    if (debit === 0 && credit === 0) continue;
    if (account.classification === 'Assets') {
      assets.push({ code: account.code, name: account.name, balance: round2(debit - credit) });
    } else if (account.classification === 'Liabilities') {
      liabilities.push({ code: account.code, name: account.name, balance: round2(credit - debit) });
    } else if (account.classification === 'Equity') {
      equity.push({ code: account.code, name: account.name, balance: round2(credit - debit) });
    } else if (account.classification === 'Revenue') {
      cumulativeRevenue += credit - debit;
    } else if (account.classification === 'Expenses') {
      cumulativeExpenses += debit - credit;
    }
  }
  const currentPeriodEarnings = round2(cumulativeRevenue - cumulativeExpenses);
  if (currentPeriodEarnings !== 0 || equity.length > 0) {
    equity.push({ code: '3999', name: 'Current & Accumulated Net Profit', balance: currentPeriodEarnings });
  }
  assets.sort((a, b) => a.code.localeCompare(b.code));
  liabilities.sort((a, b) => a.code.localeCompare(b.code));
  equity.sort((a, b) => a.code.localeCompare(b.code));

  const totalAssets = round2(assets.reduce((s, a) => s + a.balance, 0));
  const totalLiabilities = round2(liabilities.reduce((s, a) => s + a.balance, 0));
  const totalEquity = round2(equity.reduce((s, a) => s + a.balance, 0));

  // 4. General Ledger (filtered optionally by accountId)
  const generalLedgerEntries: Array<{
    date: string;
    journalNumber: string;
    accountCode: string;
    accountName: string;
    accountId: string;
    referenceNumber: string;
    narration: string;
    debit: number;
    credit: number;
    runningBalance: number;
  }> = [];

  const runningByAccount = new Map<string, number>();
  for (const j of postedJournals) {
    for (const line of j.lines) {
      if (accountId && line.accountId !== accountId) continue;
      const prev = runningByAccount.get(line.accountId) || 0;
      const next = round2(prev + line.debit - line.credit);
      runningByAccount.set(line.accountId, next);
      generalLedgerEntries.push({
        date: j.date,
        journalNumber: j.journalNumber,
        accountCode: line.accountCode,
        accountName: line.accountName,
        accountId: line.accountId,
        referenceNumber: j.referenceNumber,
        narration: line.description || j.narration,
        debit: line.debit,
        credit: line.credit,
        runningBalance: next,
      });
    }
  }

  // 5 & 6. Cash Book & Bank Book
  const buildBook = (subType: 'Cash' | 'Bank') => {
    const targetAccIds = new Set(
      db.chartOfAccounts.filter((a) => a.subType === subType).map((a) => a.id)
    );
    const rows: Array<{
      date: string;
      journalNumber: string;
      accountName: string;
      referenceNumber: string;
      description: string;
      receipt: number;
      payment: number;
      balance: number;
    }> = [];
    let balance = 0;
    for (const j of postedJournals) {
      for (const line of j.lines) {
        if (!targetAccIds.has(line.accountId)) continue;
        balance = round2(balance + line.debit - line.credit);
        rows.push({
          date: j.date,
          journalNumber: j.journalNumber,
          accountName: line.accountName,
          referenceNumber: j.referenceNumber,
          description: line.description || j.narration,
          receipt: line.debit,
          payment: line.credit,
          balance,
        });
      }
    }
    return rows;
  };

  // 7 & 8. Income & Expense Reports (posted)
  const incomeReport = db.incomes
    .filter((i) => i.status === 'Posted' && inDateRange(i.date, startDate, endDate, year))
    .filter((i) => !siteOrderNumber || i.siteOrderNumber === siteOrderNumber)
    .sort((a, b) => b.date.localeCompare(a.date));

  const expenseReport = db.expenses
    .filter((e) => e.status === 'Posted' && inDateRange(e.date, startDate, endDate, year))
    .filter((e) => !siteOrderNumber || e.siteOrderNumber === siteOrderNumber)
    .sort((a, b) => b.date.localeCompare(a.date));

  // 9. VAT Summary (KSA ZATCA aligned)
  const standardRatedSales = round2(
    incomeReport.filter((i) => i.vatTreatment === 'Standard Rated (15%)').reduce((s, i) => s + i.amountBeforeVat, 0)
  );
  const zeroRatedSales = round2(
    incomeReport.filter((i) => i.vatTreatment === 'Zero Rated (0%)').reduce((s, i) => s + i.amountBeforeVat, 0)
  );
  const exemptSales = round2(
    incomeReport.filter((i) => i.vatTreatment === 'Exempt').reduce((s, i) => s + i.amountBeforeVat, 0)
  );
  const outOfScopeSales = round2(
    incomeReport.filter((i) => i.vatTreatment === 'Out of Scope').reduce((s, i) => s + i.amountBeforeVat, 0)
  );
  const outputVatTotal = round2(incomeReport.reduce((s, i) => s + i.vatAmount, 0));

  const standardRatedPurchases = round2(
    expenseReport.filter((e) => e.vatTreatment === 'Standard Rated (15%)').reduce((s, e) => s + e.amountBeforeVat, 0)
  );
  const recoverableInputVat = round2(
    expenseReport
      .filter((e) => e.vatRecoverability === 'Recoverable')
      .reduce((s, e) => s + e.vatAmount, 0)
  );
  const nonRecoverableInputVat = round2(
    expenseReport
      .filter((e) => e.vatRecoverability === 'Non-Recoverable')
      .reduce((s, e) => s + e.vatAmount, 0)
  );
  const netVatPayable = round2(outputVatTotal - recoverableInputVat);

  // 10. Site-wise Financial Report
  const siteWiseReport = db.siteOrders
    .filter((s) => !siteOrderNumber || s.siteOrderNumber === siteOrderNumber)
    .map((order) => {
      const inc = incomeReport.filter((i) => i.siteOrderNumber === order.siteOrderNumber);
      const exp = expenseReport.filter((e) => e.siteOrderNumber === order.siteOrderNumber);
      const incomeExVat = round2(inc.reduce((s, i) => s + i.amountBeforeVat, 0));
      const incomeTotal = round2(inc.reduce((s, i) => s + i.totalAmount, 0));
      const vatCollected = round2(inc.reduce((s, i) => s + i.vatAmount, 0));
      const expensesExVat = round2(
        exp.reduce((s, e) => s + (e.vatRecoverability === 'Recoverable' ? e.amountBeforeVat : e.totalAmount), 0)
      );
      const expensesTotal = round2(exp.reduce((s, e) => s + e.totalAmount, 0));
      const vatPaid = round2(exp.reduce((s, e) => s + e.vatAmount, 0));
      return {
        siteOrderNumber: order.siteOrderNumber,
        clientName: order.clientName,
        projectName: order.projectName,
        status: order.status,
        orderValue: order.totalOrderAmount,
        incomeReceived: incomeTotal,
        outstanding: round2(Math.max(0, order.totalOrderAmount - incomeTotal)),
        totalExpenses: expensesTotal,
        vatCollected,
        vatPaid,
        netProfit: round2(incomeExVat - expensesExVat),
      };
    });

  return {
    trialBalance: {
      rows: trialBalanceRows,
      totalDebit: round2(trialBalanceRows.reduce((s, r) => s + r.totalDebit, 0)),
      totalCredit: round2(trialBalanceRows.reduce((s, r) => s + r.totalCredit, 0)),
      totalClosingDebit: round2(trialBalanceRows.reduce((s, r) => s + r.closingDebit, 0)),
      totalClosingCredit: round2(trialBalanceRows.reduce((s, r) => s + r.closingCredit, 0)),
    },
    profitAndLoss: {
      revenues: revenueRows,
      expenses: expenseRows,
      totalRevenue,
      totalExpenses,
      netProfit,
    },
    balanceSheet: {
      assets,
      liabilities,
      equity,
      totalAssets,
      totalLiabilities,
      totalEquity,
      totalLiabilitiesAndEquity: round2(totalLiabilities + totalEquity),
      isBalanced: Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.01,
    },
    generalLedger: generalLedgerEntries,
    cashBook: buildBook('Cash'),
    bankBook: buildBook('Bank'),
    incomeReport,
    expenseReport,
    vatSummary: {
      standardRatedSales,
      zeroRatedSales,
      exemptSales,
      outOfScopeSales,
      outputVatTotal,
      standardRatedPurchases,
      recoverableInputVat,
      nonRecoverableInputVat,
      totalInputVatPaid: round2(recoverableInputVat + nonRecoverableInputVat),
      netVatPayable,
    },
    siteWiseReport,
  };
}
