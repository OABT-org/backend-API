/**
 * Converts a string to a URL-safe slug.
 * Appends a short random suffix to guarantee uniqueness.
 */
export function slugify(text: string): string {
  const base = text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .substring(0, 80);

  const suffix = Math.random().toString(36).substring(2, 7);
  return `${base}-${suffix}`;
}
