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
    let timer;
    function cancel() {
      clearTimeout(timer);
    }
    star.addEventListener('pointerdown', event => {
      if (event.shiftKey || !event.isPrimary || event.button !== 0) return;
      cancel();
      timer = setTimeout(toggle, 650);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) {
      star.addEventListener(type, cancel);
    }
    window.addEventListener('blur', cancel);
    star.addEventListener('contextmenu', event => event.preventDefault());
    star.addEventListener('click', event => {
      if (event.detail === 0 || event.shiftKey) toggle();
    });
  });
})();
