export function subscribeToBrowserFocus(refresh: () => void): () => void {
  function refreshWhenVisible() {
    if (document.visibilityState === 'visible') refresh();
  }

  window.addEventListener('focus', refreshWhenVisible);
  document.addEventListener('visibilitychange', refreshWhenVisible);
  return () => {
    window.removeEventListener('focus', refreshWhenVisible);
    document.removeEventListener('visibilitychange', refreshWhenVisible);
  };
}
