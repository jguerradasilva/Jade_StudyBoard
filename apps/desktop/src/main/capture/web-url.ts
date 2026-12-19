// The user agent of the desktop capture browser. Which addresses it may load is core's.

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
