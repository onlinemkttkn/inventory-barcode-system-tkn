/* Read large workbooks away from the scanning interface. */
'use strict';
importScripts('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
self.onmessage = ({ data }) => {
  try {
    const workbook = XLSX.read(data, { type: 'array', cellDates: false, cellFormula: false });
    const sheets = workbook.SheetNames.map(name => {
      const sheet = workbook.Sheets[name];
      // Excel may format a million empty rows. Keep original row numbers without iterating them.
      let lastRow = 0, lastColumn = 0;
      for (const [address, cell] of Object.entries(sheet)) {
        if (address.startsWith('!') || !cell || cell.v == null || cell.v === '') continue;
        const point = XLSX.utils.decode_cell(address);
        lastRow = Math.max(lastRow, point.r); lastColumn = Math.max(lastColumn, point.c);
      }
      return { name, rows: XLSX.utils.sheet_to_json(sheet, {
        header: 1, raw: false, defval: '', blankrows: true,
        range: { s: { r: 0, c: 0 }, e: { r: lastRow, c: lastColumn } },
      }) };
    });
    self.postMessage({ sheets });
  } catch (error) { self.postMessage({ error: error.message || 'อ่าน Excel ไม่สำเร็จ' }); }
};
