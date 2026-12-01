export const forbiddenVisualText = [
  /\b(?:CJ|CAJ|CLI|OC|REC)-[A-Z0-9-]+\b/i,
  /https?:\/\/\S+/i,
  /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/,
  /\b(?:Bearer\s+[\w.-]+|AIza[\w-]+|sk_[\w-]{16,})/,
];
export function assertCleanText(text: string, forbidden: string[] = []) {
  if (forbiddenVisualText.some(pattern => pattern.test(text)) || forbidden.some(value => value.length > 3 && text.includes(value))) throw new Error('privacy_review_required');
}
