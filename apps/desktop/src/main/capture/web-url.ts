// How the desktop capture browser names itself to the sites it loads, and what it knows of
// Google's sign-in pages (ADR 032). Which addresses it may load is core's.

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

/** The one host where Google signs a person in. Other Google pages are ordinary sites. */
const GOOGLE_SIGN_IN_HOST = 'accounts.google.com';

/** Main-frame requests the session answers with the sign-in user agent (ADR 032). */
export const GOOGLE_SIGN_IN_PATTERN = `https://${GOOGLE_SIGN_IN_HOST}/*`;

function signInUrl(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname === GOOGLE_SIGN_IN_HOST ? parsed : null;
  } catch {
    return null;
  }
}

/** True for a page of Google's sign-in, where the browser goes by another name (ADR 032). */
export function isGoogleSignIn(url: string): boolean {
  return signInUrl(url) !== null;
}

/** True for the page Google shows when it refuses to sign in inside this browser. */
export function isSignInRefusal(url: string): boolean {
  return signInUrl(url)?.pathname.includes('/signin/rejected') ?? false;
}

/**
 * The user agent for Google's sign-in pages (ADR 032): the browser's own without the Chrome
 * token. Google refuses embedded Chromium by that token; without it the page is served as to
 * a browser it does not know. The pages of other sites go by the browser's own name.
 */
export function signInUserAgent(userAgent: string): string {
  return browserUserAgent(userAgent)
    .replace(/\sChrome\/\S+/, '')
    .trim();
}
