import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Pencil,
  Plus,
  Printer,
  Search,
} from 'lucide-react';
import type {
  AttachmentMeta,
  CategoryItem,
  ChartAccount,
  IncomeRecord,
  PaymentMethod,
  SiteOrder,
  UserRole,
  VatTreatment,
} from '../types/erp';
import { apiRequest, can } from '../utils/api';
import { exportTableToExcel, exportTableToPdf } from '../utils/exportHelpers';
import { formatDateDDMMYYYY, formatSar, todayIsoRiyadh } from '../utils/formatters';
import { AttachmentField, Modal, PrintBanner, StatusText } from './SharedUi';

export interface PrefillTransactionPayload {
  amountBeforeVat: number;
  vatTreatment: VatTreatment;
  notes?: string;
}

interface IncomeModuleProps {
  userRole: UserRole;
  defaultVatRate: number;
  accounts: ChartAccount[];
  categories: CategoryItem[];
  siteOrders: Pick<SiteOrder, 'siteOrderNumber' | 'clientName' | 'projectName' | 'status'>[];
  openCreateTrigger?: number;
  prefill?: PrefillTransactionPayload | null;
  onClearPrefill?: () => void;
  onDataChanged: () => void;
}

const VAT_TREATMENTS: VatTreatment[] = [
  'Standard Rated (15%)',
  'Zero Rated (0%)',
  'Exempt',
  'Out of Scope',
];

const PAYMENT_METHODS: PaymentMethod[] = ['Bank Transfer', 'Cash', 'Cheque', 'Other'];

export function IncomeModule({
  userRole,
  defaultVatRate,
  accounts,
  categories,
  siteOrders,
  openCreateTrigger,
  prefill,
  onClearPrefill,
  onDataChanged,
}: IncomeModuleProps) {
  const [records, setRecords] = useState<IncomeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [yearFilter, setYearFilter] = useState('All');
  const [monthFilter, setMonthFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewRecord, setViewRecord] = useState<IncomeRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form state
  const [date, setDate] = useState(todayIsoRiyadh());
  const [category, setCategory] = useState('');
  const [revenueAccountId, setRevenueAccountId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [description, setDescription] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [siteOrderNumber, setSiteOrderNumber] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Bank Transfer');
  const [bankCashAccountId, setBankCashAccountId] = useState('');
  const [amountBeforeVat, setAmountBeforeVat] = useState('');
  const [vatTreatment, setVatTreatment] = useState<VatTreatment>('Standard Rated (15%)');
  const [notes, setNotes] = useState('');
  const [attachment, setAttachment] = useState<AttachmentMeta | null>(null);

  const incomeCategories = useMemo(
    () => categories.filter((c) => c.type === 'income' && c.isActive),
    [categories]
  );
  const revenueAccounts = useMemo(
    () => accounts.filter((a) => a.classification === 'Revenue' && a.isActive),
    [accounts]
  );
  const cashBankAccounts = useMemo(
    () => accounts.filter((a) => (a.subType === 'Cash' || a.subType === 'Bank') && a.isActive),
    [accounts]
  );

  const loadRecords = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<IncomeRecord[]>('/api/incomes');
      setRecords(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load income records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRecords();
  }, []);

  const openNewForm = (seed?: PrefillTransactionPayload | null) => {
    setEditingId(null);
    setFormError('');
    const defCat = incomeCategories[0];
    const defBank = cashBankAccounts.find((a) => a.subType === 'Bank') || cashBankAccounts[0];
    setDate(todayIsoRiyadh());
    setCategory(defCat?.name || 'Project Revenue');
    setRevenueAccountId(defCat?.defaultAccountId || revenueAccounts[0]?.id || '');
    setCustomerName('');
    setDescription('');
    setReferenceNumber('');
    setSiteOrderNumber('');
    setPaymentMethod('Bank Transfer');
    setBankCashAccountId(defBank?.id || '');
    setAmountBeforeVat(seed ? String(seed.amountBeforeVat) : '');
    setVatTreatment(seed?.vatTreatment || 'Standard Rated (15%)');
    setNotes(seed?.notes || '');
    setAttachment(null);
    setModalOpen(true);
  };

  useEffect(() => {
    if (openCreateTrigger && openCreateTrigger > 0) {
      openNewForm(prefill);
      if (prefill && onClearPrefill) onClearPrefill();
    }
  }, [openCreateTrigger]);

  const openEditForm = (rec: IncomeRecord) => {
    setEditingId(rec.id);
    setFormError('');
    setDate(rec.date);
    setCategory(rec.category);
    setRevenueAccountId(rec.revenueAccountId);
    setCustomerName(rec.customerName);
    setDescription(rec.description);
    setReferenceNumber(rec.referenceNumber);
    setSiteOrderNumber(rec.siteOrderNumber);
    setPaymentMethod(rec.paymentMethod);
    setBankCashAccountId(rec.bankCashAccountId);
    setAmountBeforeVat(String(rec.amountBeforeVat));
    setVatTreatment(rec.vatTreatment);
    setNotes(rec.notes);
    setAttachment(rec.attachment);
    setModalOpen(true);
  };

  const calculatedVatRate = vatTreatment === 'Standard Rated (15%)' ? defaultVatRate : 0;
  const parsedAmount = Number(amountBeforeVat) || 0;
  const calculatedVat = Math.round((parsedAmount * (calculatedVatRate / 100) + Number.EPSILON) * 100) / 100;
  const calculatedTotal = Math.round((parsedAmount + calculatedVat + Number.EPSILON) * 100) / 100;

  const handleSave = async (mode: 'draft' | 'submit' | 'post') => {
    setFormError('');
    setSubmitting(true);
    try {
      const payload = {
        date,
        category,
        revenueAccountId,
        customerName,
        description,
        referenceNumber,
        siteOrderNumber,
        paymentMethod,
        bankCashAccountId,
        amountBeforeVat: Number(amountBeforeVat),
        vatTreatment,
        notes,
        attachment,
        submitForApproval: mode === 'submit',
        postImmediately: mode === 'post',
      };
      if (editingId) {
        const updated = await apiRequest<IncomeRecord>(`/api/incomes/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        if (mode === 'post') {
          await apiRequest(`/api/incomes/${updated.id}/post`, { method: 'POST' });
        }
      } else {
        await apiRequest('/api/incomes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadRecords();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePost = async (id: string) => {
    try {
      await apiRequest(`/api/incomes/${id}/post`, { method: 'POST' });
      await loadRecords();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Posting failed.');
    }
  };

  const years = useMemo(
    () => Array.from(new Set(records.map((r) => r.date.slice(0, 4)))).sort((a, b) => b.localeCompare(a)),
    [records]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (categoryFilter !== 'All' && r.category !== categoryFilter) return false;
      if (yearFilter !== 'All' && !r.date.startsWith(yearFilter)) return false;
      if (monthFilter !== 'All' && r.date.slice(5, 7) !== monthFilter) return false;
      if (statusFilter !== 'All' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.id.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.referenceNumber.toLowerCase().includes(q) ||
        r.siteOrderNumber.toLowerCase().includes(q)
      );
    });
  }, [records, search, categoryFilter, yearFilter, monthFilter, statusFilter]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, r) => ({
        beforeVat: acc.beforeVat + r.amountBeforeVat,
        vat: acc.vat + r.vatAmount,
        total: acc.total + r.totalAmount,
      }),
      { beforeVat: 0, vat: 0, total: 0 }
    );
  }, [filtered]);

  const handleExportExcel = async () => {
    await exportTableToExcel({
      fileName: `Elite_Kinetic_Income_Report_${todayIsoRiyadh()}.xlsx`,
      sheetName: 'Income',
      title: 'Income Register (SAR)',
      subtitle: `Generated ${formatDateDDMMYYYY(todayIsoRiyadh())}`,
      headers: [
        'Transaction ID',
        'Date',
        'Client / Customer',
        'Category',
        'Site Order',
        'Payment Method',
        'Amount Before VAT (SAR)',
        'VAT (SAR)',
        'Total (SAR)',
        'Status',
      ],
      rows: filtered.map((r) => [
        r.id,
        formatDateDDMMYYYY(r.date),
        r.customerName,
        r.category,
        r.siteOrderNumber || '—',
        r.paymentMethod,
        r.amountBeforeVat,
        r.vatAmount,
        r.totalAmount,
        r.status,
      ]),
    });
  };

  const handleExportPdf = () => {
    exportTableToPdf({
      fileName: `Elite_Kinetic_Income_Report_${todayIsoRiyadh()}.pdf`,
      title: 'Income Management Register',
      subtitle: `Records: ${filtered.length} · Total: ${formatSar(totals.total)}`,
      headers: ['ID', 'Date', 'Client', 'Category', 'Site Order', 'Before VAT', 'VAT', 'Total (SAR)', 'Status'],
      rows: filtered.map((r) => [
        r.id,
        formatDateDDMMYYYY(r.date),
        r.customerName,
        r.category,
        r.siteOrderNumber || '—',
        r.amountBeforeVat,
        r.vatAmount,
        r.totalAmount,
        r.status,
      ]),
    });
  };

  const canCreate = can(userRole, 'create_draft_transaction');
  const canEdit = can(userRole, 'edit_draft_transaction');
  const canPost = can(userRole, 'post_transaction');
  const canExport = can(userRole, 'export_reports');

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#0B1F3A]">Income Management</h2>
            <p className="text-xs text-slate-500">
              Record client receipts, link optional site orders, track output VAT, and post to the General Ledger.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-md cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-md cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF
                </button>
              </>
            )}
            {canCreate && (
              <button
                type="button"
                onClick={() => openNewForm(null)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#132B4D] text-white rounded-md cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Income
              </button>
            )}
          </div>
        </div>

        {/* Search & Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, client, description, ref, or site order..."
              className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-[#0B1F3A]"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="All">All Categories</option>
            {categories
              .filter((c) => c.type === 'income')
              .map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
          </select>
          <div className="flex gap-2">
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="w-1/2 px-2 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="All">All Months</option>
              {['01','02','03','04','05','06','07','08','09','10','11','12'].map((m) => (
                <option key={m} value={m}>Month {m}</option>
              ))}
            </select>
            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="w-1/2 px-2 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="All">All Years</option>
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="All">All Statuses</option>
            <option value="Draft">Draft</option>
            <option value="Pending Approval">Pending Approval</option>
            <option value="Posted">Posted</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-md">
          {error}
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 no-print">
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3">
          <p className="text-xs text-slate-500">Filtered Base Income (Excl. VAT)</p>
          <p className="text-base font-bold font-mono tabular-nums text-[#0B1F3A] mt-0.5">
            {formatSar(totals.beforeVat)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3">
          <p className="text-xs text-slate-500">Filtered Output VAT</p>
          <p className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatSar(totals.vat)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3">
          <p className="text-xs text-slate-500">Filtered Gross Receipts</p>
          <p className="text-base font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
            {formatSar(totals.total)}
          </p>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden no-print">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Customer / Client</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Site Order</th>
                <th className="py-3 px-4 text-right">Before VAT</th>
                <th className="py-3 px-4 text-right">VAT</th>
                <th className="py-3 px-4 text-right">Total (SAR)</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-400">
                    Loading income transactions...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    <p>No income records match your current filters.</p>
                    {canCreate && (
                      <button
                        type="button"
                        onClick={() => openNewForm(null)}
                        className="mt-2 inline-flex items-center gap-1 text-[#0B1F3A] font-medium hover:underline cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Record Income
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-4 font-mono font-medium text-[#0B1F3A] whitespace-nowrap">{r.id}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">{formatDateDDMMYYYY(r.date)}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      <div className="truncate max-w-[200px]">{r.customerName}</div>
                      <div className="text-[11px] text-slate-400 truncate max-w-[200px]">{r.description}</div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{r.category}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {r.siteOrderNumber || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatSar(r.amountBeforeVat)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatSar(r.vatAmount)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatSar(r.totalAmount)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <StatusText status={r.status} />
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewRecord(r)}
                          title="View & Print Voucher"
                          className="p-1.5 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (r.status === 'Draft' || r.status === 'Pending Approval') && (
                          <button
                            type="button"
                            onClick={() => openEditForm(r)}
                            title="Edit Draft"
                            className="p-1.5 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canPost && (r.status === 'Draft' || r.status === 'Pending Approval') && (
                          <button
                            type="button"
                            onClick={() => handlePost(r.id)}
                            title="Approve & Post to Ledger"
                            className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Income Modal */}
      <Modal
        open={modalOpen}
        title={editingId ? `Edit Draft Income (${editingId})` : 'Record New Income'}
        subtitle="Elite Kinetic Company · Saudi Riyal (SAR) · Double-entry ledger synchronized on posting"
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-4">
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-md">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Transaction Date *</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Income Category *</label>
              <select
                value={category}
                onChange={(e) => {
                  const val = e.target.value;
                  setCategory(val);
                  const matched = incomeCategories.find((c) => c.name === val);
                  if (matched) setRevenueAccountId(matched.defaultAccountId);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {incomeCategories.map((c) => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Revenue Ledger Account *</label>
              <select
                value={revenueAccountId}
                onChange={(e) => setRevenueAccountId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {revenueAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer / Client Name *</label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g., Saudi Arabian Mining Co."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference / Invoice Number</label>
              <input
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="e.g., INV-2026-104"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detailed description of income received"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Site Order Reference (Optional)</label>
              <select
                value={siteOrderNumber}
                onChange={(e) => {
                  const val = e.target.value;
                  setSiteOrderNumber(val);
                  const so = siteOrders.find((s) => s.siteOrderNumber === val);
                  if (so && !customerName) setCustomerName(so.clientName);
                }}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white"
              >
                <option value="">None (General Corporate)</option>
                {siteOrders
                  .filter((s) => s.status !== 'Cancelled')
                  .map((s) => (
                    <option key={s.siteOrderNumber} value={s.siteOrderNumber}>
                      {s.siteOrderNumber} — {s.projectName}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method *</label>
              <select
                value={paymentMethod}
                onChange={(e) => {
                  const pm = e.target.value as PaymentMethod;
                  setPaymentMethod(pm);
                  const targetSub = pm === 'Cash' ? 'Cash' : 'Bank';
                  const acc = cashBankAccounts.find((a) => a.subType === targetSub);
                  if (acc) setBankCashAccountId(acc.id);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>{pm}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bank / Cash Account *</label>
              <select
                value={bankCashAccountId}
                onChange={(e) => setBankCashAccountId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {cashBankAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 bg-slate-50 border border-slate-200 rounded-md p-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount Before VAT (SAR) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={amountBeforeVat}
                onChange={(e) => setAmountBeforeVat(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">VAT Treatment</label>
              <select
                value={vatTreatment}
                onChange={(e) => setVatTreatment(e.target.value as VatTreatment)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {VAT_TREATMENTS.map((vt) => (
                  <option key={vt} value={vt}>{vt}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Output VAT ({calculatedVatRate}%)
              </label>
              <div className="px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md text-slate-700">
                {formatSar(calculatedVat)}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Total Amount (SAR)</label>
              <div className="px-3 py-2 text-xs font-mono font-bold tabular-nums bg-white border border-slate-200 rounded-md text-[#0B1F3A]">
                {formatSar(calculatedTotal)}
              </div>
            </div>
          </div>

          <AttachmentField value={attachment} onChange={setAttachment} />

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Internal remarks or remittance details"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSave('draft')}
              className="px-4 py-2 text-xs font-medium text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
            >
              Save as Draft
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSave('submit')}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-700 hover:bg-slate-800 rounded-md cursor-pointer"
            >
              Submit for Approval
            </button>
            {canPost && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSave('post')}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0B1F3A] hover:bg-[#132B4D] rounded-md cursor-pointer"
              >
                Approve & Post
              </button>
            )}
          </div>
        </div>
      </Modal>

      {/* View & Print Income Voucher Modal */}
      <Modal
        open={Boolean(viewRecord)}
        title={viewRecord ? `Income Receipt Voucher — ${viewRecord.id}` : ''}
        subtitle="Elite Kinetic Company · Accounts & Finance Department"
        onClose={() => setViewRecord(null)}
      >
        {viewRecord && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs border border-slate-200 rounded-md p-4 bg-slate-50">
              <div>
                <p className="text-slate-500">Transaction ID</p>
                <p className="font-mono font-semibold text-[#0B1F3A] mt-0.5">{viewRecord.id}</p>
              </div>
              <div>
                <p className="text-slate-500">Date</p>
                <p className="font-mono text-slate-900 mt-0.5">{formatDateDDMMYYYY(viewRecord.date)}</p>
              </div>
              <div>
                <p className="text-slate-500">Status</p>
                <div className="mt-0.5"><StatusText status={viewRecord.status} /></div>
              </div>
              <div>
                <p className="text-slate-500">Client / Customer</p>
                <p className="font-medium text-slate-900 mt-0.5">{viewRecord.customerName}</p>
              </div>
              <div>
                <p className="text-slate-500">Category</p>
                <p className="text-slate-900 mt-0.5">{viewRecord.category}</p>
              </div>
              <div>
                <p className="text-slate-500">Site Order Ref</p>
                <p className="font-mono text-slate-900 mt-0.5">{viewRecord.siteOrderNumber || '—'}</p>
              </div>
              <div>
                <p className="text-slate-500">Payment Method</p>
                <p className="text-slate-900 mt-0.5">{viewRecord.paymentMethod}</p>
              </div>
              <div>
                <p className="text-slate-500">Reference Number</p>
                <p className="font-mono text-slate-900 mt-0.5">{viewRecord.referenceNumber || '—'}</p>
              </div>
              <div>
                <p className="text-slate-500">Linked Journal</p>
                <p className="font-mono text-slate-900 mt-0.5">{viewRecord.linkedJournalId || 'Not posted yet'}</p>
              </div>
            </div>

            <div className="border border-slate-200 rounded-md overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4 text-left">Description</th>
                    <th className="py-2.5 px-4 text-left">VAT Treatment</th>
                    <th className="py-2.5 px-4 text-right">Amount (SAR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-3 px-4 text-slate-900">{viewRecord.description}</td>
                    <td className="py-3 px-4 text-slate-600">{viewRecord.vatTreatment}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatSar(viewRecord.amountBeforeVat)}</td>
                  </tr>
                  <tr>
                    <td colSpan={2} className="py-2.5 px-4 text-right text-slate-600">
                      Output VAT ({viewRecord.vatRate}%)
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatSar(viewRecord.vatAmount)}</td>
                  </tr>
                  <tr className="bg-slate-50 font-semibold text-[#0B1F3A]">
                    <td colSpan={2} className="py-3 px-4 text-right">Total Received</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatSar(viewRecord.totalAmount)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {viewRecord.notes && (
              <div className="text-xs text-slate-600">
                <span className="font-medium text-slate-800">Notes: </span>
                {viewRecord.notes}
              </div>
            )}

            {viewRecord.attachment && (
              <div className="text-xs text-slate-700">
                <span className="font-medium">Attachment: </span>
                <a href={viewRecord.attachment.dataUrl} download={viewRecord.attachment.fileName} className="text-[#0B1F3A] underline">
                  {viewRecord.attachment.fileName}
                </a>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-slate-200 text-xs text-slate-500">
              <span>Created by {viewRecord.createdByName}</span>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B1F3A] text-white rounded-md hover:bg-[#132B4D] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Income Voucher
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Dedicated Print Sheet when viewing voucher */}
      {viewRecord && (
        <div className="hidden print:block print-container p-6">
          <PrintBanner title={`INCOME RECEIPT VOUCHER — ${viewRecord.id}`} subtitle={`Date: ${formatDateDDMMYYYY(viewRecord.date)}`} />
          <div className="grid grid-cols-2 gap-4 text-xs mb-6">
            <div><strong>Received From:</strong> {viewRecord.customerName}</div>
            <div><strong>Category:</strong> {viewRecord.category}</div>
            <div><strong>Payment Method:</strong> {viewRecord.paymentMethod}</div>
            <div><strong>Reference:</strong> {viewRecord.referenceNumber || '—'}</div>
            <div><strong>Site Order:</strong> {viewRecord.siteOrderNumber || '—'}</div>
            <div><strong>Status:</strong> {viewRecord.status}</div>
          </div>
          <table className="w-full border border-slate-300 text-xs mb-6">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300">
                <th className="p-2 text-left">Description</th>
                <th className="p-2 text-right">Amount (SAR)</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-slate-200">
                <td className="p-2">{viewRecord.description}</td>
                <td className="p-2 text-right font-mono">{formatSar(viewRecord.amountBeforeVat)}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="p-2 text-right">Output VAT ({viewRecord.vatRate}%)</td>
                <td className="p-2 text-right font-mono">{formatSar(viewRecord.vatAmount)}</td>
              </tr>
              <tr className="font-bold">
                <td className="p-2 text-right">Total Amount</td>
                <td className="p-2 text-right font-mono">{formatSar(viewRecord.totalAmount)}</td>
              </tr>
            </tbody>
          </table>
          <div className="grid grid-cols-2 gap-8 pt-10 text-xs">
            <div className="border-t border-slate-400 pt-2">Prepared By: {viewRecord.createdByName}</div>
            <div className="border-t border-slate-400 pt-2">Authorized Finance Signature</div>
          </div>
        </div>
      )}
    </div>
  );
}
