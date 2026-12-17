(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TKNMarketplaceMatch=api;})(typeof globalThis==='undefined'?window:globalThis,function(){
 'use strict';
 const text=value=>String(value??'').trim();
 function index(products){const codes=new Map(),barcodes=new Map();for(const product of products){for(const [map,key] of [[codes,text(product.product_code)],[barcodes,text(product.barcode)]]){if(!key)continue;if(!map.has(key))map.set(key,[]);map.get(key).push(product);}}return {codes,barcodes};}
 function resolve(catalog,item){const explicit=text(item.product_code),sku=text(item.sku_id);let candidates=catalog.codes.get(explicit||sku)||[];if(!explicit&&!candidates.length)candidates=catalog.barcodes.get(sku)||[];const unique=[...new Map(candidates.map(product=>[product.id,product])).values()];return unique.length===1?{type:'existing',product:unique[0]}:unique.length>1?{type:'ambiguous',candidates:unique}:{type:'missing',product:null};}
 return Object.freeze({index,resolve});
});
