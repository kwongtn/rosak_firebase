import { Component, inject } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { BrnSonnerToaster } from "@spartan-ng/brain/sonner";
import { NavProgressComponent } from "./core/navigation/nav-progress/nav-progress.component";
import { AnalyticsService } from "./core/analytics/analytics.service";
import { ThemeService } from "./core/theme/theme.service";

@Component({
  selector: "app-root",
  imports: [RouterOutlet, BrnSonnerToaster, NavProgressComponent],
  templateUrl: "./app.html",
  styleUrl: "./app.css",
})
export class App {
  protected readonly theme = inject(ThemeService);

  constructor() {
    // Injected for its side effect, and before the first navigation ends: it records each
    // NavigationEnd from its constructor on, while the SDK itself starts after this first render
    // and an idle callback.
    inject(AnalyticsService);
  }
}
