import sanitizeHtml from "sanitize-html";

const escaped: Record<string, string> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&amp;": "&",
};

/**
 * The words of a text that a source sends with HTML entities in it, such as `CBO&#039;s`. The
 * result is plain text and not safe HTML, so a page puts it in as text. Any tag is dropped.
 */
export function plainText(html: string): string {
  // The library reads every entity and writes back only the four that HTML needs.
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/&(lt|gt|quot|amp);/g, (entity) => escaped[entity] ?? entity)
    .trim();
}
