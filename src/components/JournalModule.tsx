import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  AttachmentMeta,
  ChartAccount,
  JournalEntry,
  SiteOrder,
  UserRole,
} from '../types/erp';
import { apiRequest, can } from '../utils/api';
import { formatDateDDMMYYYY, formatSar, todayIsoRiyadh } from '../utils/formatters';
import { AttachmentField, Modal, StatusText } from './SharedUi';

interface JournalModuleProps {
  userRole: UserRole;
  accounts: ChartAccount[];
  siteOrders: Pick<SiteOrder, 'siteOrderNumber' | 'clientName' | 'projectName' | 'status'>[];
  openCreateTrigger?: number;
  onDataChanged: () => void;
}

interface DraftLine {
  accountId: string;
  description: string;
  debit: string;
  credit: string;
}

type JournalSubTab = 'register' | 'general-ledger' | 'account-ledger' | 'trial-balance';

export function JournalModule({
  userRole,
  accounts,
  siteOrders,
  openCreateTrigger,
  onDataChanged,
}: JournalModuleProps) {
  const [subTab, setSubTab] = useState<JournalSubTab>('register');
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Account ledger selector
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [date, setDate] = useState(todayIsoRiyadh());
  const [referenceNumber, setReferenceNumber] = useState('');
  const [narration, setNarration] = useState('');
  const [siteOrderNumber, setSiteOrderNumber] = useState('');
  const [attachment, setAttachment] = useState<AttachmentMeta | null>(null);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // View & Reverse modals
  const [viewJournal, setViewJournal] = useState<JournalEntry | null>(null);
  const [reverseTarget, setReverseTarget] = useState<JournalEntry | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseDate, setReverseDate] = useState(todayIsoRiyadh());

  const activeAccounts = useMemo(
    () => accounts.filter((a) => a.isActive).sort((a, b) => a.code.localeCompare(b.code)),
    [accounts]
  );

  const loadJournals = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<JournalEntry[]>('/api/journals');
      setJournals(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load journal entries.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadJournals();
  }, []);

  useEffect(() => {
    if (!selectedAccountId && activeAccounts.length > 0) {
      setSelectedAccountId(activeAccounts[0].id);
    }
  }, [activeAccounts, selectedAccountId]);

  const openNewModal = () => {
    setEditingId(null);
    setDate(todayIsoRiyadh());
    setReferenceNumber('');
    setNarration('');
    setSiteOrderNumber('');
    setAttachment(null);
    setLines([
      { accountId: activeAccounts[0]?.id || '', description: '', debit: '', credit: '' },
      { accountId: activeAccounts[1]?.id || activeAccounts[0]?.id || '', description: '', debit: '', credit: '' },
    ]);
    setFormError('');
    setModalOpen(true);
  };

  useEffect(() => {
    if (openCreateTrigger && openCreateTrigger > 0) {
      openNewModal();
    }
  }, [openCreateTrigger]);

  const openEditModal = (j: JournalEntry) => {
    setEditingId(j.id);
    setDate(j.date);
    setReferenceNumber(j.referenceNumber);
    setNarration(j.narration);
    setSiteOrderNumber(j.siteOrderNumber);
    setAttachment(j.attachment);
    setLines(
      j.lines.map((l) => ({
        accountId: l.accountId,
        description: l.description,
        debit: l.debit > 0 ? String(l.debit) : '',
        credit: l.credit > 0 ? String(l.credit) : '',
      }))
    );
    setFormError('');
    setModalOpen(true);
  };

  const totalDebit = useMemo(
    () => Math.round((lines.reduce((s, l) => s + (Number(l.debit) || 0), 0) + Number.EPSILON) * 100) / 100,
    [lines]
  );
  const totalCredit = useMemo(
    () => Math.round((lines.reduce((s, l) => s + (Number(l.credit) || 0), 0) + Number.EPSILON) * 100) / 100,
    [lines]
  );
  const isBalanced = totalDebit > 0 && Math.abs(totalDebit - totalCredit) < 0.005;

  const handleSave = async (actionType: 'draft' | 'submit' | 'post') => {
    setFormError('');
    if (!isBalanced) {
      setFormError(`Journal is out of balance: Total Debit (${formatSar(totalDebit)}) must equal Total Credit (${formatSar(totalCredit)}).`);
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        date,
        referenceNumber,
        narration,
        siteOrderNumber,
        attachment,
        actionType,
        submitForApproval: actionType === 'submit',
        lines: lines.map((l) => ({
          accountId: l.accountId,
          description: l.description,
          debit: Number(l.debit) || 0,
          credit: Number(l.credit) || 0,
        })),
      };
      if (editingId) {
        const updated = await apiRequest<JournalEntry>(`/api/journals/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        if (actionType === 'post') {
          await apiRequest(`/api/journals/${updated.id}/approve`, { method: 'POST' });
        }
      } else {
        await apiRequest('/api/journals', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadJournals();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitForApproval = async (id: string) => {
    setError('');
    try {
      await apiRequest(`/api/journals/${id}/submit`, { method: 'POST' });
      await loadJournals();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submit failed.');
    }
  };

  const handleApproveAndPost = async (id: string) => {
    setError('');
    try {
      await apiRequest(`/api/journals/${id}/approve`, { method: 'POST' });
      await loadJournals();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval failed.');
    }
  };

  const handleReverse = async () => {
    if (!reverseTarget) return;
    setError('');
    try {
      await apiRequest(`/api/journals/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason, date: reverseDate }),
      });
      setReverseTarget(null);
      setReverseReason('');
      await loadJournals();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reversal failed.');
    }
  };

  // Ledger computations from posted/reversed journals
  const postedJournals = useMemo(
    () =>
      [...journals]
        .filter((j) => j.status === 'Posted' || j.status === 'Reversed')
        .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)),
    [journals]
  );

  const generalLedgerRows = useMemo(() => {
    return postedJournals.flatMap((j) =>
      j.lines.map((l) => ({
        date: j.date,
        journalNumber: j.journalNumber,
        accountCode: l.accountCode,
        accountName: l.accountName,
        description: l.description || j.narration,
        debit: l.debit,
        credit: l.credit,
      }))
    );
  }, [postedJournals]);

  const accountLedgerRows = useMemo(() => {
    let running = 0;
    const rows: Array<{
      date: string;
      journalNumber: string;
      narration: string;
      debit: number;
      credit: number;
      balance: number;
    }> = [];
    for (const j of postedJournals) {
      for (const l of j.lines) {
        if (l.accountId !== selectedAccountId) continue;
        running = Math.round((running + l.debit - l.credit + Number.EPSILON) * 100) / 100;
        rows.push({
          date: j.date,
          journalNumber: j.journalNumber,
          narration: l.description || j.narration,
          debit: l.debit,
          credit: l.credit,
          balance: running,
        });
      }
    }
    return rows;
  }, [postedJournals, selectedAccountId]);

  const trialBalanceRows = useMemo(() => {
    const map = new Map<string, { code: string; name: string; classification: string; debit: number; credit: number }>();
    for (const a of accounts) {
      map.set(a.id, { code: a.code, name: a.name, classification: a.classification, debit: 0, credit: 0 });
    }
    for (const j of postedJournals) {
      for (const l of j.lines) {
        const entry = map.get(l.accountId);
        if (entry) {
          entry.debit += l.debit;
          entry.credit += l.credit;
        }
      }
    }
    return Array.from(map.values())
      .filter((r) => r.debit > 0 || r.credit > 0)
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [accounts, postedJournals]);

  const canCreate = can(userRole, 'create_draft_journal');
  const canEdit = can(userRole, 'edit_draft_journal');
  const canApprove = can(userRole, 'approve_post_journal');
  const canReverse = can(userRole, 'reverse_journal');

  return (
    <div className="space-y-5">
      {/* Header & Sub-navigation */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#0B1F3A]">Journal Entries & General Ledger</h2>
          <p className="text-xs text-slate-500">
            Double-entry accounting journal. Posted entries are immutable and corrected solely via reversal entries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                ['register', 'Journal Register'],
                ['general-ledger', 'General Ledger'],
                ['account-ledger', 'Account Ledger'],
                ['trial-balance', 'Trial Balance'],
              ] as [JournalSubTab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSubTab(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  subTab === key
                    ? 'bg-white text-[#0B1F3A] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={openNewModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#132B4D] text-white rounded-md cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Journal Entry
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-md">
          {error}
        </div>
      )}

      {/* Sub-tab 1: Journal Register */}
      {subTab === 'register' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4">Journal No.</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">Narration</th>
                  <th className="py-3 px-4 text-right">Debit (SAR)</th>
                  <th className="py-3 px-4 text-right">Credit (SAR)</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">Loading journals...</td>
                  </tr>
                ) : journals.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      No journal entries recorded yet.
                    </td>
                  </tr>
                ) : (
                  journals.map((j) => (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#0B1F3A] whitespace-nowrap">
                        {j.journalNumber}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {formatDateDDMMYYYY(j.date)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {j.sourceType} {j.sourceId ? `(${j.sourceId})` : ''}
                      </td>
                      <td className="py-2.5 px-4 text-slate-900 max-w-sm truncate">{j.narration}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatSar(j.totalDebit)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatSar(j.totalCredit)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <StatusText status={j.status} />
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewJournal(j)}
                            title="View Lines"
                            className="p-1.5 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {canEdit && (j.status === 'Draft' || j.status === 'Pending Approval') && (
                            <button
                              type="button"
                              onClick={() => openEditModal(j)}
                              title="Edit Draft"
                              className="p-1.5 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canCreate && j.status === 'Draft' && (
                            <button
                              type="button"
                              onClick={() => handleSubmitForApproval(j.id)}
                              title="Submit for Approval"
                              className="p-1.5 text-amber-700 hover:bg-amber-50 rounded cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canApprove && (j.status === 'Draft' || j.status === 'Pending Approval') && (
                            <button
                              type="button"
                              onClick={() => handleApproveAndPost(j.id)}
                              title="Approve & Post"
                              className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canReverse && j.status === 'Posted' && !j.reversedByJournalId && (
                            <button
                              type="button"
                              onClick={() => {
                                setReverseTarget(j);
                                setReverseReason('');
                                setReverseDate(todayIsoRiyadh());
                              }}
                              title="Reverse Journal Entry"
                              className="p-1.5 text-rose-700 hover:bg-rose-50 rounded cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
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
      )}

      {/* Sub-tab 2: General Ledger */}
      {subTab === 'general-ledger' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Journal No.</th>
                  <th className="py-3 px-4">Account</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4 text-right">Debit (SAR)</th>
                  <th className="py-3 px-4 text-right">Credit (SAR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {generalLedgerRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      No posted ledger lines yet.
                    </td>
                  </tr>
                ) : (
                  generalLedgerRows.map((row, idx) => (
                    <tr key={`${row.journalNumber}-${idx}`} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">{formatDateDDMMYYYY(row.date)}</td>
                      <td className="py-2.5 px-4 font-mono text-[#0B1F3A] whitespace-nowrap">{row.journalNumber}</td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-mono text-slate-500 mr-1.5">{row.accountCode}</span>
                        <span className="font-medium text-slate-900">{row.accountName}</span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{row.description}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row.debit > 0 ? formatSar(row.debit) : '—'}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row.credit > 0 ? formatSar(row.credit) : '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Account Ledger */}
      {subTab === 'account-ledger' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-center gap-4">
            <label className="text-xs font-medium text-slate-700">Select Account:</label>
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white min-w-[280px]"
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name} ({a.classification})
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Journal No.</th>
                    <th className="py-3 px-4">Narration</th>
                    <th className="py-3 px-4 text-right">Debit (SAR)</th>
                    <th className="py-3 px-4 text-right">Credit (SAR)</th>
                    <th className="py-3 px-4 text-right">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {accountLedgerRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">
                        No posted activity for this account.
                      </td>
                    </tr>
                  ) : (
                    accountLedgerRows.map((r, i) => (
                      <tr key={`${r.journalNumber}-${i}`} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono text-slate-600">{formatDateDDMMYYYY(r.date)}</td>
                        <td className="py-2.5 px-4 font-mono text-[#0B1F3A]">{r.journalNumber}</td>
                        <td className="py-2.5 px-4 text-slate-800">{r.narration}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.debit > 0 ? formatSar(r.debit) : '—'}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.credit > 0 ? formatSar(r.credit) : '—'}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">{formatSar(r.balance)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 4: Trial Balance */}
      {subTab === 'trial-balance' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-4">Account Name</th>
                  <th className="py-3 px-4">Classification</th>
                  <th className="py-3 px-4 text-right">Total Debit (SAR)</th>
                  <th className="py-3 px-4 text-right">Total Credit (SAR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {trialBalanceRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400">
                      No posted entries in Trial Balance.
                    </td>
                  </tr>
                ) : (
                  <>
                    {trialBalanceRows.map((r) => (
                      <tr key={r.code} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono text-[#0B1F3A]">{r.code}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{r.name}</td>
                        <td className="py-2.5 px-4 text-slate-600">{r.classification}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatSar(r.debit)}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatSar(r.credit)}</td>
                      </tr>
                    ))}
                    <tr className="bg-slate-50 font-bold text-[#0B1F3A] border-t-2 border-slate-300">
                      <td colSpan={3} className="py-3 px-4 text-right">Totals</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatSar(trialBalanceRows.reduce((s, r) => s + r.debit, 0))}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatSar(trialBalanceRows.reduce((s, r) => s + r.credit, 0))}
                      </td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Journal Modal */}
      <Modal
        open={modalOpen}
        title={editingId ? `Edit Draft Journal (${editingId})` : 'Create Double-Entry Journal Entry'}
        subtitle="Total Debits must equal Total Credits before submitting or posting."
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-4">
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-md">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Journal Date *</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference Number</label>
              <input
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="e.g., ADJ-2026-04"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Site Order Reference (Optional)</label>
              <select
                value={siteOrderNumber}
                onChange={(e) => setSiteOrderNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white"
              >
                <option value="">None</option>
                {siteOrders
                  .filter((s) => s.status !== 'Cancelled')
                  .map((s) => (
                    <option key={s.siteOrderNumber} value={s.siteOrderNumber}>
                      {s.siteOrderNumber} — {s.projectName}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description / Narration *</label>
            <input
              type="text"
              value={narration}
              onChange={(e) => setNarration(e.target.value)}
              placeholder="Explain accounting adjustment or entry purpose"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>

          {/* Lines */}
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2 px-3 text-left">Account</th>
                  <th className="py-2 px-3 text-left">Line Narration</th>
                  <th className="py-2 px-3 text-right w-32">Debit (SAR)</th>
                  <th className="py-2 px-3 text-right w-32">Credit (SAR)</th>
                  <th className="py-2 px-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((line, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <select
                        value={line.accountId}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].accountId = e.target.value;
                          setLines(next);
                        }}
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                      >
                        {activeAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        value={line.description}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].description = e.target.value;
                          setLines(next);
                        }}
                        placeholder="Line memo"
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.debit}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].debit = e.target.value;
                          if (Number(e.target.value) > 0) next[idx].credit = '';
                          setLines(next);
                        }}
                        className="w-full px-2 py-1.5 text-xs font-mono text-right tabular-nums border border-slate-300 rounded"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.credit}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].credit = e.target.value;
                          if (Number(e.target.value) > 0) next[idx].debit = '';
                          setLines(next);
                        }}
                        className="w-full px-2 py-1.5 text-xs font-mono text-right tabular-nums border border-slate-300 rounded"
                      />
                    </td>
                    <td className="p-2 text-center">
                      {lines.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 border-t border-slate-200 text-xs font-semibold">
                <tr>
                  <td colSpan={2} className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() =>
                        setLines([
                          ...lines,
                          { accountId: activeAccounts[0]?.id || '', description: '', debit: '', credit: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1 text-[#0B1F3A] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Line
                    </button>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatSar(totalDebit)}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatSar(totalCredit)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex items-center justify-between text-xs px-1">
            <span className={isBalanced ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
              {isBalanced
                ? 'Balanced: Total Debit equals Total Credit.'
                : `Difference: ${formatSar(Math.abs(totalDebit - totalCredit))} (Must be SAR 0.00 to post)`}
            </span>
          </div>

          <AttachmentField value={attachment} onChange={setAttachment} />

          <div className="flex flex-wrap justify-end gap-2.5 pt-3 border-t border-slate-200">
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
            {canApprove && (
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

      {/* View Journal Entry Modal */}
      <Modal
        open={Boolean(viewJournal)}
        title={viewJournal ? `Journal Entry — ${viewJournal.journalNumber}` : ''}
        subtitle={viewJournal ? `${formatDateDDMMYYYY(viewJournal.date)} · ${viewJournal.sourceType}` : ''}
        onClose={() => setViewJournal(null)}
      >
        {viewJournal && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-md">
              <div>
                <p className="text-slate-500">Status</p>
                <StatusText status={viewJournal.status} />
              </div>
              <div>
                <p className="text-slate-500">Reference</p>
                <p className="font-mono text-slate-900">{viewJournal.referenceNumber || '—'}</p>
              </div>
              <div>
                <p className="text-slate-500">Created By</p>
                <p className="text-slate-900">{viewJournal.createdByName}</p>
              </div>
              <div>
                <p className="text-slate-500">Approved By</p>
                <p className="text-slate-900">{viewJournal.approvedBy || '—'}</p>
              </div>
            </div>
            <p className="text-slate-800">
              <strong>Narration:</strong> {viewJournal.narration}
            </p>
            {(viewJournal.reversedByJournalId || viewJournal.reversesJournalId) && (
              <p className="text-amber-700 font-medium">
                {viewJournal.reversedByJournalId && `Reversed by: ${viewJournal.reversedByJournalId}`}
                {viewJournal.reversesJournalId && `Reversal of: ${viewJournal.reversesJournalId}`}
              </p>
            )}
            <table className="w-full border border-slate-200">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3 text-left">Account</th>
                  <th className="py-2 px-3 text-left">Description</th>
                  <th className="py-2 px-3 text-right">Debit (SAR)</th>
                  <th className="py-2 px-3 text-right">Credit (SAR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {viewJournal.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 px-3 font-medium">
                      <span className="font-mono text-slate-500 mr-1.5">{l.accountCode}</span>
                      {l.accountName}
                    </td>
                    <td className="py-2 px-3 text-slate-600">{l.description}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{l.debit > 0 ? formatSar(l.debit) : '—'}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{l.credit > 0 ? formatSar(l.credit) : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 font-bold border-t border-slate-200">
                <tr>
                  <td colSpan={2} className="py-2 px-3 text-right">Totals</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(viewJournal.totalDebit)}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">{formatSar(viewJournal.totalCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Modal>

      {/* Reverse Journal Modal */}
      <Modal
        open={Boolean(reverseTarget)}
        title={reverseTarget ? `Reverse Posted Journal — ${reverseTarget.journalNumber}` : ''}
        subtitle="Creates an offsetting reversal journal entry while preserving the original audit record."
        onClose={() => setReverseTarget(null)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Reversal Date *</label>
            <input
              type="date"
              value={reverseDate}
              onChange={(e) => setReverseDate(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Reason for Reversal *</label>
            <input
              type="text"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="e.g., Duplicate posting / account reclassification"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setReverseTarget(null)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleReverse}
              className="px-4 py-2 text-xs font-medium text-white bg-rose-700 hover:bg-rose-800 rounded-md cursor-pointer"
            >
              Confirm Reversal
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
