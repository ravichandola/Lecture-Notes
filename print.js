function ensureRoot() {
  let root = document.getElementById('root');
  if (!root) {
    // Older print pages load this entry point without a React mount.
    root = document.createElement('div');
    root.id = 'root';
    document.body.replaceChildren(root);
  }
  return root;
}

function showUpdateNotice(root) {
  const status = document.createElement('p');
  status.className = 'print-toolbar';
  status.setAttribute('role', 'status');
  status.textContent = 'Update the complete Lecture Notes extension folder, then try exporting again.';
  root.replaceChildren(status);
}

function loadPrintPreview() {
  const root = ensureRoot();
  import('./build/print.js').catch(error => {
    showUpdateNotice(root);
    console.warn(error);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', loadPrintPreview, {once: true});
} else {
  loadPrintPreview();
}
