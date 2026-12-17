import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type {
  AttachmentMeta,
  ChartAccount,
  ExpenseRecord,
  IncomeRecord,
  JournalEntry,
  SiteOrder,
  SiteOrderStatus,
  UserRecord,
  UserRole,
  VatRecoverability,
  VatTreatment,
} from './src/types/erp.ts';
import {
  buildJournalFromExpense,
  buildJournalFromIncome,
  computeDashboardSummary,
  computeFinancialReports,
  computeSiteFinancialSummary,
  computeVat,
  round2,
  validateJournalLines,
} from './server/accounting.ts';
import {
  createAuthMiddleware,
  hashPassword,
  requirePermission,
  sanitizeUser,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  appendAuditLog,
  forceSyncToGoogleSheets,
  getDatabaseSnapshot,
  getStorageStatus,
  nextExpenseId,
  nextIncomeId,
  nextJournalNumber,
  nextSiteOrderNumber,
  withDbLock,
} from './server/storage.ts';

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_ATTACHMENT_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

function validateAttachment(input: unknown): AttachmentMeta | null {
  if (!input || typeof input !== 'object') return null;
  const att = input as Partial<AttachmentMeta>;
  if (!att.fileName || !att.mimeType || !att.dataUrl) return null;
  if (!ALLOWED_ATTACHMENT_MIMES.has(att.mimeType)) {
    throw new Error('Unsupported attachment type. Only PDF, PNG, JPG, and WEBP files are allowed.');
  }
  if (typeof att.dataUrl !== 'string' || !att.dataUrl.startsWith(`data:${att.mimeType};base64,`)) {
    throw new Error('Invalid attachment encoding.');
  }
  if (att.dataUrl.length > 3_000_000) {
    throw new Error('Attachment exceeds maximum allowed size (2 MB).');
  }
  return {
    fileName: String(att.fileName).slice(0, 140),
    mimeType: att.mimeType,
    sizeBytes: Number(att.sizeBytes) || Math.round((att.dataUrl.length * 3) / 4),
    dataUrl: att.dataUrl,
    uploadedAt: new Date().toISOString(),
  };
}

function isValidIsoDate(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function getConfiguredInitialAdminPassword(): string {
  return (process.env.ADMIN_INITIAL_PASSWORD || '').trim();
}

export function createErpApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  const authenticate = createAuthMiddleware(async () => {
    const db = await getDatabaseSnapshot();
    return db.users;
  });

  // Health Check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'Compenia ERP – Elite Kinetic Edition', timezone: 'Asia/Riyadh' });
  });

  // Auth Bootstrap Status
  app.get('/api/auth/bootstrap-status', async (_req, res) => {
    try {
      const db = await getDatabaseSnapshot();
      const envPasscodeConfigured = Boolean(getConfiguredInitialAdminPassword());
      res.json({
        needsInitialSetup: db.users.length === 0 && !envPasscodeConfigured,
        envPasscodeConfigured,
        hasUsers: db.users.length > 0,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to connect to ERP database.',
      });
    }
  });

  // One-time Initial Super Administrator Setup (locked once claimed or if env passcode exists)
  app.post('/api/auth/setup-admin', async (req, res) => {
    try {
      if (getConfiguredInitialAdminPassword()) {
        res.status(403).json({
          error: 'Initial administrator password is configured via environment secret. Sign in using the configured passcode.',
        });
        return;
      }
      const { fullName, email, password } = req.body || {};
      if (!fullName || !email || !password || String(password).length < 8) {
        res.status(400).json({ error: 'Full name, valid email, and password (minimum 8 characters) are required.' });
        return;
      }

      const result = await withDbLock(async (db) => {
        if (db.users.length > 0) {
          throw new Error('ALREADY_CLAIMED');
        }
        const { hash, salt } = hashPassword(String(password));
        const now = new Date().toISOString();
        const admin: UserRecord = {
          id: `USR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          email: String(email).trim().toLowerCase(),
          fullName: String(fullName).trim(),
          role: 'Super Administrator',
          isActive: true,
          passwordHash: hash,
          passwordSalt: salt,
          createdAt: now,
          updatedAt: now,
        };
        db.users.push(admin);
        appendAuditLog(db, {
          userId: admin.id,
          userName: admin.fullName,
          userRole: admin.role,
          action: 'BOOTSTRAP_SUPER_ADMIN',
          entityType: 'User',
          entityId: admin.id,
          details: `Initial Super Administrator account claimed for ${admin.email}`,
        });
        return { result: admin, mutate: true };
      });

      const token = signSessionToken(result);
      res.status(201).json({ token, user: sanitizeUser(result) });
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
        res.status(409).json({ error: 'Initial administrator setup has already been completed.' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Setup failed.' });
    }
  });

  // Login
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const rawPassword = String(password || '');
      if (!cleanEmail || !rawPassword) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const envPass = getConfiguredInitialAdminPassword();

      const loggedUser = await withDbLock(async (db) => {
        // If env ADMIN_INITIAL_PASSWORD is set and no users exist yet, allow initializing first Super Admin with it
        if (db.users.length === 0 && envPass) {
          if (rawPassword.length !== envPass.length || !crypto.timingSafeEqual(Buffer.from(rawPassword), Buffer.from(envPass))) {
            return { result: null, mutate: false };
          }
          const { hash, salt } = hashPassword(envPass);
          const now = new Date().toISOString();
          const admin: UserRecord = {
            id: `USR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
            email: cleanEmail,
            fullName: 'Super Administrator',
            role: 'Super Administrator',
            isActive: true,
            passwordHash: hash,
            passwordSalt: salt,
            createdAt: now,
            updatedAt: now,
          };
          db.users.push(admin);
          appendAuditLog(db, {
            userId: admin.id,
            userName: admin.fullName,
            userRole: admin.role,
            action: 'LOGIN',
            entityType: 'Auth',
            entityId: admin.id,
            details: `Initial Super Administrator initialized via environment passcode (${admin.email})`,
          });
          return { result: admin, mutate: true };
        }

        const user = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
        if (!user || !user.isActive) {
          return { result: null, mutate: false };
        }

        // Configured env passcode always overrides claimed Super Admin hash if matching first Super Admin
        const envOverrideMatch =
          envPass &&
          user.role === 'Super Administrator' &&
          rawPassword.length === envPass.length &&
          crypto.timingSafeEqual(Buffer.from(rawPassword), Buffer.from(envPass));

        if (!envOverrideMatch && !verifyPassword(rawPassword, user.passwordSalt, user.passwordHash)) {
          return { result: null, mutate: false };
        }

        appendAuditLog(db, {
          userId: user.id,
          userName: user.fullName,
          userRole: user.role,
          action: 'LOGIN',
          entityType: 'Auth',
          entityId: user.id,
          details: `User signed in (${user.email})`,
        });
        return { result: user, mutate: true };
      });

      if (!loggedUser) {
        res.status(401).json({ error: 'Invalid email, password, or inactive account.' });
        return;
      }

      const token = signSessionToken(loggedUser);
      res.json({ token, user: sanitizeUser(loggedUser) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Login error' });
    }
  });

  app.get('/api/auth/me', authenticate, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  // Combined initial workspace payload (single roundtrip on app boot)
  app.get('/api/workspace-init', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
      const db = await getDatabaseSnapshot();
      res.json({
        user: req.authUser,
        bootstrap: {
          chartOfAccounts: db.chartOfAccounts,
          categories: db.categories,
          settings: db.settings,
          siteOrders: db.siteOrders.map((s) => ({
            siteOrderNumber: s.siteOrderNumber,
            clientName: s.clientName,
            projectName: s.projectName,
            status: s.status,
          })),
        },
        dashboard: computeDashboardSummary(db, {}),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load ERP workspace.' });
    }
  });

  // Bootstrap reference data (COA, Categories, Settings, Site Order refs)
  app.get('/api/bootstrap-data', authenticate, async (_req, res) => {
    try {
      const db = await getDatabaseSnapshot();
      res.json({
        chartOfAccounts: db.chartOfAccounts,
        categories: db.categories,
        settings: db.settings,
        siteOrders: db.siteOrders.map((s) => ({
          siteOrderNumber: s.siteOrderNumber,
          clientName: s.clientName,
          projectName: s.projectName,
          status: s.status,
        })),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load bootstrap data.' });
    }
  });

  // Dashboard
  app.get('/api/dashboard', authenticate, requirePermission('view_all'), async (req, res) => {
    try {
      const db = await getDatabaseSnapshot();
      const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
      const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
      const year = typeof req.query.year === 'string' ? req.query.year : undefined;
      res.json(computeDashboardSummary(db, { startDate, endDate, year }));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to compute dashboard.' });
    }
  });

  // ==================== INCOME MANAGEMENT ====================
  app.get('/api/incomes', authenticate, requirePermission('view_all'), async (_req, res) => {
    const db = await getDatabaseSnapshot();
    res.json([...db.incomes].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)));
  });

  app.post('/api/incomes', authenticate, requirePermission('create_draft_transaction'), async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const actor = req.authUser!;
      if (!isValidIsoDate(body.date)) {
        res.status(400).json({ error: 'Valid income date (YYYY-MM-DD) is required.' });
        return;
      }
      if (!body.customerName?.trim() || !body.category?.trim() || !body.description?.trim()) {
        res.status(400).json({ error: 'Customer name, category, and description are required.' });
        return;
      }
      const amountBeforeVat = round2(Number(body.amountBeforeVat));
      if (isNaN(amountBeforeVat) || amountBeforeVat <= 0) {
        res.status(400).json({ error: 'Amount before VAT must be greater than zero.' });
        return;
      }
      const attachment = validateAttachment(body.attachment);
      const publishNow = Boolean(body.postImmediately);
      if (publishNow && actor.role !== 'Super Administrator' && actor.role !== 'Finance Manager') {
        res.status(403).json({ error: 'Only Finance Managers or Super Administrators can post transactions directly.' });
        return;
      }

      const created = await withDbLock(async (db) => {
        const refNum = String(body.referenceNumber || '').trim();
        const vatTreatment: VatTreatment = body.vatTreatment || 'Standard Rated (15%)';
        const { vatRate, vatAmount, totalAmount } = computeVat(
          amountBeforeVat,
          vatTreatment,
          db.settings.defaultVatRate
        );

        // Duplicate prevention check when referenceNumber is provided
        if (refNum) {
          const dup = db.incomes.find(
            (i) =>
              i.status !== 'Cancelled' &&
              i.referenceNumber.toLowerCase() === refNum.toLowerCase() &&
              i.customerName.toLowerCase() === String(body.customerName).trim().toLowerCase() &&
              Math.abs(i.totalAmount - totalAmount) < 0.01
          );
          if (dup) {
            throw new Error(`DUPLICATE: Income record ${dup.id} already exists with matching reference ${refNum}, client, and amount.`);
          }
        }

        if (body.siteOrderNumber) {
          const so = db.siteOrders.find((s) => s.siteOrderNumber === body.siteOrderNumber);
          if (!so) throw new Error(`Site order ${body.siteOrderNumber} does not exist.`);
          if (so.status === 'Cancelled') throw new Error(`Cannot link transactions to cancelled site order ${so.siteOrderNumber}.`);
        }

        const id = nextIncomeId(db, body.date.slice(0, 4));
        const now = new Date().toISOString();
        const defaultRevAcc =
          db.categories.find((c) => c.type === 'income' && c.name === body.category)?.defaultAccountId ||
          'COA-4010';
        const defaultBankCash =
          body.paymentMethod === 'Cash' ? 'COA-1010' : 'COA-1020';

        const record: IncomeRecord = {
          id,
          date: body.date,
          category: String(body.category).trim(),
          revenueAccountId: String(body.revenueAccountId || defaultRevAcc),
          customerName: String(body.customerName).trim(),
          description: String(body.description).trim(),
          referenceNumber: refNum,
          siteOrderNumber: String(body.siteOrderNumber || '').trim(),
          paymentMethod: body.paymentMethod || 'Bank Transfer',
          bankCashAccountId: String(body.bankCashAccountId || defaultBankCash),
          amountBeforeVat,
          vatTreatment,
          vatRate,
          vatAmount,
          totalAmount,
          attachment,
          notes: String(body.notes || '').trim(),
          createdBy: actor.id,
          createdByName: actor.fullName,
          status: publishNow ? 'Posted' : (body.submitForApproval ? 'Pending Approval' : 'Draft'),
          linkedJournalId: '',
          createdAt: now,
          updatedAt: now,
        };

        if (publishNow) {
          const jeNum = nextJournalNumber(db, record.date.slice(0, 4));
          const je = buildJournalFromIncome(record, jeNum, db.chartOfAccounts, actor.id, actor.fullName);
          db.journals.push(je);
          record.linkedJournalId = je.id;
        }

        db.incomes.push(record);
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: publishNow ? 'CREATE_AND_POST_INCOME' : 'CREATE_INCOME',
          entityType: 'Income',
          entityId: record.id,
          details: `${record.status} income ${record.id} for ${record.customerName} (SAR ${record.totalAmount.toFixed(2)})`,
        });

        return { result: record, mutate: true };
      });

      res.status(201).json(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create income.';
      res.status(msg.startsWith('DUPLICATE:') ? 409 : 400).json({ error: msg.replace('DUPLICATE: ', '') });
    }
  });

  app.put('/api/incomes/:id', authenticate, requirePermission('edit_draft_transaction'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const body = req.body || {};
      const attachment = body.attachment === null ? null : body.attachment ? validateAttachment(body.attachment) : undefined;

      const updated = await withDbLock(async (db) => {
        const idx = db.incomes.findIndex((i) => i.id === req.params.id);
        if (idx === -1) throw new Error('NOT_FOUND');
        const existing = db.incomes[idx];
        if (existing.status === 'Posted' || existing.status === 'Cancelled') {
          throw new Error(`Income ${existing.id} is ${existing.status} and cannot be edited.`);
        }

        const amountBeforeVat = round2(Number(body.amountBeforeVat ?? existing.amountBeforeVat));
        if (isNaN(amountBeforeVat) || amountBeforeVat <= 0) {
          throw new Error('Amount before VAT must be greater than zero.');
        }
        const vatTreatment: VatTreatment = body.vatTreatment || existing.vatTreatment;
        const { vatRate, vatAmount, totalAmount } = computeVat(
          amountBeforeVat,
          vatTreatment,
          db.settings.defaultVatRate
        );

        const next: IncomeRecord = {
          ...existing,
          date: isValidIsoDate(body.date) ? body.date : existing.date,
          category: body.category ? String(body.category).trim() : existing.category,
          revenueAccountId: body.revenueAccountId || existing.revenueAccountId,
          customerName: body.customerName ? String(body.customerName).trim() : existing.customerName,
          description: body.description ? String(body.description).trim() : existing.description,
          referenceNumber: body.referenceNumber !== undefined ? String(body.referenceNumber).trim() : existing.referenceNumber,
          siteOrderNumber: body.siteOrderNumber !== undefined ? String(body.siteOrderNumber).trim() : existing.siteOrderNumber,
          paymentMethod: body.paymentMethod || existing.paymentMethod,
          bankCashAccountId: body.bankCashAccountId || existing.bankCashAccountId,
          amountBeforeVat,
          vatTreatment,
          vatRate,
          vatAmount,
          totalAmount,
          attachment: attachment !== undefined ? attachment : existing.attachment,
          notes: body.notes !== undefined ? String(body.notes).trim() : existing.notes,
          status: body.submitForApproval ? 'Pending Approval' : existing.status,
          updatedAt: new Date().toISOString(),
        };

        db.incomes[idx] = next;
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'UPDATE_INCOME',
          entityType: 'Income',
          entityId: next.id,
          details: `Updated draft income ${next.id} (SAR ${next.totalAmount.toFixed(2)})`,
        });
        return { result: next, mutate: true };
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/incomes/:id/post', authenticate, requirePermission('post_transaction'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const posted = await withDbLock(async (db) => {
        const inc = db.incomes.find((i) => i.id === req.params.id);
        if (!inc) throw new Error('NOT_FOUND');
        if (inc.status === 'Posted') throw new Error('Income is already posted.');
        if (inc.status === 'Cancelled') throw new Error('Cancelled income cannot be posted.');

        const jeNum = nextJournalNumber(db, inc.date.slice(0, 4));
        const je = buildJournalFromIncome(inc, jeNum, db.chartOfAccounts, actor.id, actor.fullName);
        db.journals.push(je);
        inc.status = 'Posted';
        inc.linkedJournalId = je.id;
        inc.updatedAt = new Date().toISOString();

        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'POST_INCOME',
          entityType: 'Income',
          entityId: inc.id,
          details: `Posted income ${inc.id} and generated journal ${je.id} (SAR ${inc.totalAmount.toFixed(2)})`,
        });
        return { result: inc, mutate: true };
      });
      res.json(posted);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Post failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  // ==================== EXPENSE MANAGEMENT ====================
  app.get('/api/expenses', authenticate, requirePermission('view_all'), async (_req, res) => {
    const db = await getDatabaseSnapshot();
    res.json([...db.expenses].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)));
  });

  app.post('/api/expenses', authenticate, requirePermission('create_draft_transaction'), async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const actor = req.authUser!;
      if (!isValidIsoDate(body.date)) {
        res.status(400).json({ error: 'Valid expense date (YYYY-MM-DD) is required.' });
        return;
      }
      if (!body.vendorName?.trim() || !body.category?.trim() || !body.description?.trim()) {
        res.status(400).json({ error: 'Vendor/supplier name, category, and description are required.' });
        return;
      }
      const amountBeforeVat = round2(Number(body.amountBeforeVat));
      if (isNaN(amountBeforeVat) || amountBeforeVat <= 0) {
        res.status(400).json({ error: 'Amount before VAT must be greater than zero.' });
        return;
      }
      const attachment = validateAttachment(body.attachment);
      const publishNow = Boolean(body.postImmediately);
      if (publishNow && actor.role !== 'Super Administrator' && actor.role !== 'Finance Manager') {
        res.status(403).json({ error: 'Only Finance Managers or Super Administrators can post expenses directly.' });
        return;
      }

      const created = await withDbLock(async (db) => {
        const refNum = String(body.referenceNumber || '').trim();
        const vatTreatment: VatTreatment = body.vatTreatment || 'Standard Rated (15%)';
        const { vatRate, vatAmount, totalAmount } = computeVat(
          amountBeforeVat,
          vatTreatment,
          db.settings.defaultVatRate
        );

        if (refNum) {
          const dup = db.expenses.find(
            (e) =>
              e.status !== 'Cancelled' &&
              e.referenceNumber.toLowerCase() === refNum.toLowerCase() &&
              e.vendorName.toLowerCase() === String(body.vendorName).trim().toLowerCase() &&
              Math.abs(e.totalAmount - totalAmount) < 0.01
          );
          if (dup) {
            throw new Error(`DUPLICATE: Expense record ${dup.id} already exists with matching invoice/reference ${refNum}, vendor, and amount.`);
          }
        }

        if (body.siteOrderNumber) {
          const so = db.siteOrders.find((s) => s.siteOrderNumber === body.siteOrderNumber);
          if (!so) throw new Error(`Site order ${body.siteOrderNumber} does not exist.`);
          if (so.status === 'Cancelled') throw new Error(`Cannot link expenses to cancelled site order ${so.siteOrderNumber}.`);
        }

        const vatRecoverability: VatRecoverability =
          vatAmount === 0
            ? 'Not Applicable'
            : (body.vatRecoverability || 'Recoverable');

        const id = nextExpenseId(db, body.date.slice(0, 4));
        const now = new Date().toISOString();
        const defaultExpAcc =
          db.categories.find((c) => c.type === 'expense' && c.name === body.category)?.defaultAccountId ||
          'COA-5080';
        const defaultBankCash = body.paymentMethod === 'Cash' ? 'COA-1010' : 'COA-1020';

        const record: ExpenseRecord = {
          id,
          date: body.date,
          category: String(body.category).trim(),
          expenseAccountId: String(body.expenseAccountId || defaultExpAcc),
          vendorName: String(body.vendorName).trim(),
          description: String(body.description).trim(),
          referenceNumber: refNum,
          siteOrderNumber: String(body.siteOrderNumber || '').trim(),
          paymentMethod: body.paymentMethod || 'Bank Transfer',
          bankCashAccountId: String(body.bankCashAccountId || defaultBankCash),
          amountBeforeVat,
          vatTreatment,
          vatRate,
          vatAmount,
          vatRecoverability,
          supportingInvoiceRef: String(body.supportingInvoiceRef || refNum).trim(),
          totalAmount,
          attachment,
          notes: String(body.notes || '').trim(),
          createdBy: actor.id,
          createdByName: actor.fullName,
          status: publishNow ? 'Posted' : (body.submitForApproval ? 'Pending Approval' : 'Draft'),
          linkedJournalId: '',
          createdAt: now,
          updatedAt: now,
        };

        if (publishNow) {
          const jeNum = nextJournalNumber(db, record.date.slice(0, 4));
          const je = buildJournalFromExpense(record, jeNum, db.chartOfAccounts, actor.id, actor.fullName);
          db.journals.push(je);
          record.linkedJournalId = je.id;
        }

        db.expenses.push(record);
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: publishNow ? 'CREATE_AND_POST_EXPENSE' : 'CREATE_EXPENSE',
          entityType: 'Expense',
          entityId: record.id,
          details: `${record.status} expense ${record.id} for ${record.vendorName} (SAR ${record.totalAmount.toFixed(2)})`,
        });

        return { result: record, mutate: true };
      });

      res.status(201).json(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create expense.';
      res.status(msg.startsWith('DUPLICATE:') ? 409 : 400).json({ error: msg.replace('DUPLICATE: ', '') });
    }
  });

  app.put('/api/expenses/:id', authenticate, requirePermission('edit_draft_transaction'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const body = req.body || {};
      const attachment = body.attachment === null ? null : body.attachment ? validateAttachment(body.attachment) : undefined;

      const updated = await withDbLock(async (db) => {
        const idx = db.expenses.findIndex((e) => e.id === req.params.id);
        if (idx === -1) throw new Error('NOT_FOUND');
        const existing = db.expenses[idx];
        if (existing.status === 'Posted' || existing.status === 'Cancelled') {
          throw new Error(`Expense ${existing.id} is ${existing.status} and cannot be edited.`);
        }

        const amountBeforeVat = round2(Number(body.amountBeforeVat ?? existing.amountBeforeVat));
        if (isNaN(amountBeforeVat) || amountBeforeVat <= 0) {
          throw new Error('Amount before VAT must be greater than zero.');
        }
        const vatTreatment: VatTreatment = body.vatTreatment || existing.vatTreatment;
        const { vatRate, vatAmount, totalAmount } = computeVat(
          amountBeforeVat,
          vatTreatment,
          db.settings.defaultVatRate
        );
        const vatRecoverability: VatRecoverability =
          vatAmount === 0
            ? 'Not Applicable'
            : (body.vatRecoverability || existing.vatRecoverability);

        const next: ExpenseRecord = {
          ...existing,
          date: isValidIsoDate(body.date) ? body.date : existing.date,
          category: body.category ? String(body.category).trim() : existing.category,
          expenseAccountId: body.expenseAccountId || existing.expenseAccountId,
          vendorName: body.vendorName ? String(body.vendorName).trim() : existing.vendorName,
          description: body.description ? String(body.description).trim() : existing.description,
          referenceNumber: body.referenceNumber !== undefined ? String(body.referenceNumber).trim() : existing.referenceNumber,
          siteOrderNumber: body.siteOrderNumber !== undefined ? String(body.siteOrderNumber).trim() : existing.siteOrderNumber,
          paymentMethod: body.paymentMethod || existing.paymentMethod,
          bankCashAccountId: body.bankCashAccountId || existing.bankCashAccountId,
          amountBeforeVat,
          vatTreatment,
          vatRate,
          vatAmount,
          vatRecoverability,
          supportingInvoiceRef: body.supportingInvoiceRef !== undefined ? String(body.supportingInvoiceRef).trim() : existing.supportingInvoiceRef,
          totalAmount,
          attachment: attachment !== undefined ? attachment : existing.attachment,
          notes: body.notes !== undefined ? String(body.notes).trim() : existing.notes,
          status: body.submitForApproval ? 'Pending Approval' : existing.status,
          updatedAt: new Date().toISOString(),
        };

        db.expenses[idx] = next;
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'UPDATE_EXPENSE',
          entityType: 'Expense',
          entityId: next.id,
          details: `Updated draft expense ${next.id} (SAR ${next.totalAmount.toFixed(2)})`,
        });
        return { result: next, mutate: true };
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/expenses/:id/post', authenticate, requirePermission('post_transaction'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const posted = await withDbLock(async (db) => {
        const exp = db.expenses.find((e) => e.id === req.params.id);
        if (!exp) throw new Error('NOT_FOUND');
        if (exp.status === 'Posted') throw new Error('Expense is already posted.');
        if (exp.status === 'Cancelled') throw new Error('Cancelled expense cannot be posted.');

        const jeNum = nextJournalNumber(db, exp.date.slice(0, 4));
        const je = buildJournalFromExpense(exp, jeNum, db.chartOfAccounts, actor.id, actor.fullName);
        db.journals.push(je);
        exp.status = 'Posted';
        exp.linkedJournalId = je.id;
        exp.updatedAt = new Date().toISOString();

        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'POST_EXPENSE',
          entityType: 'Expense',
          entityId: exp.id,
          details: `Posted expense ${exp.id} and generated journal ${je.id} (SAR ${exp.totalAmount.toFixed(2)})`,
        });
        return { result: exp, mutate: true };
      });
      res.json(posted);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Post failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  // ==================== CHART OF ACCOUNTS ====================
  app.get('/api/coa', authenticate, requirePermission('view_all'), async (_req, res) => {
    const db = await getDatabaseSnapshot();
    const usedIds = new Set<string>();
    for (const j of db.journals) {
      if (j.status === 'Posted' || j.status === 'Reversed') {
        for (const l of j.lines) usedIds.add(l.accountId);
      }
    }
    res.json(
      [...db.chartOfAccounts]
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((a) => ({ ...a, usedInPosted: usedIds.has(a.id) }))
    );
  });

  app.post('/api/coa', authenticate, requirePermission('manage_coa'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const body = req.body || {};
      if (!body.code?.trim() || !body.name?.trim() || !body.classification) {
        res.status(400).json({ error: 'Account code, name, and classification are required.' });
        return;
      }
      const created = await withDbLock(async (db) => {
        const code = String(body.code).trim();
        if (db.chartOfAccounts.some((a) => a.code === code)) {
          throw new Error(`Account code ${code} already exists.`);
        }
        const now = new Date().toISOString();
        const subTypeMap: Record<ChartAccount['classification'], ChartAccount['subType']> = {
          Assets: 'OtherAsset',
          Liabilities: 'OtherLiability',
          Equity: 'Capital',
          Revenue: 'Revenue',
          Expenses: 'Expense',
        };
        const account: ChartAccount = {
          id: `COA-${code}`,
          code,
          name: String(body.name).trim(),
          classification: body.classification,
          subType: body.subType || subTypeMap[body.classification as ChartAccount['classification']] || 'OtherAsset',
          description: String(body.description || '').trim(),
          isActive: true,
          isSystem: false,
          createdAt: now,
          updatedAt: now,
        };
        db.chartOfAccounts.push(account);
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'CREATE_COA_ACCOUNT',
          entityType: 'ChartOfAccount',
          entityId: account.id,
          details: `Created account ${account.code} - ${account.name} (${account.classification})`,
        });
        return { result: account, mutate: true };
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create account.' });
    }
  });

  app.put('/api/coa/:id', authenticate, requirePermission('manage_coa'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const body = req.body || {};
      const updated = await withDbLock(async (db) => {
        const acc = db.chartOfAccounts.find((a) => a.id === req.params.id);
        if (!acc) throw new Error('NOT_FOUND');
        if (body.name) acc.name = String(body.name).trim();
        if (body.description !== undefined) acc.description = String(body.description).trim();
        if (body.classification) acc.classification = body.classification;
        if (body.subType) acc.subType = body.subType;
        if (typeof body.isActive === 'boolean') acc.isActive = body.isActive;
        acc.updatedAt = new Date().toISOString();

        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'UPDATE_COA_ACCOUNT',
          entityType: 'ChartOfAccount',
          entityId: acc.id,
          details: `Updated account ${acc.code} - ${acc.name} (Active: ${acc.isActive})`,
        });
        return { result: acc, mutate: true };
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update account.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  app.delete('/api/coa/:id', authenticate, requirePermission('manage_coa'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      await withDbLock(async (db) => {
        const idx = db.chartOfAccounts.findIndex((a) => a.id === req.params.id);
        if (idx === -1) throw new Error('NOT_FOUND');
        const acc = db.chartOfAccounts[idx];
        const usedInPosted = db.journals.some(
          (j) => (j.status === 'Posted' || j.status === 'Reversed') && j.lines.some((l) => l.accountId === acc.id)
        );
        if (usedInPosted) {
          throw new Error(`Account ${acc.code} (${acc.name}) cannot be deleted because it is used in posted transactions. Deactivate it instead.`);
        }
        if (acc.isSystem) {
          throw new Error(`System control account ${acc.code} (${acc.name}) cannot be deleted. Deactivate it if unused.`);
        }
        db.chartOfAccounts.splice(idx, 1);
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'DELETE_COA_ACCOUNT',
          entityType: 'ChartOfAccount',
          entityId: acc.id,
          details: `Deleted unused account ${acc.code} - ${acc.name}`,
        });
        return { result: true, mutate: true };
      });
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  // ==================== CATEGORIES ====================
  app.get('/api/categories', authenticate, requirePermission('view_all'), async (_req, res) => {
    const db = await getDatabaseSnapshot();
    res.json(db.categories);
  });

  app.post('/api/categories', authenticate, requirePermission('manage_categories_vat'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const { type, name, defaultAccountId } = req.body || {};
      if ((type !== 'income' && type !== 'expense') || !name?.trim()) {
        res.status(400).json({ error: 'Category type (income/expense) and name are required.' });
        return;
      }
      const created = await withDbLock(async (db) => {
        const cleanName = String(name).trim();
        if (db.categories.some((c) => c.type === type && c.name.toLowerCase() === cleanName.toLowerCase())) {
          throw new Error(`Category "${cleanName}" already exists.`);
        }
        const cat = {
          id: `CAT-${type.toUpperCase()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
          type,
          name: cleanName,
          defaultAccountId: String(defaultAccountId || (type === 'income' ? 'COA-4010' : 'COA-5080')),
          isActive: true,
        };
        db.categories.push(cat);
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'CREATE_CATEGORY',
          entityType: 'Category',
          entityId: cat.id,
          details: `Created ${type} category "${cat.name}"`,
        });
        return { result: cat, mutate: true };
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to add category.' });
    }
  });

  app.put('/api/categories/:id', authenticate, requirePermission('manage_categories_vat'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const { name, defaultAccountId, isActive } = req.body || {};
      const updated = await withDbLock(async (db) => {
        const cat = db.categories.find((c) => c.id === req.params.id);
        if (!cat) throw new Error('NOT_FOUND');
        if (name) cat.name = String(name).trim();
        if (defaultAccountId) cat.defaultAccountId = String(defaultAccountId);
        if (typeof isActive === 'boolean') cat.isActive = isActive;
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'UPDATE_CATEGORY',
          entityType: 'Category',
          entityId: cat.id,
          details: `Updated category "${cat.name}" (Active: ${cat.isActive})`,
        });
        return { result: cat, mutate: true };
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  // ==================== JOURNAL ENTRIES ====================
  app.get('/api/journals', authenticate, requirePermission('view_all'), async (_req, res) => {
    const db = await getDatabaseSnapshot();
    res.json([...db.journals].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)));
  });

  app.post('/api/journals', authenticate, requirePermission('create_draft_journal'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const body = req.body || {};
      if (!isValidIsoDate(body.date)) {
        res.status(400).json({ error: 'Valid journal date (YYYY-MM-DD) is required.' });
        return;
      }
      if (!body.narration?.trim()) {
        res.status(400).json({ error: 'Journal description/narration is required.' });
        return;
      }
      const attachment = validateAttachment(body.attachment);
      const actionType: 'draft' | 'submit' | 'post' = body.actionType || 'draft';

      if (actionType === 'post' && actor.role !== 'Super Administrator' && actor.role !== 'Finance Manager') {
        res.status(403).json({ error: 'Only Finance Managers or Super Administrators can approve and post journal entries.' });
        return;
      }

      const created = await withDbLock(async (db) => {
        const validation = validateJournalLines(body.lines || [], db.chartOfAccounts);
        if (!validation.valid) {
          throw new Error(validation.error || 'Invalid journal lines.');
        }

        const journalNumber = nextJournalNumber(db, body.date.slice(0, 4));
        const now = new Date().toISOString();
        const entry: JournalEntry = {
          id: journalNumber,
          journalNumber,
          date: body.date,
          referenceNumber: String(body.referenceNumber || '').trim(),
          narration: String(body.narration).trim(),
          sourceType: 'Manual',
          sourceId: '',
          siteOrderNumber: String(body.siteOrderNumber || '').trim(),
          totalDebit: validation.totalDebit,
          totalCredit: validation.totalCredit,
          attachment,
          createdBy: actor.id,
          createdByName: actor.fullName,
          approvedBy: actionType === 'post' ? actor.fullName : '',
          approvedAt: actionType === 'post' ? now : '',
          status: actionType === 'post' ? 'Posted' : actionType === 'submit' ? 'Pending Approval' : 'Draft',
          reversedByJournalId: '',
          reversesJournalId: '',
          lines: validation.resolvedLines.map((l, idx) => ({
            ...l,
            id: `${journalNumber}-L${idx + 1}`,
            journalId: journalNumber,
          })),
          createdAt: now,
          updatedAt: now,
        };

        db.journals.push(entry);
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: actionType === 'post' ? 'CREATE_AND_POST_JOURNAL' : 'CREATE_JOURNAL',
          entityType: 'JournalEntry',
          entityId: entry.id,
          details: `${entry.status} journal ${entry.journalNumber} (SAR ${entry.totalDebit.toFixed(2)}) — ${entry.narration}`,
        });
        return { result: entry, mutate: true };
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create journal.' });
    }
  });

  app.put('/api/journals/:id', authenticate, requirePermission('edit_draft_journal'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const body = req.body || {};
      const attachment = body.attachment === null ? null : body.attachment ? validateAttachment(body.attachment) : undefined;

      const updated = await withDbLock(async (db) => {
        const idx = db.journals.findIndex((j) => j.id === req.params.id);
        if (idx === -1) throw new Error('NOT_FOUND');
        const existing = db.journals[idx];
        if (existing.status === 'Posted' || existing.status === 'Reversed') {
          throw new Error(`Journal ${existing.journalNumber} is ${existing.status} and cannot be edited. Use a reversal entry.`);
        }

        const validation = validateJournalLines(body.lines || existing.lines, db.chartOfAccounts);
        if (!validation.valid) {
          throw new Error(validation.error || 'Invalid journal lines.');
        }

        const next: JournalEntry = {
          ...existing,
          date: isValidIsoDate(body.date) ? body.date : existing.date,
          referenceNumber: body.referenceNumber !== undefined ? String(body.referenceNumber).trim() : existing.referenceNumber,
          narration: body.narration ? String(body.narration).trim() : existing.narration,
          siteOrderNumber: body.siteOrderNumber !== undefined ? String(body.siteOrderNumber).trim() : existing.siteOrderNumber,
          totalDebit: validation.totalDebit,
          totalCredit: validation.totalCredit,
          attachment: attachment !== undefined ? attachment : existing.attachment,
          status: body.submitForApproval ? 'Pending Approval' : existing.status,
          lines: validation.resolvedLines.map((l, i) => ({
            ...l,
            id: `${existing.journalNumber}-L${i + 1}`,
            journalId: existing.journalNumber,
          })),
          updatedAt: new Date().toISOString(),
        };

        db.journals[idx] = next;
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'UPDATE_JOURNAL',
          entityType: 'JournalEntry',
          entityId: next.id,
          details: `Updated draft journal ${next.journalNumber} (SAR ${next.totalDebit.toFixed(2)})`,
        });
        return { result: next, mutate: true };
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/journals/:id/submit', authenticate, requirePermission('create_draft_journal'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const submitted = await withDbLock(async (db) => {
        const j = db.journals.find((x) => x.id === req.params.id);
        if (!j) throw new Error('NOT_FOUND');
        if (j.status !== 'Draft') throw new Error('Only Draft journals can be submitted for approval.');
        const validation = validateJournalLines(j.lines, db.chartOfAccounts);
        if (!validation.valid) throw new Error(validation.error);

        j.status = 'Pending Approval';
        j.updatedAt = new Date().toISOString();
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'SUBMIT_JOURNAL',
          entityType: 'JournalEntry',
          entityId: j.id,
          details: `Submitted journal ${j.journalNumber} for approval`,
        });
        return { result: j, mutate: true };
      });
      res.json(submitted);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Submit failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/journals/:id/approve', authenticate, requirePermission('approve_post_journal'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const approved = await withDbLock(async (db) => {
        const j = db.journals.find((x) => x.id === req.params.id);
        if (!j) throw new Error('NOT_FOUND');
        if (j.status === 'Posted' || j.status === 'Reversed') {
          throw new Error(`Journal ${j.journalNumber} is already ${j.status}.`);
        }
        const validation = validateJournalLines(j.lines, db.chartOfAccounts);
        if (!validation.valid) throw new Error(validation.error);

        const now = new Date().toISOString();
        j.status = 'Posted';
        j.approvedBy = actor.fullName;
        j.approvedAt = now;
        j.updatedAt = now;

        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'APPROVE_POST_JOURNAL',
          entityType: 'JournalEntry',
          entityId: j.id,
          details: `Approved and posted journal ${j.journalNumber} (SAR ${j.totalDebit.toFixed(2)})`,
        });
        return { result: j, mutate: true };
      });
      res.json(approved);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Approval failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/journals/:id/reverse', authenticate, requirePermission('reverse_journal'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const reason = String(req.body?.reason || '').trim() || 'Reversal of posted journal entry';
      const reversalDate = isValidIsoDate(req.body?.date)
        ? req.body.date
        : new Date().toISOString().slice(0, 10);

      const reversal = await withDbLock(async (db) => {
        const orig = db.journals.find((x) => x.id === req.params.id);
        if (!orig) throw new Error('NOT_FOUND');
        if (orig.status !== 'Posted') {
          throw new Error('Only Posted journal entries can be reversed.');
        }
        if (orig.reversedByJournalId) {
          throw new Error(`Journal ${orig.journalNumber} was already reversed by ${orig.reversedByJournalId}.`);
        }

        const revNum = nextJournalNumber(db, reversalDate.slice(0, 4));
        const now = new Date().toISOString();
        const revEntry: JournalEntry = {
          id: revNum,
          journalNumber: revNum,
          date: reversalDate,
          referenceNumber: `REV-${orig.journalNumber}`,
          narration: `Reversal of ${orig.journalNumber}: ${reason}`,
          sourceType: 'Reversal',
          sourceId: orig.id,
          siteOrderNumber: orig.siteOrderNumber,
          totalDebit: orig.totalCredit,
          totalCredit: orig.totalDebit,
          attachment: null,
          createdBy: actor.id,
          createdByName: actor.fullName,
          approvedBy: actor.fullName,
          approvedAt: now,
          status: 'Posted',
          reversedByJournalId: '',
          reversesJournalId: orig.id,
          lines: orig.lines.map((l, idx) => ({
            id: `${revNum}-L${idx + 1}`,
            journalId: revNum,
            accountId: l.accountId,
            accountCode: l.accountCode,
            accountName: l.accountName,
            description: `Reversal: ${l.description}`,
            debit: l.credit,
            credit: l.debit,
          })),
          createdAt: now,
          updatedAt: now,
        };

        orig.status = 'Reversed';
        orig.reversedByJournalId = revEntry.id;
        orig.updatedAt = now;
        db.journals.push(revEntry);

        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'REVERSE_JOURNAL',
          entityType: 'JournalEntry',
          entityId: orig.id,
          details: `Reversed journal ${orig.journalNumber} via ${revEntry.journalNumber} (${reason})`,
        });
        return { result: { original: orig, reversal: revEntry }, mutate: true };
      });
      res.status(201).json(reversal);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reversal failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  // ==================== FINANCIAL REPORTS ====================
  app.get('/api/reports', authenticate, requirePermission('view_all'), async (req, res) => {
    const db = await getDatabaseSnapshot();
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
    const year = typeof req.query.year === 'string' ? req.query.year : undefined;
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : undefined;
    const siteOrderNumber = typeof req.query.siteOrderNumber === 'string' ? req.query.siteOrderNumber : undefined;
    res.json(computeFinancialReports(db, { startDate, endDate, year, accountId, siteOrderNumber }));
  });

  // ==================== SITE ORDER MANAGEMENT ====================
  app.get('/api/site-orders', authenticate, requirePermission('view_all'), async (_req, res) => {
    const db = await getDatabaseSnapshot();
    const orders = [...db.siteOrders]
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate) || b.siteOrderNumber.localeCompare(a.siteOrderNumber))
      .map((order) => ({
        order,
        summary: computeSiteFinancialSummary(db, order.siteOrderNumber),
      }));
    res.json(orders);
  });

  app.get('/api/site-orders/:siteOrderNumber', authenticate, requirePermission('view_all'), async (req, res) => {
    const db = await getDatabaseSnapshot();
    const order = db.siteOrders.find((s) => s.siteOrderNumber === req.params.siteOrderNumber);
    if (!order) {
      res.status(404).json({ error: 'Site order not found.' });
      return;
    }
    res.json({
      order,
      summary: computeSiteFinancialSummary(db, order.siteOrderNumber),
    });
  });

  app.post('/api/site-orders', authenticate, requirePermission('create_site_order'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const body = req.body || {};
      if (!isValidIsoDate(body.orderDate)) {
        res.status(400).json({ error: 'Valid order creation date (YYYY-MM-DD) is required.' });
        return;
      }
      if (!body.clientName?.trim() || !body.projectName?.trim() || !body.siteLocation?.trim()) {
        res.status(400).json({ error: 'Client name, project/site name, and site location are required.' });
        return;
      }
      const orderAmount = round2(Number(body.orderAmount));
      if (isNaN(orderAmount) || orderAmount <= 0) {
        res.status(400).json({ error: 'Order amount must be greater than zero.' });
        return;
      }
      const attachment = validateAttachment(body.attachment);

      const created = await withDbLock(async (db) => {
        // Sequential, atomic backend-generated site number (EK-SO-XXXX)
        const siteOrderNumber = nextSiteOrderNumber(db);
        const vatApplicability: VatTreatment = body.vatApplicability || 'Standard Rated (15%)';
        const { vatRate, vatAmount, totalAmount } = computeVat(
          orderAmount,
          vatApplicability,
          db.settings.defaultVatRate
        );
        const now = new Date().toISOString();

        const order: SiteOrder = {
          siteOrderNumber,
          orderDate: body.orderDate,
          clientName: String(body.clientName).trim(),
          projectName: String(body.projectName).trim(),
          siteLocation: String(body.siteLocation).trim(),
          projectDescription: String(body.projectDescription || '').trim(),
          workDescription: String(body.workDescription || '').trim(),
          orderAmount,
          vatApplicability,
          vatRate,
          vatAmount,
          totalOrderAmount: totalAmount,
          expectedStartDate: isValidIsoDate(body.expectedStartDate) ? body.expectedStartDate : body.orderDate,
          expectedCompletionDate: isValidIsoDate(body.expectedCompletionDate) ? body.expectedCompletionDate : '',
          projectManager: String(body.projectManager || '').trim(),
          notes: String(body.notes || '').trim(),
          attachment,
          status: body.submitForApproval ? 'Pending Approval' : 'Draft',
          createdBy: actor.id,
          createdByName: actor.fullName,
          approvedBy: '',
          approvedAt: '',
          createdAt: now,
          updatedAt: now,
        };

        db.siteOrders.push(order);
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'CREATE_SITE_ORDER',
          entityType: 'SiteOrder',
          entityId: order.siteOrderNumber,
          details: `Created site order ${order.siteOrderNumber} for ${order.clientName} — ${order.projectName} (SAR ${order.totalOrderAmount.toFixed(2)})`,
        });
        return { result: order, mutate: true };
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create site order.' });
    }
  });

  app.put('/api/site-orders/:siteOrderNumber', authenticate, requirePermission('edit_draft_site_order'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const body = req.body || {};
      const attachment = body.attachment === null ? null : body.attachment ? validateAttachment(body.attachment) : undefined;

      const updated = await withDbLock(async (db) => {
        const idx = db.siteOrders.findIndex((s) => s.siteOrderNumber === req.params.siteOrderNumber);
        if (idx === -1) throw new Error('NOT_FOUND');
        const existing = db.siteOrders[idx];
        if (existing.status !== 'Draft' && existing.status !== 'Pending Approval') {
          throw new Error(`Site order ${existing.siteOrderNumber} is ${existing.status}. Only Draft or Pending Approval orders can be edited.`);
        }

        const orderAmount = round2(Number(body.orderAmount ?? existing.orderAmount));
        if (isNaN(orderAmount) || orderAmount <= 0) {
          throw new Error('Order amount must be greater than zero.');
        }
        const vatApplicability: VatTreatment = body.vatApplicability || existing.vatApplicability;
        const { vatRate, vatAmount, totalAmount } = computeVat(
          orderAmount,
          vatApplicability,
          db.settings.defaultVatRate
        );

        const next: SiteOrder = {
          ...existing,
          // Never allow manual override of siteOrderNumber
          siteOrderNumber: existing.siteOrderNumber,
          orderDate: isValidIsoDate(body.orderDate) ? body.orderDate : existing.orderDate,
          clientName: body.clientName ? String(body.clientName).trim() : existing.clientName,
          projectName: body.projectName ? String(body.projectName).trim() : existing.projectName,
          siteLocation: body.siteLocation ? String(body.siteLocation).trim() : existing.siteLocation,
          projectDescription: body.projectDescription !== undefined ? String(body.projectDescription).trim() : existing.projectDescription,
          workDescription: body.workDescription !== undefined ? String(body.workDescription).trim() : existing.workDescription,
          orderAmount,
          vatApplicability,
          vatRate,
          vatAmount,
          totalOrderAmount: totalAmount,
          expectedStartDate: isValidIsoDate(body.expectedStartDate) ? body.expectedStartDate : existing.expectedStartDate,
          expectedCompletionDate: body.expectedCompletionDate !== undefined ? String(body.expectedCompletionDate) : existing.expectedCompletionDate,
          projectManager: body.projectManager !== undefined ? String(body.projectManager).trim() : existing.projectManager,
          notes: body.notes !== undefined ? String(body.notes).trim() : existing.notes,
          attachment: attachment !== undefined ? attachment : existing.attachment,
          status: body.submitForApproval ? 'Pending Approval' : existing.status,
          updatedAt: new Date().toISOString(),
        };

        db.siteOrders[idx] = next;
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'UPDATE_SITE_ORDER',
          entityType: 'SiteOrder',
          entityId: next.siteOrderNumber,
          details: `Updated site order ${next.siteOrderNumber} (SAR ${next.totalOrderAmount.toFixed(2)})`,
        });
        return { result: next, mutate: true };
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/site-orders/:siteOrderNumber/status', authenticate, requirePermission('approve_site_order'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const nextStatus = req.body?.status as SiteOrderStatus;
      const validStatuses: SiteOrderStatus[] = [
        'Draft',
        'Pending Approval',
        'Approved',
        'In Progress',
        'Completed',
        'Cancelled',
      ];
      if (!validStatuses.includes(nextStatus)) {
        res.status(400).json({ error: 'Invalid site order status.' });
        return;
      }

      const updated = await withDbLock(async (db) => {
        const order = db.siteOrders.find((s) => s.siteOrderNumber === req.params.siteOrderNumber);
        if (!order) throw new Error('NOT_FOUND');

        const prevStatus = order.status;
        order.status = nextStatus;
        if (nextStatus === 'Approved' && !order.approvedBy) {
          order.approvedBy = actor.fullName;
          order.approvedAt = new Date().toISOString();
        }
        order.updatedAt = new Date().toISOString();

        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'CHANGE_SITE_ORDER_STATUS',
          entityType: 'SiteOrder',
          entityId: order.siteOrderNumber,
          details: `Changed status of ${order.siteOrderNumber} from ${prevStatus} to ${nextStatus}`,
        });
        return { result: order, mutate: true };
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Status update failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  // ==================== USER MANAGEMENT (SUPER ADMIN ONLY) ====================
  app.get('/api/users', authenticate, requirePermission('manage_users'), async (_req, res) => {
    const db = await getDatabaseSnapshot();
    res.json(db.users.map(sanitizeUser));
  });

  app.post('/api/users', authenticate, requirePermission('manage_users'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const { email, fullName, role, password } = req.body || {};
      const validRoles: UserRole[] = ['Super Administrator', 'Finance Manager', 'Accountant', 'Viewer'];
      if (!email?.trim() || !fullName?.trim() || !validRoles.includes(role) || !password || String(password).length < 8) {
        res.status(400).json({ error: 'Email, full name, valid role, and password (min 8 chars) are required.' });
        return;
      }

      const created = await withDbLock(async (db) => {
        const cleanEmail = String(email).trim().toLowerCase();
        if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
          throw new Error(`User with email ${cleanEmail} already exists.`);
        }
        const { hash, salt } = hashPassword(String(password));
        const now = new Date().toISOString();
        const user: UserRecord = {
          id: `USR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          email: cleanEmail,
          fullName: String(fullName).trim(),
          role,
          isActive: true,
          passwordHash: hash,
          passwordSalt: salt,
          createdAt: now,
          updatedAt: now,
        };
        db.users.push(user);
        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'CREATE_USER',
          entityType: 'User',
          entityId: user.id,
          details: `Created user ${user.email} with role ${user.role}`,
        });
        return { result: sanitizeUser(user), mutate: true };
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create user.' });
    }
  });

  app.put('/api/users/:id', authenticate, requirePermission('manage_users'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const { fullName, role, isActive, newPassword } = req.body || {};
      const validRoles: UserRole[] = ['Super Administrator', 'Finance Manager', 'Accountant', 'Viewer'];

      const updated = await withDbLock(async (db) => {
        const user = db.users.find((u) => u.id === req.params.id);
        if (!user) throw new Error('NOT_FOUND');

        if (user.id === actor.id && isActive === false) {
          throw new Error('You cannot deactivate your own active administrator account.');
        }

        if (fullName) user.fullName = String(fullName).trim();
        if (role && validRoles.includes(role)) {
          if (user.id === actor.id && role !== 'Super Administrator') {
            throw new Error('You cannot downgrade your own Super Administrator role.');
          }
          user.role = role;
        }
        if (typeof isActive === 'boolean') user.isActive = isActive;
        if (newPassword && String(newPassword).length >= 8) {
          const { hash, salt } = hashPassword(String(newPassword));
          user.passwordHash = hash;
          user.passwordSalt = salt;
        }
        user.updatedAt = new Date().toISOString();

        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'UPDATE_USER',
          entityType: 'User',
          entityId: user.id,
          details: `Updated user ${user.email} (Role: ${user.role}, Active: ${user.isActive})`,
        });
        return { result: sanitizeUser(user), mutate: true };
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  // ==================== AUDIT LOGS & SETTINGS ====================
  app.get('/api/audit-logs', authenticate, requirePermission('view_audit_logs'), async (_req, res) => {
    const db = await getDatabaseSnapshot();
    res.json(db.auditLogs.slice(0, 300));
  });

  app.get('/api/settings', authenticate, requirePermission('view_all'), async (_req, res) => {
    const db = await getDatabaseSnapshot();
    res.json(db.settings);
  });

  app.put('/api/settings', authenticate, requirePermission('manage_categories_vat'), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.authUser!;
      const body = req.body || {};
      const updated = await withDbLock(async (db) => {
        if (body.defaultVatRate !== undefined) {
          const rate = Number(body.defaultVatRate);
          if (isNaN(rate) || rate < 0 || rate > 100) {
            throw new Error('Default VAT rate must be between 0% and 100%.');
          }
          db.settings.defaultVatRate = round2(rate);
        }
        if (body.vatRegistrationNumber !== undefined) {
          db.settings.vatRegistrationNumber = String(body.vatRegistrationNumber).trim();
        }
        db.settings.updatedAt = new Date().toISOString();

        appendAuditLog(db, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'UPDATE_SETTINGS',
          entityType: 'Settings',
          entityId: 'GLOBAL',
          details: `Updated settings (Default VAT Rate: ${db.settings.defaultVatRate}%)`,
        });
        return { result: db.settings, mutate: true };
      });
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save settings.' });
    }
  });

  app.get('/api/settings/sheets-status', authenticate, requirePermission('manage_users'), async (_req, res) => {
    res.json(await getStorageStatus());
  });

  app.post('/api/settings/sheets-sync', authenticate, requirePermission('manage_users'), async (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    const status = await forceSyncToGoogleSheets();
    await withDbLock(async (db) => {
      appendAuditLog(db, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'SYNC_GOOGLE_SHEETS',
        entityType: 'Database',
        entityId: 'GOOGLE_SHEETS',
        details: status.connected ? `Synced ERP records to ${status.spreadsheetTitle}` : `Sheets sync failed: ${status.error}`,
      });
      return { result: true, mutate: true };
    });
    res.json(status);
  });

  return app;
}

async function startServer() {
  const app = createErpApp();

  // Vite / Production static serving (standalone Node server only; Vercel serves dist/ via CDN)
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Compenia ERP – Elite Kinetic Edition listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
