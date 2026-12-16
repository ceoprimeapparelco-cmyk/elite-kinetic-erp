import React from 'react';
import { Paperclip, X } from 'lucide-react';
import type { AttachmentMeta } from '../types/erp';
import { formatDateDDMMYYYY, readFileAsAttachment } from '../utils/formatters';

export function StatusText({ status }: { status: string }) {
  const colorMap: Record<string, string> = {
    Posted: 'text-emerald-700',
    Approved: 'text-emerald-700',
    Completed: 'text-emerald-700',
    Active: 'text-emerald-700',
    Recoverable: 'text-emerald-700',
    'In Progress': 'text-[#0B1F3A]',
    'Pending Approval': 'text-amber-700',
    Draft: 'text-slate-600',
    Reversed: 'text-amber-700',
    'Non-Recoverable': 'text-amber-700',
    Cancelled: 'text-rose-700',
    Inactive: 'text-rose-700',
  };
  const cls = colorMap[status] || 'text-slate-700';
  return (
    <span className={`font-medium text-xs whitespace-nowrap ${cls}`}>
      {status}
    </span>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  maxWidthClass = 'max-w-3xl',
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 no-print"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidthClass} max-h-[92vh] flex flex-col bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 bg-white">
          <div>
            <h2 className="text-lg font-semibold text-[#0B1F3A]">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function AttachmentField({
  value,
  onChange,
  disabled,
  label = 'Supporting Attachment (PDF, PNG, JPG — Max 2 MB)',
}: {
  value: AttachmentMeta | null;
  onChange: (att: AttachmentMeta | null) => void;
  disabled?: boolean;
  label?: string;
}) {
  const [error, setError] = React.useState('');

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const att = await readFileAsAttachment(file);
      onChange(att);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid file');
    }
    e.target.value = '';
  };

  return (
    <div>
      <label className="block text-xs font-medium text-slate-700 mb-1.5">{label}</label>
      <div className="flex flex-wrap items-center gap-3">
        {!disabled && (
          <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#0B1F3A] bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-md cursor-pointer transition-colors">
            <Paperclip className="w-3.5 h-3.5" />
            <span>{value ? 'Replace File' : 'Upload File'}</span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={handleFile}
              className="hidden"
            />
          </label>
        )}
        {value ? (
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <span className="font-medium truncate max-w-[220px]">{value.fileName}</span>
            <span className="text-slate-400">·</span>
            <span className="font-mono text-slate-500 tabular-nums">
              {Math.max(1, Math.round(value.sizeBytes / 1024))} KB
            </span>
            {value.dataUrl && (
              <a
                href={value.dataUrl}
                download={value.fileName}
                className="text-[#0B1F3A] underline hover:text-blue-700 ml-1"
              >
                Download
              </a>
            )}
            {!disabled && (
              <button
                type="button"
                onClick={() => onChange(null)}
                className="text-rose-600 hover:text-rose-800 ml-1 cursor-pointer"
              >
                Remove
              </button>
            )}
          </div>
        ) : (
          <span className="text-xs text-slate-400">No document attached</span>
        )}
      </div>
      {error && <p className="text-xs text-rose-600 mt-1">{error}</p>}
    </div>
  );
}

export function PrintBanner({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="hidden print:block border-b-2 border-[#0B1F3A] pb-3 mb-5">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider text-slate-600">COMPENIA ERP</p>
          <h1 className="text-xl font-bold text-[#0B1F3A]">Elite Kinetic Company</h1>
          <p className="text-sm font-semibold text-slate-800 mt-1">{title}</p>
          {subtitle && <p className="text-xs text-slate-600">{subtitle}</p>}
        </div>
        <div className="text-right text-xs text-slate-600 font-mono">
          <p>Currency: SAR</p>
          <p>Printed: {formatDateDDMMYYYY(new Date().toISOString().slice(0, 10))}</p>
        </div>
      </div>
    </div>
  );
}
