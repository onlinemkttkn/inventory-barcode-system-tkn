import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const F = createRequire(import.meta.url)('../js/tkn-receiving-file.js');
export function receivingFixture() {
  return [
    { name: 'Pivot Table 1', rows: [['main_category','SUM of item_quantity'],['Fashion',99]] },
    { name: 'Liquidate list', rows: [
      ['order_sn','tracking_number','tracking_number2','sku_id','item_quantity','item_price_pp','total item_price_pp','box_id','item_name','main_category','sub_category'],
      ['ORDER1','001234','991234','00001',2,50,100,'OLD1','เสื้อสีฟ้า','Women Clothes','Tops'],
      ['ORDER1','001234','991234','00002',1,70,70,'OLD2','เสื้อสีฟ้า','Women Clothes','Tops'],
      ['ORDER2','9988','9988','00003',1,90,90,'OLD3','ของเล่น','Toys','Toys'],
      ['ORDER2','9988','9988','00004',1,90,90,'OLD4','ของเล่น','Toys','Toys'],
    ] },
    { name: 'สแกนไฟล์นี้!!', rows: [
      ['tracking_number',' quantity ',' price per pc ',' total price ','box_id','item_name','main_category'],
      ['001234.00',2,50,100,'NEW1','เสื้อสีฟ้า','เสื้อสีฟ้า'],
      [],
      ['9988.00',1,90,90,'NEW2','ของเล่น','Toys'],
      ['9988.00',1,90,90,'NEW2','ของเล่น','Toys'],
      ['INCOMPLETE','','','','','',''],
    ] },
    { name: 'Sheet1', rows: [['Order SN',' Tracking TN'],['ORDER1','001234']] },
    { name: 'Sheet2', rows: [['order_sn','tracking_number2','item_quantity','item_price_pp','total_item_price','box_id','item_name'],['ORDER1','991234',2,50,100,'NEW1','เสื้อสีฟ้า']] },
  ];
}
const analysis = F.inspect(receivingFixture());
assert.equal(analysis.preferred, 'สแกนไฟล์นี้!!');
assert.equal(analysis.sheets.filter(sheet => sheet.helper).length, 2);
const rows = F.prepare(analysis, analysis.preferred);
assert.equal(rows.length, 4);
assert.deepEqual(rows.map(row => row.line), [2,4,5,6]);
assert.equal(rows[0].fields.sku, '00001');
assert.equal(rows[0].fields.tracking, '001234');
assert.equal(rows[0].fields.box, 'NEW1');
assert.equal(rows[0].fields.category, 'Women Clothes');
assert.equal(rows[0].fields.subCategory, 'Tops');
assert.equal(rows[1].fields.sku, '');
assert.ok(rows[1].diagnostics.includes('AMBIGUOUS_SKU'));
assert.ok(rows[2].diagnostics.includes('DUPLICATE_LINE'));
assert.ok(rows[3].diagnostics.includes('NO_SKU_MATCH'));
assert.equal(F.number(''), null);
assert.equal(F.number('1,200.50'), 1200.5);
const secondary = F.prepare(analysis, 'Sheet2');
assert.equal(secondary.length, 1);
assert.equal(secondary[0].fields.tracking, '991234');
assert.equal(secondary[0].fields.sku, '00001');
assert.equal(secondary[0].fields.totalCost, 100);
console.log('PASS operative sheet, reference-only sheets, header variants, original line numbers, numeric tracking, SKU leading zeroes, price-based matching, ambiguity and duplicate preservation');
