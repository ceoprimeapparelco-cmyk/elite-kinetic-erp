import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Eye,
  Pencil,
  Plus,
  Printer,
  Search,
} from 'lucide-react';
import type {
  AttachmentMeta,
  SiteFinancialSummary,
  SiteOrder,
  SiteOrderStatus,
  UserRole,
  VatTreatment,
} from '../types/erp';
import { apiRequest, can } from '../utils/api';
import { exportTableToPdf } from '../utils/exportHelpers';
import { formatDateDDMMYYYY, formatSar, todayIsoRiyadh } from '../utils/formatters';
import { AttachmentField, Modal, PrintBanner, StatusText } from './SharedUi';

interface SiteOrderBundle {
  order: SiteOrder;
  summary: SiteFinancialSummary;
}

const SITE_STATUSES: SiteOrderStatus[] = [
  'Draft',
  'Pending Approval',
  'Approved',
  'In Progress',
  'Completed',
  'Cancelled',
];

const VAT_OPTIONS: VatTreatment[] = [
  'Standard Rated (15%)',
  'Zero Rated (0%)',
  'Exempt',
  'Out of Scope',
];

export function SiteOrdersModule({
  userRole,
  defaultVatRate,
  openCreateTrigger,
  onDataChanged,
}: {
  userRole: UserRole;
  defaultVatRate: number;
  openCreateTrigger?: number;
  onDataChanged: () => void;
}) {
  const [bundles, setBundles] = useState<SiteOrderBundle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingNumber, setEditingNumber] = useState<string | null>(null);
  const [detailBundle, setDetailBundle] = useState<SiteOrderBundle | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form fields
  const [orderDate, setOrderDate] = useState(todayIsoRiyadh());
  const [clientName, setClientName] = useState('');
  const [projectName, setProjectName] = useState('');
  const [siteLocation, setSiteLocation] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [workDescription, setWorkDescription] = useState('');
  const [orderAmount, setOrderAmount] = useState('');
  const [vatApplicability, setVatApplicability] = useState<VatTreatment>('Standard Rated (15%)');
  const [expectedStartDate, setExpectedStartDate] = useState(todayIsoRiyadh());
  const [expectedCompletionDate, setExpectedCompletionDate] = useState('');
  const [projectManager, setProjectManager] = useState('');
  const [notes, setNotes] = useState('');
  const [attachment, setAttachment] = useState<AttachmentMeta | null>(null);

  const loadOrders = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<SiteOrderBundle[]>('/api/site-orders');
      setBundles(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load site orders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOrders();
  }, []);

  const openNewForm = () => {
    setEditingNumber(null);
    setFormError('');
    setOrderDate(todayIsoRiyadh());
    setClientName('');
    setProjectName('');
    setSiteLocation('');
    setProjectDescription('');
    setWorkDescription('');
    setOrderAmount('');
    setVatApplicability('Standard Rated (15%)');
    setExpectedStartDate(todayIsoRiyadh());
    setExpectedCompletionDate('');
    setProjectManager('');
    setNotes('');
    setAttachment(null);
    setModalOpen(true);
  };

  useEffect(() => {
    if (openCreateTrigger && openCreateTrigger > 0) {
      openNewForm();
    }
  }, [openCreateTrigger]);

  const openEditForm = (order: SiteOrder) => {
    setEditingNumber(order.siteOrderNumber);
    setFormError('');
    setOrderDate(order.orderDate);
    setClientName(order.clientName);
    setProjectName(order.projectName);
    setSiteLocation(order.siteLocation);
    setProjectDescription(order.projectDescription);
    setWorkDescription(order.workDescription);
    setOrderAmount(String(order.orderAmount));
    setVatApplicability(order.vatApplicability);
    setExpectedStartDate(order.expectedStartDate);
    setExpectedCompletionDate(order.expectedCompletionDate);
    setProjectManager(order.projectManager);
    setNotes(order.notes);
    setAttachment(order.attachment);
    setModalOpen(true);
  };

  const vatRate = vatApplicability === 'Standard Rated (15%)' ? defaultVatRate : 0;
  const baseAmt = Number(orderAmount) || 0;
  const vatAmt = Math.round((baseAmt * (vatRate / 100) + Number.EPSILON) * 100) / 100;
  const totalAmt = Math.round((baseAmt + vatAmt + Number.EPSILON) * 100) / 100;

  const handleSave = async (submitForApproval: boolean) => {
    setFormError('');
    setSubmitting(true);
    try {
      const payload = {
        orderDate,
        clientName,
        projectName,
        siteLocation,
        projectDescription,
        workDescription,
        orderAmount: Number(orderAmount),
        vatApplicability,
        expectedStartDate,
        expectedCompletionDate,
        projectManager,
        notes,
        attachment,
        submitForApproval,
      };
      if (editingNumber) {
        await apiRequest(`/api/site-orders/${editingNumber}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/site-orders', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadOrders();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (siteOrderNumber: string, status: SiteOrderStatus) => {
    setError('');
    try {
      await apiRequest(`/api/site-orders/${siteOrderNumber}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      await loadOrders();
      if (detailBundle?.order.siteOrderNumber === siteOrderNumber) {
        const refreshed = await apiRequest<SiteOrderBundle>(`/api/site-orders/${siteOrderNumber}`);
        setDetailBundle(refreshed);
      }
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bundles.filter(({ order }) => {
      if (statusFilter !== 'All' && order.status !== statusFilter) return false;
      if (startDate && order.orderDate < startDate) return false;
      if (endDate && order.orderDate > endDate) return false;
      if (!q) return true;
      return (
        order.siteOrderNumber.toLowerCase().includes(q) ||
        order.clientName.toLowerCase().includes(q) ||
        order.projectName.toLowerCase().includes(q) ||
        order.siteLocation.toLowerCase().includes(q)
      );
    });
  }, [bundles, search, statusFilter, startDate, endDate]);

  const handleExportPdf = () => {
    exportTableToPdf({
      fileName: `Elite_Kinetic_Site_Orders_${todayIsoRiyadh()}.pdf`,
      title: 'Site Order Management Register',
      subtitle: `Total Orders: ${filtered.length}`,
      headers: ['Site No.', 'Date', 'Client', 'Project', 'Location', 'Total Value (SAR)', 'Income', 'Expenses', 'Net Profit', 'Status'],
      rows: filtered.map(({ order, summary }) => [
        order.siteOrderNumber,
        formatDateDDMMYYYY(order.orderDate),
        order.clientName,
        order.projectName,
        order.siteLocation,
        order.totalOrderAmount,
        summary?.incomeReceivedTotal ?? 0,
        summary?.totalExpensesTotal ?? 0,
        summary?.netProjectProfitability ?? 0,
        order.status,
      ]),
    });
  };

  const canCreate = can(userRole, 'create_site_order');
  const canEdit = can(userRole, 'edit_draft_site_order');
  const canApprove = can(userRole, 'approve_site_order');
  const canExport = can(userRole, 'export_reports');

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#0B1F3A]">Site Order Management</h2>
            <p className="text-xs text-slate-500">
              Sequential backend-generated project references (EK-SO-XXXX). Site orders never auto-post income or expenses; link financial transactions separately.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <button
                type="button"
                onClick={handleExportPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-md cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export PDF
              </button>
            )}
            {canCreate && (
              <button
                type="button"
                onClick={openNewForm}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#132B4D] text-white rounded-md cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Create Site Order
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search site number (EK-SO-...), client, project, or location..."
              className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="All">All Statuses</option>
            {SITE_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <div className="flex gap-1.5">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-1/2 px-2 py-2 text-[11px] font-mono border border-slate-300 rounded-md"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-1/2 px-2 py-2 text-[11px] font-mono border border-slate-300 rounded-md"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-md">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden no-print">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-4">Site Order No.</th>
                <th className="py-3 px-4">Order Date</th>
                <th className="py-3 px-4">Client & Project</th>
                <th className="py-3 px-4 text-right">Order Value</th>
                <th className="py-3 px-4 text-right">Income Received</th>
                <th className="py-3 px-4 text-right">Expenses</th>
                <th className="py-3 px-4 text-right">Net Profit</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">Loading site orders...</td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    <p>No site orders found.</p>
                    {canCreate && (
                      <button
                        type="button"
                        onClick={openNewForm}
                        className="mt-2 inline-flex items-center gap-1 text-[#0B1F3A] font-medium hover:underline cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Create First Site Order
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map(({ order, summary }) => (
                  <tr key={order.siteOrderNumber} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#0B1F3A] whitespace-nowrap">
                      {order.siteOrderNumber}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {formatDateDDMMYYYY(order.orderDate)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{order.projectName}</div>
                      <div className="text-[11px] text-slate-500">
                        {order.clientName} · {order.siteLocation}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatSar(order.totalOrderAmount)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                      {formatSar(summary?.incomeReceivedTotal ?? 0)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatSar(summary?.totalExpensesTotal ?? 0)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        (summary?.netProjectProfitability ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatSar(summary?.netProjectProfitability ?? 0)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <StatusText status={order.status} />
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailBundle({ order, summary })}
                          title="View Site Order & Financial Summary"
                          className="p-1.5 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (order.status === 'Draft' || order.status === 'Pending Approval') && (
                          <button
                            type="button"
                            onClick={() => openEditForm(order)}
                            title="Edit Draft Site Order"
                            className="p-1.5 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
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

      {/* Create / Edit Site Order Modal */}
      <Modal
        open={modalOpen}
        title={editingNumber ? `Edit Site Order — ${editingNumber}` : 'Create New Site Order'}
        subtitle="Site Order Number (EK-SO-XXXX) is automatically assigned and locked by the backend."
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
              <label className="block text-xs font-medium text-slate-500 mb-1">Site Order Number</label>
              <div className="px-3 py-2 text-xs font-mono bg-slate-100 border border-slate-200 rounded-md text-slate-700">
                {editingNumber || 'Auto-Generated (EK-SO-...)'}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Order Creation Date *</label>
              <input
                type="date"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Project Manager</label>
              <input
                type="text"
                value={projectManager}
                onChange={(e) => setProjectManager(e.target.value)}
                placeholder="Optional"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client / Customer Name *</label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Client organization name"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Project / Site Name *</label>
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Project title"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Site Location *</label>
              <input
                type="text"
                value={siteLocation}
                onChange={(e) => setSiteLocation(e.target.value)}
                placeholder="e.g., Riyadh Industrial City 2"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Project Description</label>
              <textarea
                rows={2}
                value={projectDescription}
                onChange={(e) => setProjectDescription(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Work Description</label>
              <textarea
                rows={2}
                value={workDescription}
                onChange={(e) => setWorkDescription(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 bg-slate-50 border border-slate-200 rounded-md p-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Order Amount (SAR) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={orderAmount}
                onChange={(e) => setOrderAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">VAT Applicability</label>
              <select
                value={vatApplicability}
                onChange={(e) => setVatApplicability(e.target.value as VatTreatment)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {VAT_OPTIONS.map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">VAT Amount ({vatRate}%)</label>
              <div className="px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md">
                {formatSar(vatAmt)}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Total Order Amount</label>
              <div className="px-3 py-2 text-xs font-mono font-bold tabular-nums bg-white border border-slate-200 rounded-md text-[#0B1F3A]">
                {formatSar(totalAmt)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expected Start Date</label>
              <input
                type="date"
                value={expectedStartDate}
                onChange={(e) => setExpectedStartDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expected Completion Date</label>
              <input
                type="date"
                value={expectedCompletionDate}
                onChange={(e) => setExpectedCompletionDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <AttachmentField
            value={attachment}
            onChange={setAttachment}
            label="Supporting Documents (Contract / PO / Scope PDF or Image)"
          />

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSave(false)}
              className="px-4 py-2 text-xs font-medium text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
            >
              Save as Draft
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSave(true)}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0B1F3A] hover:bg-[#132B4D] rounded-md cursor-pointer"
            >
              Submit for Approval
            </button>
          </div>
        </div>
      </Modal>

      {/* Site Order Details & Site Financial Summary Modal */}
      <Modal
        open={Boolean(detailBundle)}
        title={detailBundle ? `Site Order — ${detailBundle.order.siteOrderNumber}` : ''}
        subtitle={detailBundle ? `${detailBundle.order.clientName} · ${detailBundle.order.projectName}` : ''}
        onClose={() => setDetailBundle(null)}
        maxWidthClass="max-w-4xl"
      >
        {detailBundle && (
          <div className="space-y-5 text-xs">
            {/* Status Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-50 border border-slate-200 rounded-md">
              <div className="space-y-1">
                <p className="text-slate-500">Current Status</p>
                <StatusText status={detailBundle.order.status} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canApprove && (
                  <select
                    value={detailBundle.order.status}
                    onChange={(e) =>
                      handleStatusChange(detailBundle.order.siteOrderNumber, e.target.value as SiteOrderStatus)
                    }
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-medium"
                  >
                    {SITE_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B1F3A] text-white rounded-md hover:bg-[#132B4D] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Site Order
                </button>
              </div>
            </div>

            {/* Site Financial Summary */}
            <div>
              <h3 className="text-sm font-semibold text-[#0B1F3A] mb-2">Site Financial Summary</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 border border-slate-200 rounded-md">
                  <p className="text-slate-500">Original Order Value (Total)</p>
                  <p className="font-mono font-bold text-[#0B1F3A] mt-1 tabular-nums">
                    {formatSar(detailBundle.summary.totalOrderValue)}
                  </p>
                </div>
                <div className="p-3 border border-slate-200 rounded-md">
                  <p className="text-slate-500">Income Received</p>
                  <p className="font-mono font-bold text-emerald-700 mt-1 tabular-nums">
                    {formatSar(detailBundle.summary.incomeReceivedTotal)}
                  </p>
                </div>
                <div className="p-3 border border-slate-200 rounded-md">
                  <p className="text-slate-500">Outstanding Amount</p>
                  <p className="font-mono font-bold text-amber-700 mt-1 tabular-nums">
                    {formatSar(detailBundle.summary.outstandingAmount)}
                  </p>
                </div>
                <div className="p-3 border border-slate-200 rounded-md">
                  <p className="text-slate-500">Total Expenses</p>
                  <p className="font-mono font-bold text-slate-900 mt-1 tabular-nums">
                    {formatSar(detailBundle.summary.totalExpensesTotal)}
                  </p>
                </div>
                <div className="p-3 border border-slate-200 rounded-md">
                  <p className="text-slate-500">VAT Collected</p>
                  <p className="font-mono font-semibold text-slate-900 mt-1 tabular-nums">
                    {formatSar(detailBundle.summary.vatCollected)}
                  </p>
                </div>
                <div className="p-3 border border-slate-200 rounded-md">
                  <p className="text-slate-500">VAT Paid</p>
                  <p className="font-mono font-semibold text-slate-900 mt-1 tabular-nums">
                    {formatSar(detailBundle.summary.vatPaid)}
                  </p>
                </div>
                <div className="p-3 border border-slate-200 rounded-md col-span-2 bg-slate-50">
                  <p className="text-slate-500">Net Project Profitability (Excl. Recoverable VAT)</p>
                  <p
                    className={`font-mono font-bold text-base mt-1 tabular-nums ${
                      detailBundle.summary.netProjectProfitability >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {formatSar(detailBundle.summary.netProjectProfitability)}
                  </p>
                </div>
              </div>
            </div>

            {/* Metadata */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 border border-slate-200 rounded-md p-4">
              <div><span className="text-slate-500">Order Date:</span> <span className="font-mono">{formatDateDDMMYYYY(detailBundle.order.orderDate)}</span></div>
              <div><span className="text-slate-500">Location:</span> {detailBundle.order.siteLocation}</div>
              <div><span className="text-slate-500">Project Manager:</span> {detailBundle.order.projectManager || '—'}</div>
              <div><span className="text-slate-500">Expected Start:</span> <span className="font-mono">{formatDateDDMMYYYY(detailBundle.order.expectedStartDate)}</span></div>
              <div><span className="text-slate-500">Expected Completion:</span> <span className="font-mono">{formatDateDDMMYYYY(detailBundle.order.expectedCompletionDate)}</span></div>
              <div><span className="text-slate-500">VAT Treatment:</span> {detailBundle.order.vatApplicability}</div>
            </div>

            {/* Linked Income & Expenses */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-semibold text-[#0B1F3A]">
                  Linked Income ({detailBundle.summary.linkedIncomes.length})
                </div>
                {detailBundle.summary.linkedIncomes.length === 0 ? (
                  <p className="p-4 text-slate-400">No income linked to this site order yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {detailBundle.summary.linkedIncomes.map((inc) => (
                      <div key={inc.id} className="px-3 py-2 flex justify-between items-center">
                        <div>
                          <span className="font-mono font-medium text-[#0B1F3A]">{inc.id}</span>
                          <span className="text-slate-400 mx-1">·</span>
                          <span>{formatDateDDMMYYYY(inc.date)}</span>
                          <div className="text-[11px] text-slate-500">{inc.description}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono font-semibold text-emerald-700">{formatSar(inc.totalAmount)}</div>
                          <StatusText status={inc.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-semibold text-[#0B1F3A]">
                  Linked Expenses ({detailBundle.summary.linkedExpenses.length})
                </div>
                {detailBundle.summary.linkedExpenses.length === 0 ? (
                  <p className="p-4 text-slate-400">No expenses linked to this site order yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {detailBundle.summary.linkedExpenses.map((exp) => (
                      <div key={exp.id} className="px-3 py-2 flex justify-between items-center">
                        <div>
                          <span className="font-mono font-medium text-[#0B1F3A]">{exp.id}</span>
                          <span className="text-slate-400 mx-1">·</span>
                          <span>{exp.vendorName}</span>
                          <div className="text-[11px] text-slate-500">{exp.category} · {formatDateDDMMYYYY(exp.date)}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono font-semibold text-slate-900">{formatSar(exp.totalAmount)}</div>
                          <StatusText status={exp.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Print sheet for selected Site Order */}
      {detailBundle && (
        <div className="hidden print:block print-container p-6">
          <PrintBanner
            title={`SITE ORDER SPECIFICATION & FINANCIAL SUMMARY — ${detailBundle.order.siteOrderNumber}`}
            subtitle={`Client: ${detailBundle.order.clientName} · Project: ${detailBundle.order.projectName}`}
          />
          <div className="grid grid-cols-2 gap-3 text-xs mb-6">
            <div><strong>Location:</strong> {detailBundle.order.siteLocation}</div>
            <div><strong>Order Date:</strong> {formatDateDDMMYYYY(detailBundle.order.orderDate)}</div>
            <div><strong>Order Value (Total):</strong> {formatSar(detailBundle.order.totalOrderAmount)}</div>
            <div><strong>Income Received:</strong> {formatSar(detailBundle.summary.incomeReceivedTotal)}</div>
            <div><strong>Total Expenses:</strong> {formatSar(detailBundle.summary.totalExpensesTotal)}</div>
            <div><strong>Net Project Profit:</strong> {formatSar(detailBundle.summary.netProjectProfitability)}</div>
          </div>
        </div>
      )}
    </div>
  );
}
