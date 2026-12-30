// iphone-cover.test — the CI journey's judge of the app switcher's picture of finco's iPhone app.
// Intent: «a blank cover in the app switcher» (docs/iphone.md, «Face ID»). The review of the first judge asked that a
// picture with a readable figure anywhere outside what iOS itself draws, the status bar and the home indicator, be
// refused, and that only the cover's own color pass.
import { test } from "node:test";
import assert from "node:assert/strict";

import { judgeCover, readBmp } from "../../tests/herramientas/blank-cover.mjs";

// An iPhone's screen in points (402 × 874), the proportions of the picture iOS saves at any scale.
const W = 402, H = 874;
const WHITE = [255, 255, 255], INK = [28, 28, 30], GRAY = [142, 142, 147];

/** A BMP as sips writes one: BGR(A) rows, bottom-up unless `topDown`. `paint(x, y)` gives [r, g, b]. */
function bmp(paint, { bits = 24, topDown = false } = {}) {
  const stride = Math.ceil((W * bits) / 32) * 4, offset = 54, step = bits / 8;
  const buffer = Buffer.alloc(offset + stride * H);
  buffer.write("BM", 0, "ascii");
  buffer.writeUInt32LE(buffer.length, 2);
  buffer.writeUInt32LE(offset, 10);
  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(W, 18);
  buffer.writeInt32LE(topDown ? -H : H, 22);
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(bits, 28);
  for (let y = 0; y < H; y++) {
    const row = topDown ? y : H - 1 - y;
    for (let x = 0; x < W; x++) {
      const [r, g, b] = paint(x, y);
      const i = offset + row * stride + x * step;
      buffer[i] = b; buffer[i + 1] = g; buffer[i + 2] = r;
      if (step === 4) buffer[i + 3] = 255;
    }
  }
  return buffer;
}

/** White with one box of color: about the size of «$1,234» in 17-point text, unless given. */
const withBox = (left, top, color = INK, width = 50, height = 14) =>
  (x, y) => (x >= left && x < left + width && y >= top && y < top + height ? color : WHITE);

test("the BMP reader reads both row orders and both pixel sizes the same", () => {
  for (const options of [{}, { topDown: true }, { bits: 32 }, { bits: 32, topDown: true }]) {
    const picture = readBmp(bmp(withBox(10, 100, [200, 100, 50], 1, 1), options));
    assert.deepEqual([picture.width, picture.height], [W, H]);
    assert.deepEqual(picture.at(10, 100), { red: 200, green: 100, blue: 50 }, JSON.stringify(options));
    assert.deepEqual(picture.at(11, 100), { red: 255, green: 255, blue: 255 });
  }
});

test("the blank cover passes, with iOS's own status bar and home indicator over it", () => {
  assert.equal(judgeCover(bmp(() => WHITE)).covered, true);
  const clock = withBox(30, 18, GRAY, 50, 18);
  const indicator = withBox((W - 134) / 2, H - 13, INK, 134, 5);
  const systemOnly = (x, y) => (clock(x, y) !== WHITE ? GRAY : indicator(x, y));
  for (const options of [{}, { bits: 32, topDown: true }]) assert.equal(judgeCover(bmp(systemOnly, options)).covered, true);
});

test("a readable figure anywhere else is refused, the edges included", () => {
  // [left, top, width, height]: a figure's box, or one row of pixels right beside what iOS draws.
  const places = {
    "the middle": [176, 430, 50, 14],
    "the first line under the status bar": [16, 62, 50, 14],
    "the first row of pixels under the status bar": [16, 54, 50, 1],
    "the left edge": [0, 430, 50, 14],
    "the right edge": [W - 50, 430, 50, 14],
    "the bottom corner beside the home indicator": [0, H - 14, 50, 14],
    "the row of pixels right above the home indicator": [W / 2 - 25, H - 22, 50, 1],
  };
  for (const [where, [left, top, width, height]] of Object.entries(places)) {
    const verdict = judgeCover(bmp(withBox(left, top, INK, width, height)));
    assert.equal(verdict.covered, false, where);
    assert.ok(verdict.box.left >= left && verdict.box.top >= top, `${where}: ${JSON.stringify(verdict.box)}`);
  }
  assert.equal(judgeCover(bmp(withBox(200, 500, INK, 1, 1))).covered, false, "one pixel of a page is a page");
});

test("only the cover's own color passes: a uniform picture of another color is a screen, not the cover", () => {
  assert.equal(judgeCover(bmp(() => INK)).covered, false);
  assert.equal(judgeCover(bmp(() => [242, 242, 247])).covered, false, "the grouped background of a screen");
});
