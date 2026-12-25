// The OCR temp parent of a test's TMPDIR, spelled out here on purpose: a test that asks the module for its own path
// would still pass if the module moved the folder, because it would be looking where the module looks.
// ocr-temporal.test.mjs checks that the module creates its folders under this path.
import { join } from "node:path";

export const raizOcrDePrueba = (base) => join(base, `fc-ocr-${process.getuid()}`);
