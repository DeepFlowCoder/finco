// blank-cover — whether the app switcher's picture of finco's iPhone app is its blank cover and nothing else.
// iphone-test-host.mjs reads the picture iOS saved for the app switcher (converted to BMP by `sips`) through it;
// scripts/lib/iphone-cover.test.mjs holds what it accepts and what it refuses.

/**
 * The cover's color, `UIColor.systemBackground`, in each appearance. A picture iOS saves for the app switcher may be in
 * either: in the first CI run the newest one was black edge to edge, the dark system background, while the simulator
 * was set to light.
 */
export const COVERS = Object.freeze({
  light: Object.freeze({ red: 255, green: 255, blue: 255 }),
  dark: Object.freeze({ red: 0, green: 0, blue: 0 }),
});

// What iOS itself may draw over an app's picture, in points of the pinned simulator's screen (iPhone 17, 402 × 874):
// the status bar's clock on the left and its signal, Wi-Fi and battery on the right, beside the Dynamic Island, and
// the home indicator, a 134 × 5 bar 8 points above the bottom edge. Each box is the element with a few points of
// margin, [left, top, width, height]; every other pixel must be the cover, the island's gap between the two status
// boxes included. The picture's own size gives the scale.
const SCREEN = Object.freeze({ width: 402, height: 874 });
const SYSTEM = Object.freeze({
  clock: [24, 12, 96, 36],
  statusIcons: [282, 12, 100, 36],
  homeIndicator: [130, 857, 142, 13],
});
// Levels per channel a picture's encoding may move a flat color.
const TOLERANCE = 4;

/** A 24- or 32-bit uncompressed BMP, bottom-up or top-down, as `sips -s format bmp` writes it. */
export function readBmp(buffer) {
  if (buffer.toString("ascii", 0, 2) !== "BM") throw new Error("not a BMP");
  const offset = buffer.readUInt32LE(10), width = buffer.readInt32LE(18), rawHeight = buffer.readInt32LE(22);
  const bits = buffer.readUInt16LE(28), compression = buffer.readUInt32LE(30);
  // Compression 3 (bit fields) is how 32-bit BMPs declare their channel masks; sips writes the usual BGRA order.
  if ((bits !== 24 && bits !== 32) || (compression !== 0 && !(bits === 32 && compression === 3))) {
    throw new Error(`a ${bits}-bit BMP with compression ${compression}`);
  }
  const height = Math.abs(rawHeight), stride = Math.ceil((width * bits) / 32) * 4, step = bits / 8;
  const at = (x, y) => {
    const row = rawHeight > 0 ? height - 1 - y : y;
    const i = offset + row * stride + x * step;
    return { blue: buffer[i], green: buffer[i + 1], red: buffer[i + 2] };
  };
  return { width, height, at };
}

/**
 * Judges the picture against the cover of each appearance; `appearance` names the one it differs from least.
 * @returns {{covered: boolean, appearance: "light"|"dark", checked: number, differing: number,
 *   box: {left:number, top:number, right:number, bottom:number}|null}}
 *   `box` bounds the pixels that are not that cover, in the picture's own pixels, top-left origin.
 */
export function judgeCover(buffer) {
  const { width, height, at } = readBmp(buffer);
  const sx = width / SCREEN.width, sy = height / SCREEN.height;
  // Pixel bounds, rounded outward so a scaled picture loses no row of the element.
  const skipped = Object.values(SYSTEM).map(([left, top, w, h]) => ({
    left: Math.floor(left * sx), top: Math.floor(top * sy), right: Math.ceil((left + w) * sx), bottom: Math.ceil((top + h) * sy),
  }));
  const system = (x, y) => skipped.some((b) => x >= b.left && x < b.right && y >= b.top && y < b.bottom);
  const verdicts = Object.entries(COVERS).map(([appearance, cover]) => ({ appearance, cover, differing: 0, box: null }));
  let checked = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (system(x, y)) continue;
      checked++;
      const pixel = at(x, y);
      for (const verdict of verdicts) {
        const { cover } = verdict;
        if (Math.abs(pixel.red - cover.red) <= TOLERANCE && Math.abs(pixel.green - cover.green) <= TOLERANCE
          && Math.abs(pixel.blue - cover.blue) <= TOLERANCE) continue;
        verdict.differing++;
        const box = verdict.box;
        verdict.box = box
          ? { left: Math.min(box.left, x), top: Math.min(box.top, y), right: Math.max(box.right, x), bottom: Math.max(box.bottom, y) }
          : { left: x, top: y, right: x, bottom: y };
      }
    }
  }
  const { appearance, differing, box } = verdicts.reduce((best, verdict) => (verdict.differing < best.differing ? verdict : best));
  return { covered: checked > 0 && differing === 0, appearance, checked, differing, box };
}
