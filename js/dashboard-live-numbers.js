(() => {
  'use strict';

  const formatters = {
    number(value, options = {}) {
      return Number(value || 0).toLocaleString('th-TH', {
        minimumFractionDigits: options.minimumFractionDigits ?? 0,
        maximumFractionDigits: options.maximumFractionDigits ?? 0,
      });
    },
    decimal(value, options = {}) {
      return Number(value || 0).toLocaleString('th-TH', {
        minimumFractionDigits: options.minimumFractionDigits ?? 0,
        maximumFractionDigits: options.maximumFractionDigits ?? 3,
      });
    },
    money(value) {
      return new Intl.NumberFormat('th-TH', {
        style: 'currency',
        currency: 'THB',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(Number(value || 0));
    },
  };

  function cancel(element) {
    element?.classList.remove('is-live-number-updating');
  }

  function set(element, targetValue, options = {}) {
    if (!element) return;

    const target = Number(targetValue || 0);
    const type = options.type || 'number';
    const formatter = formatters[type] || formatters.number;
    cancel(element);
    element.dataset.liveNumberValue = String(target);
    const formatted=formatter(target, options);
    if(element.textContent!==formatted)element.textContent=formatted;
  }

  window.TKNLiveNumber = Object.freeze({ set, cancel });
})();
