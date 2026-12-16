import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Briefcase,
  Calculator,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import type {
  CategoryItem,
  ChartAccount,
  ErpSettings,
  SafeUser,
  SiteOrder,
} from './types/erp';
import { apiRequest, can, setAuthToken } from './utils/api';
import { AdminModule } from './components/AdminModule';
import { ChartOfAccountsModule } from './components/ChartOfAccountsModule';
import { DashboardView } from './components/DashboardView';
import { ExpenseModule } from './components/ExpenseModule';
import { IncomeModule, type PrefillTransactionPayload } from './components/IncomeModule';
import { JournalModule } from './components/JournalModule';
import { LoginScreen } from './components/LoginScreen';
import { ReportsModule } from './components/ReportsModule';
import { SiteOrdersModule } from './components/SiteOrdersModule';
import { VatCalculatorView } from './components/VatCalculatorView';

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

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState(false);
  const [user, setUser] = useState<SafeUser | null>(null);

  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [refData, setRefData] = useState<BootstrapData | null>(null);

  // Quick-action & VAT calculator handoff triggers
  const [incomeTrigger, setIncomeTrigger] = useState(0);
  const [expenseTrigger, setExpenseTrigger] = useState(0);
  const [journalTrigger, setJournalTrigger] = useState(0);
  const [siteOrderTrigger, setSiteOrderTrigger] = useState(0);
  const [incomePrefill, setIncomePrefill] = useState<PrefillTransactionPayload | null>(null);
  const [expensePrefill, setExpensePrefill] = useState<PrefillTransactionPayload | null>(null);

  const checkBootstrap = async () => {
    setBootLoading(true);
    try {
      const status = await apiRequest<{
        needsInitialSetup: boolean;
        envPasscodeConfigured: boolean;
      }>('/api/auth/bootstrap-status');
      setNeedsInitialSetup(status.needsInitialSetup);
      setEnvPasscodeConfigured(status.envPasscodeConfigured);
    } finally {
      setBootLoading(false);
    }
  };

  const loadReferenceData = async () => {
    try {
      const data = await apiRequest<BootstrapData>('/api/bootstrap-data');
      setRefData(data);
    } catch {
      // handled when authenticated
    }
  };

  useEffect(() => {
    void checkBootstrap();
  }, []);

  useEffect(() => {
    if (user) {
      void loadReferenceData();
    }
  }, [user]);

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setRefData(null);
    setActiveNav('dashboard');
    void checkBootstrap();
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-[#0B1F3A] flex items-center justify-center text-white text-sm">
        Initializing Compenia ERP...
      </div>
    );
  }

  if (!user) {
    return (
      <LoginScreen
        needsInitialSetup={needsInitialSetup}
        envPasscodeConfigured={envPasscodeConfigured}
        onAuthenticated={(u) => {
          setUser(u);
          setNeedsInitialSetup(false);
        }}
      />
    );
  }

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
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-[#0B1F3A] bg-white hover:bg-slate-50 border border-slate-300 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        {/* Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeNav === 'dashboard' && (
            <DashboardView
              userRole={user.role}
              onNavigate={(t) => setActiveNav(t as NavKey)}
              onQuickAction={handleQuickAction}
            />
          )}

          {activeNav === 'income' && refData && (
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
          )}

          {activeNav === 'expenses' && refData && (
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
          )}

          {activeNav === 'coa' && (
            <ChartOfAccountsModule
              userRole={user.role}
              onDataChanged={loadReferenceData}
            />
          )}

          {activeNav === 'journals' && refData && (
            <JournalModule
              userRole={user.role}
              accounts={refData.chartOfAccounts}
              siteOrders={refData.siteOrders}
              openCreateTrigger={journalTrigger}
              onDataChanged={loadReferenceData}
            />
          )}

          {activeNav === 'reports' && refData && (
            <ReportsModule
              userRole={user.role}
              accounts={refData.chartOfAccounts}
              siteOrders={refData.siteOrders}
            />
          )}

          {activeNav === 'site-orders' && refData && (
            <SiteOrdersModule
              userRole={user.role}
              defaultVatRate={refData.settings.defaultVatRate}
              openCreateTrigger={siteOrderTrigger}
              onDataChanged={loadReferenceData}
            />
          )}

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

          {activeNav === 'admin' && refData && (
            <AdminModule
              currentUser={user}
              accounts={refData.chartOfAccounts}
              categories={refData.categories}
              settings={refData.settings}
              onDataChanged={loadReferenceData}
            />
          )}
        </main>
      </div>
    </div>
  );
}
