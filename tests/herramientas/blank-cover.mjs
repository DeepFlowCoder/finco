// blank-cover — whether the app switcher's picture of finco's iPhone app is its blank cover and nothing else.
// iphone-test-host.mjs reads the picture iOS saved for the app switcher (converted to BMP by `sips`) through it;
// scripts/lib/iphone-cover.test.mjs holds what it accepts and what it refuses.

/** The cover's color: `UIColor.systemBackground` in the light appearance the CI simulator is set to. */
export const COVER = Object.freeze({ red: 255, green: 255, blue: 255 });

// What iOS itself may draw over an app's picture, as shares of the picture, from an iPhone's 874-point height: the
// status bar's band across the top (54 points) and the home indicator, a bar centered at the bottom (21 points of
// height over 40% of the width). Everything else must be the cover.
const STATUS_BAR = 54 / 874;
const HOME_INDICATOR = Object.freeze({ height: 21 / 874, width: 0.4 });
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
 * @returns {{covered: boolean, checked: number, differing: number, box: {left:number, top:number, right:number, bottom:number}|null}}
 *   `box` bounds the pixels that are not the cover, in the picture's own pixels, top-left origin.
 */
export function judgeCover(buffer) {
  const { width, height, at } = readBmp(buffer);
  const top = Math.ceil(height * STATUS_BAR);
  const bottom = height - Math.ceil(height * HOME_INDICATOR.height);
  const left = Math.floor((width * (1 - HOME_INDICATOR.width)) / 2), right = width - left;
  let checked = 0, differing = 0, box = null;
  for (let y = top; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (y >= bottom && x >= left && x < right) continue;
      checked++;
      const pixel = at(x, y);
      if (Math.abs(pixel.red - COVER.red) <= TOLERANCE && Math.abs(pixel.green - COVER.green) <= TOLERANCE
        && Math.abs(pixel.blue - COVER.blue) <= TOLERANCE) continue;
      differing++;
      box = box
        ? { left: Math.min(box.left, x), top: Math.min(box.top, y), right: Math.max(box.right, x), bottom: Math.max(box.bottom, y) }
        : { left: x, top: y, right: x, bottom: y };
    }
  }
  return { covered: checked > 0 && differing === 0, checked, differing, box };
}
