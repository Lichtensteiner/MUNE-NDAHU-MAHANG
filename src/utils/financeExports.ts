import { buildSafeCsvContent } from '../services/platformService';

export interface FinanceExportTable {
  title: string;
  periodLabel: string;
  generatedAtLabel: string;
  headers: string[];
  rows: (string | number)[][];
  totals?: { label: string; value: string }[];
  notes?: string[];
}

function escapeXml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeFormulaCell(raw: string): string {
  if (/^[=+\-@\t\r]/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

/**
 * Construit un classeur Excel SpreadsheetML (.xls) compatible Microsoft Excel,
 * LibreOffice Calc et Google Sheets, sans dépendance externe.
 */
export function buildExcelWorkbookXml(table: FinanceExportTable): string {
  const colCount = Math.max(1, table.headers.length);
  const colWidths = table.headers.map((h, i) => {
    const maxLen = Math.max(
      h.length,
      ...table.rows.slice(0, 80).map((r) => String(r[i] ?? '').length)
    );
    return Math.min(260, Math.max(85, maxLen * 7.2 + 18));
  });

  const rowsXml: string[] = [];

  // En-tête institutionnel
  rowsXml.push(
    `<Row ss:Height="26"><Cell ss:MergeAcross="${colCount - 1}" ss:StyleID="Title"><Data ss:Type="String">MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)</Data></Cell></Row>`
  );
  rowsXml.push(
    `<Row ss:Height="20"><Cell ss:MergeAcross="${colCount - 1}" ss:StyleID="Subtitle"><Data ss:Type="String">${escapeXml(table.title)}</Data></Cell></Row>`
  );
  rowsXml.push(
    `<Row ss:Height="17"><Cell ss:MergeAcross="${colCount - 1}" ss:StyleID="Meta"><Data ss:Type="String">Période : ${escapeXml(table.periodLabel)}  |  Généré le : ${escapeXml(table.generatedAtLabel)}</Data></Cell></Row>`
  );
  rowsXml.push(`<Row ss:Height="8"/>`);

  // Ligne d'en-têtes de colonnes
  rowsXml.push(
    `<Row ss:Height="22">${table.headers
      .map(
        (h) =>
          `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(sanitizeFormulaCell(h))}</Data></Cell>`
      )
      .join('')}</Row>`
  );

  // Données
  for (let rIdx = 0; rIdx < table.rows.length; rIdx++) {
    const row = table.rows[rIdx];
    const styleBase = rIdx % 2 === 1 ? 'Alt' : 'Cell';
    const cells = table.headers.map((_, cIdx) => {
      const value = row[cIdx];
      if (typeof value === 'number' && Number.isFinite(value)) {
        return `<Cell ss:StyleID="${styleBase}Num"><Data ss:Type="Number">${Math.round(value)}</Data></Cell>`;
      }
      const str = sanitizeFormulaCell(String(value ?? ''));
      return `<Cell ss:StyleID="${styleBase}"><Data ss:Type="String">${escapeXml(str)}</Data></Cell>`;
    });
    rowsXml.push(`<Row ss:Height="19">${cells.join('')}</Row>`);
  }

  // Totaux
  if (table.totals && table.totals.length > 0) {
    rowsXml.push(`<Row ss:Height="8"/>`);
    for (const total of table.totals) {
      const spanLeft = Math.max(0, colCount - 2);
      rowsXml.push(
        `<Row ss:Height="21">` +
          `<Cell ss:MergeAcross="${spanLeft}" ss:StyleID="TotalLabel"><Data ss:Type="String">${escapeXml(total.label)}</Data></Cell>` +
          `<Cell ss:StyleID="TotalVal"><Data ss:Type="String">${escapeXml(total.value)}</Data></Cell>` +
          `</Row>`
      );
    }
  }

  // Notes
  if (table.notes && table.notes.length > 0) {
    rowsXml.push(`<Row ss:Height="8"/>`);
    for (const note of table.notes) {
      rowsXml.push(
        `<Row ss:Height="16"><Cell ss:MergeAcross="${colCount - 1}" ss:StyleID="Meta"><Data ss:Type="String">${escapeXml(note)}</Data></Cell></Row>`
      );
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Font ss:FontName="Calibri" ss:Size="10" ss:Color="#111411"/></Style>
  <Style ss:ID="Title"><Font ss:FontName="Georgia" ss:Size="14" ss:Bold="1" ss:Color="#1B4332"/><Interior ss:Color="#F8F6F0" ss:Pattern="Solid"/></Style>
  <Style ss:ID="Subtitle"><Font ss:FontName="Calibri" ss:Size="12" ss:Bold="1" ss:Color="#111411"/><Interior ss:Color="#F8F6F0" ss:Pattern="Solid"/></Style>
  <Style ss:ID="Meta"><Font ss:FontName="Calibri" ss:Size="9" ss:Italic="1" ss:Color="#5C4033"/></Style>
  <Style ss:ID="Header"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#F8F6F0"/><Interior ss:Color="#1B4332" ss:Pattern="Solid"/><Alignment ss:Vertical="Center" ss:WrapText="1"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#A68438"/></Borders></Style>
  <Style ss:ID="Cell"><Alignment ss:Vertical="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#DFDAD0"/></Borders></Style>
  <Style ss:ID="CellNum"><NumberFormat ss:Format="#,##0"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#DFDAD0"/></Borders></Style>
  <Style ss:ID="Alt"><Interior ss:Color="#F8F6F0" ss:Pattern="Solid"/><Alignment ss:Vertical="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#DFDAD0"/></Borders></Style>
  <Style ss:ID="AltNum"><NumberFormat ss:Format="#,##0"/><Interior ss:Color="#F8F6F0" ss:Pattern="Solid"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#DFDAD0"/></Borders></Style>
  <Style ss:ID="TotalLabel"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#1B4332"/><Interior ss:Color="#EFECE4" ss:Pattern="Solid"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/></Style>
  <Style ss:ID="TotalVal"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#111411"/><Interior ss:Color="#EFECE4" ss:Pattern="Solid"/><Alignment ss:Horizontal="Right" ss:Vertical="Center"/></Style>
 </Styles>
 <Worksheet ss:Name="Rapport">
  <Table>
   ${colWidths.map((w) => `<Column ss:AutoFitWidth="0" ss:Width="${w.toFixed(1)}"/>`).join('\n   ')}
   ${rowsXml.join('\n   ')}
  </Table>
 </Worksheet>
</Workbook>`;
}

/**
 * Convertit un texte UTF-8 en échappement PDF WinAnsiEncoding (compatible accents français).
 */
function toPdfWinAnsiLiteral(text: string): string {
  const normalized = text
    .replace(/\u202F|\u00A0/g, ' ')
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2019|\u2018/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2026/g, '...');

  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code === 0x5c || code === 0x28 || code === 0x29) {
      out += '\\' + normalized[i];
    } else if (code >= 0x20 && code <= 0x7e) {
      out += normalized[i];
    } else if (code >= 0xa0 && code <= 0xff) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += ' ';
    }
  }
  return out;
}

function truncateToFit(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return clean.slice(0, Math.max(1, maxChars - 1)) + '.';
}

/**
 * Générateur PDF 1.4 autonome (sans dépendance externe, sans window.open).
 * Produit un rapport A4 paysage propre aux couleurs institutionnelles #1B4332 / #A68438.
 */
export function buildInstitutionPdfBytes(table: FinanceExportTable): Uint8Array {
  // Format A4 Paysage (842 x 595 pt)
  const pageW = 842;
  const pageH = 595;
  const marginX = 36;
  const usableW = pageW - marginX * 2;
  const colCount = Math.max(1, table.headers.length);
  const colW = usableW / colCount;
  const rowH = 19;
  const headerTopY = pageH - 110;
  const rowsPerPage = 21;

  const totalPages = Math.max(1, Math.ceil(table.rows.length / rowsPerPage));
  const contentStreams: string[] = [];

  for (let p = 0; p < totalPages; p++) {
    const cmds: string[] = [];
    // Bandeau vert forêt
    cmds.push('0.106 0.263 0.196 rg');
    cmds.push(`0 ${pageH - 72} ${pageW} 72 re f`);
    // Filet or
    cmds.push('0.651 0.518 0.220 rg');
    cmds.push(`0 ${pageH - 75} ${pageW} 3 re f`);

    // Titre institutionnel
    cmds.push('BT /F2 14 Tf 0.973 0.965 0.941 rg');
    cmds.push(`${marginX} ${pageH - 30} Td (${toPdfWinAnsiLiteral('MUNE NDAHU MAHANG - C.I.T.R.A.B. (Ntoum, Gabon)')}) Tj ET`);
    cmds.push('BT /F1 11 Tf 0.902 0.788 0.471 rg');
    cmds.push(`${marginX} ${pageH - 50} Td (${toPdfWinAnsiLiteral(table.title)}) Tj ET`);
    cmds.push('BT /F1 8.5 Tf 0.92 0.90 0.85 rg');
    cmds.push(
      `${marginX} ${pageH - 64} Td (${toPdfWinAnsiLiteral(
        `Période : ${table.periodLabel}   |   Généré le : ${table.generatedAtLabel}   |   Page ${p + 1}/${totalPages}`
      )}) Tj ET`
    );

    // En-tête tableau
    const headerY = headerTopY;
    cmds.push('0.937 0.925 0.894 rg');
    cmds.push(`${marginX} ${headerY - 4} ${usableW} 20 re f`);
    cmds.push('0.106 0.263 0.196 RG 0.8 w');
    cmds.push(`${marginX} ${headerY - 4} m ${marginX + usableW} ${headerY - 4} l S`);

    const maxCharsPerCol = Math.max(8, Math.floor(colW / 4.8));
    for (let c = 0; c < colCount; c++) {
      const tx = marginX + c * colW + 4;
      cmds.push('BT /F2 8 Tf 0.106 0.263 0.196 rg');
      cmds.push(`${tx.toFixed(1)} ${(headerY + 3).toFixed(1)} Td (${toPdfWinAnsiLiteral(truncateToFit(table.headers[c], maxCharsPerCol))}) Tj ET`);
    }

    // Lignes
    const slice = table.rows.slice(p * rowsPerPage, (p + 1) * rowsPerPage);
    let currentY = headerY - 22;
    for (let r = 0; r < slice.length; r++) {
      if (r % 2 === 1) {
        cmds.push('0.973 0.965 0.941 rg');
        cmds.push(`${marginX} ${currentY - 4} ${usableW} ${rowH} re f`);
      }
      cmds.push('0.875 0.855 0.816 RG 0.4 w');
      cmds.push(`${marginX} ${currentY - 4} m ${marginX + usableW} ${currentY - 4} l S`);

      const row = slice[r];
      for (let c = 0; c < colCount; c++) {
        const val = row[c];
        const formatted =
          typeof val === 'number' && Number.isFinite(val)
            ? new Intl.NumberFormat('fr-FR').format(Math.round(val))
            : String(val ?? '');
        const tx = marginX + c * colW + 4;
        cmds.push('BT /F1 8 Tf 0.067 0.078 0.067 rg');
        cmds.push(`${tx.toFixed(1)} ${(currentY + 2).toFixed(1)} Td (${toPdfWinAnsiLiteral(truncateToFit(formatted, maxCharsPerCol + 2))}) Tj ET`);
      }
      currentY -= rowH;
    }

    // Totaux sur la dernière page
    if (p === totalPages - 1 && table.totals && table.totals.length > 0) {
      let totY = Math.max(58, currentY - 12);
      cmds.push('0.937 0.925 0.894 rg');
      cmds.push(`${marginX} ${totY - table.totals.length * 14 - 6} ${usableW} ${table.totals.length * 14 + 14} re f`);
      cmds.push('0.651 0.518 0.220 RG 0.8 w');
      cmds.push(`${marginX} ${totY + 8} m ${marginX + usableW} ${totY + 8} l S`);

      for (const total of table.totals) {
        cmds.push('BT /F2 9 Tf 0.106 0.263 0.196 rg');
        cmds.push(`${(marginX + 8).toFixed(1)} ${(totY - 5).toFixed(1)} Td (${toPdfWinAnsiLiteral(`${total.label} : ${total.value}`)}) Tj ET`);
        totY -= 14;
      }
    }

    // Pied de page
    cmds.push('0.875 0.855 0.816 RG 0.5 w');
    cmds.push(`${marginX} 32 m ${pageW - marginX} 32 l S`);
    cmds.push('BT /F1 7.5 Tf 0.471 0.396 0.353 rg');
    cmds.push(`${marginX} 18 Td (${toPdfWinAnsiLiteral('Document financier officiel - MUNE NDAHU MAHANG (C.I.T.R.A.B.) - Confidentiel')}) Tj ET`);

    contentStreams.push(cmds.join('\n'));
  }

  // Assemblage des objets PDF
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // placeholder 1
  const pagesId = addObj(''); // placeholder 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pageIds: number[] = [];
  for (const stream of contentStreams) {
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
        `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> ` +
        `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  const chunks: string[] = ['%PDF-1.4\n'];
  const offsets: number[] = [0];
  let byteOffset = chunks[0].length;

  for (let i = 0; i < objects.length; i++) {
    offsets.push(byteOffset);
    const entry = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    chunks.push(entry);
    byteOffset += entry.length;
  }

  const xrefOffset = byteOffset;
  chunks.push(`xref\n0 ${objects.length + 1}\n`);
  chunks.push('0000000000 65535 f \n');
  for (let i = 1; i <= objects.length; i++) {
    chunks.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  chunks.push(
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const rawPdf = chunks.join('');
  const bytes = new Uint8Array(rawPdf.length);
  for (let i = 0; i < rawPdf.length; i++) {
    bytes[i] = rawPdf.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadFinanceExcel(filenameBase: string, table: FinanceExportTable): void {
  const xml = buildExcelWorkbookXml(table);
  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
  triggerBlobDownload(`${filenameBase}.xls`, blob);
}

export function downloadFinancePdf(filenameBase: string, table: FinanceExportTable): void {
  const bytes = buildInstitutionPdfBytes(table);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  triggerBlobDownload(`${filenameBase}.pdf`, blob);
}

export function downloadFinanceCsv(filenameBase: string, table: FinanceExportTable): void {
  const csv = buildSafeCsvContent(
    table.headers,
    table.rows.map((r) => r.map((v) => String(v ?? '')))
  );
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(`${filenameBase}.csv`, blob);
}
