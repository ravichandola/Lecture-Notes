// One dialog contract for every surface, in place of window.confirm() and window.prompt().
// Styles live in foundation.css under .ns-dialog.

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

let count = 0;

/** Resolves with the field value ('' without a field), or null when dismissed. */
function open({ title, message, field, confirmLabel, cancelLabel = 'Cancel', danger = false }) {
  const id = `ns-dialog-${++count}`;
  const dialog = element('dialog', 'ns-dialog');
  const form = element('form');
  form.method = 'dialog';
  const heading = element('h2', '', title);
  heading.id = `${id}-title`;
  dialog.setAttribute('aria-labelledby', heading.id);
  form.append(heading);
  if (message) {
    const body = element('p', '', message);
    body.id = `${id}-message`;
    dialog.setAttribute('aria-describedby', body.id);
    form.append(body);
  }
  let input;
  if (field) {
    const label = element('label', 'ns-field');
    input = element('input', 'ns-input');
    input.value = field.value || '';
    input.required = true;
    label.append(element('span', '', field.label), input);
    form.append(label);
  }
  const actions = element('div', 'ns-dialog__actions');
  const cancel = element('button', 'ns-button ns-button--secondary', cancelLabel);
  cancel.type = 'button';
  cancel.addEventListener('click', () => dialog.close());
  const accept = element('button', `ns-button ${danger ? 'ns-dialog__danger' : 'primary'}`, confirmLabel);
  accept.value = 'ok';
  actions.append(cancel, accept);
  form.append(actions);
  dialog.append(form);
  // Page shortcuts (play, pause, seek) must not react to keys typed into the dialog.
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'ok' ? input?.value ?? '' : null);
    });
    document.body.append(dialog);
    dialog.showModal();
    // A destructive action is never the default for Enter.
    if (input) input.select();
    else (danger ? cancel : accept).focus();
  });
}

export async function confirmDialog({ confirmLabel = 'Confirm', ...options }) {
  return await open({ ...options, confirmLabel }) !== null;
}

export function promptDialog({ title, label, value, confirmLabel = 'Save' }) {
  return open({ title, field: { label, value }, confirmLabel });
}
