// Screenshots vergrößern: Klick auf ein Bild öffnet es im <dialog>. Ohne JS führt der Link zur Bilddatei.
(() => {
  const dlg = document.querySelector('dialog.lightbox');
  if (!dlg || typeof dlg.showModal !== 'function') return;
  const img = dlg.querySelector('img');
  const cap = dlg.querySelector('.lightbox-caption');
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-lightbox]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const thumb = a.querySelector('img');
    img.src = a.href;
    img.alt = thumb ? thumb.alt : '';
    cap.textContent = img.alt;
    dlg.showModal();
  });
  // Klick neben das Bild schließt.
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
})();
