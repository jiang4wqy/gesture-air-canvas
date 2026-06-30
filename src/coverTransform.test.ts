import { describe, expect, it } from "vitest";
import {
  BACKING_H,
  BACKING_W,
  backingToDisplay,
  coverTransform,
  displayToBacking,
  landmarkToBacking
} from "./coverTransform";

describe("coverTransform", () => {
  it("is the identity when 16:9 content fills a 1280x720 viewport", () => {
    const t = coverTransform(BACKING_W, BACKING_H);
    expect(t.scaleX).toBeCloseTo(1);
    expect(t.scaleY).toBeCloseTo(1);
    expect(t.offsetX).toBeCloseTo(0);
    expect(t.offsetY).toBeCloseTo(0);
  });

  it("scales uniformly for a 16:9 camera in a 16:9 viewport", () => {
    const t = coverTransform(1920, 1080); // default content aspect 16:9
    expect(t.scaleX).toBeCloseTo(1.5);
    expect(t.scaleY).toBeCloseTo(1.5);
  });

  it("uses independent x/y scales for a 4:3 camera so the overlay matches object-fit:cover", () => {
    // 4:3 camera (aspect 1.333) in a 1920x1080 (16:9) viewport: the video cover-
    // crops top & bottom. The overlay must use the SAME crop, not a 16:9 one.
    const t = coverTransform(1920, 1080, 4 / 3);
    expect(t.scaleX).toBeCloseTo(1.5); // 1920 / 1280
    expect(t.scaleY).toBeCloseTo(2.0); // 1440 / 720
    expect(t.offsetX).toBeCloseTo(0);
    expect(t.offsetY).toBeCloseTo(-180); // (1080 - 1440) / 2
  });

  it("round-trips backing<->display through the mirror", () => {
    const t = coverTransform(1600, 900);
    const d = backingToDisplay(300, 400, t, 1600, true);
    const b = displayToBacking(d.x, d.y, t, 1600, true);
    expect(b.x).toBeCloseTo(300);
    expect(b.y).toBeCloseTo(400);
  });
});

describe("landmarkToBacking", () => {
  it("maps a normalized landmark onto the backing pixel grid", () => {
    expect(landmarkToBacking({ x: 0.5, y: 0.5 })).toEqual({ x: BACKING_W / 2, y: BACKING_H / 2 });
  });
});
