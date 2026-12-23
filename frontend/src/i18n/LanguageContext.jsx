import { useLayoutEffect, useMemo, useState } from 'react';
import { kannada } from './translations';
import { LanguageContext } from './useLanguage';

const STORAGE_KEY = 'keb-site-language';
const TRANSLATED_ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'alt'];
const textState = new WeakMap();
const attributeState = new WeakMap();

function translatedText(source) {
  const normalized = source.replace(/\s+/g, ' ').trim();
  const direct = kannada[normalized];
  if (direct) return `${source.match(/^\s*/)[0]}${direct}${source.match(/\s*$/)[0]}`;

  // Labels followed by server data are kept readable in either language.
  const prefix = Object.keys(kannada).find((key) => (key.endsWith(':') || key.endsWith(',')) && normalized.startsWith(`${key} `));
  if (prefix) return source.replace(prefix, kannada[prefix]);
  return source;
}

function translateNode(node, language) {
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement;
    if (!parent || parent.closest('[data-i18n-skip],script,style,textarea,[contenteditable="true"]')) return;
    const current = node.nodeValue || '';
    const prior = textState.get(node);
    const original = prior && current === prior.written ? prior.original : current;
    const desired = language === 'kn' ? translatedText(original) : original;
    textState.set(node, { original, written: desired });
    if (current !== desired) node.nodeValue = desired;
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE || node.closest('[data-i18n-skip]')) return;
  const prior = attributeState.get(node) || {};
  for (const name of TRANSLATED_ATTRIBUTES) {
    if (!node.hasAttribute(name)) continue;
    const current = node.getAttribute(name);
    const previous = prior[name];
    const original = previous && current === previous.written ? previous.original : current;
    const desired = language === 'kn' ? translatedText(original) : original;
    prior[name] = { original, written: desired };
    if (current !== desired) node.setAttribute(name, desired);
  }
  attributeState.set(node, prior);
}

function translateTree(root, language) {
  if (!root) return;
  translateNode(root, language);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) translateNode(walker.currentNode, language);
}

export function LanguageProvider({ children }) {
  const [language, setLanguage] = useState(() => {
    try { return localStorage.getItem(STORAGE_KEY) === 'kn' ? 'kn' : 'en'; }
    catch { return 'en'; }
  });

  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.title = language === 'kn' ? kannada['KEB Accounts Officers Association'] : 'KEB Accounts Officers Association';
    try { localStorage.setItem(STORAGE_KEY, language); } catch { /* storage may be unavailable */ }
    // Dialogs are rendered through a portal directly under body.
    const root = document.body;
    translateTree(root, language);
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; translateTree(root, language); });
    });
    if (root) observer.observe(root, { childList: true, characterData: true, attributes: true, subtree: true, attributeFilter: TRANSLATED_ATTRIBUTES });
    return () => observer.disconnect();
  }, [language]);

  const value = useMemo(() => ({ language, setLanguage }), [language]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
