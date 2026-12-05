import { Component, computed, input } from "@angular/core";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideMessageCircle, lucidePhone } from "@ng-icons/lucide";

import { HlmButton } from "../../../ui/button/button";
import {
  operatorMessage,
  operatorNames,
  whatsappLink,
  type OperatorContact,
} from "../data/operator-contacts";

/**
 * The operator block (product spec 7.12): under the lift banner and on a lift's unit page it asks
 * the rider to check before travelling; after a report it says this site does not pass reports on.
 * **Call**, and **WhatsApp** where one exists, with a message naming the station, the units and the
 * time. Nothing renders for a line with no known operator, except the "does not send" sentence.
 */
@Component({
  selector: "app-operator-contact",
  imports: [NgIcon, HlmButton],
  providers: [provideIcons({ lucideMessageCircle, lucidePhone })],
  // With no one to ask, nothing at all: an empty block would still take its parent's flex gap.
  host: { "[class.hidden]": "mode() === 'ask' && operators().length === 0" },
  template: `
    <div class="flex flex-col gap-2 text-base" data-testid="operator-contact">
      @if (mode() === "tell") {
        <p>This site does not send your report to the operator.</p>
      }
      @if (operators().length > 0) {
        @if (mode() === "ask") {
          <p>Ask {{ names() }} before you travel. At the station now? Ask staff for help.</p>
        } @else if (operators().length === 1) {
          <p>Tell {{ names() }} ({{ operators()[0].hours }}):</p>
        } @else {
          <p>Tell {{ names() }}:</p>
        }
        <ul class="flex flex-col gap-3">
          @for (operator of operators(); track operator.id) {
            <li class="flex flex-col gap-1.5" data-testid="operator">
              @if (operators().length > 1) {
                <p class="font-semibold">{{ operator.name }}</p>
              }
              <div class="flex flex-wrap gap-3">
                @if (whatsapp(operator); as link) {
                  <a
                    hlmBtn
                    variant="outline"
                    size="xl"
                    [href]="link"
                    target="_blank"
                    rel="noopener"
                    [attr.aria-label]="'WhatsApp ' + operator.name"
                    data-testid="operator-whatsapp"
                  >
                    <ng-icon name="lucideMessageCircle" class="size-4" aria-hidden="true" />
                    WhatsApp
                  </a>
                }
                <a
                  hlmBtn
                  variant="outline"
                  size="xl"
                  [href]="'tel:' + operator.tel"
                  [attr.aria-label]="'Call ' + operator.name + ', ' + operator.phone"
                  data-testid="operator-call"
                >
                  <ng-icon name="lucidePhone" class="size-4" aria-hidden="true" />
                  Call
                </a>
              </div>
              <p class="text-muted-foreground text-sm" data-testid="operator-hours">
                {{ contactLine(operator) }}
              </p>
            </li>
          }
        </ul>
      }
    </div>
  `,
})
export class OperatorContactComponent {
  readonly operators = input.required<OperatorContact[]>();
  /** `ask` before travelling (banner, unit page); `tell` after a report was sent. */
  readonly mode = input<"ask" | "tell">("ask");
  readonly station = input.required<string>();
  /** The units' names for the prefilled message. */
  readonly units = input<string[]>([]);
  /** When, for the prefilled message (epoch ms). */
  readonly at = input.required<number>();

  protected readonly names = computed(() => operatorNames(this.operators()));

  /** The number, for a rider who cannot tap **Call**, and the hours unless already said above. */
  protected contactLine(operator: OperatorContact): string {
    const said = this.mode() === "tell" && this.operators().length === 1;
    return said ? operator.phone : `${operator.phone} · ${operator.hours}`;
  }

  protected whatsapp(operator: OperatorContact): string | null {
    return whatsappLink(
      operator,
      operatorMessage(this.mode(), this.station(), this.units(), this.at()),
    );
  }
}
