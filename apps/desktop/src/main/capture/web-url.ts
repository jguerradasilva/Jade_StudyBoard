// Which addresses the capture browser may load. Only the web: never a file, never a page of the
// app, never a script.

export function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

const HOST_LIKE = /^(localhost|[\w-]+(\.[\w-]+)+)(:\d{1,5})?([/?#].*)?$/i;

/**
 * What the user typed in the address field, as a web address. "example.com/lesson" gets
 * `https://`. Null when it is not an address: the app does not turn text into a web search.
 */
export function toWebUrl(input: string): string | null {
  const text = input.trim();
  if (text === '' || /\s/.test(text)) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return isWebUrl(text) ? new URL(text).href : null;
  if (!HOST_LIKE.test(text)) return null;
  const url = `https://${text}`;
  return isWebUrl(url) ? new URL(url).href : null;
}

/**
 * Where a frame of the capture browser may go. The page itself: the web only. A frame inside it
 * may also show content the page made itself (`about:`, `data:`, `blob:`), as many players do.
 * Never a file of this computer and never a page of the app.
 */
export function isAllowedCaptureNavigation(url: string, isMainFrame: boolean): boolean {
  if (isWebUrl(url)) return true;
  if (isMainFrame) return false;
  return /^(about:(blank|srcdoc)|data:|blob:https?:)/i.test(url);
}

/**
 * The user agent of the capture browser: the one of the Chromium inside, without the name of
 * this app and of Electron. Sites that check the browser treat an unknown name as unsupported.
 */
export function browserUserAgent(userAgent: string): string {
  return userAgent
    .replace(/(\(KHTML, like Gecko\)) .*?(Chrome\/)/, '$1 $2')
    .replace(/\sElectron\/\S+/i, '')
    .trim();
}
