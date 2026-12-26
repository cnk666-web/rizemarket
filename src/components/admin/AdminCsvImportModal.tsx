import { useMemo, useState } from 'react';
import type { User } from '../../lib/authClient';
import { doc, serverTimestamp, writeBatch } from '../../lib/firestoreCompat';
import { AlertCircle, Check, Download, Loader2, Upload, X } from 'lucide-react';
import type { Product } from '../../types';
import { db, formatTRY } from '../../lib/firebase';
import { logAdminAction } from '../../lib/adminAudit';
import { queueStockMovementInBatch } from '../../lib/stockLedger';
import { getProductVariantOptions } from '../../lib/productVariants';

interface AdminCsvImportModalProps {
  user: User;
  products: Product[];
  onClose: () => void;
  onApplied: (updatedCount: number) => Promise<void>;
}

interface ParsedRow {
  lineNumber: number;
  sku: string;
  price?: number;
  stock?: number;
  costPrice?: number;
  active?: boolean;
  matchedProduct?: Product;
  error?: string;
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function AdminCsvImportModal({
  user,
  products,
  onClose,
  onApplied,
}: AdminCsvImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [applying, setApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const productBySku = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      if (p.fromFirestore && p.sku) {
        map.set(p.sku.toUpperCase(), p);
      }
    }
    return map;
  }, [products]);

  const parsedRows = useMemo<ParsedRow[]>(() => {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return [];

    const headerLine = lines[0].replace(/^\uFEFF/, '');
    const delimiter = headerLine.includes(';') ? ';' : ',';
    const headers = parseCsvLine(headerLine, delimiter).map((h) => h.toLowerCase());

    const skuIdx = headers.findIndex((h) => h === 'sku');
    const priceIdx = headers.findIndex((h) => h === 'price' || h === 'fiyat');
    const stockIdx = headers.findIndex((h) => h === 'stock' || h === 'stok');
    const costIdx = headers.findIndex((h) => h === 'costprice' || h === 'maliyet');
    const activeIdx = headers.findIndex((h) => h === 'active' || h === 'durum' || h === 'yayin');

    if (skuIdx === -1) return [];

    const out: ParsedRow[] = [];
    for (let i = 1; i < lines.length && out.length < 400; i += 1) {
      const cols = parseCsvLine(lines[i], delimiter);
      const sku = (cols[skuIdx] || '').toUpperCase().trim();
      if (!sku) continue;

      const matched = productBySku.get(sku);
      const row: ParsedRow = {
        lineNumber: i + 1,
        sku,
        matchedProduct: matched,
      };

      if (!matched) {
        row.error = 'Eşleşen Firestore ürünü bulunamadı';
        out.push(row);
        continue;
      }

      if (priceIdx !== -1 && cols[priceIdx] !== undefined && cols[priceIdx] !== '') {
        const val = Math.round(Number(cols[priceIdx].replace(',', '.')));
        if (Number.isFinite(val) && val > 0 && val <= 10000000) {
          row.price = val;
        } else {
          row.error = 'Geçersiz fiyat';
        }
      }

      if (stockIdx !== -1 && cols[stockIdx] !== undefined && cols[stockIdx] !== '') {
        const val = Math.round(Number(cols[stockIdx]));
        if (Number.isInteger(val) && val >= 0 && val <= 100000) {
          row.stock = val;
        } else {
          row.error = 'Geçersiz stok';
        }
      }

      if (costIdx !== -1 && cols[costIdx] !== undefined && cols[costIdx] !== '') {
        const val = Math.round(Number(cols[costIdx].replace(',', '.')));
        if (Number.isFinite(val) && val >= 0 && val <= 10000000) {
          row.costPrice = val;
        } else {
          row.error = 'Geçersiz maliyet';
        }
      }

      if (activeIdx !== -1 && cols[activeIdx] !== undefined && cols[activeIdx] !== '') {
        const raw = cols[activeIdx].toLowerCase();
        if (['1', 'true', 'evet', 'yayında', 'yayinda', 'aktif'].includes(raw)) {
          row.active = true;
        } else if (['0', 'false', 'hayır', 'hayir', 'taslak', 'pasif'].includes(raw)) {
          row.active = false;
        }
      }

      out.push(row);
    }
    return out;
  }, [rawText, productBySku]);

  const validChanges = useMemo(
    () =>
      parsedRows.filter((r) => {
        if (r.error || !r.matchedProduct) return false;
        const p = r.matchedProduct;
        return (
          (r.price !== undefined && r.price !== p.price) ||
          (r.stock !== undefined && r.stock !== p.stock) ||
          (r.costPrice !== undefined && r.costPrice !== (p.costPrice ?? 0)) ||
          (r.active !== undefined && r.active !== p.active)
        );
      }),
    [parsedRows],
  );

  function handleDownloadTemplate() {
    const header = ['sku', 'title', 'price', 'stock', 'costPrice', 'active'];
    const rows = products
      .filter((p) => p.fromFirestore)
      .map((p) => [
        p.sku,
        `"${p.title.replace(/"/g, '""')}"`,
        String(p.price),
        String(p.stock),
        String(p.costPrice ?? 0),
        p.active ? '1' : '0',
      ]);
    const csv = '\uFEFF' + [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rizeden-toplu-guncelleme-sablonu.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleFileSelect(file: File) {
    setErrorMsg('');
    try {
      const text = await file.text();
      setRawText(text);
    } catch {
      setErrorMsg('CSV dosyası okunamadı.');
    }
  }

  async function handleApplyChanges() {
    if (validChanges.length === 0) return;
    setApplying(true);
    setErrorMsg('');
    try {
      // Chunk by 180 because each stock change writes 2 docs (product + stockMovement)
      for (let i = 0; i < validChanges.length; i += 180) {
        const chunk = validChanges.slice(i, i + 180);
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();

        chunk.forEach((row, idx) => {
          const prod = row.matchedProduct!;
          const updatePayload: Record<string, unknown> = { updatedAt: nowTs };
          if (row.price !== undefined && row.price !== prod.price) {
            updatePayload.price = row.price;
            const currentOptions = getProductVariantOptions(prod);
            const ratio = prod.price > 0 ? row.price / prod.price : 1;
            const scaledOptions = currentOptions
              .slice(0, 8)
              .map((opt, optIdx) => ({
                label: opt.label.trim().slice(0, 60),
                price:
                  optIdx === 0
                    ? row.price!
                    : Math.max(1, Math.min(10000000, Math.round(opt.price * ratio))),
                stock: Math.max(0, Math.min(100000, Math.round(opt.stock))),
              }))
              .filter((opt) => opt.label.length > 0);
            if (scaledOptions.length > 0) {
              updatePayload.variantOptions = scaledOptions;
              updatePayload.variants = scaledOptions.map((o) => o.label);
            }
          }
          if (row.stock !== undefined && row.stock !== prod.stock) {
            updatePayload.stock = row.stock;
            queueStockMovementInBatch(
              batch,
              user,
              {
                productId: prod.id,
                sku: prod.sku,
                productTitle: prod.title,
                previousStock: prod.stock,
                nextStock: row.stock,
                reason: 'CSV Toplu Güncelleme',
              },
              i + idx,
            );
          }
          if (row.costPrice !== undefined && row.costPrice !== (prod.costPrice ?? 0)) {
            updatePayload.costPrice = row.costPrice;
          }
          if (row.active !== undefined && row.active !== prod.active) {
            updatePayload.active = row.active;
          }
          batch.update(doc(db, 'products', prod.id), updatePayload);
        });

        await batch.commit();
      }

      await logAdminAction(user, {
        action: 'products_csv_imported',
        targetType: 'product',
        targetId: 'csv-bulk',
        summary: `CSV içe aktarma tamamlandı: ${validChanges.length} ürün güncellendi.`,
      });

      await onApplied(validChanges.length);
      onClose();
    } catch {
      setErrorMsg('Toplu güncelleme kaydedilemedi. Yetkinizi ve değerleri kontrol edin.');
    } finally {
      setApplying(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="CSV Toplu Fiyat ve Stok İçe Aktarma"
    >
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl shadow-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0]">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">
              CSV ile Toplu Fiyat, Maliyet &amp; Stok Güncelleme
            </h3>
            <p className="text-[11px] text-[#64748B]">
              SKU üzerinden eşleştirir, stok değişikliklerini otomatik olarak stok geçmişine işler
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-[#8C2F2F]/40 px-3.5 py-2.5 text-xs text-[#8C2F2F]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="btn-secondary h-9 px-3.5 text-xs inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              CSV Dosyası Seç
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileSelect(file);
                  e.target.value = '';
                }}
              />
            </label>

            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="btn-secondary h-9 px-3.5 text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Mevcut Katalog Şablonunu İndir
            </button>
          </div>

          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`sku;price;stock;costPrice;active\nBAL-KST-450;690;24;410;1`}
            className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C]"
          />

          {parsedRows.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-[#475569] tabular-nums">
                Okunan satır: <strong className="text-[#0F172A]">{parsedRows.length}</strong> ·
                Uygulanacak değişiklik:{' '}
                <strong className="text-[#16A34A]">{validChanges.length}</strong>
              </p>

              <div className="border border-[#E2E8F0] rounded-xl overflow-x-auto max-h-60 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                      <th className="py-2 px-3 font-medium">SKU</th>
                      <th className="py-2 px-3 font-medium">Ürün</th>
                      <th className="py-2 px-3 font-medium text-right">Fiyat</th>
                      <th className="py-2 px-3 font-medium text-right">Stok</th>
                      <th className="py-2 px-3 font-medium text-right">Maliyet</th>
                      <th className="py-2 px-3 font-medium">Durum</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {parsedRows.slice(0, 80).map((row) => {
                      const p = row.matchedProduct;
                      return (
                        <tr key={`${row.lineNumber}-${row.sku}`}>
                          <td className="py-2 px-3 font-mono text-[#0F172A]">{row.sku}</td>
                          <td className="py-2 px-3 text-[#334155] truncate max-w-[180px]">
                            {p ? p.title : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">
                            {p && row.price !== undefined && row.price !== p.price
                              ? `${formatTRY(p.price)} → ${formatTRY(row.price)}`
                              : p
                                ? formatTRY(p.price)
                                : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">
                            {p && row.stock !== undefined && row.stock !== p.stock
                              ? `${p.stock} → ${row.stock}`
                              : p
                                ? p.stock
                                : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">
                            {p &&
                            row.costPrice !== undefined &&
                            row.costPrice !== (p.costPrice ?? 0)
                              ? `${formatTRY(p.costPrice ?? 0)} → ${formatTRY(row.costPrice)}`
                              : p
                                ? formatTRY(p.costPrice ?? 0)
                                : '—'}
                          </td>
                          <td className="py-2 px-3">
                            {row.error ? (
                              <span className="text-[#8C2F2F] font-medium">{row.error}</span>
                            ) : (
                              <span className="text-[#16A34A] font-medium">Hazır</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary h-9 px-4 text-xs">
            Vazgeç
          </button>
          <button
            type="button"
            disabled={applying || validChanges.length === 0}
            onClick={() => void handleApplyChanges()}
            className="btn-primary h-9 px-5 text-xs inline-flex items-center gap-1.5"
          >
            {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            {validChanges.length} Güncellemeyi Uygula
          </button>
        </div>
      </div>
    </div>
  );
}
