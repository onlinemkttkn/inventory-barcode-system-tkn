'use strict';

importScripts('./js/tkn-release.js');
const VERSION = globalThis.TKN_APP_VERSION;
const STATIC_CACHE = `tkn-static-${VERSION}`;
const PAGE_CACHE = `tkn-pages-${VERSION}`;
const CORE_ASSETS = [
  "./.nojekyll",
  "./assets/fonts/sarabun/OFL.txt",
  "./assets/fonts/sarabun/Sarabun-Bold.ttf",
  "./assets/fonts/sarabun/Sarabun-ExtraBold.ttf",
  "./assets/fonts/sarabun/Sarabun-Italic.ttf",
  "./assets/fonts/sarabun/Sarabun-Medium.ttf",
  "./assets/fonts/sarabun/Sarabun-Regular.ttf",
  "./assets/fonts/sarabun/Sarabun-SemiBold.ttf",
  "./assets/icons/favicon.svg",
  "./assets/icons/tkn-premium-180-df2f13e095bc.png",
  "./assets/icons/tkn-premium-192-3e765f919a4d.png",
  "./assets/icons/tkn-premium-512-1f0ef82fef0e.png",
  "./assets/tkn-company-logo.png",
  "./audit-log.html",
  "./box-inspection.html",
  "./box-qr-stock.html",
  "./branch-stock.html",
  "./categories-admin.html",
  "./css/app-shell-v5-19.css",
  "./css/audit-details-ui.css",
  "./css/audit.css",
  "./css/auth-stability.css",
  "./css/bill-search-product-ui.css",
  "./css/bill-search.css",
  "./css/box-history-v5-28-3.css",
  "./css/box-inspection-v5-31-2.css",
  "./css/box-lifecycle-v5-28-4.css",
  "./css/box-qr-batch-v5-31-28-hf10.css",
  "./css/box-qr-stock-v5-25-6.css",
  "./css/categories-admin-product-ui.css",
  "./css/dashboard-analytics-v5-3.css",
  "./css/dashboard-category-links-v5-31-31.css",
  "./css/dashboard-count-layout-v5-31-31-3.css",
  "./css/dashboard-date-range-latest-v5-13-1.css",
  "./css/dashboard-product-ui.css",
  "./css/dashboard-v2.css",
  "./css/event-pos-workspace.css",
  "./css/event-pos.css",
  "./css/executive-report.css",
  "./css/global-font.css",
  "./css/governance.css",
  "./css/hardware-settings.css",
  "./css/import-export.css",
  "./css/inventory-final-ui.css",
  "./css/inventory-stock-intake-v5-28-7.css",
  "./css/inventory-workbench.css",
  "./css/inventory-workspace.css",
  "./css/inventory.css",
  "./css/lazada-import.css",
  "./css/manual-product-import-v5-16.css",
  "./css/marketplace-workflow-v5-27-1.css",
  "./css/members.css",
  "./css/mobile-install-v5-25-11.css",
  "./css/mobile-operations.css",
  "./css/mobile-stock-check-v5-31-5.css",
  "./css/navigation.css",
  "./css/phase-9-2-reprint-receipt.css",
  "./css/phase-9-2-return-receipt-v2-3.css",
  "./css/phase-9-5-navigation-fix-v1-1.css",
  "./css/pos-box-sale-inline-v5-26-2.css",
  "./css/pos-counter-final-v5-31-28.css",
  "./css/pos-damaged-discount-v5-15.css",
  "./css/pos-product-ui.css",
  "./css/pos-touch-layout.css",
  "./css/pos.css",
  "./css/price-bulk-tools-v5-16.css",
  "./css/print-labels-v5-25-0.css",
  "./css/products-admin-v5-25-0.css",
  "./css/products-admin-v5-31-21-ui.css",
  "./css/products-admin-v5-31-24-organized-ui.css",
  "./css/products-admin.css",
  "./css/purchase.css",
  "./css/receipt-return.css",
  "./css/reports-3-4.css",
  "./css/reports-bill-history-button.css",
  "./css/reports-discount-popup-v5-16-1.css",
  "./css/reports-loader-v5-15-2.css",
  "./css/reports-product-ui.css",
  "./css/reports-status-colors.css",
  "./css/responsive-no-scroll.css",
  "./css/return-balance.css",
  "./css/returns.css",
  "./css/sales-return.css",
  "./css/set-password.css",
  "./css/shopee-import.css",
  "./css/sort-pack-qr-v5-20-2.css",
  "./css/sort-pack-qr-v5-25-6.css",
  "./css/stock-alerts.css",
  "./css/stock-count.css",
  "./css/stock-intake-v5-28-5.css",
  "./css/stock-promotions-v5-25-10.css",
  "./css/style.css",
  "./css/system-settings-v5-31-22.css",
  "./css/theme-red-yellow-black.css",
  "./css/tkn-code-download-v5-31-30.css",
  "./css/tkn-mobile-workspace.css",
  "./css/tkn-pos-modes.css",
  "./css/tkn-print-platform-v5-30-3.css",
  "./css/tkn-print-platform-v5-30-4.css",
  "./css/tkn-record-pages.css",
  "./css/tkn-unified-label-layout-v5-30-4.css",
  "./css/tkn-unified-scanner-v5-29-0.css",
  "./css/tkn-warehouse-context-v5-30-0.css",
  "./css/transactions-ledger.css",
  "./css/transfer.css",
  "./css/ui-modern-v5-19.css",
  "./css/ui-operations-reports-audit.css",
  "./css/ui-refinement-v5-20-4.css",
  "./css/universal-import-v5-28-1.css",
  "./css/universal-receiving-v5-31-11.css",
  "./css/users-access-ui.css",
  "./css/users-admin-v5-31-22.css",
  "./css/void-bill.css",
  "./dashboard.html",
  "./event-pos.html",
  "./favicon.svg",
  "./hardware-settings.html",
  "./import-export.html",
  "./index.html",
  "./inventory-operations.html",
  "./issue.html",
  "./js/access-control.js",
  "./js/app-shell-v5-19.js",
  "./js/audit-log.js",
  "./js/auth-guard.js",
  "./js/bill-search.js",
  "./js/box-inspection-v5-31-2.js",
  "./js/box-lifecycle-v5-28-4.js",
  "./js/box-qr-camera-scanner-v5-20-3.js",
  "./js/box-qr-stock-v5-31-28-hf14.js",
  "./js/branch-stock-v5-31-3.js",
  "./js/categories-admin.js",
  "./js/dashboard-analytics-v5-3.js",
  "./js/dashboard-live-numbers.js",
  "./js/dashboard-realtime.js",
  "./js/dashboard-v5-31-25.js",
  "./js/event-cashier-crypto.js",
  "./js/event-history.js",
  "./js/event-pos-store.js",
  "./js/event-pos-workspace.js",
  "./js/event-pos.js",
  "./js/event-printer.js",
  "./js/executive-report.js",
  "./js/go-live-security.js",
  "./js/hardware-settings.js",
  "./js/import-export-v5-31-8.js",
  "./js/inventory-branch-common.js",
  "./js/inventory-common.js",
  "./js/inventory-stock-flow-v5-31-25.js",
  "./js/inventory-workbench.js",
  "./js/inventory-workspace.js",
  "./js/issue.js",
  "./js/lazada-import-v5-31-8.js",
  "./js/manual-product-import-v5-31-8.js",
  "./js/marketplace-sort-source-sync-v5-20-1.js",
  "./js/marketplace-workflow-v5-27-1.js",
  "./js/marketplace-workflow-v5-31-8.js",
  "./js/member-history.js",
  "./js/members.js",
  "./js/mobile-install-v5-25-11.js",
  "./js/mobile-scanner.js",
  "./js/mobile-stock-check-v5-31-25.js",
  "./js/phase-9-2-reprint-receipt-v5-31-22.js",
  "./js/pos-box-sale-inline-v5-26-2.js",
  "./js/pos-counter-classic-v5-31-26.js",
  "./js/pos-member.js",
  "./js/price-bulk-tools-v5-16.js",
  "./js/print-labels-v5-30-4.js",
  "./js/product-stock-admin.js",
  "./js/products-admin-ui-v5-31-21.js",
  "./js/products-admin-v5-25-9.js",
  "./js/purchase-order-create.js",
  "./js/purchase-order-history.js",
  "./js/receipt-qr-safe.js",
  "./js/receipt-v5-31-22.js",
  "./js/receive.js",
  "./js/reports.js",
  "./js/return-history.js",
  "./js/return-receipt.js",
  "./js/return-report.js",
  "./js/sales-history.js",
  "./js/sales-return.js",
  "./js/scanner-v5-25-1.js",
  "./js/set-password.js",
  "./js/shopee-import-v5-31-8.js",
  "./js/sort-pack-qr-v5-31-9.js",
  "./js/stock-alerts.js",
  "./js/stock-count-common.js",
  "./js/stock-count-history.js",
  "./js/stock-count.js",
  "./js/stock-intake-v5-31-28-hf10.js",
  "./js/stock-promotions-v5-25-10.js",
  "./js/supabase-client.js",
  "./js/supabase-config.js",
  "./js/supabase-settings.js",
  "./js/suppliers.js",
  "./js/system-settings-v5-31-22.js",
  "./js/tkn-box-code-v5-25-5.js",
  "./js/tkn-branding-v5-31-22.js",
  "./js/tkn-category-engine-v5-25-0.js",
  "./js/tkn-category-th-v5-27-1.js",
  "./js/tkn-code-download-v5-31-30.js",
  "./js/tkn-hardware-client.js",
  "./js/tkn-live-ui.js",
  "./js/tkn-marketplace-match.js",
  "./js/tkn-mobile-workspace.js",
  "./js/tkn-pos-modes.js",
  "./js/tkn-print-platform-v5-30-4.js",
  "./js/tkn-product-label.js",
  "./js/tkn-product-pattern-v5-25-1.js",
  "./js/tkn-qr-health-v5.16.4.js",
  "./js/tkn-receiving-file.js",
  "./js/tkn-record-pages.js",
  "./js/tkn-release.js",
  "./js/tkn-safe-back.js",
  "./js/tkn-shell-layout.js",
  "./js/tkn-thai-product-name-v5-31-8.js",
  "./js/tkn-unified-label-layout-v5-30-4.js",
  "./js/tkn-unified-scanner-v5-29-0.js",
  "./js/tkn-warehouse-context-v5-31-25.js",
  "./js/tkn-workbook-worker.js",
  "./js/tracking-camera-scanner-v5-20-2.js",
  "./js/transactions.js",
  "./js/transfer-common.js",
  "./js/transfer-create.js",
  "./js/transfer-history.js",
  "./js/transfer-receive.js",
  "./js/ui-refinement-v5-20-4.js",
  "./js/universal-import-v5-31-8.js",
  "./js/universal-receiving-v5-31-11.js",
  "./js/users-admin-v5-31-22.js",
  "./js/vendor/supabase-2.120.0.js",
  "./js/vendor/tkn-qrcode-local-v5.16.4.js",
  "./js/vendor/zxing-browser-0.2.1.LICENSE.txt",
  "./js/vendor/zxing-browser-0.2.1.min.js",
  "./js/void-bill.js",
  "./lazada-import.html",
  "./manifest.webmanifest",
  "./manual-product-import.html",
  "./member-history.html",
  "./members.html",
  "./mobile-install.html",
  "./mobile-stock-check.html",
  "./offline.html",
  "./phase-9-2-bill-search.html",
  "./phase-9-2-reprint-receipt.html",
  "./phase-9-2-void-bill.html",
  "./pos-box-sale.html",
  "./pos-member.html",
  "./pos-v5-31-27.js",
  "./pos.css",
  "./pos.html",
  "./print-labels.html",
  "./product-stock-admin.html",
  "./products-admin.html",
  "./purchase-order-create.html",
  "./purchase-order-history.html",
  "./receipt.html",
  "./receive.html",
  "./reports.html",
  "./sales-history.html",
  "./sales-return-history.html",
  "./sales-return-receipt.html",
  "./sales-return-report.html",
  "./sales-return.html",
  "./scanner.html",
  "./service-worker-v5.31.28.js",
  "./set-password.html",
  "./shopee-import.html",
  "./sort-pack-qr.html",
  "./stock-alerts.html",
  "./stock-count-history.html",
  "./stock-count.html",
  "./stock-intake.html",
  "./stock-promotions.html",
  "./stock-putaway.html",
  "./storage-locations.html",
  "./style.css",
  "./supabase-client.js",
  "./supabase-config.js",
  "./suppliers.html",
  "./system-settings.html",
  "./transactions.html",
  "./transfer-create.html",
  "./transfer-history.html",
  "./transfer-receive.html",
  "./universal-import.html",
  "./users-admin.html"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS.map(url => new Request(url, {cache:'reload'}))))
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

async function networkFirst(request, cacheName, fallbackUrl, refresh = false) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request, refresh ? {cache:'no-cache'} : undefined);
    if (response && response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true })
      || (request.mode === 'navigate' ? await caches.match(request, { ignoreSearch: true }) : null);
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

  // Pinned vendor filenames are immutable; application code and API data stay network-first.
  if (/\/js\/vendor\/(?:supabase-2\.120\.0|zxing-browser-0\.2\.1\.min)\.js$/.test(url.pathname)) {
    event.respondWith(caches.open(STATIC_CACHE).then(async cache=>{const saved=await cache.match(request,{ignoreSearch:true});if(saved)return saved;const response=await fetch(request);if(response.ok)await cache.put(request,response.clone());return response;}));
    return;
  }

  if (request.destination === 'manifest' || url.pathname.endsWith('/manifest.webmanifest') || /\/assets\/icons\/[^/]+\.(?:png|svg|ico)$/.test(url.pathname)) {
    event.respondWith(networkFirst(request, STATIC_CACHE, undefined, true));
    return;
  }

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
