// Apply the saved palette before the first paint, including on static entries.
(() => {
  const key = 'MintDic.dark';
  const root = document.documentElement;
  function restore() {
    try {
      root.classList.toggle('dark', localStorage.getItem(key) === '1');
    } catch {
      // Storage may be disabled for this tab.
    }
  }
  restore();
  window.addEventListener('pageshow', event => {
    if (event.persisted) restore();
  });
  window.addEventListener('storage', event => {
    if (event.key === key) restore();
  });

  function toggle() {
    const dark = root.classList.toggle('dark');
    try {
      localStorage.setItem(key, dark ? '1' : '0');
    } catch {
      // Keep the current page usable even without persistence.
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const star = document.getElementById('night-entry');
    if (!star) return;
    star.addEventListener('click', event => {
      if (!event.shiftKey || event.detail === 0) return;
      event.stopImmediatePropagation();
      toggle();
    }, true);
  });
})();
