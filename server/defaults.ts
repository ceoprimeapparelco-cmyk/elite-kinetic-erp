import type { CategoryItem, ChartAccount, ErpDatabase, ErpSettings } from '../src/types/erp.ts';

export function createDefaultSettings(): ErpSettings {
  return {
    companyName: 'Elite Kinetic Company',
    productName: 'Compenia ERP',
    currency: 'SAR',
    timezone: 'Asia/Riyadh',
    dateFormat: 'DD-MM-YYYY',
    defaultVatRate: 15,
    vatRegistrationNumber: '',
    fiscalYearStartMonth: 1,
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultChartOfAccounts(): ChartAccount[] {
  const now = new Date().toISOString();
  const base = (
    id: string,
    code: string,
    name: string,
    classification: ChartAccount['classification'],
    subType: ChartAccount['subType'],
    description: string,
    isSystem = true
  ): ChartAccount => ({
    id,
    code,
    name,
    classification,
    subType,
    description,
    isActive: true,
    isSystem,
    createdAt: now,
    updatedAt: now,
  });

  return [
    // Assets
    base('COA-1010', '1010', 'Cash in Hand', 'Assets', 'Cash', 'Petty cash and physical cash registers'),
    base('COA-1020', '1020', 'Bank Accounts', 'Assets', 'Bank', 'Corporate operating bank accounts (SAR)'),
    base('COA-1100', '1100', 'Accounts Receivable', 'Assets', 'Receivable', 'Client receivables and invoiced balances'),
    base('COA-1200', '1200', 'Input VAT Recoverable', 'Assets', 'InputVAT', 'Eligible recoverable VAT on ZATCA tax invoices'),
    base('COA-1300', '1300', 'Other Current Assets', 'Assets', 'OtherAsset', 'Prepayments, deposits, and short-term assets'),

    // Liabilities
    base('COA-2010', '2010', 'Accounts Payable', 'Liabilities', 'Payable', 'Supplier and contractor payables'),
    base('COA-2100', '2100', 'Output VAT Payable', 'Liabilities', 'OutputVAT', 'VAT collected on taxable supplies due to ZATCA'),
    base('COA-2200', '2200', 'Accrued Expenses', 'Liabilities', 'OtherLiability', 'Accrued operating and project obligations'),
    base('COA-2300', '2300', 'Other Liabilities', 'Liabilities', 'OtherLiability', 'Other current and non-current liabilities'),

    // Equity
    base('COA-3010', '3010', "Owner's Capital", 'Equity', 'Capital', 'Paid-in share capital for Elite Kinetic Company'),
    base('COA-3020', '3020', 'Retained Earnings', 'Equity', 'RetainedEarnings', 'Accumulated undistributed earnings'),

    // Revenue
    base('COA-4010', '4010', 'Service Revenue', 'Revenue', 'Revenue', 'Technical and engineering service revenue'),
    base('COA-4020', '4020', 'Project Revenue', 'Revenue', 'Revenue', 'Site order and contracting project revenue'),
    base('COA-4030', '4030', 'Other Income', 'Revenue', 'Revenue', 'Miscellaneous and non-operating income'),

    // Expenses
    base('COA-5010', '5010', 'Salaries and Wages', 'Expenses', 'Expense', 'Staff compensation and allowances'),
    base('COA-5020', '5020', 'Rent', 'Expenses', 'Expense', 'Office and site facility lease expenses'),
    base('COA-5030', '5030', 'Utilities', 'Expenses', 'Expense', 'Electricity, water, internet, and telecom'),
    base('COA-5040', '5040', 'Transportation', 'Expenses', 'Expense', 'Logistics, freight, and staff transport'),
    base('COA-5050', '5050', 'Fuel', 'Expenses', 'Expense', 'Site generator and vehicle fuel'),
    base('COA-5060', '5060', 'Site Expenses', 'Expenses', 'Expense', 'Direct project and field site operating costs'),
    base('COA-5070', '5070', 'Maintenance', 'Expenses', 'Expense', 'Equipment and facility repair and upkeep'),
    base('COA-5080', '5080', 'Other Expenses', 'Expenses', 'Expense', 'Equipment, marketing, professional fees, and misc'),
  ];
}

export function createDefaultCategories(): CategoryItem[] {
  return [
    // Income categories
    { id: 'CAT-INC-1', type: 'income', name: 'Project Revenue', defaultAccountId: 'COA-4020', isActive: true },
    { id: 'CAT-INC-2', type: 'income', name: 'Service Revenue', defaultAccountId: 'COA-4010', isActive: true },
    { id: 'CAT-INC-3', type: 'income', name: 'Consulting & Supervision', defaultAccountId: 'COA-4010', isActive: true },
    { id: 'CAT-INC-4', type: 'income', name: 'Other Income', defaultAccountId: 'COA-4030', isActive: true },

    // Suggested Expense categories from specification
    { id: 'CAT-EXP-1', type: 'expense', name: 'Salaries', defaultAccountId: 'COA-5010', isActive: true },
    { id: 'CAT-EXP-2', type: 'expense', name: 'Office Rent', defaultAccountId: 'COA-5020', isActive: true },
    { id: 'CAT-EXP-3', type: 'expense', name: 'Utilities', defaultAccountId: 'COA-5030', isActive: true },
    { id: 'CAT-EXP-4', type: 'expense', name: 'Transportation', defaultAccountId: 'COA-5040', isActive: true },
    { id: 'CAT-EXP-5', type: 'expense', name: 'Fuel', defaultAccountId: 'COA-5050', isActive: true },
    { id: 'CAT-EXP-6', type: 'expense', name: 'Accommodation', defaultAccountId: 'COA-5060', isActive: true },
    { id: 'CAT-EXP-7', type: 'expense', name: 'Site Expenses', defaultAccountId: 'COA-5060', isActive: true },
    { id: 'CAT-EXP-8', type: 'expense', name: 'Equipment', defaultAccountId: 'COA-5070', isActive: true },
    { id: 'CAT-EXP-9', type: 'expense', name: 'Maintenance', defaultAccountId: 'COA-5070', isActive: true },
    { id: 'CAT-EXP-10', type: 'expense', name: 'Marketing', defaultAccountId: 'COA-5080', isActive: true },
    { id: 'CAT-EXP-11', type: 'expense', name: 'Professional Fees', defaultAccountId: 'COA-5080', isActive: true },
    { id: 'CAT-EXP-12', type: 'expense', name: 'Miscellaneous', defaultAccountId: 'COA-5080', isActive: true },
  ];
}

export function createEmptyDatabase(): ErpDatabase {
  return {
    users: [],
    chartOfAccounts: createDefaultChartOfAccounts(),
    categories: createDefaultCategories(),
    incomes: [],
    expenses: [],
    journals: [],
    siteOrders: [],
    auditLogs: [],
    settings: createDefaultSettings(),
    counters: {
      siteOrderSeq: 0,
      incomeSeq: 0,
      expenseSeq: 0,
      journalSeq: 0,
    },
  };
}
