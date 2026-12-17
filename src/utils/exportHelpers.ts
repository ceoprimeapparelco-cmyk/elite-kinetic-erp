export async function exportTableToExcel(params: {
  fileName: string;
  sheetName: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: (string | number)[][];
}): Promise<void> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Compenia ERP – Elite Kinetic Edition';
  wb.created = new Date();

  const ws = wb.addWorksheet(params.sheetName.slice(0, 31));

  ws.addRow(['COMPENIA ERP — ELITE KINETIC COMPANY']);
  ws.getRow(1).font = { bold: true, size: 13, color: { argb: 'FF0B1F3A' } };

  ws.addRow([params.title]);
  ws.getRow(2).font = { bold: true, size: 11, color: { argb: 'FF1E293B' } };

  if (params.subtitle) {
    ws.addRow([params.subtitle]);
    ws.getRow(3).font = { size: 10, color: { argb: 'FF64748B' } };
  }

  ws.addRow([]);

  const headerRow = ws.addRow(params.headers);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0B1F3A' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });

  for (const row of params.rows) {
    const r = ws.addRow(row);
    r.eachCell((cell, colNumber) => {
      cell.font = { size: 10 };
      if (typeof row[colNumber - 1] === 'number') {
        cell.numFmt = '#,##0.00';
        cell.alignment = { horizontal: 'right' };
      }
    });
  }

  ws.columns.forEach((col, i) => {
    const headerLen = String(params.headers[i] || '').length;
    const maxDataLen = params.rows.reduce((max, row) => Math.max(max, String(row[i] ?? '').length), 0);
    col.width = Math.min(44, Math.max(12, headerLen + 4, maxDataLen + 3));
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = params.fileName.endsWith('.xlsx') ? params.fileName : `${params.fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportTableToPdf(params: {
  fileName: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: (string | number)[][];
  orientation?: 'portrait' | 'landscape';
}): Promise<void> {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const doc = new jsPDF({
    orientation: params.orientation || 'landscape',
    unit: 'pt',
    format: 'a4',
  });

  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 54, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text('COMPENIA ERP — ELITE KINETIC COMPANY', 36, 24);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(params.title, 36, 40);

  doc.setTextColor(51, 65, 85);
  doc.setFontSize(9);
  if (params.subtitle) {
    doc.text(params.subtitle, 36, 72);
  }

  autoTable(doc, {
    startY: params.subtitle ? 84 : 72,
    head: [params.headers],
    body: params.rows.map((r) =>
      r.map((cell) =>
        typeof cell === 'number'
          ? new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cell)
          : String(cell)
      )
    ),
    theme: 'grid',
    headStyles: {
      fillColor: [11, 31, 58],
      textColor: [255, 255, 255],
      fontSize: 8.5,
      fontStyle: 'bold',
    },
    styles: {
      fontSize: 8,
      cellPadding: 5,
      textColor: [15, 23, 42],
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  doc.save(params.fileName.endsWith('.pdf') ? params.fileName : `${params.fileName}.pdf`);
}
