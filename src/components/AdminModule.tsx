import React, { useEffect, useState } from 'react';
import {
  Database,
  Plus,
  RefreshCw,
  Shield,
  UserPlus,
} from 'lucide-react';
import type {
  AuditLog,
  CategoryItem,
  ChartAccount,
  ErpSettings,
  SafeUser,
  UserRole,
} from '../types/erp';
import { apiRequest, can } from '../utils/api';
import { formatDateTimeRiyadh } from '../utils/formatters';
import { Modal, StatusText } from './SharedUi';

interface SheetsStatusResponse {
  mode: string;
  sheets: {
    configured: boolean;
    authMode?: string;
    spreadsheetIdMasked: string;
    connected: boolean;
    spreadsheetTitle?: string;
    lastSyncedAt?: string;
    error?: string;
  };
  lastSyncError: string | null;
}

const ROLES: UserRole[] = [
  'Super Administrator',
  'Finance Manager',
  'Accountant',
  'Viewer',
];

export function AdminModule({
  currentUser,
  accounts,
  categories,
  settings,
  onDataChanged,
}: {
  currentUser: SafeUser;
  accounts: ChartAccount[];
  categories: CategoryItem[];
  settings: ErpSettings;
  onDataChanged: () => void;
}) {
  const canManageUsers = can(currentUser.role, 'manage_users');
  const canManageVat = can(currentUser.role, 'manage_categories_vat');
  const canViewLogs = can(currentUser.role, 'view_audit_logs');

  const [activeTab, setActiveTab] = useState<'users' | 'settings' | 'audit' | 'database'>(
    canManageUsers ? 'users' : canManageVat ? 'settings' : 'audit'
  );

  // Users
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<SafeUser | null>(null);
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState<UserRole>('Accountant');
  const [uPassword, setUPassword] = useState('');
  const [uError, setUError] = useState('');

  // Settings & Categories
  const [defaultVatRate, setDefaultVatRate] = useState(String(settings.defaultVatRate));
  const [vatRegNo, setVatRegNo] = useState(settings.vatRegistrationNumber);
  const [settingsMsg, setSettingsMsg] = useState('');
  const [newCatType, setNewCatType] = useState<'income' | 'expense'>('expense');
  const [newCatName, setNewCatName] = useState('');
  const [newCatAccountId, setNewCatAccountId] = useState('');

  // Audit logs
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  // Google Sheets
  const [sheetsStatus, setSheetsStatus] = useState<SheetsStatusResponse | null>(null);
  const [syncing, setSyncing] = useState(false);

  const loadTabData = async () => {
    try {
      if (canManageUsers && activeTab === 'users') {
        setUsers(await apiRequest<SafeUser[]>('/api/users'));
      }
      if (canViewLogs && activeTab === 'audit') {
        setAuditLogs(await apiRequest<AuditLog[]>('/api/audit-logs'));
      }
      if (canManageUsers && activeTab === 'database') {
        setSheetsStatus(await apiRequest<SheetsStatusResponse>('/api/settings/sheets-status'));
      }
    } catch {
      // handled cleanly by UI
    }
  };

  useEffect(() => {
    void loadTabData();
  }, [activeTab]);

  useEffect(() => {
    setDefaultVatRate(String(settings.defaultVatRate));
    setVatRegNo(settings.vatRegistrationNumber);
  }, [settings]);

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUError('');
    try {
      if (editingUser) {
        await apiRequest(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            fullName: uName,
            role: uRole,
            newPassword: uPassword || undefined,
          }),
        });
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            fullName: uName,
            email: uEmail,
            role: uRole,
            password: uPassword,
          }),
        });
      }
      setUserModalOpen(false);
      await loadTabData();
    } catch (err) {
      setUError(err instanceof Error ? err.message : 'User save failed.');
    }
  };

  const handleToggleUserActive = async (u: SafeUser) => {
    try {
      await apiRequest(`/api/users/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      await loadTabData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsMsg('');
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          defaultVatRate: Number(defaultVatRate),
          vatRegistrationNumber: vatRegNo,
        }),
      });
      setSettingsMsg('VAT & company settings updated.');
      onDataChanged();
    } catch (err) {
      setSettingsMsg(err instanceof Error ? err.message : 'Failed to save settings.');
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      await apiRequest('/api/categories', {
        method: 'POST',
        body: JSON.stringify({
          type: newCatType,
          name: newCatName.trim(),
          defaultAccountId: newCatAccountId || (newCatType === 'income' ? 'COA-4010' : 'COA-5080'),
        }),
      });
      setNewCatName('');
      onDataChanged();
    } catch (err) {
      setSettingsMsg(err instanceof Error ? err.message : 'Failed to add category.');
    }
  };

  const handleToggleCategory = async (cat: CategoryItem) => {
    await apiRequest(`/api/categories/${cat.id}`, {
      method: 'PUT',
      body: JSON.stringify({ isActive: !cat.isActive }),
    });
    onDataChanged();
  };

  const handleSheetsSync = async () => {
    setSyncing(true);
    try {
      await apiRequest('/api/settings/sheets-sync', { method: 'POST' });
      setSheetsStatus(await apiRequest<SheetsStatusResponse>('/api/settings/sheets-status'));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#0B1F3A]">Administration, Security & Settings</h2>
          <p className="text-xs text-slate-500">
            Manage role-based user accounts, KSA VAT & category configuration, audit trails, and Google Sheets synchronization.
          </p>
        </div>
        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-md">
          {canManageUsers && (
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                activeTab === 'users' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
              }`}
            >
              Users & Roles
            </button>
          )}
          {canManageVat && (
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                activeTab === 'settings' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
              }`}
            >
              Categories & VAT
            </button>
          )}
          {canViewLogs && (
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                activeTab === 'audit' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
              }`}
            >
              Audit Logs
            </button>
          )}
          {canManageUsers && (
            <button
              type="button"
              onClick={() => setActiveTab('database')}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                activeTab === 'database' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
              }`}
            >
              Google Sheets DB
            </button>
          )}
        </div>
      </div>

      {/* Users & Roles */}
      {activeTab === 'users' && canManageUsers && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Shield className="w-4 h-4 text-[#0B1F3A]" />
              <span>4 Role Tiers: Super Administrator, Finance Manager, Accountant, Viewer</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingUser(null);
                setUName('');
                setUEmail('');
                setURole('Accountant');
                setUPassword('');
                setUError('');
                setUserModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#132B4D] text-white rounded-md cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add User
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-3 px-4">Full Name</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{u.fullName}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{u.email}</td>
                    <td className="py-2.5 px-4 font-medium text-[#0B1F3A]">{u.role}</td>
                    <td className="py-2.5 px-4"><StatusText status={u.isActive ? 'Active' : 'Inactive'} /></td>
                    <td className="py-2.5 px-4 text-right space-x-3">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUser(u);
                          setUName(u.fullName);
                          setUEmail(u.email);
                          setURole(u.role);
                          setUPassword('');
                          setUError('');
                          setUserModalOpen(true);
                        }}
                        className="text-[#0B1F3A] font-medium hover:underline cursor-pointer"
                      >
                        Edit / Reset Password
                      </button>
                      {u.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => handleToggleUserActive(u)}
                          className="text-slate-600 hover:underline cursor-pointer"
                        >
                          {u.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Categories & VAT Settings */}
      {activeTab === 'settings' && canManageVat && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">KSA VAT & Company Configuration</h3>
            {settingsMsg && (
              <div className="p-2.5 text-xs bg-slate-50 border border-slate-200 rounded text-[#0B1F3A]">
                {settingsMsg}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Standard KSA VAT Rate (%) — Default 15%
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                value={defaultVatRate}
                onChange={(e) => setDefaultVatRate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Elite Kinetic Company VAT Registration No. (15 digits)
              </label>
              <input
                type="text"
                value={vatRegNo}
                onChange={(e) => setVatRegNo(e.target.value)}
                placeholder="3XXXXXXXXXXXXXX"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-md hover:bg-[#132B4D] cursor-pointer"
            >
              Save Configuration
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">Income & Expense Categories</h3>
            <form onSubmit={handleAddCategory} className="flex flex-wrap gap-2">
              <select
                value={newCatType}
                onChange={(e) => setNewCatType(e.target.value as 'income' | 'expense')}
                className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="New category name"
                className="flex-1 min-w-[140px] px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
              <select
                value={newCatAccountId}
                onChange={(e) => setNewCatAccountId(e.target.value)}
                className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white max-w-[180px]"
              >
                <option value="">Default Account</option>
                {accounts
                  .filter((a) => a.classification === (newCatType === 'income' ? 'Revenue' : 'Expenses'))
                  .map((a) => (
                    <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                  ))}
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-md cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>

            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-md">
              {categories.map((c) => (
                <div key={c.id} className="px-3 py-2 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-medium text-slate-900">{c.name}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-slate-500 capitalize">{c.type}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleCategory(c)}
                    className="text-xs font-medium text-[#0B1F3A] hover:underline cursor-pointer"
                  >
                    {c.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Audit Logs */}
      {activeTab === 'audit' && canViewLogs && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-3 px-4">Timestamp (Asia/Riyadh)</th>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Entity</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {formatDateTimeRiyadh(log.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">{log.userName}</td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">{log.userRole}</td>
                    <td className="py-2.5 px-4 font-mono text-[#0B1F3A] whitespace-nowrap">{log.action}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {log.entityType} ({log.entityId})
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Google Sheets Database Configuration */}
      {activeTab === 'database' && canManageUsers && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <Database className="w-5 h-5 text-[#0B1F3A]" />
              <div>
                <h3 className="text-sm font-semibold text-[#0B1F3A]">
                  Google Sheets Database & Application Default Credentials (ADC)
                </h3>
                <p className="text-xs text-slate-500">
                  Server-side Cloud Run ADC authentication. Credentials and spreadsheet keys never leave the backend.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={syncing}
              onClick={handleSheetsSync}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#132B4D] text-white rounded-md cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Test & Sync to Google Sheets'}
            </button>
          </div>

          {sheetsStatus && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 bg-slate-50 border border-slate-200 rounded-md text-xs">
              <div>
                <p className="text-slate-500">Active Storage Mode</p>
                <p className="font-semibold text-[#0B1F3A] mt-0.5">{sheetsStatus.mode}</p>
              </div>
              <div>
                <p className="text-slate-500">Authentication Method</p>
                <p className="font-semibold text-slate-800 mt-0.5">{sheetsStatus.sheets.authMode || 'Not Configured'}</p>
              </div>
              <div>
                <p className="text-slate-500">Spreadsheet Connection</p>
                <p className={`font-semibold mt-0.5 ${sheetsStatus.sheets.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {sheetsStatus.sheets.connected
                    ? `Connected: ${sheetsStatus.sheets.spreadsheetTitle} (${sheetsStatus.sheets.spreadsheetIdMasked})`
                    : sheetsStatus.sheets.error || 'Not configured'}
                </p>
              </div>
            </div>
          )}

          <div className="text-xs text-slate-600 space-y-1.5 pt-2">
            <p className="font-semibold text-slate-800">Google Sheets Secrets Configuration:</p>
            <p>1. Create a dedicated Google Spreadsheet for Elite Kinetic Company and share it (Editor) with your service account email (<span className="font-mono text-[#0B1F3A]">GOOGLE_CLIENT_EMAIL</span>).</p>
            <p>2. Add these secrets in AI Studio Settings &rarr; Secrets (or Cloud Run env): <span className="font-mono text-[#0B1F3A]">GOOGLE_PROJECT_ID</span>, <span className="font-mono text-[#0B1F3A]">GOOGLE_CLIENT_EMAIL</span>, <span className="font-mono text-[#0B1F3A]">GOOGLE_SHEETS_ID</span>, and <span className="font-mono text-[#0B1F3A]">GOOGLE_PRIVATE_KEY</span>.</p>
            <p>3. Click &ldquo;Test &amp; Sync to Google Sheets&rdquo; to automatically provision all 11 ERP tabs and sync records.</p>
          </div>
        </div>
      )}

      {/* User Add / Edit Modal */}
      <Modal
        open={userModalOpen}
        title={editingUser ? `Edit User — ${editingUser.email}` : 'Create ERP User Account'}
        onClose={() => setUserModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          {uError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-md">
              {uError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={uName}
              onChange={(e) => setUName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          {!editingUser && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Corporate Email *</label>
              <input
                type="email"
                required
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Role *</label>
            <select
              value={uRole}
              onChange={(e) => setURole(e.target.value as UserRole)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {editingUser ? 'New Password (leave blank to keep current)' : 'Password (min 8 chars) *'}
            </label>
            <input
              type="password"
              required={!editingUser}
              minLength={editingUser ? undefined : 8}
              value={uPassword}
              onChange={(e) => setUPassword(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setUserModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-[#0B1F3A] hover:bg-[#132B4D] rounded-md cursor-pointer"
            >
              Save User
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
