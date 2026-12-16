import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { AccountClassification, AccountSubType, ChartAccount, UserRole } from '../types/erp';
import { apiRequest, can } from '../utils/api';
import { Modal, StatusText } from './SharedUi';

interface CoaWithUsage extends ChartAccount {
  usedInPosted?: boolean;
}

const CLASSIFICATIONS: AccountClassification[] = [
  'Assets',
  'Liabilities',
  'Equity',
  'Revenue',
  'Expenses',
];

const SUB_TYPES: Record<AccountClassification, AccountSubType[]> = {
  Assets: ['Cash', 'Bank', 'Receivable', 'InputVAT', 'OtherAsset'],
  Liabilities: ['Payable', 'OutputVAT', 'OtherLiability'],
  Equity: ['Capital', 'RetainedEarnings'],
  Revenue: ['Revenue'],
  Expenses: ['Expense'],
};

export function ChartOfAccountsModule({
  userRole,
  onDataChanged,
}: {
  userRole: UserRole;
  onDataChanged: () => void;
}) {
  const [accounts, setAccounts] = useState<CoaWithUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filterClass, setFilterClass] = useState<string>('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CoaWithUsage | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [classification, setClassification] = useState<AccountClassification>('Expenses');
  const [subType, setSubType] = useState<AccountSubType>('Expense');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');

  const loadCoa = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<CoaWithUsage[]>('/api/coa');
      setAccounts(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Chart of Accounts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCoa();
  }, []);

  const canManage = can(userRole, 'manage_coa');

  const openNew = () => {
    setEditing(null);
    setCode('');
    setName('');
    setClassification('Expenses');
    setSubType('Expense');
    setDescription('');
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (acc: CoaWithUsage) => {
    setEditing(acc);
    setCode(acc.code);
    setName(acc.name);
    setClassification(acc.classification);
    setSubType(acc.subType);
    setDescription(acc.description);
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    try {
      if (editing) {
        await apiRequest(`/api/coa/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name, classification, subType, description }),
        });
      } else {
        await apiRequest('/api/coa', {
          method: 'POST',
          body: JSON.stringify({ code, name, classification, subType, description }),
        });
      }
      setModalOpen(false);
      await loadCoa();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save account.');
    }
  };

  const handleToggleActive = async (acc: CoaWithUsage) => {
    setError('');
    try {
      await apiRequest(`/api/coa/${acc.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !acc.isActive }),
      });
      await loadCoa();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleDelete = async (acc: CoaWithUsage) => {
    setError('');
    try {
      await apiRequest(`/api/coa/${acc.id}`, { method: 'DELETE' });
      await loadCoa();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot delete account.');
    }
  };

  const visible = accounts.filter(
    (a) => filterClass === 'All' || a.classification === filterClass
  );

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#0B1F3A]">Chart of Accounts</h2>
          <p className="text-xs text-slate-500">
            Structured across Assets, Liabilities, Equity, Revenue, and Expenses. Accounts used in posted entries cannot be deleted.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {['All', ...CLASSIFICATIONS].map((cls) => (
              <button
                key={cls}
                type="button"
                onClick={() => setFilterClass(cls)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  filterClass === cls
                    ? 'bg-white text-[#0B1F3A] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cls}
              </button>
            ))}
          </div>
          {canManage && (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#132B4D] text-white rounded-md cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Account
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-md">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-4">Code</th>
                <th className="py-3 px-4">Account Name</th>
                <th className="py-3 px-4">Classification</th>
                <th className="py-3 px-4">Sub-Type</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4">Status</th>
                {canManage && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">Loading accounts...</td>
                </tr>
              ) : (
                visible.map((acc) => (
                  <tr key={acc.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#0B1F3A] whitespace-nowrap">{acc.code}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{acc.name}</td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{acc.classification}</td>
                    <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{acc.subType}</td>
                    <td className="py-2.5 px-4 text-slate-500">{acc.description}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <StatusText status={acc.isActive ? 'Active' : 'Inactive'} />
                    </td>
                    {canManage && (
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEdit(acc)}
                            title="Edit Account"
                            className="p-1.5 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(acc)}
                            className="text-xs font-medium text-[#0B1F3A] hover:underline cursor-pointer"
                          >
                            {acc.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          {!acc.usedInPosted && !acc.isSystem && (
                            <button
                              type="button"
                              onClick={() => handleDelete(acc)}
                              title="Delete unused account"
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={editing ? `Edit Account (${editing.code})` : 'Create Chart of Accounts Entry'}
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-md">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Account Code *</label>
              <input
                type="text"
                required
                disabled={Boolean(editing)}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g., 5090"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Classification *</label>
              <select
                value={classification}
                onChange={(e) => {
                  const cls = e.target.value as AccountClassification;
                  setClassification(cls);
                  setSubType(SUB_TYPES[cls][0]);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {CLASSIFICATIONS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Account Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Subcontractor Costs"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sub-Type</label>
              <select
                value={subType}
                onChange={(e) => setSubType(e.target.value as AccountSubType)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {SUB_TYPES[classification].map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-[#0B1F3A] hover:bg-[#132B4D] rounded-md cursor-pointer"
            >
              Save Account
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
