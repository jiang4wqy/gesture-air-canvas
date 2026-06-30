// Geometry that maps the fixed-resolution backing canvas (the "art space",
// treated as the normalized 0..1 video frame on a 1280x720 grid) onto the
// viewport so the ink, hand skeleton and cursor line up with the <video>, which
// is displayed with CSS object-fit:cover at the camera's REAL aspect ratio.
//
// The transform is built from the camera's aspect ratio rather than assuming
// 16:9 — otherwise a 4:3 webcam makes the overlay drift from the real hand,
// because object-fit:cover crops the video differently than a 16:9 mapping.

export const BACKING_W = 1280;
export const BACKING_H = 720;

const BACKING_ASPECT = BACKING_W / BACKING_H;

export type CoverTransform = {
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
};

type Point = { x: number; y: number };

// Reproduces object-fit:cover for content of `contentAspect` filling a
// displayW x displayH box, expressed as the affine map of the BACKING grid.
export function coverTransform(
  displayW: number,
  displayH: number,
  contentAspect: number = BACKING_ASPECT
): CoverTransform {
  const boxAspect = displayW / displayH;
  let dispW: number;
  let dispH: number;
  if (contentAspect > boxAspect) {
    // Content wider than the box → fill height, crop sides.
    dispH = displayH;
    dispW = displayH * contentAspect;
  } else {
    // Content taller/narrower → fill width, crop top & bottom.
    dispW = displayW;
    dispH = displayW / contentAspect;
  }

  return {
    scaleX: dispW / BACKING_W,
    scaleY: dispH / BACKING_H,
    offsetX: (displayW - dispW) / 2,
    offsetY: (displayH - dispH) / 2
  };
}

// Backing point -> display pixel (applies horizontal mirror when enabled).
export function backingToDisplay(
  bx: number,
  by: number,
  t: CoverTransform,
  displayW: number,
  mirror: boolean
): Point {
  const x = bx * t.scaleX + t.offsetX;
  return {
    x: mirror ? displayW - x : x,
    y: by * t.scaleY + t.offsetY
  };
}

// Display pixel -> backing point (inverse of the above; for mouse input).
export function displayToBacking(
  dx: number,
  dy: number,
  t: CoverTransform,
  displayW: number,
  mirror: boolean
): Point {
  const x = mirror ? displayW - dx : dx;
  return {
    x: (x - t.offsetX) / t.scaleX,
    y: (dy - t.offsetY) / t.scaleY
  };
}

// Landmarks are normalized in the (un-mirrored) video frame.
export function landmarkToBacking(point: Point): Point {
  return { x: point.x * BACKING_W, y: point.y * BACKING_H };
}
