/* RG Office map — employee-directory modal integration.
   Load together with portal-seat-link.css; configure data-map-url. */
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
  const stylesheet = new URL('portal-seat-link.css', src.src);
  stylesheet.search = new URL(src.src).search;
  if (!Array.from(document.querySelectorAll('link[rel~="stylesheet"]')).some(link => link.href === stylesheet.href)) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = stylesheet.href;
    document.head.append(link);
  }
  window.__rgSeatLinkInstalled = true;
  let modal = null;
  let frame = null;
  function element(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function button(cls, text, label) {
    const node = element('button', cls, text);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    return node;
  }
  function closeMap() {
    if (modal && modal.open) modal.close();
  }
  function openMap(code) {
    if (modal) return false;
    const target = new URL(url.href);
    target.searchParams.set('seat', code);
    target.searchParams.set('rgEmbed', '1');
    const previousFocus = document.activeElement;
    const dialog = element('dialog', 'rg-seat-dialog');
    dialog.setAttribute('aria-label', 'Расположение рабочего места');
    const header = element('header', 'rg-seat-dialog-header');
    const info = element('div', 'rg-seat-dialog-info');
    info.append(element('strong', 'rg-seat-dialog-title', 'Расположение рабочего места'),
      element('span', 'rg-seat-dialog-seat', code));
    const actions = element('div', 'rg-seat-dialog-actions');
    const expand = button('rg-seat-dialog-button', '⛶', 'На весь экран');
    expand.title = 'На весь экран';
    expand.setAttribute('aria-pressed', 'false');
    const close = button('rg-seat-dialog-button rg-seat-dialog-close', '', 'Закрыть карту');
    const cross = document.createElementNS('http://www.w3.org/2000/svg','svg');
    cross.setAttribute('viewBox','0 0 24 24');cross.setAttribute('aria-hidden','true');
    const crossPath = document.createElementNS('http://www.w3.org/2000/svg','path');
    crossPath.setAttribute('d','M6 6 L18 18 M18 6 L6 18');crossPath.setAttribute('fill','none');crossPath.setAttribute('stroke','currentColor');crossPath.setAttribute('stroke-width','2');crossPath.setAttribute('stroke-linecap','round');
    cross.append(crossPath);close.append(cross);
    close.title = 'Закрыть карту';
    close.autofocus = true;
    actions.append(expand, close);
    header.append(info, actions);
    const iframe = element('iframe', 'rg-seat-dialog-frame');
    iframe.title = 'Интерактивная карта рабочего места ' + code;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    // The iframe is intentionally not created until this click.
    iframe.src = target.href;
    // The host may block external CSS or enforce large minimum sizes on buttons.
    function sizeDialog(expanded) {
      const height = CSS.supports('height', '100dvh') ? '100dvh' : '100vh';
      dialog.style.width = expanded ? '100vw' : 'min(1400px, 100vw)';
      dialog.style.height = expanded ? height : 'min(1152px, ' + height + ')';
    }
    dialog.style.cssText = 'position:fixed;inset:0;margin:auto;padding:0;border:0;max-width:none;max-height:none;overflow:hidden;grid-template-rows:auto minmax(0,1fr)';
    sizeDialog(false);
    header.style.cssText = 'width:100%;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:52px;padding:6px 12px';
    info.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap';
    actions.style.cssText = 'display:flex;gap:6px;flex:none';
    for (const control of [expand, close]) {
      control.style.cssText = 'display:grid;place-items:center;box-sizing:border-box;width:36px!important;min-width:0!important;max-width:36px!important;height:36px!important;min-height:0!important;max-height:36px!important;margin:0!important;padding:0!important;font:20px/1 system-ui;cursor:pointer';
    }
    cross.style.cssText = 'display:block;width:20px!important;height:20px!important;pointer-events:none';
    iframe.style.cssText = 'display:block;width:100%;height:100%;min-height:0;border:0';
    // The Fullscreen API accepts a regular element, but excludes dialog itself.
    const panel = element('div', 'rg-seat-dialog-panel');
    panel.style.cssText = 'display:grid;grid-template-rows:auto minmax(0,1fr);grid-template-columns:minmax(0,1fr);width:100%;height:100%;min-height:0;background:white';
    panel.append(header, iframe);
    dialog.style.gridTemplateRows = 'minmax(0,1fr)';
    dialog.style.gridTemplateColumns = 'minmax(0,1fr)';
    dialog.append(panel);
    let backdropDown = false;
    dialog.addEventListener('pointerdown', e => { backdropDown = e.target === dialog; });
    dialog.addEventListener('click', e => {
      if (backdropDown && e.target === dialog) closeMap();
      backdropDown = false;
    });
    close.addEventListener('click', closeMap);
    function setExpanded(expanded) {
      dialog.classList.toggle('rg-seat-dialog-expanded', expanded);
      sizeDialog(expanded);
      const label = expanded ? 'Уменьшить окно' : 'На весь экран';
      expand.setAttribute('aria-pressed', String(expanded));
      expand.setAttribute('aria-label', label);
      expand.title = label;
    }
    function restoreWindow() {
      if (document.fullscreenElement === panel) {
        document.exitFullscreen().catch(() => {});
      } else {
        setExpanded(false);
      }
    }
    panel.addEventListener('fullscreenchange', () => {
      setExpanded(document.fullscreenElement === panel);
    });
    expand.addEventListener('click', async () => {
      if (dialog.classList.contains('rg-seat-dialog-expanded')) {
        restoreWindow();
        return;
      }
      if (!document.fullscreenEnabled || !panel.requestFullscreen) {
        setExpanded(true);
        return;
      }
      try {
        await panel.requestFullscreen();
      } catch {
        if (dialog.open) setExpanded(true);
      }
    });
    dialog.addEventListener('cancel', e => {
      e.preventDefault();
      if (dialog.classList.contains('rg-seat-dialog-expanded')) restoreWindow();
      else closeMap();
    });
    dialog.addEventListener('close', () => {
      if (modal !== dialog) return;
      if (document.fullscreenElement === panel) restoreWindow();
      iframe.remove();
      dialog.remove();
      modal = null;
      frame = null;
      document.documentElement.classList.remove('rg-seat-dialog-active');
      if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
        previousFocus.focus({preventScroll:true});
      }
    });
    document.body.append(dialog);
    modal = dialog;
    frame = iframe;
    try {
      dialog.showModal();
      dialog.style.display = 'grid';
      document.documentElement.classList.add('rg-seat-dialog-active');
      close.focus({preventScroll:true});
      return true;
    } catch {
      dialog.remove();
      modal = null;
      frame = null;
      return false;
    }
  }
  window.addEventListener('message', e => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== url.origin) return;
    if (e.data && e.data.type === 'rg-office-map:close') {
      modal.dispatchEvent(new Event('cancel', {cancelable:true}));
    }
  });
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