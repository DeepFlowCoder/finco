---
receipt: 0548
clauses: [SPEC-finanzas§ingesta]
code_sha: e61ce18
verifier: code
novedad: arreglo: the reading of a statement PDF checks its text against its page before any bank parser reads it, and the OCR read renders what a viewer shows.
novedad_es: arreglo: la lectura de un estado de cuenta en PDF revisa su texto contra su página antes de que lo lea cualquier parser de banco, y la lectura por OCR dibuja lo que muestra un visor.
---

# 0548 — The text of a statement is checked against its page

## red

On main (16e281f), the text lane returned whatever `pdftotext` read and the cuadre judge balanced it, whether or not the page drew those words. `extraerPaginas` on main (extracted outside the tree) returned the pages of the invented variants `A-3Tr`, `B-3Tr`, `B-blanco` and `B-fuera-del-recorte` of `tests/herramientas/pdf-texto-oculto.mjs`, built from the synthetic BBVA fixture, with no complaint. The OCR read rendered the MediaBox, so it also read a row that lies outside the page's visible box.

## green

- `node --test scripts/lib/texto-que-no-se-ve.test.mjs => 22 pass, 0 fail @ e61ce18`. Each probe rejects the variants it is meant for: `pdftohtml -hidden` reading more words (four variants), a word box with under 8 of 255 contrast (six) or under 2 pt tall (one), a word whose centre lies outside the CropBox (one). The same statement with the row drawn plainly shows nothing. The count is of words (6 for a one-row variant). None of the 62 synthetic fixture statements, each drawn as a text PDF, gets a hit. `extraerPaginas` throws `texto-que-no-se-ve` with the count and no word, amount or path, and `ingesta-pdf` exits 1 printing the same. A statement whose permissions forbid copying is read with `-nodrm` (without it `pdftohtml` prints no text, so both reads agree on zero and hidden text passes). Without `pdftohtml` the check stops with `lector-de-pdf-ausente` instead of passing. The OCR read of the variant with a row outside the CropBox, by real tesseract, does not read the row, and the `pdftoppm` call carries `-cropbox`.
- `node --test scripts/lib/app-local-bandeja.test.mjs => 15 pass, 0 fail @ e61ce18`. Through the app: the real ingest rejects the invented statement with the motive; the list says why in words, offers «Leer por OCR» and no Corregir link; only that statement, with those bytes, is offered by OCR; an OCR read that does not balance goes to Corregir.
- `node --test scripts/lib/lectores-fijados.test.mjs scripts/lib/reader-call-sites.test.mjs => 31 pass, 0 fail @ 051c20b`. `pdftohtml` joins the pinned files and the bounded helper, no production code starts it directly, and each of its three calls stops at its deadline.
- Ten rounds in a row of `texto-que-no-se-ve`, `app-local-bandeja`, `app-local-estados`, `recorte`, `reader-call-sites`, `lectores-fijados` and `terminaciones` test files, no retries: 101 pass and 0 fail each round @ 051c20b.
- `node --test scripts/lib/recorrido-mac.test.mjs => 2 pass, 0 fail @ b48e345`. At 9451105 its journey failed: the fake package's fontconfig listed only a Mac's font folders, so `pdftoppm` drew every word blank and the no-ink probe flagged whole statements. The fake package now adds this machine's font folder; main passed the same journey. A real package depends on the fonts its `fonts.conf` names, which the `recorrido-mac` job exercises on a Mac.
- Eighteen breaks, one at a time, each turn a test red: no `-hidden` in the first probe; no `-nodrm`; contrast threshold 0; height floor 0; the CropBox comparison never run; the OCR render without `-cropbox`; the check never throwing; the reader presence never checked; the OCR offer never remembered; an OCR offer for any text statement; an OCR failure row not shown as failed; no OCR button in the bandeja; no OCR button in the result of a load; Corregir not retrying by OCR, or retrying on any refusal; the card-endings reader letting a reader failure out; Corregir's crops without `-cropbox`; the card endings read from a flagged statement. Breaks of the new tests in `recorte`, `app-local-estados` and `terminaciones` are in this list.
- The pin holds the arm64 `pdftohtml` of the pinned poppler bottle: its hash was read from the bottle fetched by its digest, and the `pdftoppm` hash read from the same bottle equals the one already pinned.

## note

- Measured on invented variants: every one hiding a row or a page by a technique the probes cover is rejected, the control passes. What the checks do not see is not claimed to be seen: a clean verdict is not proof that the page and the text agree.
- The three checks took a median of 0.2 s on a 2-page invented statement on this Linux machine under load, against 0.02 s for the text read itself (9 runs).
- `pdftoppm` is started without an output root, so it writes the page to stdout and the bounded helper's output cap applies.
- No real household data was opened.
