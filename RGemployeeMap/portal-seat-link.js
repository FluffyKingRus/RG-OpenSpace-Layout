/* RG Office map · 73 */
(function () {
  'use strict';
  const src = document.currentScript;
  if (!src || !src.src) return;
  const mapUrl = src.getAttribute('data-map-url') || new URL('RGmap.html', src.src).href;
  if (!mapUrl || window.__rgSeatLinkInstalled) return;
  let url;
  try { url = new URL(mapUrl, location.href); } catch { return; }
  if (!/^https?:$/.test(url.protocol) || (location.protocol === 'https:' && url.protocol !== 'https:')) return;
  if (typeof HTMLDialogElement === 'undefined' || typeof HTMLDialogElement.prototype.showModal !== 'function') return;
  window.__rgSeatLinkInstalled = true;
  const storageKey = 'rg-map-window-size';
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  let modal = null;

  function openMap(code) {
    if (modal) return false;
    const target = new URL(url.href);
    target.searchParams.set('seat', code);
    target.searchParams.set('rgEmbed', '1');
    target.searchParams.set('build', '73');
    target.searchParams.set('parentOrigin', location.origin);
    const dialog = document.createElement('dialog');
    dialog.className = 'rg-seat-dialog';
    dialog.setAttribute('aria-label', 'Расположение рабочего места ' + code);
    dialog.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;max-width:none;max-height:none;min-width:0;min-height:0;overflow:hidden;background:white;box-shadow:0 12px 64px #162b4870';
    const frame = document.createElement('iframe');
    frame.title = 'Карта рабочего места ' + code;
    frame.allow = 'fullscreen';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.style.cssText = 'display:block;border:0;width:100%!important;height:100%!important;max-width:none;max-height:none';
    frame.src = target.href;
    dialog.append(frame);
    const previousFocus = document.activeElement;
    const events = new AbortController();
    const options = {signal:events.signal};
    let width = 1600, height = 1100;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved && Number.isFinite(saved.width) && Number.isFinite(saved.height)) {
        width = saved.width;
        height = saved.height;
      }
    } catch {}
    let left, top, start, maximized = false;
    function draw() {
      const margin = maximized ? 0 : 12;
      const availableW = Math.max(1, innerWidth - 2 * margin);
      const availableH = Math.max(1, innerHeight - 2 * margin);
      const w = maximized ? availableW : Math.min(availableW, Math.max(600, width));
      const h = maximized ? availableH : Math.min(availableH, Math.max(400, height));
      const x = clamp(left ?? (innerWidth-w)/2, margin, innerWidth-w-margin);
      const y = clamp(top ?? (innerHeight-h)/2, margin, innerHeight-h-margin);
      for (const [key,value] of Object.entries({left:x,top:y,width:w,height:h})) {
        dialog.style.setProperty(key, value+'px', 'important');
      }
      dialog.style.borderRadius = maximized ? '0' : '6px';
      for (const handle of handles) handle.hidden = maximized;
    }
    function maximize(value) {
      maximized = value;
      start = null;
      draw();
      frame.contentWindow.postMessage({type:'rg-map-size', maximized}, url.origin);
    }
    const handles = [];
    for (const edge of ['n','s','e','w','ne','nw','se','sw']) {
      const handle = document.createElement('div');
      const corner = edge.length === 2;
      const thickness = corner ? '14px' : '6px';
      handle.style.cssText = 'position:absolute;touch-action:none;user-select:none;z-index:2';
      handle.style.cursor = edge+'-resize';
      handle.style.width = /[ew]/.test(edge) ? thickness : '100%';
      handle.style.height = /[ns]/.test(edge) ? thickness : '100%';
      handle.style[edge.includes('e') ? 'right' : 'left'] = '0';
      handle.style[edge.includes('s') ? 'bottom' : 'top'] = '0';
      handle.onpointerdown = e => {
        if (e.button !== 0 || !e.isPrimary || maximized) return;
        handle.setPointerCapture(e.pointerId);
        start = dialog.getBoundingClientRect();
      };
      handle.onpointermove = e => {
        if (!start || !handle.hasPointerCapture(e.pointerId)) return;
        const minW = Math.min(600, innerWidth-24), minH = Math.min(400, innerHeight-24);
        left = start.left;
        top = start.top;
        if (edge.includes('w')) {
          left = clamp(e.clientX, 12, start.right-minW);
          width = start.right-left;
        }
        if (edge.includes('n')) {
          top = clamp(e.clientY, 12, start.bottom-minH);
          height = start.bottom-top;
        }
        if (edge.includes('e')) width = clamp(e.clientX-left, minW, innerWidth-left-12);
        if (edge.includes('s')) height = clamp(e.clientY-top, minH, innerHeight-top-12);
        draw();
      };
      handle.onlostpointercapture = () => {
        start = null;
        try { localStorage.setItem(storageKey, JSON.stringify({width,height})); } catch {}
      };
      handles.push(handle);
      dialog.append(handle);
    }
    function escape() {
      if (maximized) maximize(false);
      else dialog.close();
    }
    window.addEventListener('message', e => {
      if (e.source !== frame.contentWindow || e.origin !== url.origin || !e.data) return;
      const {type,dx,dy} = e.data;
      if (type === 'rg-office-map:close') dialog.close();
      if (type === 'rg-map-escape') escape();
      if (type === 'rg-map-maximize') maximize(!maximized);
      if (type === 'rg-map-start' && !maximized) start = dialog.getBoundingClientRect();
      if (type === 'rg-map-move' && start && Number.isFinite(dx) && Number.isFinite(dy)) {
        left = start.left + dx;
        top = start.top + dy;
        draw();
      }
      if (type === 'rg-map-end') start = null;
    }, options);
    window.addEventListener('resize', draw, options);
    dialog.oncancel = e => { e.preventDefault(); escape(); };
    dialog.onclose = () => {
      events.abort();
      dialog.remove();
      modal = null;
      previousFocus?.focus?.({preventScroll:true});
    };
    document.body.append(dialog);
    draw();
    try {
      dialog.showModal();
      modal = dialog;
      return true;
    } catch {
      events.abort();
      dialog.remove();
      return false;
    }
  }
  window.addEventListener('click', function (e) {
    const seat = e.target && e.target.closest && e.target.closest('.employee .sub-text span.link');
    if (!seat || !seat.parentElement || !seat.parentElement.textContent.includes('Размещение:')) return;
    const match = seat.textContent.trim().match(/^(?:\p{L}+\.?\s*)?(-?\d+\.\d{1,3}(?:\.\d{1,2})?)$/u);
    if (!match) return;
    if (openMap(match[1])) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
})();