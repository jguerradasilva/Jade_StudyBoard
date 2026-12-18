/*
 * Test helper that runs inside a fixture page. It counts every way a script could act on the page
 * or on the network, so a test can show that the extraction script only reads.
 * Evaluates to an object with `read()`, kept on `window.jadeProbe`.
 */
(function installProbe() {
  'use strict';
  const counts = {};
  const count = (name) => {
    counts[name] = (counts[name] || 0) + 1;
  };
  const wrap = (owner, method, name) => {
    const original = owner[method];
    owner[method] = function wrapped(...args) {
      count(name);
      return original.apply(this, args);
    };
  };
  wrap(HTMLElement.prototype, 'click', 'click');
  wrap(HTMLElement.prototype, 'focus', 'focus');
  wrap(EventTarget.prototype, 'dispatchEvent', 'dispatchEvent');
  wrap(HTMLFormElement.prototype, 'submit', 'submit');
  wrap(Element.prototype, 'scrollIntoView', 'scrollIntoView');
  wrap(window, 'scrollTo', 'scrollTo');
  wrap(window, 'scrollBy', 'scrollBy');
  wrap(window, 'fetch', 'fetch');
  wrap(window, 'open', 'open');
  wrap(XMLHttpRequest.prototype, 'open', 'xhr');
  wrap(navigator, 'sendBeacon', 'sendBeacon');
  wrap(history, 'pushState', 'pushState');
  wrap(history, 'replaceState', 'replaceState');
  wrap(Storage.prototype, 'setItem', 'storage');
  const observer = new MutationObserver((records) => {
    for (const record of records) count('mutation:' + record.type);
  });
  observer.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  window.jadeProbe = {
    read() {
      for (const record of observer.takeRecords()) count('mutation:' + record.type);
      return { counts: Object.assign({}, counts), scrollY: window.scrollY };
    },
  };
})();
