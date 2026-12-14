const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '/': '&#x2F;',
};

const XML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/**
 * Escapes untrusted or dynamic values before interpolating into HTML strings
 * (e.g., Leaflet popups, divIcons, or exported HTML briefing documents).
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"'/]/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

/**
 * Escapes untrusted or dynamic values before interpolating into XML / KML / CAP-XML documents.
 */
export function escapeXml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (char) => XML_ESCAPE_MAP[char] ?? char);
}

/**
 * Sanitizes free-text user input (search queries, alert headlines, SQL input):
 * removes ASCII control characters and clamps maximum length.
 */
export function sanitizeTextInput(value: unknown, maxLength = 256): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, Math.max(1, maxLength));
}

/**
 * Ensures dynamically constructed external URLs use safe http/https schemes only.
 */
export function sanitizeExternalUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Fallback to safe anchor
  }
  return '#';
}
