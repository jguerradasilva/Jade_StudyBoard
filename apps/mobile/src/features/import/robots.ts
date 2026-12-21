// Reads the robots.txt of a site for the consent question (F23), with a time limit and without
// the cookies of the user. Throws when the site cannot be reached.
const ROBOTS_TIMEOUT_MS = 8_000;

export async function getRobotsText(url: string): Promise<{ status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, ROBOTS_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
    return { status: response.status, text: await response.text() };
  } finally {
    clearTimeout(timer);
  }
}
