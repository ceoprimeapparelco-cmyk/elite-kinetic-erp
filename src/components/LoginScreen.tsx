import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import type { SafeUser } from '../types/erp';
import { apiRequest, setAuthToken } from '../utils/api';

interface LoginScreenProps {
  needsInitialSetup: boolean;
  envPasscodeConfigured: boolean;
  bootstrapError?: string;
  onRetryBootstrap?: () => void;
  onAuthenticated: (user: SafeUser) => void;
}

export function LoginScreen({
  needsInitialSetup,
  envPasscodeConfigured,
  bootstrapError,
  onRetryBootstrap,
  onAuthenticated,
}: LoginScreenProps) {
  const [mode, setMode] = useState<'setup' | 'login'>(needsInitialSetup ? 'setup' : 'login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  React.useEffect(() => {
    setMode(needsInitialSetup ? 'setup' : 'login');
  }, [needsInitialSetup]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'setup') {
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      const endpoint = mode === 'setup' ? '/api/auth/setup-admin' : '/api/auth/login';
      const body =
        mode === 'setup'
          ? { fullName: fullName.trim(), email: email.trim(), password }
          : { email: email.trim(), password };
      const res = await apiRequest<{ token: string; user: SafeUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1F3A] flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg shadow-2xl overflow-hidden">
        <div className="px-8 pt-8 pb-6 border-b border-slate-200 bg-white">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-md bg-[#0B1F3A] text-white flex items-center justify-center font-bold text-lg tracking-tight">
              EK
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#0B1F3A] tracking-tight leading-tight">
                COMPENIA ERP
              </h1>
              <p className="text-xs font-medium text-slate-500">Elite Kinetic Company</p>
            </div>
          </div>

          <h2 className="text-xl font-semibold text-slate-900">
            {mode === 'setup' ? 'Initialize Super Administrator' : 'Finance & Site Operations Sign In'}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {mode === 'setup'
              ? 'First-time deployment setup. Create the primary Super Administrator credentials for Elite Kinetic Company.'
              : envPasscodeConfigured
                ? 'Enter your email and configured administrator passcode or user password.'
                : 'Sign in with your authorized Elite Kinetic Company credentials.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="px-8 py-6 space-y-4">
          {bootstrapError && (
            <div className="p-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md space-y-2">
              <p>{bootstrapError}</p>
              {onRetryBootstrap && (
                <button
                  type="button"
                  onClick={onRetryBootstrap}
                  className="font-semibold underline text-amber-950 cursor-pointer"
                >
                  Retry Connection
                </button>
              )}
            </div>
          )}
          {error && (
            <div className="p-3 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-md">
              {error}
            </div>
          )}

          {mode === 'setup' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Full Name
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g., Abdullah Al-Harbi"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Corporate Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="finance@elitekinetic.sa"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'setup' ? 'Minimum 8 characters' : 'Enter your password'}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
            />
          </div>

          {mode === 'setup' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Confirm Password
              </label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-[#0B1F3A] hover:bg-[#132B4D] disabled:opacity-60 text-white text-sm font-medium rounded-md transition-colors cursor-pointer"
          >
            {mode === 'setup' ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>
              {loading
                ? 'Verifying...'
                : mode === 'setup'
                  ? 'Create Super Administrator'
                  : 'Sign In to Compenia ERP'}
            </span>
          </button>
        </form>

        <div className="px-8 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>Currency: SAR · Asia/Riyadh</span>
          <span>Role-Based Access Control</span>
        </div>
      </div>
    </div>
  );
}
