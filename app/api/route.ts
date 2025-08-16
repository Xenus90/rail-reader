import { NextRequest, NextResponse } from 'next/server';
import pdf from 'pdf-parse';
import * as XLSX from 'xlsx';

/**
 * Parses the raw text extracted from a PDF and converts it into a 2D array,
 * suitable for creating a structured Excel sheet that mirrors the PDF's layout.
 * @param text The raw text content from the PDF.
 * @returns A 2D array of strings and numbers for the worksheet.
 */
function parsePdfToSheetData(text: string): (string | number | null)[][] {
    const lines = text.split('\n').map(l => l.trim()).filter(l => l);
    const sheetData: (string | number | null)[][] = [];

    // This regex is designed to capture the main data rows from the PDF.
    // It looks for a structure like: [Description] [Unit] [Price] ₪ [Quantity] [Total] ₪
    const rowRegex = /^(.*?)\s+([א-ת"']+)\s+([\d,.-]+)\s+₪\s+([\d,.-]+)\s+([\d,.-]+)\s+₪$/;

    const headerIndex = lines.findIndex(line => line.includes('תיאור') && line.includes('יחידת מידה'));

    // Add all lines before the main table header as full-width rows.
    // This preserves the document's header information.
    for (let i = 0; i < headerIndex; i++) {
        sheetData.push([lines[i], null, null, null, null, null]);
    }

    // Add a structured header row for the main table.
    sheetData.push(['פרטים', 'תיאור', 'יחידת מידה', 'מחיר יחידה', 'כמות', 'סה"כ']);

    // Process all lines after the header.
    for (let i = headerIndex + 1; i < lines.length; i++) {
        const line = lines[i];
        const match = line.match(rowRegex);

        if (match) {
            // If the line matches a data row, parse it into columns.
            const descriptionPart = match[1].trim();
            const unit = match[2].trim();
            const unitPrice = parseFloat(match[3].replace(/,/g, ''));
            // Handle cases where quantity is represented by a dash.
            const quantity = match[4] === '-' ? 0 : parseFloat(match[4].replace(/,/g, ''));
            const total = parseFloat(match[5].replace(/,/g, ''));

            // The description part often contains leading numbers/details.
            // This regex separates them from the textual description.
            const detailRegex = /^([\d\s.]*)\s*(.*)$/;
            const descMatch = descriptionPart.match(detailRegex);
            const details = descMatch ? descMatch[1].trim() : '';
            const description = descMatch ? descMatch[2].trim() : descriptionPart;

            sheetData.push([details, description, unit, unitPrice, quantity, total]);
        } else {
            // If it's not a data row, treat it as an informational row (e.g., chapter title, summary).
            // It will span the entire width of the table.
            sheetData.push([line, null, null, null, null, null]);
        }
    }

    return sheetData;
}


export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const file = formData.get('file') as File;

  if (!file) {
    return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
  }

  try {
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const data = await pdf(buffer);

    const sheetData = parsePdfToSheetData(data.text);
    
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(sheetData);

    // Configure merged cells for rows that should span the whole table width.
    const merges: XLSX.Range[] = [];
    sheetData.forEach((row, index) => {
        if (row.length > 1 && row[1] === null) {
            merges.push({ s: { r: index, c: 0 }, e: { r: index, c: 5 } }); // Merge 6 columns
        }
    });
    ws['!merges'] = merges;

    // Set column widths for better readability.
    ws['!cols'] = [
        { wch: 20 }, // Details
        { wch: 60 }, // Description
        { wch: 12 }, // Unit
        { wch: 15 }, // Unit Price
        { wch: 12 }, // Quantity
        { wch: 15 }, // Total
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name.replace(/\.pdf$/, '.xlsx'))}`,
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Failed to process file' }, { status: 500 });
  }
}
