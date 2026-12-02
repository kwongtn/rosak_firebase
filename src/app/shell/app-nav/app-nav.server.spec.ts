import { Component, provideZonelessChangeDetection, signal } from "@angular/core";
import {
  bootstrapApplication,
  provideClientHydration,
  type BootstrapContext,
} from "@angular/platform-browser";
import { renderApplication, ɵENABLE_DOM_EMULATION } from "@angular/platform-server";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../core/auth/auth.service";
import { GraphQLClient } from "../../core/graphql/graphql-client";
import { ImageUploadService } from "../../core/upload/image-upload.service";
import { NewVersionService } from "../../core/version/new-version.service";
import { ToastService } from "../../ui/toast/toast.service";
import { NAV_LINKS } from "../nav-config";
import { GENERIC_TITLE } from "./app-nav.util";
import { AppNavComponent } from "./app-nav.component";

/**
 * What a crawler, a link-preview bot or a rider without JavaScript gets: the nav as the real
 * platform-server renderer prints it (`renderApplication` + `provideClientHydration`, DOM emulation
 * off so the spec reuses the shared jsdom document, as the other server specs do). The module links
 * used to be missing from it, because the bar rendered the collapsed menu until the browser had
 * measured the row (F198). Runs only the parts the nav needs: stubs stand in for the services that
 * reach Firebase, the GraphQL API and the network.
 */
@Component({
  selector: "app-server-nav-host",
  imports: [AppNavComponent],
  template: `<app-nav />`,
})
class ServerNavHost {}

function serverHtml(): Promise<string> {
  return renderApplication(
    (context: BootstrapContext) =>
      bootstrapApplication(
        ServerNavHost,
        {
          providers: [
            provideZonelessChangeDetection(),
            provideRouter([]),
            provideClientHydration(),
            {
              provide: AuthService,
              useValue: {
                isLoggedIn: signal(false),
                isAdmin: signal(false),
                user: signal(null),
                firstName: signal(null),
                whenReady: Promise.resolve(),
                login: vi.fn(),
              },
            },
            { provide: ImageUploadService, useValue: { pendingCount: signal(0) } },
            {
              provide: NewVersionService,
              useValue: { hasNewVersion: signal(false), reloadForNewVersion: vi.fn() },
            },
            { provide: GraphQLClient, useValue: {} },
            { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
          ],
        },
        context,
      ),
    {
      document: "<app-server-nav-host></app-server-nav-host>",
      platformProviders: [{ provide: ɵENABLE_DOM_EMULATION, useValue: false }],
    },
  );
}

describe("AppNavComponent (server render)", () => {
  beforeEach(() => {
    document.body.innerHTML = "<app-server-nav-host></app-server-nav-host>";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("prints every module link into the HTML, beside the collapsed menu's trigger", async () => {
    const html = await serverHtml();

    const nav = /<app-nav[\s\S]*<\/app-nav>/.exec(html)?.[0] ?? "";
    expect(nav).not.toBe("");
    // The server prints absolute hrefs (the document has a location), so compare the paths.
    const paths = [...nav.matchAll(/href="([^"]*)"/g)].map(([, href]) => new URL(href).pathname);
    expect(paths).toEqual(expect.arrayContaining(NAV_LINKS.map((link) => link.path)));
    expect(nav).toContain('aria-expanded="false"');
  });

  it("names the logo link in the HTML, where its wordmark is hidden below 80rem", async () => {
    const html = await serverHtml();

    const nav = /<app-nav[\s\S]*<\/app-nav>/.exec(html)?.[0] ?? "";
    const logo = [...nav.matchAll(/<a\b[^>]*>/g)].find(([tag]) => tag.includes('/spotting"'));
    expect(logo?.[0]).toContain(`aria-label="${GENERIC_TITLE}"`);
  });
});
