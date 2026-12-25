---
receipt: 0547
clauses: [SPEC-finanzas§ingesta, SPEC-app-local§elegir-pdf]
code_sha: b5d6df8
verifier: code
novedad: arreglo: reading a scanned statement is now bounded by page count, page size, resolution and disk used, a refused file says why in the inbox, and the page images of a read are kept private and removed afterwards.
novedad_es: arreglo: leer un estado de cuenta escaneado ahora tiene tope de páginas, tamaño de página, resolución y disco usado, un archivo rechazado dice por qué en la bandeja, y las imágenes de la lectura se guardan en privado y se borran después.
---

# 0547 — The OCR lane is measured before it renders, its images are private, and reads of the page are shared

## red

Before this change the OCR lane called one `pdftoppm` over every page at the requested dpi, with no cap on pages, pixels or bytes written, and `juzgarLote` judged the bytes of the file only. The OCR folder was a bare `mkdtemp` removed in a `finally`, which a SIGKILL of the read does not run, and its files took the process umask. One read of the statements page started two node children and four concurrent reads started eight.

## green

- `node --test scripts/lib/tope-ocr.test.mjs => 11 pass, 0 fail @ b5d6df8`. The judge refuses by name a PDF over the page cap, a page over the pixel cap in whichever position it sits, a dpi above the cap, a fractional or zero dpi, and a PDF whose pages were not all measured; the largest fixture statement passes at 300, 450 and 600 dpi.
- `node --test scripts/lib/extraer-paginas-topes.test.mjs => 6 pass, 0 fail @ b5d6df8`. With the real `pdfinfo`, `pdftoppm` and `tesseract`, invented PDFs over the caps are refused before any folder exists, a read stops at the page that passes a lowered byte budget and leaves no folder, and a 3-page fixture statement image is still read page by page, in order.
- `node --test scripts/lib/ocr-temporal.test.mjs => 6 pass, 0 fail @ b5d6df8`. A child that is rendering is killed with SIGKILL: its folder is 0700 inside a 0700 parent, its images are 0600, and the next sweep removes it; a live process's folder and an unknown recent one are kept, a link as the parent is refused.
- `node --test scripts/lib/ingesta-ocr-topes.test.mjs => 4 pass, 0 fail @ b5d6df8`. `ingesta-pdf --ocr` over each refused PDF ends with its own named reason, and the inbox has words for each.
- `node --test scripts/lib/app-local-bandeja-rafaga.test.mjs => 4 pass, 0 fail @ b5d6df8`. Four concurrent reads of one household start the same two children as one read; a read after an act never joins an earlier one; another household gets its own.
- Eleven of twelve breaks, one at a time, turned a test red: the page cap, the pixel cap, the dpi cap (found untested, now pinned), the byte budget, the measurement skipped, the umask, the sweep, the parent's mode check, sharing of reads, sharing by default, and the inbox words. After review, five more breaks each turned a test red: reading the crop box instead of the media box, a sweep that follows a link, the byte check after all pages, a budget lowered to 64 MiB, and acts not ending shared reads. One break, a link accepted as the parent, could not turn a test red because `lstat` already reports it as not a directory, so the redundant check was removed.
- The fast and slow batches of the suite pass at this version; the report records the commands and counts.

## note

- Caps: 50 pages, 48 million pixels per page, 600 dpi, 512 MiB of page images, 60 s per page. The largest fixture statement is 3 Letter pages and the reinforcement reads at 600 dpi (33.7 million pixels per Letter page).
- The ownership check of the temp parent against another user cannot be exercised with one account; it is read from the code.
- Not covered: the page band of the «Corregir» row (`recorte.mjs`) and the crops of `leerRecortes` render a window, not a whole document, and keep their own bounds.
- Every statement and household is invented.
