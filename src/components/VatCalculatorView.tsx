import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calculator,
  Check,
  Copy,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { UserRole, VatTreatment } from '../types/erp';
import { can } from '../utils/api';
import { formatDateDDMMYYYY, formatSar, todayIsoRiyadh } from '../utils/formatters';
import type { PrefillTransactionPayload } from './IncomeModule';
import { PrintBanner } from './SharedUi';

type CalcMode = 'single' | 'multi-line' | 'deduction';

interface LineItem {
  id: string;
  description: string;
  qty: string;
  unitPrice: string;
  discount: string;
  treatment: VatTreatment;
}

const TREATMENTS: VatTreatment[] = [
  'Standard Rated (15%)',
  'Zero Rated (0%)',
  'Exempt',
  'Out of Scope',
];

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function VatCalculatorView({
  userRole,
  defaultVatRate,
  onUseInIncome,
  onUseInExpense,
}: {
  userRole: UserRole;
  defaultVatRate: number;
  onUseInIncome: (payload: PrefillTransactionPayload) => void;
  onUseInExpense: (payload: PrefillTransactionPayload) => void;
}) {
  const [mode, setMode] = useState<CalcMode>('single');

  // Single-amount state
  const [amountInput, setAmountInput] = useState<string>('1000');
  const [pricingType, setPricingType] = useState<'exclusive' | 'inclusive'>('exclusive');
  const [treatment, setTreatment] = useState<VatTreatment>('Standard Rated (15%)');
  const [customRate, setCustomRate] = useState<string>(String(defaultVatRate));
  const [discountType, setDiscountType] = useState<'sar' | 'pct'>('sar');
  const [discountValue, setDiscountValue] = useState<string>('0');
  const [copied, setCopied] = useState(false);

  // Multi-line items state
  const [lineItems, setLineItems] = useState<LineItem[]>([
    { id: '1', description: 'Site Engineering & Supervision', qty: '1', unitPrice: '1000', discount: '0', treatment: 'Standard Rated (15%)' },
  ]);

  // Deduction mode state
  const [outputSalesVat, setOutputSalesVat] = useState<string>('1500');
  const [recoverablePurchaseVat, setRecoverablePurchaseVat] = useState<string>('450');
  const [nonRecoverablePurchaseVat, setNonRecoverablePurchaseVat] = useState<string>('120');
  const [invoiceRef, setInvoiceRef] = useState<string>('');

  const effectiveRate = useMemo(() => {
    if (treatment !== 'Standard Rated (15%)') return 0;
    const r = Number(customRate);
    return isNaN(r) || r < 0 ? defaultVatRate : r;
  }, [treatment, customRate, defaultVatRate]);

  // Single calculation result
  const singleResult = useMemo(() => {
    const raw = Math.max(0, Number(amountInput) || 0);
    const discVal = Math.max(0, Number(discountValue) || 0);

    if (pricingType === 'exclusive') {
      const discountAmt =
        discountType === 'pct' ? round2(raw * (Math.min(100, discVal) / 100)) : round2(Math.min(raw, discVal));
      const taxableAmount = round2(Math.max(0, raw - discountAmt));
      const vatAmount = round2(taxableAmount * (effectiveRate / 100));
      const grandTotal = round2(taxableAmount + vatAmount);
      return {
        subtotal: round2(raw),
        discount: discountAmt,
        taxableAmount,
        vatRate: effectiveRate,
        vatAmount,
        grandTotal,
      };
    } else {
      // Inclusive: extract VAT from gross amount (after optional discount on gross)
      const discountAmt =
        discountType === 'pct' ? round2(raw * (Math.min(100, discVal) / 100)) : round2(Math.min(raw, discVal));
      const grossAfterDiscount = round2(Math.max(0, raw - discountAmt));
      const taxableAmount =
        effectiveRate > 0
          ? round2(grossAfterDiscount / (1 + effectiveRate / 100))
          : grossAfterDiscount;
      const vatAmount = round2(grossAfterDiscount - taxableAmount);
      return {
        subtotal: round2(raw),
        discount: discountAmt,
        taxableAmount,
        vatRate: effectiveRate,
        vatAmount,
        grandTotal: grossAfterDiscount,
      };
    }
  }, [amountInput, pricingType, discountType, discountValue, effectiveRate]);

  // Multi-line calculation result
  const multiResult = useMemo(() => {
    let subtotal = 0;
    let totalDiscount = 0;
    let taxableTotal = 0;
    let vatTotal = 0;

    const computedLines = lineItems.map((item) => {
      const qty = Math.max(0, Number(item.qty) || 0);
      const price = Math.max(0, Number(item.unitPrice) || 0);
      const lineSub = round2(qty * price);
      const disc = round2(Math.min(lineSub, Math.max(0, Number(item.discount) || 0)));
      const lineTaxable = round2(lineSub - disc);
      const rate = item.treatment === 'Standard Rated (15%)' ? defaultVatRate : 0;
      const lineVat = round2(lineTaxable * (rate / 100));
      const lineGrand = round2(lineTaxable + lineVat);

      subtotal += lineSub;
      totalDiscount += disc;
      taxableTotal += lineTaxable;
      vatTotal += lineVat;

      return { ...item, lineSub, disc, lineTaxable, rate, lineVat, lineGrand };
    });

    return {
      lines: computedLines,
      subtotal: round2(subtotal),
      discount: round2(totalDiscount),
      taxableAmount: round2(taxableTotal),
      vatAmount: round2(vatTotal),
      grandTotal: round2(taxableTotal + vatTotal),
    };
  }, [lineItems, defaultVatRate]);

  // Deduction calculation result
  const deductionResult = useMemo(() => {
    const outVat = round2(Math.max(0, Number(outputSalesVat) || 0));
    const recIn = round2(Math.max(0, Number(recoverablePurchaseVat) || 0));
    const nonRecIn = round2(Math.max(0, Number(nonRecoverablePurchaseVat) || 0));
    const netVat = round2(outVat - recIn);
    return { outVat, recIn, nonRecIn, netVat };
  }, [outputSalesVat, recoverablePurchaseVat, nonRecoverablePurchaseVat]);

  const handleClear = () => {
    if (mode === 'single') {
      setAmountInput('0');
      setDiscountValue('0');
      setTreatment('Standard Rated (15%)');
      setCustomRate(String(defaultVatRate));
    } else if (mode === 'multi-line') {
      setLineItems([
        { id: String(Date.now()), description: '', qty: '1', unitPrice: '0', discount: '0', treatment: 'Standard Rated (15%)' },
      ]);
    } else {
      setOutputSalesVat('0');
      setRecoverablePurchaseVat('0');
      setNonRecoverablePurchaseVat('0');
      setInvoiceRef('');
    }
  };

  const handleCopy = async () => {
    const active = mode === 'multi-line' ? multiResult : singleResult;
    const text =
      mode === 'deduction'
        ? `KSA VAT Deduction Summary\nOutput VAT: ${formatSar(deductionResult.outVat)}\nEligible Input VAT: ${formatSar(deductionResult.recIn)}\nNon-Recoverable Input VAT: ${formatSar(deductionResult.nonRecIn)}\nNet VAT Position: ${formatSar(deductionResult.netVat)}`
        : `KSA VAT Calculation (${mode === 'single' ? treatment : 'Multi-Line'})\nSubtotal: ${formatSar(active.subtotal)}\nDiscount: ${formatSar(active.discount)}\nTaxable Amount: ${formatSar(active.taxableAmount)}\nVAT Amount: ${formatSar(active.vatAmount)}\nGrand Total: ${formatSar(active.grandTotal)}`;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const canCreateTx = can(userRole, 'create_draft_transaction');
  const activeSummary = mode === 'multi-line' ? multiResult : singleResult;

  return (
    <div className="space-y-6">
      <PrintBanner
        title="KSA VAT CALCULATION WORKSHEET"
        subtitle={`Standard KSA VAT Rate: ${defaultVatRate}% · Date: ${formatDateDDMMYYYY(todayIsoRiyadh())}`}
      />

      {/* Header & Mode Switch */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 no-print">
        <div>
          <h2 className="text-base font-semibold text-[#0B1F3A]">Standalone KSA VAT Calculator</h2>
          <p className="text-xs text-slate-500">
            Independent Saudi VAT calculation tool ({defaultVatRate}% standard rate). Results do not auto-post to the ledger unless sent to a new transaction.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-md">
          {(
            [
              ['single', 'Inclusive / Exclusive'],
              ['multi-line', 'Multi-Line Items'],
              ['deduction', 'VAT Deduction'],
            ] as [CalcMode, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setMode(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                mode === key ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Calculator Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Inputs */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          {mode === 'single' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Amount (SAR)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="w-full px-3 py-2.5 text-base font-mono font-semibold tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Calculation Method</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPricingType('exclusive')}
                      className={`py-2.5 px-3 text-xs font-medium rounded-md border cursor-pointer ${
                        pricingType === 'exclusive'
                          ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      VAT Exclusive (+VAT)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPricingType('inclusive')}
                      className={`py-2.5 px-3 text-xs font-medium rounded-md border cursor-pointer ${
                        pricingType === 'inclusive'
                          ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      VAT Inclusive (Extract)
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">VAT Treatment</label>
                  <select
                    value={treatment}
                    onChange={(e) => setTreatment(e.target.value as VatTreatment)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {TREATMENTS.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">VAT Rate (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    disabled={treatment !== 'Standard Rated (15%)'}
                    value={treatment === 'Standard Rated (15%)' ? customRate : '0'}
                    onChange={(e) => setCustomRate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Discount Before VAT ({discountType === 'pct' ? '%' : 'SAR'})
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
                    />
                    <select
                      value={discountType}
                      onChange={(e) => setDiscountType(e.target.value as 'sar' | 'pct')}
                      className="px-2 py-2 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      <option value="sar">SAR</option>
                      <option value="pct">%</option>
                    </select>
                  </div>
                </div>
              </div>
            </>
          )}

          {mode === 'multi-line' && (
            <div className="space-y-3">
              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-3 text-left">Item Description</th>
                      <th className="py-2 px-2 text-right w-16">Qty</th>
                      <th className="py-2 px-2 text-right w-28">Unit Price</th>
                      <th className="py-2 px-2 text-right w-24">Discount</th>
                      <th className="py-2 px-2 text-left w-40">VAT Treatment</th>
                      <th className="py-2 px-3 text-right w-28">Total (SAR)</th>
                      <th className="py-2 px-2 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {multiResult.lines.map((item, idx) => (
                      <tr key={item.id}>
                        <td className="p-2">
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx].description = e.target.value;
                              setLineItems(next);
                            }}
                            placeholder="Line item description"
                            className="w-full px-2 py-1.5 border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={item.qty}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx].qty = e.target.value;
                              setLineItems(next);
                            }}
                            className="w-full px-2 py-1.5 font-mono text-right border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx].unitPrice = e.target.value;
                              setLineItems(next);
                            }}
                            className="w-full px-2 py-1.5 font-mono text-right border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.discount}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx].discount = e.target.value;
                              setLineItems(next);
                            }}
                            className="w-full px-2 py-1.5 font-mono text-right border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <select
                            value={item.treatment}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx].treatment = e.target.value as VatTreatment;
                              setLineItems(next);
                            }}
                            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                          >
                            {TREATMENTS.map((t) => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2 text-right font-mono font-semibold tabular-nums">
                          {formatSar(item.lineGrand)}
                        </td>
                        <td className="p-2 text-center">
                          {lineItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setLineItems(lineItems.filter((_, i) => i !== idx))}
                              className="text-rose-600 hover:text-rose-800 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                onClick={() =>
                  setLineItems([
                    ...lineItems,
                    { id: String(Date.now()), description: '', qty: '1', unitPrice: '0', discount: '0', treatment: 'Standard Rated (15%)' },
                  ])
                }
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0B1F3A] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Line Item
              </button>
            </div>
          )}

          {mode === 'deduction' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600">
                Calculate Net VAT Position = Output VAT Collected minus Eligible Recoverable Input VAT. Non-recoverable input VAT is tracked separately and excluded from deduction.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Output VAT Collected on Sales (SAR)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={outputSalesVat}
                    onChange={(e) => setOutputSalesVat(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Eligible Recoverable Input VAT (SAR)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={recoverablePurchaseVat}
                    onChange={(e) => setRecoverablePurchaseVat(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Non-Recoverable Input VAT (SAR)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={nonRecoverablePurchaseVat}
                    onChange={(e) => setNonRecoverablePurchaseVat(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Supporting Tax Invoice / Return Ref</label>
                  <input
                    type="text"
                    value={invoiceRef}
                    onChange={(e) => setInvoiceRef(e.target.value)}
                    placeholder="e.g., ZATCA-Q4-2026"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 no-print">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Results'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print
              </button>
            </div>

            {canCreateTx && mode !== 'deduction' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onUseInIncome({
                      amountBeforeVat: activeSummary.taxableAmount,
                      vatTreatment: mode === 'single' ? treatment : 'Standard Rated (15%)',
                      notes: `Imported from KSA VAT Calculator (Subtotal: ${formatSar(activeSummary.subtotal)}, Discount: ${formatSar(activeSummary.discount)})`,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#0B1F3A] hover:bg-[#132B4D] rounded-md cursor-pointer"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  Use in New Income
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUseInExpense({
                      amountBeforeVat: activeSummary.taxableAmount,
                      vatTreatment: mode === 'single' ? treatment : 'Standard Rated (15%)',
                      notes: `Imported from KSA VAT Calculator (Subtotal: ${formatSar(activeSummary.subtotal)}, Discount: ${formatSar(activeSummary.discount)})`,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Use in New Expense
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Calculation Summary */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <Calculator className="w-4 h-4 text-[#0B1F3A]" />
              <h3 className="text-sm font-semibold text-[#0B1F3A]">Calculation Result</h3>
            </div>

            {mode === 'deduction' ? (
              <div className="space-y-3 text-xs">
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">Output VAT Collected</span>
                  <span className="font-mono font-semibold tabular-nums">{formatSar(deductionResult.outVat)}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">Less: Eligible Input VAT</span>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums">-{formatSar(deductionResult.recIn)}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">Non-Recoverable Input VAT (Info)</span>
                  <span className="font-mono text-amber-700 tabular-nums">{formatSar(deductionResult.nonRecIn)}</span>
                </div>
                <div className="p-4 bg-[#0B1F3A] text-white rounded-md mt-4">
                  <p className="text-[11px] text-slate-300">
                    {deductionResult.netVat >= 0 ? 'Net VAT Payable to ZATCA' : 'Net VAT Refundable / Credit'}
                  </p>
                  <p className="text-xl font-bold font-mono tabular-nums mt-1">
                    {formatSar(deductionResult.netVat)}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">Subtotal</span>
                  <span className="font-mono tabular-nums">{formatSar(activeSummary.subtotal)}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">Discount (Pre-VAT)</span>
                  <span className="font-mono text-slate-700 tabular-nums">-{formatSar(activeSummary.discount)}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-700 font-medium">Taxable Amount</span>
                  <span className="font-mono font-semibold tabular-nums">{formatSar(activeSummary.taxableAmount)}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">
                    VAT Percentage
                  </span>
                  <span className="font-mono tabular-nums">
                    {mode === 'single' ? `${singleResult.vatRate}%` : 'Mixed / Line-Based'}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-700 font-medium">VAT Amount</span>
                  <span className="font-mono font-semibold text-[#0B1F3A] tabular-nums">{formatSar(activeSummary.vatAmount)}</span>
                </div>
                <div className="p-4 bg-[#0B1F3A] text-white rounded-md mt-4">
                  <p className="text-[11px] text-slate-300">Grand Total (Incl. VAT)</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                    {formatSar(activeSummary.grandTotal)}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-[11px] text-slate-600 leading-relaxed">
            <p className="font-semibold text-[#0B1F3A] mb-1">KSA ZATCA Compliance Notice</p>
            <p>
              Structured around Saudi ZATCA VAT classifications (Standard 15%, Zero Rated 0%, Exempt, Out of Scope). This standalone calculator is an internal financial planning tool and does not issue or submit ZATCA Phase 2 e-invoices.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
