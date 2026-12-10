export function extractCookiePair(
  setCookieHeader: string | string[] | undefined,
  cookieName: string
): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];

  for (const item of list) {
    const pair = item.split(';')[0]?.trim() ?? '';
    if (pair.startsWith(`${cookieName}=`)) {
      return pair;
    }
  }
  throw new Error(`Cookie ${cookieName} not found in Set-Cookie headers`);
}
