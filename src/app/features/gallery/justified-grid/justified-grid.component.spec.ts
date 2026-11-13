import { ComponentFixture, TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaNode } from "../data/gallery.queries";
import { JustifiedGridComponent, TARGET_ROW_HEIGHT } from "./justified-grid.component";

function photo(id: string, width: number, height: number, nickname = "spotter123"): MediaNode {
  return {
    id,
    createdDate: "2024-05-12",
    width,
    height,
    file: { url: `https://i.imgur.com/${id}.jpg` },
    uploader: { nickname },
  };
}

describe("JustifiedGridComponent", () => {
  let fixture: ComponentFixture<JustifiedGridComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [JustifiedGridComponent] }).compileComponents();
    fixture = TestBed.createComponent(JustifiedGridComponent);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function render(items: MediaNode[], eagerCount?: number): HTMLElement {
    fixture.componentRef.setInput("items", items);
    if (eagerCount !== undefined) {
      fixture.componentRef.setInput("eagerCount", eagerCount);
    }
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function tiles(root: HTMLElement): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>("div.relative"));
  }

  function images(root: HTMLElement): HTMLImageElement[] {
    return Array.from(root.querySelectorAll("img"));
  }

  it("renders every photo on the first pass, with no measured container width", () => {
    // jsdom lays nothing out (clientWidth is 0), exactly the width the server sees: markup that
    // depended on a measured width would render no images here, as the old grid did on the server.
    const root = render([photo("a", 400, 300), photo("b", 300, 400), photo("c", 100, 100)]);

    expect(images(root).map((img) => img.getAttribute("src"))).toEqual([
      "https://i.imgur.com/am.jpg",
      "https://i.imgur.com/bm.jpg",
      // 100 px is smaller than the m size: Imgur would scale it up, so the file itself is used.
      "https://i.imgur.com/c.jpg",
    ]);
  });

  it("offers the browser the m and l sizes, by the width of the files Imgur serves", () => {
    const root = render([photo("land", 4000, 3000), photo("port", 3000, 4000)]);

    const [land, port] = images(root);
    expect(land.getAttribute("srcset")).toBe(
      "https://i.imgur.com/landm.jpg 320w, https://i.imgur.com/landl.jpg 640w",
    );
    // A size is the long side, so a portrait photo's files are narrower.
    expect(port.getAttribute("srcset")).toBe(
      "https://i.imgur.com/portm.jpg 240w, https://i.imgur.com/portl.jpg 480w",
    );
  });

  it("offers the m file alone while told to use thumbnails only, and the sizes again after", () => {
    fixture.componentRef.setInput("thumbnailsOnly", true);
    const [img] = images(render([photo("a", 3000, 4000)]));
    expect(img.getAttribute("src")).toBe("https://i.imgur.com/am.jpg");
    expect(img.hasAttribute("srcset")).toBe(false);
    expect(img.hasAttribute("sizes")).toBe(false);

    fixture.componentRef.setInput("thumbnailsOnly", false);
    fixture.detectChanges();
    expect(img.getAttribute("srcset")).toBe(
      "https://i.imgur.com/am.jpg 240w, https://i.imgur.com/al.jpg 480w",
    );
  });

  it("never offers the h size, which would cost a thumbnail twice the bytes of l", () => {
    const root = render([photo("a", 4000, 3000)]);

    expect(images(root)[0].getAttribute("srcset")).not.toContain("ah.jpg");
  });

  it("does not offer a size the photo is too small for, which Imgur would scale up", () => {
    const root = render([photo("small", 640, 480), photo("tiny", 300, 200)]);

    const [small, tiny] = images(root);
    expect(small.getAttribute("srcset")).toBe(
      "https://i.imgur.com/smallm.jpg 320w, https://i.imgur.com/small.jpg 640w",
    );
    expect(tiny.getAttribute("srcset")).toBe("https://i.imgur.com/tiny.jpg 300w");
  });

  it("tells the browser the tile's width is at least its flex-basis, and never more than the page", () => {
    const root = render([photo("wide", 400, 200), photo("tall", 100, 200)]);

    const [wide, tall] = images(root);
    // aspect x TARGET_ROW_HEIGHT: 2 x 220 and 0.5 x 220.
    expect(wide.getAttribute("sizes")).toBe("(max-width: 440px) 100vw, 440px");
    expect(tall.getAttribute("sizes")).toBe("(max-width: 110px) 100vw, 110px");
  });

  it("sizes a photo with no usable shape as the 4:3 tile it is drawn as", () => {
    const root = render([photo("zero", 0, 0)]);

    const [img] = images(root);
    expect(img.getAttribute("sizes")).toBe("(max-width: 293px) 100vw, 293px");
    expect(img.getAttribute("srcset")).toBe(
      "https://i.imgur.com/zerom.jpg 320w, https://i.imgur.com/zerol.jpg 640w",
    );
  });

  it("leaves a photo that is not on Imgur with its own URL and no srcset", () => {
    const root = render([
      { ...photo("a", 4000, 3000), file: { url: "https://cdn.example.com/a.jpg" } },
    ]);

    const [img] = images(root);
    expect(img.getAttribute("src")).toBe("https://cdn.example.com/a.jpg");
    expect(img.hasAttribute("srcset")).toBe(false);
    expect(img.hasAttribute("sizes")).toBe(false);
  });

  it("sizes each tile by its aspect ratio so the browser can justify the rows", () => {
    const root = render([
      photo("wide", 400, 200),
      photo("tall", 100, 200),
      photo("square", 50, 50),
    ]);

    const [wide, tall, square] = tiles(root);
    expect(wide.style.flexGrow).toBe("200");
    expect(wide.style.flexBasis).toBe(`${2 * TARGET_ROW_HEIGHT}px`);
    expect(tall.style.flexGrow).toBe("50");
    expect(tall.style.flexBasis).toBe(`${0.5 * TARGET_ROW_HEIGHT}px`);
    expect(square.style.flexGrow).toBe("100");
    expect(square.style.flexBasis).toBe(`${TARGET_ROW_HEIGHT}px`);
  });

  it("reserves each tile's height with a padding box that the image fills", () => {
    const root = render([photo("wide", 400, 200)]);

    const [tile] = tiles(root);
    expect((tile.firstElementChild as HTMLElement).style.paddingBottom).toBe("50%");
    const button = tile.querySelector("button")!;
    expect(button.classList.contains("absolute")).toBe(true);
    expect(button.classList.contains("inset-0")).toBe(true);
    expect(button.querySelector("img")!.classList.contains("object-cover")).toBe(true);
  });

  it("assumes a 4:3 photo when width or height is missing", () => {
    const root = render([photo("zero", 0, 0), photo("no-height", 500, 0)]);

    for (const tile of tiles(root)) {
      expect(Number(tile.style.flexGrow)).toBeCloseTo((4 / 3) * 100);
      expect(Number.parseFloat(tile.style.flexBasis)).toBeCloseTo((4 / 3) * TARGET_ROW_HEIGHT);
      expect(
        Number.parseFloat((tile.firstElementChild as HTMLElement).style.paddingBottom),
      ).toBeCloseTo(75);
    }
  });

  it("ends with a spacer that out-grows every tile, so the last row is not stretched", () => {
    const root = render([photo("a", 400, 300), photo("b", 300, 400)]);

    const container = root.querySelector("div.flex-wrap")!;
    const spacer = container.lastElementChild as HTMLElement;
    expect(spacer.classList.contains("grow-[1000000]")).toBe(true);
    expect(spacer.children).toHaveLength(0);
    expect(container.children).toHaveLength(3);
  });

  it("keeps the 6px gap between tiles", () => {
    const root = render([photo("a", 400, 300)]);

    expect((root.querySelector("div.flex-wrap") as HTMLElement).style.gap).toBe("6px");
  });

  it("emits the photo when its tile is clicked", () => {
    const first = photo("a", 400, 300);
    const second = photo("b", 300, 400);
    const root = render([first, second]);
    const clicked: MediaNode[] = [];
    fixture.componentInstance.imageClick.subscribe((media) => clicked.push(media));

    root.querySelectorAll("button")[1].click();

    expect(clicked).toEqual([second]);
  });

  it("names each thumbnail button after its uploader and upload date", () => {
    const root = render([photo("a", 400, 300, "spotter123"), photo("b", 300, 400, "")]);

    const buttons = Array.from(root.querySelectorAll("button"));
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Photo by spotter123, 12 May 2024",
      "Photo, 12 May 2024",
    ]);
    // The button carries the name, so the picture inside it stays decorative.
    expect(images(root).every((img) => img.getAttribute("alt") === "")).toBe(true);
  });

  it("lazy-loads every photo unless told which ones sit at the top of the page", () => {
    const root = render([photo("a", 400, 300), photo("b", 400, 300)]);

    for (const img of images(root)) {
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.hasAttribute("fetchpriority")).toBe(false);
    }
  });

  it("eager-loads the first eagerCount photos, the very first at high priority", () => {
    const root = render(
      Array.from({ length: 6 }, (_, i) => photo(`p${i}`, 400, 300)),
      4,
    );

    const imgs = images(root);
    expect(imgs.map((img) => img.getAttribute("loading"))).toEqual([
      "eager",
      "eager",
      "eager",
      "eager",
      "lazy",
      "lazy",
    ]);
    expect(imgs.map((img) => img.getAttribute("fetchpriority"))).toEqual([
      "high",
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it("swaps a thumbnail that fails to load for the placeholder, and uses it for a missing file", () => {
    const missing = { ...photo("gone", 400, 300), file: null };
    const root = render([photo("a", 400, 300), missing]);

    const [first, second] = images(root);
    expect(second.getAttribute("src")).toBe("/image-not-found.png");
    expect(second.hasAttribute("srcset")).toBe(false);
    first.dispatchEvent(new Event("error"));
    fixture.detectChanges();
    expect(first.getAttribute("src")).toBe("/image-not-found.png");
    // A srcset outranks src in the browser (checked in Chromium), so it has to go for the
    // placeholder to show.
    expect(first.hasAttribute("srcset")).toBe(false);
  });

  it("does not set the placeholder again when the placeholder fails to load too", () => {
    const [img] = images(render([photo("a", 400, 300)]));
    const setSrc = vi.spyOn(HTMLImageElement.prototype, "src", "set");

    img.dispatchEvent(new Event("error"));
    expect(setSrc).toHaveBeenCalledTimes(1);

    // Nothing is left to try: setting it again would fail again, and fire another error, for good.
    img.dispatchEvent(new Event("error"));
    expect(setSrc).toHaveBeenCalledTimes(1);
  });
});
