/**
 * Typed notes, kept in memory for this page view and account: they outlive a closed sheet, a
 * re-read and every refusal. A draft marked unsaved was typed for a send whose note the server did
 * not take, so it is offered again. Dropped when the account is left.
 *
 * shortcut: memory only. A note added after a vote that got no answer is lost on a reload (a report
 * kept as "Not sent" does keep its note); store these too if riders ask.
 */

import { signal } from "@angular/core";

/** Where a note is typed: the report form, the team mark's "works" box, or added to a claim. */
export type NoteBox = "report" | "team" | "add" | "add-team";

export const draftKey = (box: NoteBox, unitKey: string): string => `${box}:${unitKey}`;

interface NoteDraft {
  text: string;
  unsaved: boolean;
}

export class NoteDrafts {
  private readonly drafts = signal<ReadonlyMap<string, NoteDraft>>(new Map());

  text(key: string): string {
    return this.drafts().get(key)?.text ?? "";
  }

  isUnsaved(key: string): boolean {
    return this.drafts().get(key)?.unsaved ?? false;
  }

  /** What the rider types; an unsaved note stays marked while it is edited. */
  type(key: string, text: string): void {
    this.set(key, { text, unsaved: this.isUnsaved(key) });
  }

  /** The server did not take this note. */
  keep(key: string, text: string): void {
    this.set(key, { text, unsaved: true });
  }

  /** The rider chose to send without it: the text stays, unmarked. */
  settle(key: string): void {
    if (this.isUnsaved(key)) this.set(key, { text: this.text(key), unsaved: false });
  }

  clear(key: string): void {
    this.drafts.update((drafts) => {
      const next = new Map(drafts);
      next.delete(key);
      return next;
    });
  }

  clearAll(): void {
    this.drafts.set(new Map());
  }

  /** A box opened anew: only a note the server did not take is still there. */
  startAfresh(box: NoteBox): void {
    this.drafts.update(
      (drafts) =>
        new Map([...drafts].filter(([key, draft]) => draft.unsaved || !key.startsWith(`${box}:`))),
    );
  }

  private set(key: string, draft: NoteDraft): void {
    this.drafts.update((drafts) => new Map(drafts).set(key, draft));
  }
}
