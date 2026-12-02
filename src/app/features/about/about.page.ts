import { Component, InjectionToken, computed, inject, signal } from "@angular/core";
import { DOCUMENT, NgTemplateOutlet } from "@angular/common";
import { Meta } from "@angular/platform-browser";
import { RouterLink } from "@angular/router";
import { getApps, initializeApp } from "firebase/app";
import { environment } from "../../../environments/environment";
import { AuthService } from "../../core/auth/auth.service";
import { publicDocResource } from "../../core/firestore/public-doc";
import { resolveAdSlot } from "../../core/ads/ads.config";
import { AvatarComponent, initialsOf } from "../../ui/avatar/avatar";
import { HlmBadge } from "../../ui/badge/badge";
import { HlmButton } from "../../ui/button/button";
import { HlmCardImports } from "../../ui/card/card";
import { ExternalLinkIconComponent } from "../../ui/external-link-icon/external-link-icon";
import { HlmInput } from "../../ui/input/input";
import { HlmSkeleton } from "../../ui/skeleton/skeleton";
import { ToastService } from "../../ui/toast/toast.service";
import { AdSlotComponent } from "../../ui/ad-slot/ad-slot.component";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { Personnel, Project, PublicAboutDocument } from "./data/about.model";
import {
  filterAndSortProjects,
  filterCommunityProjects,
  filterPersonnel,
  filterTechStacks,
  formatPersonPeriod,
  formatProjectStart,
} from "./data/about-edit.util";
import { AboutEditorComponent } from "./editor/about-editor.component";

/** Writes `public/about`. The Firestore SDK loads on the first save, so only admins download it. */
export const SAVE_ABOUT_DOC = new InjectionToken<(doc: PublicAboutDocument) => Promise<void>>(
  "SaveAboutDoc",
  {
    providedIn: "root",
    factory: () => async (doc) => {
      const { doc: docRef, getFirestore, setDoc } = await import("firebase/firestore");
      const app = getApps().length ? getApps()[0] : initializeApp(environment.firebase);
      await setDoc(docRef(getFirestore(app), "public", "about"), doc);
    },
  },
);

const META_DESCRIPTION =
  "About the MLPTF community platform: the team, the projects, the open-source tech behind them, and how to support the work.";

const STATUS_VARIANT: Record<string, "warning" | "info" | "success" | "neutral"> = {
  alpha: "warning",
  beta: "info",
  stable: "success",
  planned: "neutral",
};

/**
 * /about — content is entirely Firestore-driven (`public/about`), read once over the Firestore REST
 * API (`publicDocResource`), so the server renders it and visitors never load the Firestore SDK.
 * Admins get an in-page editor (draft-in-signals); only its save loads the SDK, for `setDoc`.
 */
@Component({
  selector: "app-about",
  imports: [
    AboutEditorComponent,
    AvatarComponent,
    ExternalLinkIconComponent,
    HlmBadge,
    HlmButton,
    HlmInput,
    HlmSkeleton,
    AdSlotComponent,
    AppNavComponent,
    AppFooterComponent,
    RouterLink,
    NgTemplateOutlet,
    ...HlmCardImports,
  ],
  templateUrl: "./about.page.html",
})
export class AboutPage {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly saveAboutDoc = inject(SAVE_ABOUT_DOC);
  private readonly document = inject(DOCUMENT);

  protected readonly footerEndSlotId = resolveAdSlot("footerEnd");
  protected readonly footerEndRightSlotId = resolveAdSlot("footerEndRight");
  protected readonly aboutBetweenSectionsSlotId = resolveAdSlot("aboutBetweenSections");

  private readonly doc = publicDocResource<PublicAboutDocument>("about");
  protected readonly isLoading = this.doc.isLoading;
  protected readonly isError = this.doc.isError;
  protected readonly data = this.doc.data;

  protected readonly isAdmin = this.auth.isAdmin;
  protected readonly searchTerm = signal("");
  protected readonly editMode = signal(false);
  protected readonly saving = signal(false);

  protected readonly aboutProject = computed(() => this.data()?.aboutProject ?? "");
  protected readonly projects = computed(() =>
    filterAndSortProjects(this.data()?.projects ?? [], this.searchTerm()),
  );
  protected readonly personnel = computed(() =>
    filterPersonnel(this.data()?.personnel ?? [], this.searchTerm()),
  );
  protected readonly activePersonnel = computed(() => this.personnel().filter((p) => !p.retired));
  protected readonly retiredPersonnel = computed(() => this.personnel().filter((p) => p.retired));
  protected readonly techStacks = computed(() =>
    filterTechStacks(this.data()?.techStacks ?? [], this.searchTerm()),
  );
  protected readonly communityProjects = computed(() =>
    filterCommunityProjects(this.data()?.communityProjects ?? [], this.searchTerm()),
  );
  private readonly visibleCount = computed(
    () =>
      this.projects().length +
      this.personnel().length +
      this.techStacks().length +
      this.communityProjects().length,
  );
  /** Doc missing or with nothing visible — distinct from "search matched nothing". */
  protected readonly isEmptyDoc = computed(
    () => !this.aboutProject() && this.searchTerm().trim() === "" && this.visibleCount() === 0,
  );
  protected readonly noResults = computed(
    () => this.searchTerm().trim() !== "" && this.visibleCount() === 0,
  );
  /** Jump links for the sections that currently have something to show. */
  protected readonly sectionLinks = computed(() =>
    [
      { id: "projects", label: "Projects", show: this.projects().length > 0 },
      { id: "team", label: "Team", show: this.personnel().length > 0 },
      { id: "tech-stack", label: "Tech stack", show: this.techStacks().length > 0 },
      { id: "community", label: "Community", show: this.communityProjects().length > 0 },
    ].filter((link) => link.show),
  );
  protected statusVariant = (status: string) => STATUS_VARIANT[status] ?? "neutral";
  protected readonly initialsOf = initialsOf;

  /** Icon URLs that failed to load: their cards show the name's initials instead, as `app-avatar`
   * does, so a dead host leaves no empty gap. */
  protected readonly failedIcons = signal<ReadonlySet<string>>(new Set());

  protected iconFailed(url: string): void {
    this.failedIcons.update((failed) => new Set(failed).add(url));
  }

  /** "Started Jan 2024", or "" for a planned project or one with no valid start date. */
  protected projectStart(project: Project): string {
    return formatProjectStart(project);
  }

  /** "Jan 2024 - Present · 2 years 3 months", or "" when no valid start date. */
  protected personPeriod(person: Personnel): string {
    return formatPersonPeriod(person);
  }

  constructor() {
    // Server-rendered, so link-preview scrapers (WhatsApp/Telegram) see these too.
    const meta = inject(Meta);
    meta.updateTag({ name: "description", content: META_DESCRIPTION });
    meta.updateTag({ property: "og:title", content: "MLPTF | About" });
    meta.updateTag({ property: "og:description", content: META_DESCRIPTION });
    meta.updateTag({ property: "og:type", content: "website" });
  }

  /** A plain `#id` href would resolve against `<base href="/">` and leave the page. */
  protected jumpTo(id: string): void {
    const el = this.document.getElementById(id);
    if (!el) {
      return;
    }
    const reduceMotion = this.document.defaultView?.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  }

  protected onSearch(event: Event): void {
    this.searchTerm.set((event.target as HTMLInputElement).value);
  }

  protected clearSearch(): void {
    this.searchTerm.set("");
  }

  protected retry(): void {
    this.doc.retry();
  }

  // --- Admin editor ---------------------------------------------------------
  // The form itself lives in `AboutEditorComponent`; the page owns visibility and persistence.

  protected beginEdit(): void {
    this.editMode.set(true);
  }

  protected cancelEdit(): void {
    this.editMode.set(false);
  }

  /** Writes the editor's sanitized doc, then shows it without reading it back. */
  protected async saveDoc(doc: PublicAboutDocument): Promise<void> {
    if (this.saving()) {
      return;
    }
    this.saving.set(true);
    try {
      await this.saveAboutDoc(doc);
      this.doc.set(doc);
      this.cancelEdit();
      this.toast.success("Saved", "The about page has been updated.");
    } catch (err) {
      this.toast.error("Save failed", err instanceof Error ? err.message : "Unknown error");
    } finally {
      this.saving.set(false);
    }
  }
}
