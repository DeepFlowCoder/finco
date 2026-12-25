---
receipt: 0547
clauses: [SPEC-finanzas§ingesta]
code_sha: bac0a4a
verifier: code
novedad: arreglo: the reading of a statement PDF checks its text against its page before any bank parser reads it, and the OCR read renders what a viewer shows.
novedad_es: arreglo: la lectura de un estado de cuenta en PDF revisa su texto contra su página antes de que lo lea cualquier parser de banco, y la lectura por OCR dibuja lo que muestra un visor.
---

# 0547 — The text of a statement is checked against its page

## red

On main (16e281f), the text lane returned whatever `pdftotext` read and the cuadre judge balanced it, whether or not the page drew those words. `extraerPaginas` on main (extracted outside the tree) returned the pages of the invented variants `A-3Tr`, `B-3Tr`, `B-blanco` and `B-fuera-del-recorte` of `tests/herramientas/pdf-texto-oculto.mjs`, built from the synthetic BBVA fixture, with no complaint. The OCR read rendered the MediaBox, so it also read a row that lies outside the page's visible box.

## green

- `node --test scripts/lib/texto-que-no-se-ve.test.mjs => 20 pass, 0 fail @ bac0a4a`. Each probe rejects the variants it is meant for: `pdftohtml -hidden` reading more words (four variants), a word box with under 8 of 255 contrast or under 2 pt tall (six), a word whose centre lies outside the CropBox (one). The same statement with the row drawn plainly shows nothing. The count is of words (6 for a one-row variant). None of the 62 synthetic fixture statements, each drawn as a text PDF, gets a hit. `extraerPaginas` throws `texto-que-no-se-ve` with the count and no word, amount or path, and `ingesta-pdf` exits 1 printing the same. Without `pdftohtml` the check stops with `lector-de-pdf-ausente` instead of passing. The OCR read of the variant with a row outside the CropBox, by real tesseract, does not read the row, and the `pdftoppm` call carries `-cropbox`.
- `node --test scripts/lib/app-local-bandeja.test.mjs => 15 pass, 0 fail @ bac0a4a`. Through the app: the real ingest rejects the invented statement with the motive; the list says why in words, offers «Leer por OCR» and no Corregir link; only that statement, with those bytes, is offered by OCR; an OCR read that does not balance goes to Corregir.
- `node --test scripts/lib/lectores-fijados.test.mjs scripts/lib/reader-call-sites.test.mjs => 26 pass, 0 fail @ bac0a4a`. `pdftohtml` joins the pinned files and the bounded helper, and no production code starts it directly.
- Ten rounds of the four test files above in a row, no retries: 61 pass and 0 fail each round.
- Nine breaks, one at a time, each turn a test red: no `-hidden` in the first probe; contrast threshold 0; the CropBox comparison never run; the OCR render without `-cropbox`; the check never throwing; the OCR offer never remembered; an OCR offer for any text statement; an OCR failure row not shown as failed; no OCR button.
- The pin holds the arm64 `pdftohtml` of the pinned poppler bottle: its hash was read from the bottle fetched by its digest, and the `pdftoppm` hash read from the same bottle equals the one already pinned.

## note

- Measured on invented variants (16): 11 are rejected, the control passes. What the checks do not see is not claimed to be seen: a clean verdict is not proof that the page and the text agree.
- The three checks took a median of 0.2 s on a 2-page invented statement on this Linux machine under load, against 0.02 s for the text read itself (9 runs).
- A `pdftoppm` that writes the page to stdout is read from there. The poppler on this Linux machine (24.02) does not: it writes `-.pgm` in its working folder, so the check reads that file from a private folder it removes. Whether the pinned poppler streams is not checked here: the `recorrido-mac` job runs the new test on a Mac's poppler.
- No real household data was opened.
