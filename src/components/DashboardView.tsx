import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Briefcase,
  Filter,
  Plus,
} from 'lucide-react';
import type { DashboardSummary, UserRole } from '../types/erp';
import { apiRequest, can } from '../utils/api';
import { formatDateDDMMYYYY, formatSar } from '../utils/formatters';
import { StatusText } from './SharedUi';

interface DashboardViewProps {
  userRole: UserRole;
  initialData?: DashboardSummary | null;
  workspaceBooting?: boolean;
  onNavigate: (tab: string) => void;
  onQuickAction: (action: 'add-income' | 'add-expense' | 'create-journal' | 'create-site-order') => void;
}

export function DashboardView({
  userRole,
  initialData = null,
  workspaceBooting = false,
  onNavigate,
  onQuickAction,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardSummary | null>(initialData);
  const [loading, setLoading] = useState(!initialData && workspaceBooting);
  const [error, setError] = useState('');
  const [year, setYear] = useState<string>('All');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [hasInteractedWithFilters, setHasInteractedWithFilters] = useState(false);

  useEffect(() => {
    if (initialData && !hasInteractedWithFilters) {
      setData(initialData);
      setLoading(false);
    }
  }, [initialData, hasInteractedWithFilters]);

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (year && year !== 'All') qs.set('year', year);
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      const res = await apiRequest<DashboardSummary>(`/api/dashboard?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!hasInteractedWithFilters && workspaceBooting) {
      return;
    }
    if (!hasInteractedWithFilters && initialData) {
      return;
    }
    void loadDashboard();
  }, [year, startDate, endDate, workspaceBooting]);

  const kpis = data?.kpis;
  const series = data?.monthlySeries || [];

  const kpiCards = [
    { label: 'Total Income', value: kpis?.totalIncome ?? 0, tone: 'text-[#0B1F3A]' },
    { label: 'Total Expenses', value: kpis?.totalExpenses ?? 0, tone: 'text-slate-900' },
    {
      label: 'Net Profit',
      value: kpis?.netProfit ?? 0,
      tone: (kpis?.netProfit ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700',
    },
    { label: 'Total Cash Inflow', value: kpis?.totalCashInflow ?? 0, tone: 'text-[#0B1F3A]' },
    { label: 'Total Cash Outflow', value: kpis?.totalCashOutflow ?? 0, tone: 'text-slate-900' },
    { label: 'Total VAT Collected', value: kpis?.totalVatCollected ?? 0, tone: 'text-[#0B1F3A]' },
    { label: 'Total VAT Paid', value: kpis?.totalVatPaid ?? 0, tone: 'text-slate-900' },
    {
      label: 'Net VAT Payable',
      value: kpis?.netVatPayable ?? 0,
      tone: (kpis?.netVatPayable ?? 0) >= 0 ? 'text-amber-700' : 'text-emerald-700',
    },
  ];

  // Chart scaling helpers
  const maxIncExp = Math.max(1, ...series.flatMap((m) => [m.income, m.expenses]));
  const maxProfitAbs = Math.max(1, ...series.map((m) => Math.abs(m.profit)));
  const maxVat = Math.max(1, ...series.flatMap((m) => [m.vatCollected, m.eligibleInputVat, Math.abs(m.netVat)]));

  const canCreateTx = can(userRole, 'create_draft_transaction');
  const canCreateJe = can(userRole, 'create_draft_journal');
  const canCreateSo = can(userRole, 'create_site_order');

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Quick Actions & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white border border-slate-200 rounded-lg px-5 py-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 mr-1">
            <Filter className="w-3.5 h-3.5" />
            Period Filter
          </span>
          <select
            value={year}
            onChange={(e) => {
              setHasInteractedWithFilters(true);
              setYear(e.target.value);
            }}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
          >
            <option value="All">All Financial Years</option>
            {(data?.availableYears || [String(new Date().getFullYear())]).map((y) => (
              <option key={y} value={y}>
                FY {y}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setHasInteractedWithFilters(true);
              setStartDate(e.target.value);
            }}
            aria-label="Start date"
            className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-800"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => {
              setHasInteractedWithFilters(true);
              setEndDate(e.target.value);
            }}
            aria-label="End date"
            className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-800"
          />
          {(year !== 'All' || startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setHasInteractedWithFilters(true);
                setYear('All');
                setStartDate('');
                setEndDate('');
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>

        {(canCreateTx || canCreateJe || canCreateSo) && (
          <div className="flex flex-wrap items-center gap-2">
            {canCreateTx && (
              <>
                <button
                  type="button"
                  onClick={() => onQuickAction('add-income')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#132B4D] text-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  Add Income
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAction('add-expense')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-[#0B1F3A] border border-slate-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Add Expense
                </button>
              </>
            )}
            {canCreateJe && (
              <button
                type="button"
                onClick={() => onQuickAction('create-journal')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-[#0B1F3A] border border-slate-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                Create Journal Entry
              </button>
            )}
            {canCreateSo && (
              <button
                type="button"
                onClick={() => onQuickAction('create-site-order')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-[#0B1F3A] border border-slate-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Briefcase className="w-3.5 h-3.5" />
                Create Site Order
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 text-sm rounded-lg">
          {error}
        </div>
      )}

      {/* 8 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="bg-white border border-slate-200 rounded-lg px-5 py-4"
          >
            <p className="text-xs font-medium text-slate-500">{card.label}</p>
            {loading ? (
              <div className="h-7 w-36 bg-slate-100 rounded mt-2 animate-pulse" />
            ) : (
              <p className={`text-xl font-bold font-mono tabular-nums mt-1.5 ${card.tone}`}>
                {formatSar(card.value)}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* Charts Row 1: Monthly Income vs Expenses & Monthly Profit Trend */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Monthly Income vs Expenses */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-[#0B1F3A]">Monthly Income vs Expenses</h3>
              <p className="text-xs text-slate-500">Calculated from posted accounting entries</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-[#0B1F3A] rounded-xs" /> Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-slate-400 rounded-xs" /> Expenses
              </span>
            </div>
          </div>
          {series.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-md">
              No posted financial entries in the selected period yet.
            </div>
          ) : (
            <div className="relative h-56">
              <svg viewBox="0 0 600 200" className="w-full h-full overflow-visible">
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = 170 - t * 145;
                  return (
                    <g key={t}>
                      <line x1="50" x2="585" y1={y} y2={y} stroke="#E2E8F0" strokeWidth="1" />
                      <text x="44" y={y + 4} textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
                        {Math.round(maxIncExp * t).toLocaleString()}
                      </text>
                    </g>
                  );
                })}
                {series.map((m, idx) => {
                  const slotW = 520 / series.length;
                  const barW = Math.min(22, Math.max(8, slotW * 0.28));
                  const cx = 60 + idx * slotW + slotW / 2;
                  const incH = (m.income / maxIncExp) * 145;
                  const expH = (m.expenses / maxIncExp) * 145;
                  return (
                    <g
                      key={m.month}
                      onMouseEnter={() => setHoveredMonthIdx(idx)}
                      onMouseLeave={() => setHoveredMonthIdx(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={cx - barW - 2}
                        y={170 - incH}
                        width={barW}
                        height={Math.max(2, incH)}
                        fill="#0B1F3A"
                        rx="2"
                      />
                      <rect
                        x={cx + 2}
                        y={170 - expH}
                        width={barW}
                        height={Math.max(2, expH)}
                        fill="#94A3B8"
                        rx="2"
                      />
                      <text x={cx} y="188" textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">
                        {m.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
              {hoveredMonthIdx !== null && series[hoveredMonthIdx] && (
                <div className="absolute top-1 right-2 bg-white border border-slate-200 shadow-sm rounded px-3 py-2 text-xs">
                  <p className="font-semibold text-[#0B1F3A]">{series[hoveredMonthIdx].label}</p>
                  <p className="font-mono text-slate-700">Income: {formatSar(series[hoveredMonthIdx].income)}</p>
                  <p className="font-mono text-slate-600">Expenses: {formatSar(series[hoveredMonthIdx].expenses)}</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Monthly Profit Trend */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">Monthly Profit Trend</h3>
            <p className="text-xs text-slate-500">Net profit / loss trajectory (SAR)</p>
          </div>
          {series.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-md">
              No posted financial entries in the selected period yet.
            </div>
          ) : (
            <div className="h-56">
              <svg viewBox="0 0 600 200" className="w-full h-full overflow-visible">
                <line x1="55" x2="585" y1="95" y2="95" stroke="#CBD5E1" strokeDasharray="3 3" strokeWidth="1" />
                <text x="48" y="99" textAnchor="end" className="fill-slate-400 text-[9px] font-mono">0</text>
                <text x="48" y="25" textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
                  +{Math.round(maxProfitAbs).toLocaleString()}
                </text>
                <text x="48" y="170" textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
                  -{Math.round(maxProfitAbs).toLocaleString()}
                </text>
                {series.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#0B1F3A"
                    strokeWidth="2.5"
                    points={series
                      .map((m, idx) => {
                        const x = 75 + (idx * 490) / Math.max(1, series.length - 1);
                        const y = 95 - (m.profit / maxProfitAbs) * 70;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                )}
                {series.map((m, idx) => {
                  const x =
                    series.length === 1
                      ? 320
                      : 75 + (idx * 490) / Math.max(1, series.length - 1);
                  const y = 95 - (m.profit / maxProfitAbs) * 70;
                  return (
                    <g key={m.month}>
                      <circle
                        cx={x}
                        cy={y}
                        r="4.5"
                        fill={m.profit >= 0 ? '#16A34A' : '#DC2626'}
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                      <text x={x} y={y - 10} textAnchor="middle" className="fill-slate-700 text-[9px] font-mono">
                        {Math.round(m.profit).toLocaleString()}
                      </text>
                      <text x={x} y="190" textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">
                        {m.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>
      </div>

      {/* Charts Row 2: Income Breakdown, Expense Breakdown, Monthly VAT Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Income Breakdown by Category */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-[#0B1F3A] mb-1">Income Breakdown by Category</h3>
          <p className="text-xs text-slate-500 mb-4">Posted revenue excluding VAT</p>
          {(data?.incomeByCategory || []).length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No posted income records.</p>
          ) : (
            <div className="space-y-3">
              {data!.incomeByCategory.map((item) => {
                const total = data!.incomeByCategory.reduce((s, i) => s + i.amount, 0) || 1;
                const pct = Math.round((item.amount / total) * 100);
                return (
                  <div key={item.category}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-700 truncate">{item.category}</span>
                      <span className="font-mono tabular-nums text-slate-900">
                        {formatSar(item.amount)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-[#0B1F3A]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Expense Breakdown by Category */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-[#0B1F3A] mb-1">Expense Breakdown by Category</h3>
          <p className="text-xs text-slate-500 mb-4">Posted expenses net of recoverable VAT</p>
          {(data?.expenseByCategory || []).length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No posted expense records.</p>
          ) : (
            <div className="space-y-3">
              {data!.expenseByCategory.slice(0, 8).map((item) => {
                const total = data!.expenseByCategory.reduce((s, i) => s + i.amount, 0) || 1;
                const pct = Math.round((item.amount / total) * 100);
                return (
                  <div key={item.category}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-700 truncate">{item.category}</span>
                      <span className="font-mono tabular-nums text-slate-900">
                        {formatSar(item.amount)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-slate-600" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Monthly VAT Summary */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">Monthly VAT Summary</h3>
          </div>
          <p className="text-xs text-slate-500 mb-4">Output VAT vs Eligible Input VAT</p>
          {series.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No posted VAT activity.</p>
          ) : (
            <div className="space-y-3">
              {series.slice(-6).map((m) => (
                <div key={m.month} className="border-b border-slate-100 pb-2.5 last:border-none last:pb-0">
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700">{m.label}</span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        m.netVat >= 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      Net: {formatSar(m.netVat)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-slate-500">
                    <span>Out: {formatSar(m.vatCollected)}</span>
                    <span className="text-right">In (Elig.): {formatSar(m.eligibleInputVat)}</span>
                  </div>
                  <div className="mt-1.5 flex gap-1 h-1.5">
                    <div
                      className="bg-[#0B1F3A] rounded-xs"
                      style={{ width: `${Math.min(100, (m.vatCollected / maxVat) * 100)}%` }}
                    />
                    <div
                      className="bg-emerald-600 rounded-xs"
                      style={{ width: `${Math.min(100, (m.eligibleInputVat / maxVat) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Tables: Transactions, Journal Entries, Site Orders */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Recent Financial Transactions */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">Recent Financial Transactions</h3>
            <button
              type="button"
              onClick={() => onNavigate('income')}
              className="text-xs font-medium text-[#0B1F3A] hover:underline cursor-pointer"
            >
              View All
            </button>
          </div>
          {(data?.recentTransactions || []).length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              No posted income or expense transactions yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data!.recentTransactions.map((tx) => (
                <div key={tx.id} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">{tx.party}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      <span className="font-mono">{tx.id}</span> · {formatDateDDMMYYYY(tx.date)} · {tx.category}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-xs font-mono font-semibold tabular-nums ${
                        tx.type === 'Income' ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {tx.type === 'Income' ? '+' : '-'}
                      {formatSar(tx.totalAmount)}
                    </p>
                    <StatusText status={tx.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Journal Entries */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">Recent Journal Entries</h3>
            <button
              type="button"
              onClick={() => onNavigate('journals')}
              className="text-xs font-medium text-[#0B1F3A] hover:underline cursor-pointer"
            >
              Journal Register
            </button>
          </div>
          {(data?.recentJournals || []).length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              No journal entries recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data!.recentJournals.map((j) => (
                <div key={j.id} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">{j.narration}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      <span className="font-mono">{j.journalNumber}</span> · {formatDateDDMMYYYY(j.date)} · {j.sourceType}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-mono font-semibold tabular-nums text-slate-900">
                      {formatSar(j.totalDebit)}
                    </p>
                    <StatusText status={j.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Site Orders */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">Recent Site Orders</h3>
            <button
              type="button"
              onClick={() => onNavigate('site-orders')}
              className="text-xs font-medium text-[#0B1F3A] hover:underline cursor-pointer"
            >
              All Site Orders
            </button>
          </div>
          {(data?.recentSiteOrders || []).length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              <p>No site orders created yet.</p>
              {canCreateSo && (
                <button
                  type="button"
                  onClick={() => onQuickAction('create-site-order')}
                  className="mt-2 inline-flex items-center gap-1 text-[#0B1F3A] font-medium hover:underline cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Create First Site Order
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data!.recentSiteOrders.map((so) => (
                <div key={so.siteOrderNumber} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">{so.projectName}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      <span className="font-mono font-medium text-[#0B1F3A]">{so.siteOrderNumber}</span> · {so.clientName} · {formatDateDDMMYYYY(so.orderDate)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-mono font-semibold tabular-nums text-slate-900">
                      {formatSar(so.totalOrderAmount)}
                    </p>
                    <StatusText status={so.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
