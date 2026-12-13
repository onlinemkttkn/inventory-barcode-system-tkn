'use strict';

const VERSION = '5.31.34-SARABUN-CATEGORIES-20261213';
const STATIC_CACHE = `tkn-static-${VERSION}`;
const PAGE_CACHE = `tkn-pages-${VERSION}`;
const CORE_ASSETS = [
  './',
  './index.html',
  './dashboard.html',
  './js/supabase-settings.js',
  './js/supabase-config.js',
  './js/supabase-client.js',
  './set-password.html',
  './js/set-password.js',
  './css/set-password.css',
  './js/dashboard-v5-31-25.js',
  './users-admin.html',
  './css/users-admin-v5-31-22.css',
  './js/users-admin-v5-31-22.js',
  './system-settings.html',
  './css/system-settings-v5-31-22.css',
  './js/system-settings-v5-31-22.js',
  './js/tkn-branding-v5-31-22.js',
  './pos.html',
  './pos-box-sale.html',
  './scanner.html',
  './mobile-stock-check.html',
  './box-qr-stock.html',
  './stock-intake.html',
  './js/inventory-workspace.js',
  './js/tkn-warehouse-context-v5-31-25.js',
  './js/inventory-stock-intake-v5-28-7.js',
  './css/inventory-stock-intake-v5-28-7.css',
  './js/tkn-unified-scanner-v5-29-0.js',
  './css/tkn-unified-scanner-v5-29-0.css',
  './sort-pack-qr.html',
  './print-labels.html',
  './receipt.html',
  './js/receipt-v5-31-22.js',
  './phase-9-2-reprint-receipt.html',
  './js/phase-9-2-reprint-receipt-v5-31-22.js',
  './products-admin.html',
  './css/products-admin-v5-31-21-ui.css',
  './css/products-admin-v5-31-24-organized-ui.css',
  './js/products-admin-ui-v5-31-21.js',
  './stock-promotions.html',
  './shopee-import.html',
  './lazada-import.html',
  './manual-product-import.html',
  './reports.html',
  './transactions.html',
  './phase-9-2-bill-search.html',
  './import-export.html',
  './universal-import.html',
  './css/universal-import-v5-28-1.css',
  './js/universal-import-v5-31-8.js',
  './js/universal-receiving-v5-31-11.js',
  './css/universal-receiving-v5-31-11.css',
  './js/tkn-thai-product-name-v5-31-8.js',
  './js/manual-product-import-v5-31-8.js',
  './js/shopee-import-v5-31-8.js',
  './js/lazada-import-v5-31-8.js',
  './js/import-export-v5-31-8.js',
  './inventory-operations.html',
  './sales-history.html',
  './offline.html',
  './manifest.webmanifest',
  './favicon.svg',
  './assets/tkn-company-logo.png',
  './assets/icons/tkn-app-192.png',
  './assets/icons/tkn-app-512.png',
  './assets/icons/tkn-app-maskable-512.png',
  './css/global-font.css',
  './assets/fonts/sarabun/Sarabun-Regular.ttf',
  './assets/fonts/sarabun/Sarabun-Medium.ttf',
  './assets/fonts/sarabun/Sarabun-SemiBold.ttf',
  './assets/fonts/sarabun/Sarabun-Bold.ttf',
  './assets/fonts/sarabun/Sarabun-ExtraBold.ttf',
  './assets/fonts/sarabun/Sarabun-Italic.ttf',
  './css/theme-red-yellow-black.css',
  './css/ui-modern-v5-19.css',
  './css/app-shell-v5-19.css',
  './css/ui-refinement-v5-20-4.css',
  './css/sort-pack-qr-v5-20-2.css',
  './css/sort-pack-qr-v5-25-6.css',
  './css/print-labels-v5-25-0.css',
  './css/products-admin-v5-25-0.css',
  './css/stock-promotions-v5-25-0.css',
  './css/box-qr-stock-v5-25-6.css',
  './css/box-history-v5-28-3.css',
  './css/box-lifecycle-v5-28-4.css',
  './css/stock-intake-v5-28-5.css',
  './css/box-qr-batch-v5-31-28-hf10.css',
  './css/mobile-stock-check-v5-31-5.css',
  './css/pos-box-sale-inline-v5-26-2.css',
  './css/marketplace-workflow-v5-27-1.css',
  './js/app-shell-v5-19.js',
  './js/ui-refinement-v5-20-4.js',
  './js/tkn-safe-back.js',
  './js/tkn-product-pattern-v5-25-1.js',
  './js/tkn-category-engine-v5-25-0.js',
  './js/tkn-box-code-v5-25-5.js',
  './js/sort-pack-qr-v5-27-1.js',
  './js/print-labels-v5-25-9.js',
  './js/products-admin-v5-25-9.js',
  './js/stock-promotions-v5-25-0.js',
  './js/scanner-v5-25-1.js',
  './js/mobile-stock-check-v5-31-25.js',
  './js/box-qr-stock-v5-28-3.js',
  './js/box-lifecycle-v5-28-4.js',
  './js/stock-intake-v5-28-5.js',
  './js/pos-box-sale-inline-v5-26-2.js',
  './pos-v5-31-27.js',
  './css/pos-counter-final-v5-31-28.css',
  './js/pos-counter-classic-v5-31-26.js',
  './js/tracking-camera-scanner-v5-20-2.js',
  './js/box-qr-camera-scanner-v5-20-3.js',
  './js/marketplace-sort-source-sync-v5-20-1.js',
  './js/marketplace-workflow-v5-31-8.js',
  './js/tkn-category-th-v5-27-1.js',
  './js/tkn-unified-label-layout-v5-30-4.js',
  './css/tkn-unified-label-layout-v5-30-4.css',
  './js/tkn-print-platform-v5-30-4.js',
  './css/tkn-print-platform-v5-30-4.css',
  './js/print-labels-v5-30-4.js',
  './js/sort-pack-qr-v5-31-9.js',
  './js/box-qr-stock-v5-30-4.js',
  './js/box-qr-stock-v5-31-28-hf14.js',
  './js/stock-intake-v5-30-9.js',
  './box-inspection.html',
  './stock-putaway.html',
  './js/box-inspection-v5-31-2.js',
  './css/box-inspection-v5-31-2.css',
  './js/stock-intake-v5-31-25.js',
  './js/stock-intake-v5-31-28-hf10.js',
  './js/inventory-stock-flow-v5-31-25.js',
  './storage-locations.html',
  './branch-stock.html',
  './js/branch-stock-v5-31-3.js',
  './js/auth-guard.js',
  './css/auth-stability.css',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('tkn-') && ![STATIC_CACHE, PAGE_CACHE].includes(key))
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function isApiRequest(url) {
  return url.hostname.includes('supabase')
    || url.pathname.includes('/rest/v1/')
    || url.pathname.includes('/auth/v1/')
    || url.pathname.includes('/storage/v1/')
    || url.pathname.includes('/functions/v1/');
}

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (fallbackUrl) return caches.match(fallbackUrl);
    throw error;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const update = fetch(request)
    .then(async (response) => {
      if (response && response.ok) await cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  return cached || update;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isApiRequest(url)) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, PAGE_CACHE, './offline.html'));
    return;
  }

  if (['script', 'style'].includes(request.destination)) {
    // v5.29.0: code/assets must prefer network so a hotfix cannot stay stuck behind an old cache.
    event.respondWith(networkFirst(request, STATIC_CACHE));
    return;
  }

  if (['image', 'font'].includes(request.destination)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
