import type { AttachmentMeta } from '../types/erp';

export function formatSar(amount: number): string {
  const num = Number(amount) || 0;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(num));
  return num < 0 ? `-SAR ${formatted}` : `SAR ${formatted}`;
}

export function formatNumber(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0);
}

/**
 * Formats ISO YYYY-MM-DD strictly as DD-MM-YYYY per Elite Kinetic Company standard.
 */
export function formatDateDDMMYYYY(isoDate: string): string {
  if (!isoDate) return '—';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function formatDateTimeRiyadh(isoTimestamp: string): string {
  if (!isoTimestamp) return '—';
  try {
    const dt = new Date(isoTimestamp);
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Riyadh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(dt);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.day}-${map.month}-${map.year} ${map.hour}:${map.minute}:${map.second}`;
  } catch {
    return isoTimestamp;
  }
}

export function todayIsoRiyadh(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function readFileAsAttachment(file: File): Promise<AttachmentMeta> {
  return new Promise((resolve, reject) => {
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Only PDF, PNG, JPG, or WEBP attachments are allowed.'));
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      reject(new Error('Attachment must be 2 MB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        dataUrl: String(reader.result || ''),
        uploadedAt: new Date().toISOString(),
      });
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}
