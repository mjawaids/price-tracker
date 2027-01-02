/* The text in the add box, kept so that closing the popup doesn't lose it. The
   right-click menu fills it in too: each line becomes one item. */
export const DRAFT_KEY = 'sl_draft';
export const MAX_LINES = 50;
const MAX_LINE = 120;

export async function readDraft(): Promise<string> {
  const value = (await chrome.storage.local.get(DRAFT_KEY))[DRAFT_KEY];
  return typeof value === 'string' ? value : '';
}

export async function writeDraft(text: string): Promise<void> {
  await chrome.storage.local.set({ [DRAFT_KEY]: text });
}

/** One item per line, with list bullets and numbering taken off, as the app
    does when a list is pasted. */
export function draftLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•▪◦]+|\d+[.)])\s+/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** The draft after adding text selected on a page. A selection of several lines
    (a recipe's ingredients) stays several lines; very long ones are cut. */
export function addSelection(draft: string, selection: string): string {
  const lines = draftLines(selection)
    .slice(0, MAX_LINES)
    .map((l) => Array.from(l).slice(0, MAX_LINE).join('').trim());
  if (!lines.length) return draft;
  const text = lines.join('\n');
  return draft.trim() ? `${draft.trimEnd()}\n${text}` : text;
}
