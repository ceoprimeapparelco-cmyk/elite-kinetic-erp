import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { SafeUser, UserRecord, UserRole } from '../src/types/erp.ts';

const RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  const derivedSource = [
    process.env.GOOGLE_PRIVATE_KEY,
    process.env.GOOGLE_CLIENT_EMAIL,
    process.env.ADMIN_INITIAL_PASSWORD,
  ]
    .filter(Boolean)
    .join('|');
  if (derivedSource) {
    return crypto.createHash('sha256').update(derivedSource).digest('hex');
  }
  return RUNTIME_FALLBACK_SECRET;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function sanitizeUser(user: UserRecord): SafeUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

interface SessionPayload {
  userId: string;
  email: string;
  role: UserRole;
  exp: number;
}

export function signSessionToken(user: UserRecord): string {
  const payload: SessionPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
    exp: Date.now() + 12 * 60 * 60 * 1000, // 12 hours
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, signature] = token.split('.');
  if (!encoded || !signature) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.userId || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export type Permission =
  | 'view_all'
  | 'create_draft_transaction'
  | 'edit_draft_transaction'
  | 'post_transaction'
  | 'create_draft_journal'
  | 'edit_draft_journal'
  | 'approve_post_journal'
  | 'reverse_journal'
  | 'create_site_order'
  | 'edit_draft_site_order'
  | 'approve_site_order'
  | 'manage_coa'
  | 'manage_categories_vat'
  | 'manage_users'
  | 'view_audit_logs'
  | 'export_reports';

const ROLE_PERMISSIONS: Record<UserRole, Set<Permission>> = {
  'Super Administrator': new Set<Permission>([
    'view_all',
    'create_draft_transaction',
    'edit_draft_transaction',
    'post_transaction',
    'create_draft_journal',
    'edit_draft_journal',
    'approve_post_journal',
    'reverse_journal',
    'create_site_order',
    'edit_draft_site_order',
    'approve_site_order',
    'manage_coa',
    'manage_categories_vat',
    'manage_users',
    'view_audit_logs',
    'export_reports',
  ]),
  'Finance Manager': new Set<Permission>([
    'view_all',
    'create_draft_transaction',
    'edit_draft_transaction',
    'post_transaction',
    'create_draft_journal',
    'edit_draft_journal',
    'approve_post_journal',
    'reverse_journal',
    'create_site_order',
    'edit_draft_site_order',
    'approve_site_order',
    'manage_categories_vat',
    'view_audit_logs',
    'export_reports',
  ]),
  Accountant: new Set<Permission>([
    'view_all',
    'create_draft_transaction',
    'edit_draft_transaction',
    'create_draft_journal',
    'edit_draft_journal',
    'create_site_order',
    'edit_draft_site_order',
    'export_reports',
  ]),
  Viewer: new Set<Permission>(['view_all']),
};

export function hasPermission(role: UserRole, perm: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(perm) ?? false;
}

export interface AuthenticatedRequest extends Request {
  authUser?: SafeUser;
}

export function createAuthMiddleware(getUsers: () => Promise<UserRecord[]>) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Invalid or expired session token.' });
        return;
      }
      const users = await getUsers();
      const user = users.find((u) => u.id === payload.userId);
      if (!user || !user.isActive) {
        res.status(401).json({ error: 'User account is inactive or no longer exists.' });
        return;
      }
      req.authUser = sanitizeUser(user);
      next();
      return;
    }

    if (process.env.REQUIRE_AUTH === 'true') {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    // Direct workspace access (no username/password required for now)
    const users = await getUsers();
    const activeAdmin =
      users.find((u) => u.isActive && u.role === 'Super Administrator') ||
      users.find((u) => u.isActive);

    if (activeAdmin) {
      req.authUser = sanitizeUser(activeAdmin);
    } else {
      const now = new Date().toISOString();
      req.authUser = {
        id: 'USR-WORKSPACE',
        email: 'finance@elitekinetic.sa',
        fullName: 'Elite Kinetic Finance',
        role: 'Super Administrator',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
    }
    next();
  };
}

export function requirePermission(perm: Permission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!hasPermission(req.authUser.role, perm)) {
      res.status(403).json({
        error: `Access denied. Role "${req.authUser.role}" lacks required permission (${perm}).`,
      });
      return;
    }
    next();
  };
}
