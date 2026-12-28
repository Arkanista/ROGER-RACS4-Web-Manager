import { formatDate } from './dateUtils.js';

/**
 * Narzędzie do generowania czarno-białego wydruku tabeli bez zbędnego formatowania.
 * Działa w izolowanym oknie/iframe z czarno-białym szablonem A4 (landscape lub portrait).
 */

export function printCleanReport({
  title = 'Raport Systemu PR Master',
  subtitle = '',
  filters = [],
  totalCount = 0,
  columns = [],
  rows = [],
  orientation = 'landscape' // 'landscape' | 'portrait'
}) {
  const html = generateReportHtml({ title, subtitle, filters, totalCount, columns, rows, orientation });

  // Utwórz ukryty iframe dla stabilnego drukowania bez blokowania przez popup-blockery
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();

    // Po załadowaniu wywołaj okno drukowania
    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (err) {
        console.error('Błąd wywołania drukowania w iframe:', err);
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 3000);
      }
    }, 350);
  } catch (err) {
    console.error('Błąd generowania dokumentu wydruku:', err);
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function generateReportHtml({ title, subtitle, filters, totalCount, columns, rows, orientation }) {
  const now = new Date();
  const dateStr = formatDate(now);
  const timeStr = now.toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

  const filterStrings = (filters || [])
    .filter(f => f && f.value)
    .map(f => `<strong>${escapeHtml(f.label)}:</strong> ${escapeHtml(f.value)}`);

  const safeOrientation = orientation === 'portrait' ? 'portrait' : 'landscape';

  const theadHtml = columns.map(c => `<th style="${escapeHtml(c.style || '')}">${escapeHtml(c.label)}</th>`).join('');

  const tbodyHtml = rows.map((row) => {
    const cells = columns.map(c => {
      const val = row[c.key] !== undefined && row[c.key] !== null ? row[c.key] : '';
      return `<td style="${escapeHtml(c.cellStyle || '')}">${escapeHtml(val)}</td>`;
    }).join('');
    return `<tr>${cells}</tr>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: A4 ${safeOrientation};
      margin: 10mm 10mm 12mm 10mm;
    }
    *, *:before, *:after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff !important;
      color: #000000 !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, Helvetica, sans-serif;
      font-size: 8.5pt;
      line-height: 1.25;
    }
    .report-header {
      border-bottom: 2px solid #000000;
      padding-bottom: 6px;
      margin-bottom: 8px;
    }
    .report-title {
      font-size: 13pt;
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin: 0 0 3px 0;
      color: #000000;
    }
    .report-subtitle {
      font-size: 9pt;
      color: #333333;
      margin: 0 0 4px 0;
    }
    .report-meta {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      font-size: 8pt;
      color: #111111;
      margin-top: 4px;
      gap: 8px;
    }
    .report-filters {
      font-size: 8pt;
      color: #222222;
      margin-top: 3px;
    }
    table.report-table {
      width: 100%;
      border-collapse: collapse;
      page-break-inside: auto;
      margin-top: 6px;
      font-size: 8pt;
    }
    thead {
      display: table-header-group;
    }
    tr {
      page-break-inside: avoid;
      page-break-after: auto;
    }
    th, td {
      border: 1px solid #444444;
      padding: 4px 6px;
      text-align: left;
      vertical-align: top;
      color: #000000;
    }
    th {
      background-color: #f0f0f0 !important;
      font-weight: bold;
      font-size: 8pt;
      border-bottom: 2px solid #000000;
    }
    tr:nth-child(even) td {
      background-color: #fbfbfb !important;
    }
    .footer-note {
      margin-top: 10px;
      font-size: 7.5pt;
      color: #444444;
      display: flex;
      justify-content: space-between;
      border-top: 1px solid #888888;
      padding-top: 4px;
    }
  </style>
</head>
<body>
  <div class="report-header">
    <h1 class="report-title">${escapeHtml(title)}</h1>
    ${subtitle ? `<div class="report-subtitle">${escapeHtml(subtitle)}</div>` : ''}
    <div class="report-meta">
      <div>Data wydruku: <strong>${dateStr}, godz. ${timeStr}</strong></div>
      <div>Liczba pozycji: <strong>${totalCount}</strong></div>
    </div>
    ${filterStrings.length > 0 ? `
    <div class="report-filters">
      Zastosowane filtry: ${filterStrings.join(' &bull; ')}
    </div>` : ''}
  </div>

  <table class="report-table">
    <thead>
      <tr>${theadHtml}</tr>
    </thead>
    <tbody>
      ${tbodyHtml}
    </tbody>
  </table>

  <div class="footer-note">
    <span>System Kontroli Dostępu Roger PR Master</span>
    <span>Wydruk tabeli (wszystkie pozycje pasujące do filtrów)</span>
  </div>
</body>
</html>`;
}
