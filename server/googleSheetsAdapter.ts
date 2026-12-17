import { google } from 'googleapis';
import type {
  AuditLog,
  CategoryItem,
  ChartAccount,
  CountersState,
  ErpDatabase,
  ErpSettings,
  ExpenseRecord,
  IncomeRecord,
  JournalEntry,
  JournalLine,
  SiteOrder,
  UserRecord,
} from '../src/types/erp.ts';

const SHEET_TABS = {
  Users: ['id', 'email', 'fullName', 'role', 'isActive', 'passwordHash', 'passwordSalt', 'createdAt', 'updatedAt'],
  ChartOfAccounts: ['id', 'code', 'name', 'classification', 'subType', 'description', 'isActive', 'isSystem', 'createdAt', 'updatedAt'],
  Categories: ['id', 'type', 'name', 'defaultAccountId', 'isActive'],
  Income: [
    'id', 'date', 'category', 'revenueAccountId', 'customerName', 'description',
    'referenceNumber', 'siteOrderNumber', 'paymentMethod', 'bankCashAccountId',
    'amountBeforeVat', 'vatTreatment', 'vatRate', 'vatAmount', 'totalAmount',
    'attachmentJson', 'notes', 'createdBy', 'createdByName', 'status', 'linkedJournalId', 'createdAt', 'updatedAt',
  ],
  Expenses: [
    'id', 'date', 'category', 'expenseAccountId', 'vendorName', 'description',
    'referenceNumber', 'siteOrderNumber', 'paymentMethod', 'bankCashAccountId',
    'amountBeforeVat', 'vatTreatment', 'vatRate', 'vatAmount', 'vatRecoverability',
    'supportingInvoiceRef', 'totalAmount', 'attachmentJson', 'notes', 'createdBy',
    'createdByName', 'status', 'linkedJournalId', 'createdAt', 'updatedAt',
  ],
  JournalEntries: [
    'id', 'journalNumber', 'date', 'referenceNumber', 'narration', 'sourceType',
    'sourceId', 'siteOrderNumber', 'totalDebit', 'totalCredit', 'attachmentJson',
    'createdBy', 'createdByName', 'approvedBy', 'approvedAt', 'status',
    'reversedByJournalId', 'reversesJournalId', 'createdAt', 'updatedAt',
  ],
  JournalLines: ['id', 'journalId', 'accountId', 'accountCode', 'accountName', 'description', 'debit', 'credit'],
  SiteOrders: [
    'siteOrderNumber', 'orderDate', 'clientName', 'projectName', 'siteLocation',
    'projectDescription', 'workDescription', 'orderAmount', 'vatApplicability',
    'vatRate', 'vatAmount', 'totalOrderAmount', 'expectedStartDate',
    'expectedCompletionDate', 'projectManager', 'notes', 'attachmentJson',
    'status', 'createdBy', 'createdByName', 'approvedBy', 'approvedAt', 'createdAt', 'updatedAt',
  ],
  AuditLogs: ['id', 'timestamp', 'userId', 'userName', 'userRole', 'action', 'entityType', 'entityId', 'details'],
  Settings: ['key', 'value'],
  Counters: ['key', 'value'],
} as const;

export interface GoogleSheetsStatus {
  configured: boolean;
  authMode: 'Service Account Secrets' | 'Application Default Credentials (ADC)' | 'Not Configured';
  spreadsheetIdMasked: string;
  connected: boolean;
  spreadsheetTitle?: string;
  lastSyncedAt?: string;
  error?: string;
}

export function getConfiguredSpreadsheetId(): string {
  const raw = (process.env.GOOGLE_SHEETS_ID || process.env.GOOGLE_SPREADSHEET_ID || '').trim();
  if (!raw) return '';
  const urlMatch = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return urlMatch ? urlMatch[1] : raw;
}

function getSpreadsheetId(): string {
  return getConfiguredSpreadsheetId();
}

function normalizePrivateKey(raw: string): string {
  let key = raw.trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
}

function getServiceAccountCredentials(): {
  client_email: string;
  private_key: string;
  project_id?: string;
} | null {
  const clientEmail = (process.env.GOOGLE_CLIENT_EMAIL || '').trim();
  const rawPrivateKey = process.env.GOOGLE_PRIVATE_KEY || '';
  if (!clientEmail || !rawPrivateKey.trim()) return null;
  const projectId = (process.env.GOOGLE_PROJECT_ID || '').trim();
  return {
    client_email: clientEmail,
    private_key: normalizePrivateKey(rawPrivateKey),
    ...(projectId ? { project_id: projectId } : {}),
  };
}

let cachedClientKey = '';
let cachedSheetsInstance: ReturnType<typeof google.sheets> | null = null;
let schemaVerifiedSpreadsheetId: string | null = null;
let schemaInflight: Promise<void> | null = null;

async function getSheetsClient() {
  const credentials = getServiceAccountCredentials();
  const key = credentials ? `${credentials.client_email}|${credentials.project_id || ''}` : 'ADC';
  if (cachedSheetsInstance && cachedClientKey === key) {
    return cachedSheetsInstance;
  }
  const auth = credentials
    ? new google.auth.GoogleAuth({
        credentials,
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      })
    : new google.auth.GoogleAuth({
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      });
  cachedSheetsInstance = google.sheets({ version: 'v4', auth });
  cachedClientKey = key;
  return cachedSheetsInstance;
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function testGoogleSheetsConnection(): Promise<GoogleSheetsStatus> {
  const spreadsheetId = getSpreadsheetId();
  const hasExplicitCreds = Boolean(getServiceAccountCredentials());
  const authMode: GoogleSheetsStatus['authMode'] = hasExplicitCreds
    ? 'Service Account Secrets'
    : spreadsheetId
      ? 'Application Default Credentials (ADC)'
      : 'Not Configured';

  if (!spreadsheetId) {
    return {
      configured: false,
      authMode,
      spreadsheetIdMasked: '',
      connected: false,
      error: 'GOOGLE_SHEETS_ID environment secret is not set.',
    };
  }
  const masked =
    spreadsheetId.length > 10
      ? `${spreadsheetId.slice(0, 6)}...${spreadsheetId.slice(-4)}`
      : spreadsheetId;

  try {
    const sheets = await getSheetsClient();
    const meta = await sheets.spreadsheets.get({ spreadsheetId });
    return {
      configured: true,
      authMode,
      spreadsheetIdMasked: masked,
      connected: true,
      spreadsheetTitle: meta.data.properties?.title || 'Elite Kinetic Company ERP',
      lastSyncedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      configured: true,
      authMode,
      spreadsheetIdMasked: masked,
      connected: false,
      error: err instanceof Error ? err.message : 'Unable to authenticate with Google Sheets.',
    };
  }
}

export async function ensureSpreadsheetSchema(force = false): Promise<void> {
  const spreadsheetId = getSpreadsheetId();
  if (!spreadsheetId) return;
  if (!force && schemaVerifiedSpreadsheetId === spreadsheetId) return;
  if (schemaInflight) return schemaInflight;

  schemaInflight = (async () => {
    const sheets = await getSheetsClient();
    const meta = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: 'sheets.properties.title',
    });
    const existingTitles = new Set(
      (meta.data.sheets || []).map((s) => s.properties?.title).filter((t): t is string => Boolean(t))
    );

    const requests: Array<{ addSheet: { properties: { title: string } } }> = [];
    for (const title of Object.keys(SHEET_TABS)) {
      if (!existingTitles.has(title)) {
        requests.push({ addSheet: { properties: { title } } });
      }
    }

    if (requests.length > 0) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests },
      });
    }

    const tabEntries = Object.entries(SHEET_TABS);
    const headerBatch = await sheets.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges: tabEntries.map(([title]) => `${title}!A1:Z1`),
    });
    const valueRanges = headerBatch.data.valueRanges || [];

    const missingHeaders: Array<{ range: string; values: string[][] }> = [];
    tabEntries.forEach(([title, headers], idx) => {
      const firstRow = valueRanges[idx]?.values?.[0] || [];
      if (firstRow.length === 0) {
        missingHeaders.push({
          range: `${title}!A1`,
          values: [[...headers]],
        });
      }
    });

    if (missingHeaders.length > 0) {
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'RAW',
          data: missingHeaders,
        },
      });
    }

    schemaVerifiedSpreadsheetId = spreadsheetId;
  })();

  try {
    await schemaInflight;
  } finally {
    schemaInflight = null;
  }
}

export async function readDatabaseFromGoogleSheets(): Promise<ErpDatabase | null> {
  const spreadsheetId = getSpreadsheetId();
  if (!spreadsheetId) return null;

  if (schemaVerifiedSpreadsheetId !== spreadsheetId) {
    await ensureSpreadsheetSchema();
  }
  const sheets = await getSheetsClient();
  const ranges = Object.keys(SHEET_TABS).map((tab) => `${tab}!A2:Z`);
  let batch;
  try {
    batch = await sheets.spreadsheets.values.batchGet({ spreadsheetId, ranges });
  } catch (err) {
    // If a tab was externally deleted/renamed, re-verify schema once and retry
    schemaVerifiedSpreadsheetId = null;
    await ensureSpreadsheetSchema(true);
    batch = await sheets.spreadsheets.values.batchGet({ spreadsheetId, ranges });
  }
  const valueRanges = batch.data.valueRanges || [];

  const rowsByTab = new Map<string, string[][]>();
  Object.keys(SHEET_TABS).forEach((tab, idx) => {
    rowsByTab.set(tab, (valueRanges[idx]?.values as string[][] | undefined) || []);
  });

  const users: UserRecord[] = (rowsByTab.get('Users') || [])
    .filter((r) => r[0])
    .map((r) => ({
      id: r[0],
      email: r[1] || '',
      fullName: r[2] || '',
      role: (r[3] as UserRecord['role']) || 'Viewer',
      isActive: r[4] !== 'false',
      passwordHash: r[5] || '',
      passwordSalt: r[6] || '',
      createdAt: r[7] || '',
      updatedAt: r[8] || '',
    }));

  const chartOfAccounts: ChartAccount[] = (rowsByTab.get('ChartOfAccounts') || [])
    .filter((r) => r[0])
    .map((r) => ({
      id: r[0],
      code: r[1] || '',
      name: r[2] || '',
      classification: (r[3] as ChartAccount['classification']) || 'Assets',
      subType: (r[4] as ChartAccount['subType']) || 'OtherAsset',
      description: r[5] || '',
      isActive: r[6] !== 'false',
      isSystem: r[7] === 'true',
      createdAt: r[8] || '',
      updatedAt: r[9] || '',
    }));

  const categories: CategoryItem[] = (rowsByTab.get('Categories') || [])
    .filter((r) => r[0])
    .map((r) => ({
      id: r[0],
      type: (r[1] as CategoryItem['type']) || 'expense',
      name: r[2] || '',
      defaultAccountId: r[3] || '',
      isActive: r[4] !== 'false',
    }));

  const incomes: IncomeRecord[] = (rowsByTab.get('Income') || [])
    .filter((r) => r[0])
    .map((r) => ({
      id: r[0],
      date: r[1] || '',
      category: r[2] || '',
      revenueAccountId: r[3] || '',
      customerName: r[4] || '',
      description: r[5] || '',
      referenceNumber: r[6] || '',
      siteOrderNumber: r[7] || '',
      paymentMethod: (r[8] as IncomeRecord['paymentMethod']) || 'Bank Transfer',
      bankCashAccountId: r[9] || '',
      amountBeforeVat: Number(r[10] || 0),
      vatTreatment: (r[11] as IncomeRecord['vatTreatment']) || 'Standard Rated (15%)',
      vatRate: Number(r[12] || 0),
      vatAmount: Number(r[13] || 0),
      totalAmount: Number(r[14] || 0),
      attachment: safeJsonParse(r[15], null),
      notes: r[16] || '',
      createdBy: r[17] || '',
      createdByName: r[18] || '',
      status: (r[19] as IncomeRecord['status']) || 'Draft',
      linkedJournalId: r[20] || '',
      createdAt: r[21] || '',
      updatedAt: r[22] || '',
    }));

  const expenses: ExpenseRecord[] = (rowsByTab.get('Expenses') || [])
    .filter((r) => r[0])
    .map((r) => ({
      id: r[0],
      date: r[1] || '',
      category: r[2] || '',
      expenseAccountId: r[3] || '',
      vendorName: r[4] || '',
      description: r[5] || '',
      referenceNumber: r[6] || '',
      siteOrderNumber: r[7] || '',
      paymentMethod: (r[8] as ExpenseRecord['paymentMethod']) || 'Bank Transfer',
      bankCashAccountId: r[9] || '',
      amountBeforeVat: Number(r[10] || 0),
      vatTreatment: (r[11] as ExpenseRecord['vatTreatment']) || 'Standard Rated (15%)',
      vatRate: Number(r[12] || 0),
      vatAmount: Number(r[13] || 0),
      vatRecoverability: (r[14] as ExpenseRecord['vatRecoverability']) || 'Recoverable',
      supportingInvoiceRef: r[15] || '',
      totalAmount: Number(r[16] || 0),
      attachment: safeJsonParse(r[17], null),
      notes: r[18] || '',
      createdBy: r[19] || '',
      createdByName: r[20] || '',
      status: (r[21] as ExpenseRecord['status']) || 'Draft',
      linkedJournalId: r[22] || '',
      createdAt: r[23] || '',
      updatedAt: r[24] || '',
    }));

  const linesByJournal = new Map<string, JournalLine[]>();
  for (const r of rowsByTab.get('JournalLines') || []) {
    if (!r[0] || !r[1]) continue;
    const line: JournalLine = {
      id: r[0],
      journalId: r[1],
      accountId: r[2] || '',
      accountCode: r[3] || '',
      accountName: r[4] || '',
      description: r[5] || '',
      debit: Number(r[6] || 0),
      credit: Number(r[7] || 0),
    };
    const arr = linesByJournal.get(line.journalId) || [];
    arr.push(line);
    linesByJournal.set(line.journalId, arr);
  }

  const journals: JournalEntry[] = (rowsByTab.get('JournalEntries') || [])
    .filter((r) => r[0])
    .map((r) => ({
      id: r[0],
      journalNumber: r[1] || r[0],
      date: r[2] || '',
      referenceNumber: r[3] || '',
      narration: r[4] || '',
      sourceType: (r[5] as JournalEntry['sourceType']) || 'Manual',
      sourceId: r[6] || '',
      siteOrderNumber: r[7] || '',
      totalDebit: Number(r[8] || 0),
      totalCredit: Number(r[9] || 0),
      attachment: safeJsonParse(r[10], null),
      createdBy: r[11] || '',
      createdByName: r[12] || '',
      approvedBy: r[13] || '',
      approvedAt: r[14] || '',
      status: (r[15] as JournalEntry['status']) || 'Draft',
      reversedByJournalId: r[16] || '',
      reversesJournalId: r[17] || '',
      lines: linesByJournal.get(r[0]) || [],
      createdAt: r[18] || '',
      updatedAt: r[19] || '',
    }));

  const siteOrders: SiteOrder[] = (rowsByTab.get('SiteOrders') || [])
    .filter((r) => r[0])
    .map((r) => ({
      siteOrderNumber: r[0],
      orderDate: r[1] || '',
      clientName: r[2] || '',
      projectName: r[3] || '',
      siteLocation: r[4] || '',
      projectDescription: r[5] || '',
      workDescription: r[6] || '',
      orderAmount: Number(r[7] || 0),
      vatApplicability: (r[8] as SiteOrder['vatApplicability']) || 'Standard Rated (15%)',
      vatRate: Number(r[9] || 0),
      vatAmount: Number(r[10] || 0),
      totalOrderAmount: Number(r[11] || 0),
      expectedStartDate: r[12] || '',
      expectedCompletionDate: r[13] || '',
      projectManager: r[14] || '',
      notes: r[15] || '',
      attachment: safeJsonParse(r[16], null),
      status: (r[17] as SiteOrder['status']) || 'Draft',
      createdBy: r[18] || '',
      createdByName: r[19] || '',
      approvedBy: r[20] || '',
      approvedAt: r[21] || '',
      createdAt: r[22] || '',
      updatedAt: r[23] || '',
    }));

  const auditLogs: AuditLog[] = (rowsByTab.get('AuditLogs') || [])
    .filter((r) => r[0])
    .map((r) => ({
      id: r[0],
      timestamp: r[1] || '',
      userId: r[2] || '',
      userName: r[3] || '',
      userRole: (r[4] as AuditLog['userRole']) || 'System',
      action: r[5] || '',
      entityType: r[6] || '',
      entityId: r[7] || '',
      details: r[8] || '',
    }));

  const settingsRow = (rowsByTab.get('Settings') || []).find((r) => r[0] === 'settings_json');
  const countersRow = (rowsByTab.get('Counters') || []).find((r) => r[0] === 'counters_json');

  const settings = safeJsonParse<ErpSettings>(settingsRow?.[1], {
    companyName: 'Elite Kinetic Company',
    productName: 'Compenia ERP',
    currency: 'SAR',
    timezone: 'Asia/Riyadh',
    dateFormat: 'DD-MM-YYYY',
    defaultVatRate: 15,
    vatRegistrationNumber: '',
    fiscalYearStartMonth: 1,
    updatedAt: new Date().toISOString(),
  });

  const counters = safeJsonParse<CountersState>(countersRow?.[1], {
    siteOrderSeq: 0,
    incomeSeq: 0,
    expenseSeq: 0,
    journalSeq: 0,
  });

  return {
    users,
    chartOfAccounts,
    categories,
    incomes,
    expenses,
    journals,
    siteOrders,
    auditLogs,
    settings,
    counters,
  };
}

export async function writeDatabaseToGoogleSheets(db: ErpDatabase): Promise<void> {
  const spreadsheetId = getSpreadsheetId();
  if (!spreadsheetId) return;

  if (schemaVerifiedSpreadsheetId !== spreadsheetId) {
    await ensureSpreadsheetSchema();
  }
  const sheets = await getSheetsClient();

  const allLines: JournalLine[] = db.journals.flatMap((j) => j.lines);

  const tabPayloads: Array<{ tab: keyof typeof SHEET_TABS; rows: (string | number | boolean)[][] }> = [
    {
      tab: 'Users',
      rows: db.users.map((u) => [
        u.id, u.email, u.fullName, u.role, String(u.isActive), u.passwordHash, u.passwordSalt, u.createdAt, u.updatedAt,
      ]),
    },
    {
      tab: 'ChartOfAccounts',
      rows: db.chartOfAccounts.map((a) => [
        a.id, a.code, a.name, a.classification, a.subType, a.description, String(a.isActive), String(a.isSystem), a.createdAt, a.updatedAt,
      ]),
    },
    {
      tab: 'Categories',
      rows: db.categories.map((c) => [c.id, c.type, c.name, c.defaultAccountId, String(c.isActive)]),
    },
    {
      tab: 'Income',
      rows: db.incomes.map((i) => [
        i.id, i.date, i.category, i.revenueAccountId, i.customerName, i.description,
        i.referenceNumber, i.siteOrderNumber, i.paymentMethod, i.bankCashAccountId,
        i.amountBeforeVat, i.vatTreatment, i.vatRate, i.vatAmount, i.totalAmount,
        i.attachment ? JSON.stringify({ ...i.attachment, dataUrl: '' }) : '',
        i.notes, i.createdBy, i.createdByName, i.status, i.linkedJournalId, i.createdAt, i.updatedAt,
      ]),
    },
    {
      tab: 'Expenses',
      rows: db.expenses.map((e) => [
        e.id, e.date, e.category, e.expenseAccountId, e.vendorName, e.description,
        e.referenceNumber, e.siteOrderNumber, e.paymentMethod, e.bankCashAccountId,
        e.amountBeforeVat, e.vatTreatment, e.vatRate, e.vatAmount, e.vatRecoverability,
        e.supportingInvoiceRef, e.totalAmount,
        e.attachment ? JSON.stringify({ ...e.attachment, dataUrl: '' }) : '',
        e.notes, e.createdBy, e.createdByName, e.status, e.linkedJournalId, e.createdAt, e.updatedAt,
      ]),
    },
    {
      tab: 'JournalEntries',
      rows: db.journals.map((j) => [
        j.id, j.journalNumber, j.date, j.referenceNumber, j.narration, j.sourceType,
        j.sourceId, j.siteOrderNumber, j.totalDebit, j.totalCredit,
        j.attachment ? JSON.stringify({ ...j.attachment, dataUrl: '' }) : '',
        j.createdBy, j.createdByName, j.approvedBy, j.approvedAt, j.status,
        j.reversedByJournalId, j.reversesJournalId, j.createdAt, j.updatedAt,
      ]),
    },
    {
      tab: 'JournalLines',
      rows: allLines.map((l) => [
        l.id, l.journalId, l.accountId, l.accountCode, l.accountName, l.description, l.debit, l.credit,
      ]),
    },
    {
      tab: 'SiteOrders',
      rows: db.siteOrders.map((s) => [
        s.siteOrderNumber, s.orderDate, s.clientName, s.projectName, s.siteLocation,
        s.projectDescription, s.workDescription, s.orderAmount, s.vatApplicability,
        s.vatRate, s.vatAmount, s.totalOrderAmount, s.expectedStartDate,
        s.expectedCompletionDate, s.projectManager, s.notes,
        s.attachment ? JSON.stringify({ ...s.attachment, dataUrl: '' }) : '',
        s.status, s.createdBy, s.createdByName, s.approvedBy, s.approvedAt, s.createdAt, s.updatedAt,
      ]),
    },
    {
      tab: 'AuditLogs',
      rows: db.auditLogs.slice(0, 1000).map((a) => [
        a.id, a.timestamp, a.userId, a.userName, a.userRole, a.action, a.entityType, a.entityId, a.details,
      ]),
    },
    {
      tab: 'Settings',
      rows: [['settings_json', JSON.stringify(db.settings)]],
    },
    {
      tab: 'Counters',
      rows: [['counters_json', JSON.stringify(db.counters)]],
    },
  ];

  // Clear existing data rows and write fresh synchronized snapshots
  await sheets.spreadsheets.values.batchClear({
    spreadsheetId,
    requestBody: {
      ranges: tabPayloads.map((p) => `${p.tab}!A2:Z`),
    },
  });

  const nonEmptyUpdates = tabPayloads
    .filter((p) => p.rows.length > 0)
    .map((p) => ({
      range: `${p.tab}!A2`,
      values: p.rows,
    }));

  if (nonEmptyUpdates.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data: nonEmptyUpdates,
      },
    });
  }
}
