(() => {
  if (location.origin !== 'https://minesweeper.local' || window.top !== window) return;
  const send = message => window.chrome.webview.postMessage(message);
  const listeners = new Set();
  let onClose;
  const api = {
    isDesktop: true,
    platform: 'Windows · WebView2',
    fitWindow: (w, h) => send('fit:' + Math.ceil(w * devicePixelRatio) + ':' + Math.ceil(h * devicePixelRatio)),
    minimize: () => send('minimize'),
    toggleMaximize: () => send('maximize'),
    closeWindow: () => send('close'),
    onClosing: cb => { onClose = cb; },
    onWindowState: cb => listeners.add(cb),
  };
  window.chrome.webview.addEventListener('message', event => {
    if (event.data === 'closing') {
      try { onClose?.(); } finally { send('saved'); }
    } else {
      for (const cb of listeners) cb({ maximized: event.data === 'maximized' });
    }
  });
  document.addEventListener('mousedown', event => {
    if (event.button !== 0 || !event.target.closest('.titlebar') || event.target.closest('button')) return;
    send(event.detail === 2 ? 'maximize' : 'drag');
  });
  Object.defineProperty(window, 'desktop', { value: Object.freeze(api) });
})();
