/* Approved portal integration: load this file in the employee directory.
   Set data-map-url on the script tag to the internal map URL. */
(function () {
  'use strict';
  const src = document.currentScript;
  const mapUrl = src && src.getAttribute('data-map-url');
  if (!mapUrl) return;
  const url = new URL(mapUrl, location.href);
  if (!/^https?:$/.test(url.protocol)) return;
  if (window.__rgSeatLinkInstalled) return;
  window.__rgSeatLinkInstalled = true;
  window.addEventListener('click', function (e) {
    const seat = e.target && e.target.closest && e.target.closest('.employee .sub-text span.link');
    if (!seat || !seat.parentElement || !seat.parentElement.textContent.includes('Размещение:')) return;
    const match = seat.textContent.trim().match(/^(?:\p{L}+\.?\s*)?(-?\d+\.\d{1,3}(?:\.\d{1,2})?)$/u);
    if (!match) return;
    const target = new URL(url.href);
    target.searchParams.set('seat', match[1]);
    e.preventDefault();
    e.stopPropagation();
    window.open(target.href, '_blank', 'noopener,noreferrer');
  }, true);
})();