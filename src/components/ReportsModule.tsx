import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Printer, Search } from 'lucide-react';
import type { ChartAccount, SiteOrder, UserRole } from '../types/erp';
import { apiRequest, can } from '../utils/api';
import { exportTableToExcel, exportTableToPdf } from '../utils/exportHelpers';
import { formatDateDDMMYYYY, formatSar, todayIsoRiyadh } from '../utils/formatters';
import { PrintBanner, StatusText } from './SharedUi';

type ReportType =
  | 'pnl'
  | 'balance-sheet'
  | 'trial-balance'
  | 'general-ledger'
  | 'cash-book'
  | 'bank-book'
  | 'income-report'
  | 'expense-report'
  | 'vat-summary'
  | 'site-financial';

const REPORT_LIST: Array<{ id: ReportType; label: string }> = [
  { id: 'pnl', label: '1. Income Statement (P&L)' },
  { id: 'balance-sheet', label: '2. Balance Sheet' },
  { id: 'trial-balance', label: '3. Trial Balance' },
  { id: 'general-ledger', label: '4. General Ledger' },
  { id: 'cash-book', label: '5. Cash Book' },
  { id: 'bank-book', label: '6. Bank Book' },
  { id: 'income-report', label: '7. Income Report' },
  { id: 'expense-report', label: '8. Expense Report' },
  { id: 'vat-summary', label: '9. VAT Summary' },
  { id: 'site-financial', label: '10. Site-wise Financial Report' },
];

interface ReportsPayload {
  trialBalance: {
    rows: Array<{
      accountId: string;
      code: string;
      name: string;
      classification: string;
      totalDebit: number;
      totalCredit: number;
      closingDebit: number;
      closingCredit: number;
    }>;
    totalDebit: number;
    totalCredit: number;
    totalClosingDebit: number;
    totalClosingCredit: number;
  };
  profitAndLoss: {
    revenues: Array<{ code: string; name: string; amount: number }>;
    expenses: Array<{ code: string; name: string; amount: number }>;
    totalRevenue: number;
    totalExpenses: number;
    netProfit: number;
  };
  balanceSheet: {
    assets: Array<{ code: string; name: string; balance: number }>;
    liabilities: Array<{ code: string; name: string; balance: number }>;
    equity: Array<{ code: string; name: string; balance: number }>;
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
    totalLiabilitiesAndEquity: number;
    isBalanced: boolean;
  };
  generalLedger: Array<{
    date: string;
    journalNumber: string;
    accountCode: string;
    accountName: string;
    referenceNumber: string;
    narration: string;
    debit: number;
    credit: number;
    runningBalance: number;
  }>;
  cashBook: Array<{
    date: string;
    journalNumber: string;
    accountName: string;
    referenceNumber: string;
    description: string;
    receipt: number;
    payment: number;
    balance: number;
  }>;
  bankBook: Array<{
    date: string;
    journalNumber: string;
    accountName: string;
    referenceNumber: string;
    description: string;
    receipt: number;
    payment: number;
    balance: number;
  }>;
  incomeReport: Array<{
    id: string;
    date: string;
    customerName: string;
    category: string;
    siteOrderNumber: string;
    amountBeforeVat: number;
    vatAmount: number;
    totalAmount: number;
  }>;
  expenseReport: Array<{
    id: string;
    date: string;
    vendorName: string;
    category: string;
    siteOrderNumber: string;
    amountBeforeVat: number;
    vatAmount: number;
    vatRecoverability: string;
    totalAmount: number;
  }>;
  vatSummary: {
    standardRatedSales: number;
    zeroRatedSales: number;
    exemptSales: number;
    outOfScopeSales: number;
    outputVatTotal: number;
    standardRatedPurchases: number;
    recoverableInputVat: number;
    nonRecoverableInputVat: number;
    totalInputVatPaid: number;
    netVatPayable: number;
  };
  siteWiseReport: Array<{
    siteOrderNumber: string;
    clientName: string;
    projectName: string;
    status: string;
    orderValue: number;
    incomeReceived: number;
    outstanding: number;
    totalExpenses: number;
    vatCollected: number;
    vatPaid: number;
    netProfit: number;
  }>;
}

export function ReportsModule({
  userRole,
  accounts,
  siteOrders,
}: {
  userRole: UserRole;
  accounts: ChartAccount[];
  siteOrders: Pick<SiteOrder, 'siteOrderNumber' | 'clientName' | 'projectName' | 'status'>[];
}) {
  const [activeReport, setActiveReport] = useState<ReportType>('pnl');
  const [data, setData] = useState<ReportsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [year, setYear] = useState('All');
  const [month, setMonth] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [accountId, setAccountId] = useState('');
  const [siteOrderNumber, setSiteOrderNumber] = useState('');
  const [search, setSearch] = useState('');

  const effectiveStartDate =
    startDate || (year !== 'All' && month !== 'All' ? `${year}-${month}-01` : '');
  const effectiveEndDate =
    endDate ||
    (year !== 'All' && month !== 'All'
      ? `${year}-${month}-${new Date(Number(year), Number(month), 0).getDate()}`
      : '');

  const loadReports = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (effectiveStartDate) qs.set('startDate', effectiveStartDate);
      if (effectiveEndDate) qs.set('endDate', effectiveEndDate);
      if (year !== 'All') qs.set('year', year);
      if (accountId) qs.set('accountId', accountId);
      if (siteOrderNumber) qs.set('siteOrderNumber', siteOrderNumber);
      const res = await apiRequest<ReportsPayload>(`/api/reports?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate reports.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReports();
  }, [year, month, startDate, endDate, accountId, siteOrderNumber]);

  const canExport = can(userRole, 'export_reports');
  const currentTitle = REPORT_LIST.find((r) => r.id === activeReport)?.label || 'Financial Report';

  const getExportTable = (): { headers: string[]; rows: (string | number)[][] } => {
    if (!data) return { headers: [], rows: [] };
    const q = search.trim().toLowerCase();
    const match = (str: string) => !q || str.toLowerCase().includes(q);

    switch (activeReport) {
      case 'pnl':
        return {
          headers: ['Section', 'Code', 'Account', 'Amount (SAR)'],
          rows: [
            ...data.profitAndLoss.revenues.map((r) => ['Revenue', r.code, r.name, r.amount]),
            ['Total Revenue', '', '', data.profitAndLoss.totalRevenue],
            ...data.profitAndLoss.expenses.map((e) => ['Expense', e.code, e.name, e.amount]),
            ['Total Expenses', '', '', data.profitAndLoss.totalExpenses],
            ['Net Profit / (Loss)', '', '', data.profitAndLoss.netProfit],
          ],
        };
      case 'balance-sheet':
        return {
          headers: ['Section', 'Code', 'Account', 'Balance (SAR)'],
          rows: [
            ...data.balanceSheet.assets.map((a) => ['Assets', a.code, a.name, a.balance]),
            ['Total Assets', '', '', data.balanceSheet.totalAssets],
            ...data.balanceSheet.liabilities.map((l) => ['Liabilities', l.code, l.name, l.balance]),
            ['Total Liabilities', '', '', data.balanceSheet.totalLiabilities],
            ...data.balanceSheet.equity.map((e) => ['Equity', e.code, e.name, e.balance]),
            ['Total Liabilities & Equity', '', '', data.balanceSheet.totalLiabilitiesAndEquity],
          ],
        };
      case 'trial-balance':
        return {
          headers: ['Code', 'Account', 'Classification', 'Period Debit', 'Period Credit', 'Closing Debit', 'Closing Credit'],
          rows: data.trialBalance.rows
            .filter((r) => match(`${r.code} ${r.name}`))
            .map((r) => [r.code, r.name, r.classification, r.totalDebit, r.totalCredit, r.closingDebit, r.closingCredit]),
        };
      case 'general-ledger':
        return {
          headers: ['Date', 'Journal', 'Account', 'Narration', 'Debit', 'Credit', 'Balance'],
          rows: data.generalLedger
            .filter((r) => match(`${r.journalNumber} ${r.accountName} ${r.narration}`))
            .map((r) => [formatDateDDMMYYYY(r.date), r.journalNumber, `${r.accountCode} ${r.accountName}`, r.narration, r.debit, r.credit, r.runningBalance]),
        };
      case 'cash-book':
        return {
          headers: ['Date', 'Journal', 'Account', 'Description', 'Receipt (SAR)', 'Payment (SAR)', 'Balance (SAR)'],
          rows: data.cashBook
            .filter((r) => match(`${r.journalNumber} ${r.description}`))
            .map((r) => [formatDateDDMMYYYY(r.date), r.journalNumber, r.accountName, r.description, r.receipt, r.payment, r.balance]),
        };
      case 'bank-book':
        return {
          headers: ['Date', 'Journal', 'Account', 'Description', 'Receipt (SAR)', 'Payment (SAR)', 'Balance (SAR)'],
          rows: data.bankBook
            .filter((r) => match(`${r.journalNumber} ${r.description}`))
            .map((r) => [formatDateDDMMYYYY(r.date), r.journalNumber, r.accountName, r.description, r.receipt, r.payment, r.balance]),
        };
      case 'income-report':
        return {
          headers: ['ID', 'Date', 'Client', 'Category', 'Site Order', 'Before VAT', 'VAT', 'Total (SAR)'],
          rows: data.incomeReport
            .filter((r) => match(`${r.id} ${r.customerName} ${r.category}`))
            .map((r) => [r.id, formatDateDDMMYYYY(r.date), r.customerName, r.category, r.siteOrderNumber || '—', r.amountBeforeVat, r.vatAmount, r.totalAmount]),
        };
      case 'expense-report':
        return {
          headers: ['ID', 'Date', 'Vendor', 'Category', 'Site Order', 'Before VAT', 'VAT', 'Recoverability', 'Total (SAR)'],
          rows: data.expenseReport
            .filter((r) => match(`${r.id} ${r.vendorName} ${r.category}`))
            .map((r) => [r.id, formatDateDDMMYYYY(r.date), r.vendorName, r.category, r.siteOrderNumber || '—', r.amountBeforeVat, r.vatAmount, r.vatRecoverability, r.totalAmount]),
        };
      case 'vat-summary':
        return {
          headers: ['ZATCA VAT Line Item', 'Amount (SAR)'],
          rows: [
            ['Standard Rated Sales (15%) — Base', data.vatSummary.standardRatedSales],
            ['Zero Rated Sales (0%)', data.vatSummary.zeroRatedSales],
            ['Exempt Sales', data.vatSummary.exemptSales],
            ['Out of Scope Sales', data.vatSummary.outOfScopeSales],
            ['Total Output VAT Collected', data.vatSummary.outputVatTotal],
            ['Standard Rated Purchases (15%) — Base', data.vatSummary.standardRatedPurchases],
            ['Eligible Recoverable Input VAT', data.vatSummary.recoverableInputVat],
            ['Non-Recoverable Input VAT', data.vatSummary.nonRecoverableInputVat],
            ['Net VAT Payable / (Refundable)', data.vatSummary.netVatPayable],
          ],
        };
      case 'site-financial':
        return {
          headers: ['Site Order', 'Client', 'Project', 'Status', 'Order Value', 'Income', 'Outstanding', 'Expenses', 'VAT Coll.', 'VAT Paid', 'Net Profit'],
          rows: data.siteWiseReport
            .filter((r) => match(`${r.siteOrderNumber} ${r.clientName} ${r.projectName}`))
            .map((r) => [r.siteOrderNumber, r.clientName, r.projectName, r.status, r.orderValue, r.incomeReceived, r.outstanding, r.totalExpenses, r.vatCollected, r.vatPaid, r.netProfit]),
        };
    }
  };

  const handleExcel = async () => {
    const { headers, rows } = getExportTable();
    await exportTableToExcel({
      fileName: `Elite_Kinetic_${activeReport}_${todayIsoRiyadh()}.xlsx`,
      sheetName: activeReport,
      title: currentTitle,
      subtitle: `Generated ${formatDateDDMMYYYY(todayIsoRiyadh())} · Currency: SAR`,
      headers,
      rows,
    });
  };

  const handlePdf = () => {
    const { headers, rows } = getExportTable();
    exportTableToPdf({
      fileName: `Elite_Kinetic_${activeReport}_${todayIsoRiyadh()}.pdf`,
      title: currentTitle,
      subtitle: `Generated ${formatDateDDMMYYYY(todayIsoRiyadh())} · Currency: SAR`,
      headers,
      rows,
    });
  };

  const q = search.trim().toLowerCase();

  return (
    <div className="space-y-5">
      <PrintBanner
        title={currentTitle}
        subtitle={`Period: ${effectiveStartDate ? formatDateDDMMYYYY(effectiveStartDate) : 'Inception'} to ${effectiveEndDate ? formatDateDDMMYYYY(effectiveEndDate) : 'Present'}`}
      />

      {/* Report Selector & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#0B1F3A]">Financial Reports Suite</h2>
            <p className="text-xs text-slate-500">
              All statements and books are derived strictly from posted double-entry accounting records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={handleExcel}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-md cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Export Excel
                </button>
                <button
                  type="button"
                  onClick={handlePdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-md cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export PDF
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#132B4D] text-white rounded-md cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Report
            </button>
          </div>
        </div>

        {/* Report Selector Tabs */}
        <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
          {REPORT_LIST.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setActiveReport(r.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeReport === r.id
                  ? 'bg-[#0B1F3A] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-1">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter rows within report..."
              className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="All">All Years</option>
            <option value="2026">FY 2026</option>
            <option value="2025">FY 2025</option>
            <option value="2024">FY 2024</option>
          </select>
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            disabled={year === 'All'}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
          >
            <option value="All">All Months</option>
            {['01','02','03','04','05','06','07','08','09','10','11','12'].map((m) => (
              <option key={m} value={m}>Month {m}</option>
            ))}
          </select>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label="Start date"
            className="px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label="End date"
            className="px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md"
          />
        </div>

        {(activeReport === 'general-ledger' || activeReport === 'site-financial' || activeReport === 'income-report' || activeReport === 'expense-report') && (
          <div className="flex flex-wrap gap-3">
            {activeReport === 'general-ledger' && (
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="">All Accounts</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                ))}
              </select>
            )}
            {(activeReport === 'site-financial' || activeReport === 'income-report' || activeReport === 'expense-report') && (
              <select
                value={siteOrderNumber}
                onChange={(e) => setSiteOrderNumber(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
              >
                <option value="">All Site Orders</option>
                {siteOrders.map((s) => (
                  <option key={s.siteOrderNumber} value={s.siteOrderNumber}>
                    {s.siteOrderNumber} — {s.projectName}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-md">
          {error}
        </div>
      )}

      {/* Report Viewport */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden print-container">
        {loading || !data ? (
          <div className="p-10 text-center text-xs text-slate-400">Calculating report from posted ledger...</div>
        ) : (
          <div className="p-5">
            {activeReport === 'pnl' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-semibold text-[#0B1F3A] mb-2">Revenue (Posted Ledger)</h3>
                  <table className="w-full text-xs border-collapse">
                    <tbody>
                      {data.profitAndLoss.revenues.length === 0 ? (
                        <tr><td className="py-2 text-slate-400">No posted revenue in period.</td></tr>
                      ) : (
                        data.profitAndLoss.revenues.map((r) => (
                          <tr key={r.code} className="border-b border-slate-100">
                            <td className="py-2 font-mono text-slate-500 w-24">{r.code}</td>
                            <td className="py-2 text-slate-900">{r.name}</td>
                            <td className="py-2 text-right font-mono tabular-nums">{formatSar(r.amount)}</td>
                          </tr>
                        ))
                      )}
                      <tr className="font-semibold text-[#0B1F3A] bg-slate-50">
                        <td colSpan={2} className="py-2.5 px-2">Total Revenue</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatSar(data.profitAndLoss.totalRevenue)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-[#0B1F3A] mb-2">Expenses (Posted Ledger)</h3>
                  <table className="w-full text-xs border-collapse">
                    <tbody>
                      {data.profitAndLoss.expenses.length === 0 ? (
                        <tr><td className="py-2 text-slate-400">No posted expenses in period.</td></tr>
                      ) : (
                        data.profitAndLoss.expenses.map((e) => (
                          <tr key={e.code} className="border-b border-slate-100">
                            <td className="py-2 font-mono text-slate-500 w-24">{e.code}</td>
                            <td className="py-2 text-slate-900">{e.name}</td>
                            <td className="py-2 text-right font-mono tabular-nums">{formatSar(e.amount)}</td>
                          </tr>
                        ))
                      )}
                      <tr className="font-semibold text-slate-900 bg-slate-50">
                        <td colSpan={2} className="py-2.5 px-2">Total Expenses</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatSar(data.profitAndLoss.totalExpenses)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between p-4 bg-[#0B1F3A] text-white rounded-md">
                  <span className="text-sm font-semibold">Net Profit / (Loss)</span>
                  <span className="text-lg font-bold font-mono tabular-nums">
                    {formatSar(data.profitAndLoss.netProfit)}
                  </span>
                </div>
              </div>
            )}

            {activeReport === 'balance-sheet' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div>
                    <h3 className="text-sm font-semibold text-[#0B1F3A] mb-2">Assets</h3>
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-slate-100">
                        {data.balanceSheet.assets.map((a) => (
                          <tr key={a.code}>
                            <td className="py-2 font-mono text-slate-500 w-20">{a.code}</td>
                            <td className="py-2 text-slate-900">{a.name}</td>
                            <td className="py-2 text-right font-mono tabular-nums">{formatSar(a.balance)}</td>
                          </tr>
                        ))}
                        <tr className="bg-slate-50 font-bold text-[#0B1F3A]">
                          <td colSpan={2} className="py-2.5 px-2">Total Assets</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatSar(data.balanceSheet.totalAssets)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div className="space-y-5">
                    <div>
                      <h3 className="text-sm font-semibold text-[#0B1F3A] mb-2">Liabilities</h3>
                      <table className="w-full text-xs">
                        <tbody className="divide-y divide-slate-100">
                          {data.balanceSheet.liabilities.map((l) => (
                            <tr key={l.code}>
                              <td className="py-2 font-mono text-slate-500 w-20">{l.code}</td>
                              <td className="py-2 text-slate-900">{l.name}</td>
                              <td className="py-2 text-right font-mono tabular-nums">{formatSar(l.balance)}</td>
                            </tr>
                          ))}
                          <tr className="bg-slate-50 font-semibold">
                            <td colSpan={2} className="py-2 px-2">Total Liabilities</td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums">{formatSar(data.balanceSheet.totalLiabilities)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    <div>
                      <h3 className="text-sm font-semibold text-[#0B1F3A] mb-2">Equity</h3>
                      <table className="w-full text-xs">
                        <tbody className="divide-y divide-slate-100">
                          {data.balanceSheet.equity.map((e) => (
                            <tr key={e.code}>
                              <td className="py-2 font-mono text-slate-500 w-20">{e.code}</td>
                              <td className="py-2 text-slate-900">{e.name}</td>
                              <td className="py-2 text-right font-mono tabular-nums">{formatSar(e.balance)}</td>
                            </tr>
                          ))}
                          <tr className="bg-slate-50 font-bold text-[#0B1F3A]">
                            <td colSpan={2} className="py-2.5 px-2">Total Liabilities & Equity</td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatSar(data.balanceSheet.totalLiabilitiesAndEquity)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
                <p className="text-xs font-medium text-emerald-700">
                  Accounting Equation Check: {data.balanceSheet.isBalanced ? 'Balanced (Assets = Liabilities + Equity)' : 'Out of Balance'}
                </p>
              </div>
            )}

            {activeReport === 'trial-balance' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-3">Code</th>
                      <th className="py-2.5 px-3">Account</th>
                      <th className="py-2.5 px-3">Class</th>
                      <th className="py-2.5 px-3 text-right">Period Debit</th>
                      <th className="py-2.5 px-3 text-right">Period Credit</th>
                      <th className="py-2.5 px-3 text-right">Closing Debit</th>
                      <th className="py-2.5 px-3 text-right">Closing Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.trialBalance.rows
                      .filter((r) => !q || `${r.code} ${r.name}`.toLowerCase().includes(q))
                      .map((r) => (
                        <tr key={r.code}>
                          <td className="py-2 px-3 font-mono">{r.code}</td>
                          <td className="py-2 px-3 font-medium">{r.name}</td>
                          <td className="py-2 px-3 text-slate-500">{r.classification}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.totalDebit)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.totalCredit)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.closingDebit)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.closingCredit)}</td>
                        </tr>
                      ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold border-t border-slate-300">
                    <tr>
                      <td colSpan={3} className="py-2.5 px-3 text-right">Totals</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatSar(data.trialBalance.totalDebit)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatSar(data.trialBalance.totalCredit)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatSar(data.trialBalance.totalClosingDebit)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatSar(data.trialBalance.totalClosingCredit)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {activeReport === 'general-ledger' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Journal</th>
                      <th className="py-2.5 px-3">Account</th>
                      <th className="py-2.5 px-3">Narration</th>
                      <th className="py-2.5 px-3 text-right">Debit</th>
                      <th className="py-2.5 px-3 text-right">Credit</th>
                      <th className="py-2.5 px-3 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.generalLedger
                      .filter((r) => !q || `${r.journalNumber} ${r.accountName} ${r.narration}`.toLowerCase().includes(q))
                      .map((r, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-mono">{formatDateDDMMYYYY(r.date)}</td>
                          <td className="py-2 px-3 font-mono text-[#0B1F3A]">{r.journalNumber}</td>
                          <td className="py-2 px-3">{r.accountCode} — {r.accountName}</td>
                          <td className="py-2 px-3">{r.narration}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{r.debit > 0 ? formatSar(r.debit) : '—'}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{r.credit > 0 ? formatSar(r.credit) : '—'}</td>
                          <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">{formatSar(r.runningBalance)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {(activeReport === 'cash-book' || activeReport === 'bank-book') && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Journal</th>
                      <th className="py-2.5 px-3">Account</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3 text-right">Receipt (Inflow)</th>
                      <th className="py-2.5 px-3 text-right">Payment (Outflow)</th>
                      <th className="py-2.5 px-3 text-right">Running Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(activeReport === 'cash-book' ? data.cashBook : data.bankBook)
                      .filter((r) => !q || `${r.journalNumber} ${r.description}`.toLowerCase().includes(q))
                      .map((r, i) => (
                        <tr key={i}>
                          <td className="py-2 px-3 font-mono">{formatDateDDMMYYYY(r.date)}</td>
                          <td className="py-2 px-3 font-mono text-[#0B1F3A]">{r.journalNumber}</td>
                          <td className="py-2 px-3">{r.accountName}</td>
                          <td className="py-2 px-3">{r.description}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">{r.receipt > 0 ? formatSar(r.receipt) : '—'}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-700">{r.payment > 0 ? formatSar(r.payment) : '—'}</td>
                          <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">{formatSar(r.balance)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeReport === 'income-report' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-3">ID</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Client</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Site Order</th>
                      <th className="py-2.5 px-3 text-right">Before VAT</th>
                      <th className="py-2.5 px-3 text-right">VAT</th>
                      <th className="py-2.5 px-3 text-right">Total (SAR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.incomeReport
                      .filter((r) => !q || `${r.id} ${r.customerName} ${r.category}`.toLowerCase().includes(q))
                      .map((r) => (
                        <tr key={r.id}>
                          <td className="py-2 px-3 font-mono text-[#0B1F3A]">{r.id}</td>
                          <td className="py-2 px-3 font-mono">{formatDateDDMMYYYY(r.date)}</td>
                          <td className="py-2 px-3 font-medium">{r.customerName}</td>
                          <td className="py-2 px-3">{r.category}</td>
                          <td className="py-2 px-3 font-mono">{r.siteOrderNumber || '—'}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.amountBeforeVat)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.vatAmount)}</td>
                          <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">{formatSar(r.totalAmount)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeReport === 'expense-report' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-3">ID</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Vendor</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Site Order</th>
                      <th className="py-2.5 px-3 text-right">Before VAT</th>
                      <th className="py-2.5 px-3 text-right">VAT</th>
                      <th className="py-2.5 px-3">Recoverability</th>
                      <th className="py-2.5 px-3 text-right">Total (SAR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.expenseReport
                      .filter((r) => !q || `${r.id} ${r.vendorName} ${r.category}`.toLowerCase().includes(q))
                      .map((r) => (
                        <tr key={r.id}>
                          <td className="py-2 px-3 font-mono text-[#0B1F3A]">{r.id}</td>
                          <td className="py-2 px-3 font-mono">{formatDateDDMMYYYY(r.date)}</td>
                          <td className="py-2 px-3 font-medium">{r.vendorName}</td>
                          <td className="py-2 px-3">{r.category}</td>
                          <td className="py-2 px-3 font-mono">{r.siteOrderNumber || '—'}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.amountBeforeVat)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.vatAmount)}</td>
                          <td className="py-2 px-3"><StatusText status={r.vatRecoverability} /></td>
                          <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">{formatSar(r.totalAmount)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeReport === 'vat-summary' && (
              <div className="max-w-2xl space-y-4">
                <h3 className="text-sm font-semibold text-[#0B1F3A]">KSA VAT Summary (ZATCA Return Working Paper)</h3>
                <table className="w-full text-xs border border-slate-200">
                  <tbody className="divide-y divide-slate-100">
                    <tr className="bg-slate-50 font-semibold"><td colSpan={2} className="p-2.5 text-[#0B1F3A]">VAT on Sales (Output VAT)</td></tr>
                    <tr><td className="p-2.5">Standard Rated Sales (15%) — Taxable Base</td><td className="p-2.5 text-right font-mono tabular-nums">{formatSar(data.vatSummary.standardRatedSales)}</td></tr>
                    <tr><td className="p-2.5">Zero Rated Sales (0%)</td><td className="p-2.5 text-right font-mono tabular-nums">{formatSar(data.vatSummary.zeroRatedSales)}</td></tr>
                    <tr><td className="p-2.5">Exempt Sales</td><td className="p-2.5 text-right font-mono tabular-nums">{formatSar(data.vatSummary.exemptSales)}</td></tr>
                    <tr><td className="p-2.5">Out of Scope Sales</td><td className="p-2.5 text-right font-mono tabular-nums">{formatSar(data.vatSummary.outOfScopeSales)}</td></tr>
                    <tr className="font-semibold bg-slate-50"><td className="p-2.5">Total Output VAT Collected</td><td className="p-2.5 text-right font-mono tabular-nums">{formatSar(data.vatSummary.outputVatTotal)}</td></tr>

                    <tr className="bg-slate-50 font-semibold"><td colSpan={2} className="p-2.5 text-[#0B1F3A]">VAT on Purchases (Input VAT)</td></tr>
                    <tr><td className="p-2.5">Standard Rated Purchases — Base</td><td className="p-2.5 text-right font-mono tabular-nums">{formatSar(data.vatSummary.standardRatedPurchases)}</td></tr>
                    <tr><td className="p-2.5">Eligible Recoverable Input VAT</td><td className="p-2.5 text-right font-mono tabular-nums text-emerald-700">{formatSar(data.vatSummary.recoverableInputVat)}</td></tr>
                    <tr><td className="p-2.5">Non-Recoverable Input VAT (Excluded from Deduction)</td><td className="p-2.5 text-right font-mono tabular-nums text-amber-700">{formatSar(data.vatSummary.nonRecoverableInputVat)}</td></tr>

                    <tr className="bg-[#0B1F3A] text-white font-bold">
                      <td className="p-3">Net VAT Payable / (Refundable)</td>
                      <td className="p-3 text-right font-mono tabular-nums">{formatSar(data.vatSummary.netVatPayable)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {activeReport === 'site-financial' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-3">Site Order</th>
                      <th className="py-2.5 px-3">Client & Project</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Order Value</th>
                      <th className="py-2.5 px-3 text-right">Income</th>
                      <th className="py-2.5 px-3 text-right">Outstanding</th>
                      <th className="py-2.5 px-3 text-right">Expenses</th>
                      <th className="py-2.5 px-3 text-right">VAT Coll.</th>
                      <th className="py-2.5 px-3 text-right">VAT Paid</th>
                      <th className="py-2.5 px-3 text-right">Net Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.siteWiseReport
                      .filter((r) => !q || `${r.siteOrderNumber} ${r.clientName} ${r.projectName}`.toLowerCase().includes(q))
                      .map((r) => (
                        <tr key={r.siteOrderNumber}>
                          <td className="py-2 px-3 font-mono font-semibold text-[#0B1F3A]">{r.siteOrderNumber}</td>
                          <td className="py-2 px-3">
                            <div className="font-medium text-slate-900">{r.projectName}</div>
                            <div className="text-[11px] text-slate-500">{r.clientName}</div>
                          </td>
                          <td className="py-2 px-3"><StatusText status={r.status} /></td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.orderValue)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.incomeReceived)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.outstanding)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.totalExpenses)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.vatCollected)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(r.vatPaid)}</td>
                          <td className={`py-2 px-3 text-right font-mono font-bold tabular-nums ${r.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {formatSar(r.netProfit)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
