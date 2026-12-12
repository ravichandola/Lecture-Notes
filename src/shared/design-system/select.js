/*
 * Themed dropdown for browsers without customizable selects (Firefox, Safari, Chrome < 135).
 *
 * Chrome 135+ styles the real <select> through select.css and this file does nothing there. Elsewhere the OS
 * popup cannot be styled, so a click or key press on any <select> opens the same list drawn by the theme. The
 * element stays the source of truth: its value changes and `input` / `change` events fire as for a native pick,
 * so forms, framework handlers and tests do not notice. Delegated on `document`, so selects rendered later are
 * covered without any setup.
 */
(function () {
  if (typeof document === 'undefined' || (window.CSS && CSS.supports && CSS.supports('appearance', 'base-select')))
    return;

  var menu = null;
  var owner = null;
  var active = -1;
  var anchorTop = 0;

  function items() {
    return menu ? Array.prototype.slice.call(menu.children) : [];
  }

  function close(refocus) {
    if (!menu) return;
    var el = owner;
    menu.remove();
    menu = null;
    owner = null;
    if (el) {
      el.removeAttribute('aria-expanded');
      el.classList.remove('ns-select-open');
      if (refocus) el.focus();
    }
  }

  function highlight(index) {
    var list = items();
    if (!list.length) return;
    active = Math.max(0, Math.min(list.length - 1, index));
    list.forEach(function (node, i) {
      node.classList.toggle('active', i === active);
    });
    list[active].scrollIntoView({block: 'nearest'});
  }

  function choose(index) {
    var el = owner;
    var option = el && el.options[index];
    if (!option || option.disabled) return;
    var changed = el.selectedIndex !== index;
    el.selectedIndex = index;
    close(true);
    if (changed) {
      el.dispatchEvent(new Event('input', {bubbles: true}));
      el.dispatchEvent(new Event('change', {bubbles: true}));
    }
  }

  function open(select) {
    if (menu && owner === select) {
      close(true);
      return;
    }
    close(false);
    owner = select;
    menu = document.createElement('div');
    menu.className = 'ns-select-menu';
    menu.setAttribute('role', 'listbox');
    Array.prototype.forEach.call(select.options, function (option, i) {
      var row = document.createElement('div');
      row.className = 'ns-select-option';
      row.setAttribute('role', 'option');
      row.textContent = option.textContent;
      if (option.disabled) row.setAttribute('aria-disabled', 'true');
      if (i === select.selectedIndex) row.setAttribute('aria-selected', 'true');
      row.addEventListener('mousedown', function (event) {
        event.preventDefault();
      });
      row.addEventListener('click', function () {
        choose(i);
      });
      menu.appendChild(row);
    });
    document.body.appendChild(menu);
    var box = select.getBoundingClientRect();
    anchorTop = box.top;
    menu.style.minWidth = box.width + 'px';
    var below = window.innerHeight - box.bottom;
    var height = Math.min(menu.scrollHeight, 360);
    var top = below >= height + 12 || box.top < height ? box.bottom + 6 : box.top - height - 6;
    menu.style.top = Math.max(8, top) + 'px';
    menu.style.left = Math.max(8, Math.min(box.left, window.innerWidth - menu.offsetWidth - 8)) + 'px';
    select.setAttribute('aria-expanded', 'true');
    select.classList.add('ns-select-open');
    highlight(select.selectedIndex);
  }

  function eligible(target) {
    return target && target.tagName === 'SELECT' && !target.multiple && !target.disabled && !(target.size > 1);
  }

  document.addEventListener(
    'mousedown',
    function (event) {
      var target = event.target;
      if (eligible(target) && event.button === 0) {
        event.preventDefault();
        target.focus();
        open(target);
        return;
      }
      if (menu && !menu.contains(target)) close(false);
    },
    true,
  );

  document.addEventListener(
    'keydown',
    function (event) {
      var target = event.target;
      if (menu) {
        var key = event.key;
        if (key === 'ArrowDown') highlight(active + 1);
        else if (key === 'ArrowUp') highlight(active - 1);
        else if (key === 'Home') highlight(0);
        else if (key === 'End') highlight(items().length - 1);
        else if (key === 'Enter' || key === ' ') choose(active);
        else if (key === 'Escape') {
          event.stopPropagation();
          close(true);
        } else if (key === 'Tab') {
          close(false);
          return;
        } else return;
        event.preventDefault();
        return;
      }
      if (
        eligible(target) &&
        (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ')
      ) {
        event.preventDefault();
        open(target);
      }
    },
    true,
  );

  window.addEventListener('resize', function () {
    close(false);
  });
  window.addEventListener(
    'scroll',
    function (event) {
      if (menu && !menu.contains(event.target) && Math.abs(owner.getBoundingClientRect().top - anchorTop) > 1)
        close(false);
    },
    true,
  );
})();
