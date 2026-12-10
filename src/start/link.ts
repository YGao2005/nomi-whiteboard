export const codeFrom = (pasted: string): string => {
  const text = pasted.trim();
  const hash = text.indexOf("#");
  if (hash === -1) return /^[\w-]+$/.test(text) ? text : "";
  return new URLSearchParams(text.slice(hash + 1)).get("code")?.trim() ?? "";
};
