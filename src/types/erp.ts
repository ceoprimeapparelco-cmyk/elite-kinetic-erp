export type UserRole =
  | 'Super Administrator'
  | 'Finance Manager'
  | 'Accountant'
  | 'Viewer';

export type AccountClassification =
  | 'Assets'
  | 'Liabilities'
  | 'Equity'
  | 'Revenue'
  | 'Expenses';

export type AccountSubType =
  | 'Cash'
  | 'Bank'
  | 'Receivable'
  | 'InputVAT'
  | 'OtherAsset'
  | 'Payable'
  | 'OutputVAT'
  | 'OtherLiability'
  | 'Capital'
  | 'RetainedEarnings'
  | 'Revenue'
  | 'Expense';

export type PaymentMethod = 'Cash' | 'Bank Transfer' | 'Cheque' | 'Other';

export type VatTreatment =
  | 'Standard Rated (15%)'
  | 'Zero Rated (0%)'
  | 'Exempt'
  | 'Out of Scope';

export type VatRecoverability = 'Recoverable' | 'Non-Recoverable' | 'Not Applicable';

export type TransactionStatus = 'Draft' | 'Pending Approval' | 'Posted' | 'Cancelled';

export type JournalStatus = 'Draft' | 'Pending Approval' | 'Posted' | 'Reversed';

export type SiteOrderStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Approved'
  | 'In Progress'
  | 'Completed'
  | 'Cancelled';

export interface UserRecord {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafeUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChartAccount {
  id: string;
  code: string;
  name: string;
  classification: AccountClassification;
  subType: AccountSubType;
  description: string;
  isActive: boolean;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryItem {
  id: string;
  type: 'income' | 'expense';
  name: string;
  defaultAccountId: string;
  isActive: boolean;
}

export interface AttachmentMeta {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface IncomeRecord {
  id: string; // INC-2026-0001
  date: string; // YYYY-MM-DD
  category: string;
  revenueAccountId: string;
  customerName: string;
  description: string;
  referenceNumber: string;
  siteOrderNumber: string; // optional EK-SO-XXXX
  paymentMethod: PaymentMethod;
  bankCashAccountId: string;
  amountBeforeVat: number;
  vatTreatment: VatTreatment;
  vatRate: number;
  vatAmount: number;
  totalAmount: number;
  attachment: AttachmentMeta | null;
  notes: string;
  createdBy: string;
  createdByName: string;
  status: TransactionStatus;
  linkedJournalId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseRecord {
  id: string; // EXP-2026-0001
  date: string; // YYYY-MM-DD
  category: string;
  expenseAccountId: string;
  vendorName: string;
  description: string;
  referenceNumber: string;
  siteOrderNumber: string; // optional EK-SO-XXXX
  paymentMethod: PaymentMethod;
  bankCashAccountId: string;
  amountBeforeVat: number;
  vatTreatment: VatTreatment;
  vatRate: number;
  vatAmount: number;
  vatRecoverability: VatRecoverability;
  supportingInvoiceRef: string;
  totalAmount: number;
  attachment: AttachmentMeta | null;
  notes: string;
  createdBy: string;
  createdByName: string;
  status: TransactionStatus;
  linkedJournalId: string;
  createdAt: string;
  updatedAt: string;
}

export interface JournalLine {
  id: string;
  journalId: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  description: string;
  debit: number;
  credit: number;
}

export interface JournalEntry {
  id: string; // JE-2026-0001
  journalNumber: string;
  date: string; // YYYY-MM-DD
  referenceNumber: string;
  narration: string;
  sourceType: 'Manual' | 'Income' | 'Expense' | 'Reversal';
  sourceId: string;
  siteOrderNumber: string;
  totalDebit: number;
  totalCredit: number;
  attachment: AttachmentMeta | null;
  createdBy: string;
  createdByName: string;
  approvedBy: string;
  approvedAt: string;
  status: JournalStatus;
  reversedByJournalId: string;
  reversesJournalId: string;
  lines: JournalLine[];
  createdAt: string;
  updatedAt: string;
}

export interface SiteOrder {
  siteOrderNumber: string; // EK-SO-0001
  orderDate: string; // YYYY-MM-DD
  clientName: string;
  projectName: string;
  siteLocation: string;
  projectDescription: string;
  workDescription: string;
  orderAmount: number;
  vatApplicability: VatTreatment;
  vatRate: number;
  vatAmount: number;
  totalOrderAmount: number;
  expectedStartDate: string;
  expectedCompletionDate: string;
  projectManager: string;
  notes: string;
  attachment: AttachmentMeta | null;
  status: SiteOrderStatus;
  createdBy: string;
  createdByName: string;
  approvedBy: string;
  approvedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  timestamp: string; // ISO UTC
  userId: string;
  userName: string;
  userRole: UserRole | 'System';
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}

export interface ErpSettings {
  companyName: string;
  productName: string;
  currency: string;
  timezone: string;
  dateFormat: string;
  defaultVatRate: number;
  vatRegistrationNumber: string;
  fiscalYearStartMonth: number;
  updatedAt: string;
}

export interface CountersState {
  siteOrderSeq: number;
  incomeSeq: number;
  expenseSeq: number;
  journalSeq: number;
}

export interface ErpDatabase {
  users: UserRecord[];
  chartOfAccounts: ChartAccount[];
  categories: CategoryItem[];
  incomes: IncomeRecord[];
  expenses: ExpenseRecord[];
  journals: JournalEntry[];
  siteOrders: SiteOrder[];
  auditLogs: AuditLog[];
  settings: ErpSettings;
  counters: CountersState;
}

export interface DashboardSummary {
  kpis: {
    totalIncome: number;
    totalExpenses: number;
    netProfit: number;
    totalCashInflow: number;
    totalCashOutflow: number;
    totalVatCollected: number;
    totalVatPaid: number;
    eligibleInputVat: number;
    netVatPayable: number;
  };
  monthlySeries: Array<{
    month: string; // YYYY-MM
    label: string; // MMM YYYY
    income: number;
    expenses: number;
    profit: number;
    vatCollected: number;
    vatPaid: number;
    eligibleInputVat: number;
    netVat: number;
  }>;
  incomeByCategory: Array<{ category: string; amount: number; count: number }>;
  expenseByCategory: Array<{ category: string; amount: number; count: number }>;
  recentTransactions: Array<{
    id: string;
    type: 'Income' | 'Expense';
    date: string;
    party: string;
    category: string;
    totalAmount: number;
    status: TransactionStatus;
    siteOrderNumber: string;
  }>;
  recentJournals: JournalEntry[];
  recentSiteOrders: SiteOrder[];
  availableYears: string[];
}

export interface SiteFinancialSummary {
  siteOrderNumber: string;
  originalOrderValue: number;
  originalVatAmount: number;
  totalOrderValue: number;
  incomeReceivedExVat: number;
  incomeReceivedTotal: number;
  outstandingAmount: number;
  totalExpensesExVat: number;
  totalExpensesTotal: number;
  vatCollected: number;
  vatPaid: number;
  recoverableInputVat: number;
  netProjectProfitability: number;
  linkedIncomes: IncomeRecord[];
  linkedExpenses: ExpenseRecord[];
}
