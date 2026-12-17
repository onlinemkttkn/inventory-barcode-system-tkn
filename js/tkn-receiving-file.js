(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TKNReceivingFile = api;
})(typeof globalThis === 'undefined' ? window : globalThis, function () {
  'use strict';
  const text = value => String(value ?? '').trim();
  const header = value => text(value).toLowerCase().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ');
  const identifier = value => text(value).replace(/^(\d+)\.0+$/, '$1');
  const matchKey = value => identifier(value).toUpperCase().replace(/\s+/g, '');
  const number = value => text(value) === '' ? null : Number(text(value).replace(/,/g, ''));
  const aliases = {
    batch: ['batch', 'wk', 'week', 'lot', 'batch no'],
    tracking: ['tracking', 'tracking number', 'inbound tracking number', 'actual tracking', 'tracking tn', 'rms return item id'],
    tracking2: ['tracking number2', 'tracking number 2'],
    order: ['order sn', 'order', 'order number', 'orderno'],
    sku: ['sku', 'sku id', 'seller sku', 'product code', 'item sku'],
    barcode: ['barcode', 'ean', 'upc', 'jan', 'gtin'],
    qty: ['quantity', 'qty', 'item quantity', 'product quantity', 'จำนวน'],
    unitCost: ['price per', 'price per pc', 'product unit price', 'item price pp', 'unit price', 'cogs amount', 'cogs', 'cost', 'cost price'],
    totalCost: ['total price', 'total item price pp', 'total item price', 'total cost', 'amount', 'total amount'],
    box: ['box id', 'device', 'pallet', 'pallet id'],
    name: ['item name', 'product name', 'name', 'ชื่อสินค้า'],
    category: ['main category', 'product category', 'category', 'item category name'],
    subCategory: ['sub category', 'subcategory'],
    status: ['status', 'qc result', 'order type', 'condition'],
    shop: ['shop', 'shop id', 'seller name', 'seller', 'supplier'],
    business: ['business type', 'source', 'platform'],
  };
  function mapHeaders(row) {
    const map = {};
    row.forEach((value, index) => {
      const key = header(value);
      for (const [field, names] of Object.entries(aliases)) {
        if (names.includes(key)) { if (map[field] == null) map[field] = index; break; }
      }
    });
    return map;
  }
  function parseSheet(sheet) {
    let map;
    const records = [];
    for (let index = 0; index < sheet.rows.length; index++) {
      const row = sheet.rows[index] || [];
      if (!row.some(value => text(value))) continue;
      const found = mapHeaders(row);
      if (Object.keys(found).length >= 3 || (found.order != null && found.tracking != null)) { map = found; continue; }
      if (/^WK/i.test(text(row[0])) && text(row[1]) && number(row[2]) > 0 && row.length >= 7) {
        map = { batch: 0, tracking: 1, qty: 2, unitCost: 3, totalCost: 4, box: 5, name: 6, category: 7 };
      }
      if (!map) continue;
      const fields = Object.fromEntries(Object.keys(map).map(field => [field, row[map[field]] ?? '']));
      if (![fields.tracking, fields.tracking2, fields.order, fields.sku, fields.barcode].some(value => text(value))) continue;
      for (const field of ['tracking', 'tracking2', 'order', 'sku', 'barcode']) fields[field] = identifier(fields[field]);
      records.push({ fields, line: index + 1, sheet: sheet.name, raw: row });
    }
    const productRows = records.filter(record => text(record.fields.name) || record.fields.qty !== undefined);
    const helper = /pivot|summary|สรุป|บันทึกของเสีย|scan form|th tracking/i.test(sheet.name) || !productRows.length;
    return { name: sheet.name, records: helper ? [] : records, helper, scan: /สแกน|scan/i.test(sheet.name), headerKeys: map ? Object.keys(map) : [] };
  }
  function inspect(sheets) {
    const parsed = sheets.map(parseSheet);
    const available = parsed.filter(sheet => !sheet.helper && sheet.records.length);
    const preferred = available.find(sheet => sheet.scan) || [...available].sort((a, b) =>
      Number(b.headerKeys.includes('sku')) - Number(a.headerKeys.includes('sku')) || b.records.length - a.records.length)[0];
    return { sheets: parsed, preferred: preferred?.name || '' };
  }
  function prepare(analysis, sheetName) {
    const source = analysis.sheets.find(sheet => sheet.name === sheetName);
    if (!source || source.helper) return [];
    const index = new Map();
    for (const sheet of analysis.sheets) {
      if (sheet.name === sheetName) continue;
      for (const record of sheet.records) {
        if (!text(record.fields.sku)) continue;
        for (const key of new Set([record.fields.tracking, record.fields.tracking2].map(matchKey).filter(Boolean))) {
          if (!index.has(key)) index.set(key, []);
          index.get(key).push(record);
        }
      }
    }
    const seen = new Set();
    return source.records.map(record => {
      const fields = { ...record.fields };
      fields.tracking ||= fields.tracking2;
      const candidates = (index.get(matchKey(fields.tracking)) || []).filter(candidate =>
        matchKey(candidate.fields.name) === matchKey(fields.name) && text(fields.name));
      const priced = candidates.filter(candidate => number(fields.unitCost) != null &&
        Math.abs(number(candidate.fields.unitCost) - number(fields.unitCost)) < 0.005);
      const exact = priced.length ? priced : candidates;
      const identities = new Set(exact.map(candidate => candidate.fields.sku));
      const diagnostics = [];
      if (!text(fields.sku) && identities.size === 1) {
        const reference = exact[0];
        fields.sku = reference.fields.sku;
        fields.order ||= reference.fields.order;
        const categories = new Set(exact.map(candidate => JSON.stringify([candidate.fields.category, candidate.fields.subCategory])));
        if (categories.size === 1) {
          if (!text(fields.category) || matchKey(fields.category) === matchKey(fields.name)) fields.category = reference.fields.category;
          fields.subCategory ||= reference.fields.subCategory;
        }
      } else if (!text(fields.sku)) diagnostics.push(identities.size > 1 ? 'AMBIGUOUS_SKU' : 'NO_SKU_MATCH');
      const identity = JSON.stringify([fields.tracking, fields.order, fields.sku, fields.barcode, fields.name, fields.qty, fields.unitCost, fields.totalCost, fields.box]);
      if (seen.has(identity)) diagnostics.push('DUPLICATE_LINE');
      seen.add(identity);
      return { ...record, fields, diagnostics };
    });
  }
  return Object.freeze({ text, identifier, matchKey, number, mapHeaders, inspect, prepare });
});
