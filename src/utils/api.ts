import type { UserRole } from '../types/erp';

// Stored strictly in JS memory (never localStorage or sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export type ClientPermission =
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

const PERM_MATRIX: Record<UserRole, Set<ClientPermission>> = {
  'Super Administrator': new Set<ClientPermission>([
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
  'Finance Manager': new Set<ClientPermission>([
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
  Accountant: new Set<ClientPermission>([
    'create_draft_transaction',
    'edit_draft_transaction',
    'create_draft_journal',
    'edit_draft_journal',
    'create_site_order',
    'edit_draft_site_order',
    'export_reports',
  ]),
  Viewer: new Set<ClientPermission>([]),
};

export function can(role: UserRole | undefined, perm: ClientPermission): boolean {
  if (!role) return false;
  return PERM_MATRIX[role]?.has(perm) ?? false;
}
