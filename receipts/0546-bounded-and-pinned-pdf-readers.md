---
receipt: 0546
clauses: [SPEC-finanzas§ingesta, SPEC-app-local§versiones]
code_sha: 8cec19f
verifier: code
novedad: arreglo: a statement PDF that never finishes reading no longer holds a load, the coverage map or the self-audit, and the notes of each version name the PDF readers it carries.
novedad_es: arreglo: un estado de cuenta en PDF que nunca termina de leerse ya no detiene una carga, el mapa de cobertura ni la auditoría, y las notas de cada versión nombran los lectores de PDF que trae.
---

# 0546 — Every PDF reader call is bounded, and the readers the package carries are pinned

## red

Four `pdftotext` calls had no deadline (`cargar.mjs`, `cobertura-disco.mjs`, `documentos-disco.mjs` and the text layer of `extraer-paginas.mjs`). Neither did `pdfinfo`, the Vision reader or the OCR steps outside identification. When the app killed a statement load at its own deadline, the reader that load had started kept running with no parent. Packaging copied whatever poppler and tesseract Homebrew installed on the day of the build, and the release notes did not say which.

With main's code (e1da97e, extracted outside the tree), an invented statement that never arrives (a named pipe) held `extraerPaginas`, `textoDePdf`, `inspeccionarCajas` and `medirPdf` until a 15 s watchdog killed each process. With the deadline removed from the new helper, the twelve call-site tests whose reader never ends got no answer until a 20 s watchdog killed them, and the two command tests ran past their 10 s limit.

## green

- `node --test scripts/lib/bounded-reader.test.mjs => 4 pass, 0 fail @ 8cec19f`. A real `pdftotext` waiting on a statement that never arrives is stopped at its deadline by SIGKILL, and the message names the program, not the file. A reader that prints more than its cap is stopped, and one under the cap is read whole. A caller's deadline or cap cannot raise its kind's bound, and a call with no kind is refused.
- `node --test scripts/lib/reader-call-sites.test.mjs => 16 pass, 0 fail @ 8cec19f`. Every reader call site returns within the bound on stand-in readers that never end, and the readers are gone afterwards. The sites are the text layer, the OCR raster, a page of OCR, identification, Vision, crops, the «Corregir» row, the version probes, a document's legibility and pages, card endings, page boxes, the coverage map's legibility, `cargar.mjs` and `ordenar-estados.mjs`. A statement load that the app SIGKILLs at its deadline takes its reader with it, and no production file starts a reader except through the helper.
- `node --test scripts/lib/lectores-fijados.test.mjs => 8 pass, 0 fail @ 8cec19f`. This runs on an invented Homebrew Cellar. The comparison packaging runs goes on when every copied file matches the pin. It stops naming each difference otherwise: a changed hash, a formula version bump, a copied file or formula the pin does not name, a pinned file no longer copied, an empty pin and a copy from outside Homebrew. It then writes the pin that would match. The proposing command rewrites the pin, the notes name each reader formula with its version, and a malformed pin is refused, a hex hash included.
- `node --test scripts/lib/publicacion-flujos.test.mjs => 33 pass, 0 fail @ 8cec19f`. The workflow judge refuses a `release.yml` whose notes leave out the readers.
- Seventeen breaks, one at a time, each turn a test red. They are: removing the deadline, removing the parent watcher, removing the output cap, letting a caller raise the cap, accepting a call with no kind of bound, a call site starting `pdftotext` directly, a comparison that reports nothing, one that always reports a difference, one that skips hashes, a proposal that drops a file, a pin with a malformed hash read as valid, a malformed tracked pin, hashing in hex again, a pin that accepts hex, notes with nothing pinned, the judge rule switched off, and the release page keeping receipt links. A twelfth break, a readers heading that installed finco reads as notes, could not reach what installed finco reads, so the test edit it targeted was taken out.
- The same invented statements read by main and by this change give byte-identical results. They are three text statements from `tests/fixtures/pdf-estado` and one image-only statement, read through pages and words, legibility, page counts, text, card endings, page boxes, a «Corregir» row raster and OCR.
- With this change, the text layer of a statement that never arrives stops after 120 s with `pdftotext-tiempo-agotado`, and no reader is left behind.

## note

- The deadlines are set per kind of call (`READER_LIMITS`) and sit far above what a long statement takes, so they stop a hang and do not measure speed. The values are a version probe 5 s, `pdfinfo` 30 s, `pdftotext` 120 s, one page of OCR 300 s, a raster of every page 600 s and Vision 900 s. The four probes that had no bound now read a reader that takes more than 5 s to answer as absent, as `binarioPresente` already did.
- The parent watcher is a `/bin/sh` loop that checks once a second, so a reader outlives a killed parent by about a second. The `recorrido-mac` job runs both reader test files on macOS, where the watcher uses that system's `/bin/sh` and `/bin/ps`.
- `medirPdf` hashes the file with Node's own read before any reader starts, so a named pipe blocks it in Node, on main as on this change. That read is not a reader call, and a statement on disk is a regular file.
- The pin holds the hashes of the Homebrew originals, not of the bundle's copies, which packaging rewrites and signs again. It writes each hash in base64 as `sha256-…`: in hex, about one digest in a thousand holds a run of digits the privacy detector reads as a card number. A new runner image or a rebuilt Homebrew bottle turns packaging red until a pull request updates the pin.
- Not bounded: the developer probes in `ops/dev/*.sh` and the test tool `tests/herramientas/fixture-a-pdf.mjs`.
- Every statement is invented, and no real household data was opened.
