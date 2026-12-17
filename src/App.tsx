import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Briefcase,
  Calculator,
  LayoutDashboard,
  Layers,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import type {
  CategoryItem,
  ChartAccount,
  DashboardSummary,
  ErpSettings,
  SafeUser,
  SiteOrder,
} from './types/erp';
import { apiRequest, can } from './utils/api';
import { DashboardView } from './components/DashboardView';
import type { PrefillTransactionPayload } from './components/IncomeModule';

const IncomeModule = lazy(() =>
  import('./components/IncomeModule').then((m) => ({ default: m.IncomeModule }))
);
const ExpenseModule = lazy(() =>
  import('./components/ExpenseModule').then((m) => ({ default: m.ExpenseModule }))
);
const ChartOfAccountsModule = lazy(() =>
  import('./components/ChartOfAccountsModule').then((m) => ({ default: m.ChartOfAccountsModule }))
);
const JournalModule = lazy(() =>
  import('./components/JournalModule').then((m) => ({ default: m.JournalModule }))
);
const ReportsModule = lazy(() =>
  import('./components/ReportsModule').then((m) => ({ default: m.ReportsModule }))
);
const SiteOrdersModule = lazy(() =>
  import('./components/SiteOrdersModule').then((m) => ({ default: m.SiteOrdersModule }))
);
const VatCalculatorView = lazy(() =>
  import('./components/VatCalculatorView').then((m) => ({ default: m.VatCalculatorView }))
);
const AdminModule = lazy(() =>
  import('./components/AdminModule').then((m) => ({ default: m.AdminModule }))
);

type NavKey =
  | 'dashboard'
  | 'income'
  | 'expenses'
  | 'coa'
  | 'journals'
  | 'reports'
  | 'site-orders'
  | 'vat-calculator'
  | 'admin';

interface BootstrapData {
  chartOfAccounts: ChartAccount[];
  categories: CategoryItem[];
  settings: ErpSettings;
  siteOrders: Pick<SiteOrder, 'siteOrderNumber' | 'clientName' | 'projectName' | 'status'>[];
}

interface WorkspaceInitResponse {
  user: SafeUser;
  bootstrap: BootstrapData;
  dashboard: DashboardSummary;
}

const FALLBACK_USER: SafeUser = {
  id: 'USR-WORKSPACE',
  email: 'finance@elitekinetic.sa',
  fullName: 'Elite Kinetic Finance',
  role: 'Super Administrator',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [workspaceError, setWorkspaceError] = useState('');
  const [user, setUser] = useState<SafeUser>(FALLBACK_USER);

  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [refData, setRefData] = useState<BootstrapData | null>(null);
  const [initialDashboard, setInitialDashboard] = useState<DashboardSummary | null>(null);

  // Quick-action & VAT calculator handoff triggers
  const [incomeTrigger, setIncomeTrigger] = useState(0);
  const [expenseTrigger, setExpenseTrigger] = useState(0);
  const [journalTrigger, setJournalTrigger] = useState(0);
  const [siteOrderTrigger, setSiteOrderTrigger] = useState(0);
  const [incomePrefill, setIncomePrefill] = useState<PrefillTransactionPayload | null>(null);
  const [expensePrefill, setExpensePrefill] = useState<PrefillTransactionPayload | null>(null);

  const loadReferenceData = async () => {
    try {
      const data = await apiRequest<WorkspaceInitResponse>('/api/workspace-init');
      if (data.user) setUser(data.user);
      setRefData(data.bootstrap);
      setInitialDashboard(data.dashboard);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to load ERP reference data.');
    }
  };

  const initWorkspace = async () => {
    setBootLoading(true);
    setWorkspaceError('');
    try {
      const data = await apiRequest<WorkspaceInitResponse>('/api/workspace-init');
      if (data.user) setUser(data.user);
      setRefData(data.bootstrap);
      setInitialDashboard(data.dashboard);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to connect to ERP backend.');
    } finally {
      setBootLoading(false);
    }
  };

  useEffect(() => {
    void initWorkspace();
  }, []);

  const showAdminNav =
    can(user.role, 'manage_users') ||
    can(user.role, 'manage_categories_vat') ||
    can(user.role, 'view_audit_logs');

  const navGroups: Array<{
    group: string;
    items: Array<{ key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }>;
  }> = [
    {
      group: 'Overview',
      items: [{ key: 'dashboard', label: 'Financial Dashboard', icon: LayoutDashboard }],
    },
    {
      group: 'Accounts & Finance',
      items: [
        { key: 'income', label: 'Income Management', icon: ArrowDownLeft },
        { key: 'expenses', label: 'Expense Management', icon: ArrowUpRight },
        { key: 'coa', label: 'Chart of Accounts', icon: Layers },
        { key: 'journals', label: 'Journal Entries', icon: BookOpen },
        { key: 'reports', label: 'Financial Reports', icon: BarChart3 },
      ],
    },
    {
      group: 'Operations',
      items: [
        { key: 'site-orders', label: 'Site Orders', icon: Briefcase },
        { key: 'vat-calculator', label: 'KSA VAT Calculator', icon: Calculator },
      ],
    },
    ...(showAdminNav
      ? [
          {
            group: 'Governance',
            items: [{ key: 'admin' as NavKey, label: 'Users & Settings', icon: Settings }],
          },
        ]
      : []),
  ];

  const activeTitle =
    navGroups.flatMap((g) => g.items).find((i) => i.key === activeNav)?.label || 'Dashboard';

  const handleQuickAction = (
    action: 'add-income' | 'add-expense' | 'create-journal' | 'create-site-order'
  ) => {
    if (action === 'add-income') {
      setActiveNav('income');
      setIncomeTrigger((c) => c + 1);
    } else if (action === 'add-expense') {
      setActiveNav('expenses');
      setExpenseTrigger((c) => c + 1);
    } else if (action === 'create-journal') {
      setActiveNav('journals');
      setJournalTrigger((c) => c + 1);
    } else if (action === 'create-site-order') {
      setActiveNav('site-orders');
      setSiteOrderTrigger((c) => c + 1);
    }
  };

  const moduleFallback = (
    <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-500">
      Loading module...
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F6F9] text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#0B1F3A] text-white flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 no-print ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
          <div>
            <p className="text-sm font-bold tracking-tight text-white">COMPENIA ERP</p>
            <p className="text-xs text-slate-300 mt-0.5">Elite Kinetic Company</p>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navGroups.map((group) => (
            <div key={group.group}>
              <p className="px-3 mb-1.5 text-[11px] font-medium text-slate-400">
                {group.group}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setActiveNav(item.key);
                        setSidebarOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        active
                          ? 'bg-white text-[#0B1F3A]'
                          : 'text-slate-200 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="px-5 py-4 border-t border-white/10 text-[11px] text-slate-300 space-y-0.5">
          <p className="font-medium text-white truncate">{user.fullName}</p>
          <p className="text-slate-300 truncate">{user.role}</p>
          <p className="text-slate-400">SAR · Asia/Riyadh · DD-MM-YYYY</p>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded-md cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold text-[#0B1F3A] whitespace-nowrap">COMPENIA ERP</span>
                <span aria-hidden="true">/</span>
                <span className="truncate">Elite Kinetic Company</span>
                <span aria-hidden="true">/</span>
                <span className="text-slate-800 font-medium truncate">{activeTitle}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:block text-right text-xs">
              <span className="font-medium text-slate-900">{user.fullName}</span>
              <span className="text-slate-400 mx-1.5">·</span>
              <span className="text-slate-600">{user.role}</span>
            </div>
          </div>
        </header>

        {/* Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {workspaceError && (
            <div className="mb-4 p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-md flex items-center justify-between gap-3">
              <span>{workspaceError}</span>
              <button
                type="button"
                onClick={initWorkspace}
                className="font-semibold underline cursor-pointer whitespace-nowrap"
              >
                Retry Connection
              </button>
            </div>
          )}

          {activeNav === 'dashboard' && (
            <DashboardView
              userRole={user.role}
              initialData={initialDashboard}
              workspaceBooting={bootLoading}
              onNavigate={(t) => setActiveNav(t as NavKey)}
              onQuickAction={handleQuickAction}
            />
          )}

          <Suspense fallback={moduleFallback}>
            {activeNav === 'income' &&
              (refData ? (
                <IncomeModule
                  userRole={user.role}
                  defaultVatRate={refData.settings.defaultVatRate}
                  accounts={refData.chartOfAccounts}
                  categories={refData.categories}
                  siteOrders={refData.siteOrders}
                  openCreateTrigger={incomeTrigger}
                  prefill={incomePrefill}
                  onClearPrefill={() => setIncomePrefill(null)}
                  onDataChanged={loadReferenceData}
                />
              ) : (
                moduleFallback
              ))}

            {activeNav === 'expenses' &&
              (refData ? (
                <ExpenseModule
                  userRole={user.role}
                  defaultVatRate={refData.settings.defaultVatRate}
                  accounts={refData.chartOfAccounts}
                  categories={refData.categories}
                  siteOrders={refData.siteOrders}
                  openCreateTrigger={expenseTrigger}
                  prefill={expensePrefill}
                  onClearPrefill={() => setExpensePrefill(null)}
                  onDataChanged={loadReferenceData}
                />
              ) : (
                moduleFallback
              ))}

            {activeNav === 'coa' && (
              <ChartOfAccountsModule
                userRole={user.role}
                onDataChanged={loadReferenceData}
              />
            )}

            {activeNav === 'journals' &&
              (refData ? (
                <JournalModule
                  userRole={user.role}
                  accounts={refData.chartOfAccounts}
                  siteOrders={refData.siteOrders}
                  openCreateTrigger={journalTrigger}
                  onDataChanged={loadReferenceData}
                />
              ) : (
                moduleFallback
              ))}

            {activeNav === 'reports' &&
              (refData ? (
                <ReportsModule
                  userRole={user.role}
                  accounts={refData.chartOfAccounts}
                  siteOrders={refData.siteOrders}
                />
              ) : (
                moduleFallback
              ))}

            {activeNav === 'site-orders' &&
              (refData ? (
                <SiteOrdersModule
                  userRole={user.role}
                  defaultVatRate={refData.settings.defaultVatRate}
                  openCreateTrigger={siteOrderTrigger}
                  onDataChanged={loadReferenceData}
                />
              ) : (
                moduleFallback
              ))}

            {activeNav === 'vat-calculator' && (
              <VatCalculatorView
                userRole={user.role}
                defaultVatRate={refData?.settings.defaultVatRate ?? 15}
                onUseInIncome={(payload) => {
                  setIncomePrefill(payload);
                  setActiveNav('income');
                  setIncomeTrigger((c) => c + 1);
                }}
                onUseInExpense={(payload) => {
                  setExpensePrefill(payload);
                  setActiveNav('expenses');
                  setExpenseTrigger((c) => c + 1);
                }}
              />
            )}

            {activeNav === 'admin' &&
              (refData ? (
                <AdminModule
                  currentUser={user}
                  accounts={refData.chartOfAccounts}
                  categories={refData.categories}
                  settings={refData.settings}
                  onDataChanged={loadReferenceData}
                />
              ) : (
                moduleFallback
              ))}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
