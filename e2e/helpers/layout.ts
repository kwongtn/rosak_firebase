/** Layout checks that only a real browser can make. */
import type { Locator } from "@playwright/test";

/** The words inside `elements` that are split over two lines. */
export function splitWords(elements: Locator): Promise<string[]> {
  return elements.evaluateAll((found) => {
    const split: string[] = [];
    const range = document.createRange();
    for (const element of found) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode as Text;
        for (const word of text.data.matchAll(/\S+/g)) {
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          const lines = new Set(
            [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)),
          );
          if (lines.size > 1) split.push(word[0]);
        }
      }
    }
    return split;
  });
}
