import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AuditLog, ErpDatabase, UserRole } from '../src/types/erp.ts';
import { createEmptyDatabase } from './defaults.ts';
import {
  getConfiguredSpreadsheetId,
  readDatabaseFromGoogleSheets,
  testGoogleSheetsConnection,
  writeDatabaseToGoogleSheets,
  type GoogleSheetsStatus,
} from './googleSheetsAdapter.ts';

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'compenia_erp_data')
  : path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'compenia_erp_db.json');

const READ_CACHE_TTL_MS = 15_000;
const WRITE_REFRESH_TTL_MS = 2_000;

// Process-wide async mutex queue so simultaneous requests never collide on sequence counters or writes
let mutexChain: Promise<void> = Promise.resolve();
let cachedDb: ErpDatabase | null = null;
let cachedAt = 0;
let lastSheetsError: string | null = null;
let inflightLoad: Promise<ErpDatabase> | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readLocalDb(): ErpDatabase {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    const empty = createEmptyDatabase();
    writeLocalDbAtomic(empty);
    return empty;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  try {
    const parsed = JSON.parse(raw) as ErpDatabase;
    const defaults = createEmptyDatabase();
    return {
      ...defaults,
      ...parsed,
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
      counters: { ...defaults.counters, ...(parsed.counters || {}) },
    };
  } catch {
    const empty = createEmptyDatabase();
    writeLocalDbAtomic(empty);
    return empty;
  }
}

function writeLocalDbAtomic(db: ErpDatabase): void {
  ensureDataDir();
  const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

async function loadInitialDatabase(maxAgeMs = READ_CACHE_TTL_MS): Promise<ErpDatabase> {
  const spreadsheetId = getConfiguredSpreadsheetId();
  if (cachedDb && (!spreadsheetId || Date.now() - cachedAt < maxAgeMs)) {
    return cachedDb;
  }

  if (inflightLoad) {
    return inflightLoad;
  }

  inflightLoad = (async () => {
    if (spreadsheetId) {
      try {
        const sheetsDb = await readDatabaseFromGoogleSheets();
        if (sheetsDb) {
          const defaults = createEmptyDatabase();
          const hydrated: ErpDatabase = {
            ...defaults,
            ...sheetsDb,
            chartOfAccounts:
              sheetsDb.chartOfAccounts.length > 0 ? sheetsDb.chartOfAccounts : defaults.chartOfAccounts,
            categories: sheetsDb.categories.length > 0 ? sheetsDb.categories : defaults.categories,
          };
          try {
            writeLocalDbAtomic(hydrated);
          } catch {
            // Local disk cache is optional when Google Sheets is the primary store
          }
          cachedDb = hydrated;
          cachedAt = Date.now();
          lastSheetsError = null;
          return cachedDb;
        }
      } catch (err) {
        lastSheetsError = err instanceof Error ? err.message : 'Google Sheets read error';
        if (IS_SERVERLESS) {
          throw new Error(`Google Sheets connection error: ${lastSheetsError}`);
        }
      }
    }

    if (cachedDb) return cachedDb;
    cachedDb = readLocalDb();
    cachedAt = Date.now();
    return cachedDb;
  })();

  try {
    return await inflightLoad;
  } finally {
    inflightLoad = null;
  }
}

export async function getDatabaseSnapshot(): Promise<ErpDatabase> {
  // Wait for any in-flight mutation queue to finish, then read cached or coalesced snapshot
  await mutexChain;
  return loadInitialDatabase(READ_CACHE_TTL_MS);
}

export async function withDbLock<T>(
  fn: (db: ErpDatabase) => Promise<{ result: T; mutate: boolean }> | T
): Promise<T> {
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = mutexChain;
  mutexChain = next;
  await prev;

  try {
    const db = structuredClone(await loadInitialDatabase(WRITE_REFRESH_TTL_MS));
    const out = await fn(db);

    if (
      out &&
      typeof out === 'object' &&
      'mutate' in out &&
      'result' in out
    ) {
      const typed = out as { result: T; mutate: boolean };
      if (typed.mutate) {
        const spreadsheetId = getConfiguredSpreadsheetId();
        if (spreadsheetId) {
          try {
            await writeDatabaseToGoogleSheets(db);
            lastSheetsError = null;
          } catch (err) {
            lastSheetsError = err instanceof Error ? err.message : 'Google Sheets sync error';
            cachedDb = null;
            throw new Error(`Failed to persist changes to Google Sheets: ${lastSheetsError}`);
          }
        }
        try {
          writeLocalDbAtomic(db);
        } catch {
          if (!spreadsheetId) throw new Error('Unable to write local database file.');
        }
        cachedDb = db;
        cachedAt = Date.now();
      }
      return typed.result;
    }

    return out as T;
  } finally {
    release();
  }
}

export function appendAuditLog(
  db: ErpDatabase,
  params: {
    userId: string;
    userName: string;
    userRole: UserRole | 'System';
    action: string;
    entityType: string;
    entityId: string;
    details: string;
  }
): void {
  const entry: AuditLog = {
    id: `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    timestamp: new Date().toISOString(),
    ...params,
  };
  db.auditLogs.unshift(entry);
  if (db.auditLogs.length > 2000) {
    db.auditLogs.length = 2000;
  }
}

export function nextSiteOrderNumber(db: ErpDatabase): string {
  db.counters.siteOrderSeq += 1;
  // Never reuse even if orders exist with higher numbers
  const maxExisting = db.siteOrders.reduce((max, s) => {
    const match = s.siteOrderNumber.match(/EK-SO-(\d+)/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  if (db.counters.siteOrderSeq <= maxExisting) {
    db.counters.siteOrderSeq = maxExisting + 1;
  }
  return `EK-SO-${String(db.counters.siteOrderSeq).padStart(4, '0')}`;
}

export function nextIncomeId(db: ErpDatabase, yearStr?: string): string {
  db.counters.incomeSeq += 1;
  const year = yearStr || new Date().getFullYear().toString();
  return `INC-${year}-${String(db.counters.incomeSeq).padStart(4, '0')}`;
}

export function nextExpenseId(db: ErpDatabase, yearStr?: string): string {
  db.counters.expenseSeq += 1;
  const year = yearStr || new Date().getFullYear().toString();
  return `EXP-${year}-${String(db.counters.expenseSeq).padStart(4, '0')}`;
}

export function nextJournalNumber(db: ErpDatabase, yearStr?: string): string {
  db.counters.journalSeq += 1;
  const year = yearStr || new Date().getFullYear().toString();
  return `JE-${year}-${String(db.counters.journalSeq).padStart(4, '0')}`;
}

export async function getStorageStatus(): Promise<{
  mode: 'Google Sheets + Local Cache' | 'Local Atomic Store (Sheets Pending Config)';
  sheets: GoogleSheetsStatus;
  lastSyncError: string | null;
}> {
  const sheets = await testGoogleSheetsConnection();
  return {
    mode: sheets.connected ? 'Google Sheets + Local Cache' : 'Local Atomic Store (Sheets Pending Config)',
    sheets,
    lastSyncError: lastSheetsError,
  };
}

export async function forceSyncToGoogleSheets(): Promise<GoogleSheetsStatus> {
  const status = await testGoogleSheetsConnection();
  if (!status.connected) return status;
  await withDbLock(async (db) => {
    await writeDatabaseToGoogleSheets(db);
    lastSheetsError = null;
    return { result: true, mutate: false };
  });
  return { ...status, lastSyncedAt: new Date().toISOString() };
}
