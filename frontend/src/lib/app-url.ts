const fallbackAppURL = 'http://localhost:3000';

export function appURL(value = process.env.NEXT_PUBLIC_APP_URL): URL {
  const configured = value?.trim();
  if (!configured) return new URL(fallbackAppURL);

  const candidate = configured.startsWith('//')
    ? `https:${configured}`
    : /^https?:\/\//i.test(configured)
      ? configured
      : `https://${configured}`;

  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
      return new URL(fallbackAppURL);
    }
    return new URL(parsed.origin);
  } catch {
    return new URL(fallbackAppURL);
  }
}
