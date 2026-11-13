import { describe, expect, it } from "vitest";
import { getImgurThumbnail, ImgurThumbSize, imgurFit, imgurSrcset } from "./imgur.util";

describe("getImgurThumbnail", () => {
  const sizes: ImgurThumbSize[] = ["s", "b", "t", "m", "l", "h"];

  it.each(sizes)("should insert size letter '%s' before file extension", (size) => {
    const url = "https://i.imgur.com/abc1234.jpg";
    const expected = `https://i.imgur.com/abc1234${size}.jpg`;
    expect(getImgurThumbnail(url, size)).toBe(expected);
  });

  it("should handle URLs with different extensions (png, gif, webp, jpeg)", () => {
    expect(getImgurThumbnail("https://i.imgur.com/xyz.png", "m")).toBe(
      "https://i.imgur.com/xyzm.png",
    );
    expect(getImgurThumbnail("https://i.imgur.com/xyz.gif", "t")).toBe(
      "https://i.imgur.com/xyzt.gif",
    );
    expect(getImgurThumbnail("https://i.imgur.com/xyz.webp", "l")).toBe(
      "https://i.imgur.com/xyzl.webp",
    );
    expect(getImgurThumbnail("https://i.imgur.com/xyz.jpeg", "b")).toBe(
      "https://i.imgur.com/xyzb.jpeg",
    );
  });

  it("should insert before the last dot when URL has multiple dots", () => {
    expect(getImgurThumbnail("https://i.imgur.com/sub.domain/image.test.jpg", "s")).toBe(
      "https://i.imgur.com/sub.domain/image.tests.jpg",
    );
  });

  it("should return unchanged string when there is no dot", () => {
    expect(getImgurThumbnail("abc1234", "s")).toBe("abc1234");
    expect(getImgurThumbnail("plainstringnodot", "m")).toBe("plainstringnodot");
  });

  it("should return empty string when input is empty string", () => {
    expect(getImgurThumbnail("", "s")).toBe("");
  });

  it("should leave a URL that is not Imgur's alone, since the size letter means nothing there", () => {
    expect(getImgurThumbnail("https://cdn.example.com/photos/a.jpg", "m")).toBe(
      "https://cdn.example.com/photos/a.jpg",
    );
    expect(getImgurThumbnail("/image-not-found.png", "m")).toBe("/image-not-found.png");
  });
});

describe("imgurFit", () => {
  const url = "https://i.imgur.com/abc.jpeg";

  it("should give the sized file for a photo bigger than the size", () => {
    expect(imgurFit(url, 3000, 4000, "h")).toBe("https://i.imgur.com/abch.jpeg");
    expect(imgurFit(url, 1025, 700, "h")).toBe("https://i.imgur.com/abch.jpeg");
  });

  it("should give the photo's own file when the long side is no bigger than the size", () => {
    // Imgur would scale these up, not serve them as they are.
    expect(imgurFit(url, 1024, 768, "h")).toBe(url);
    expect(imgurFit(url, 320, 240, "m")).toBe(url);
    expect(imgurFit(url, 300, 640, "l")).toBe(url);
  });

  it("should take a photo with no usable size for a big one", () => {
    expect(imgurFit(url, 0, 0, "h")).toBe("https://i.imgur.com/abch.jpeg");
    expect(imgurFit(url, 800, 0, "h")).toBe("https://i.imgur.com/abch.jpeg");
  });

  it("should pass a URL that is not Imgur's through", () => {
    expect(imgurFit("https://cdn.example.com/a.jpg", 3000, 4000, "h")).toBe(
      "https://cdn.example.com/a.jpg",
    );
  });
});

describe("imgurSrcset", () => {
  const url = "https://i.imgur.com/abc.jpeg";

  it("should list each size with the width of the file Imgur serves for a landscape photo", () => {
    expect(imgurSrcset(url, 3840, 2160, ["m", "l", "h"])).toBe(
      "https://i.imgur.com/abcm.jpeg 320w, https://i.imgur.com/abcl.jpeg 640w, https://i.imgur.com/abch.jpeg 1024w",
    );
  });

  it("should scale the widths down for a portrait photo, whose long side is its height", () => {
    // Measured on Imgur: a 3000x4000 photo's m, l and h are 240, 480 and 769 px wide. The 769 is
    // Imgur's own rounding, 1 px over the 768 worked out from the size, which no pick can tell apart.
    expect(imgurSrcset(url, 3000, 4000, ["m", "l", "h"])).toBe(
      "https://i.imgur.com/abcm.jpeg 240w, https://i.imgur.com/abcl.jpeg 480w, https://i.imgur.com/abch.jpeg 768w",
    );
  });

  it("should list only the sizes asked for, in that order", () => {
    expect(imgurSrcset(url, 4000, 3000, ["l", "h"])).toBe(
      "https://i.imgur.com/abcl.jpeg 640w, https://i.imgur.com/abch.jpeg 1024w",
    );
  });

  it("should swap a size the photo is too small for for the photo's own file, listed once", () => {
    // 640x480: m is a real thumbnail, l and h would be scaled up, so the file itself stands in.
    expect(imgurSrcset(url, 640, 480, ["m", "l", "h"])).toBe(
      "https://i.imgur.com/abcm.jpeg 320w, https://i.imgur.com/abc.jpeg 640w",
    );
    // 320x240: every size collapses into the file.
    expect(imgurSrcset(url, 320, 240, ["m", "l", "h"])).toBe("https://i.imgur.com/abc.jpeg 320w");
  });

  it("should fall back to the nominal widths for a photo with no usable size", () => {
    expect(imgurSrcset(url, 0, 0, ["m", "l"])).toBe(
      "https://i.imgur.com/abcm.jpeg 320w, https://i.imgur.com/abcl.jpeg 640w",
    );
  });

  it("should give null for a URL that is not Imgur's", () => {
    expect(imgurSrcset("https://cdn.example.com/a.jpg", 3000, 4000, ["m", "l"])).toBeNull();
  });
});
