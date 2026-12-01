/* Night Bench. Loaded only when data-ui="4". Marks the document; the skin is CSS. */
(function (root) {
  function mark() {
    if (!root.document || root.document.documentElement.getAttribute('data-ui') !== '4') return;
    root.document.body.dataset.ui4 = '1';
  }
  if (root.document && root.document.body) mark();
  else if (root.document) root.document.addEventListener('DOMContentLoaded', mark);
})(typeof window !== 'undefined' ? window : globalThis);
