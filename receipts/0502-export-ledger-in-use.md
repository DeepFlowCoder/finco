---
receipt: 0502
clauses: [SPEC-app-local§identidad]
code_sha: fd21026
verifier: code
---

# 0502 — export a ledger in use, into the approved folder only

## red

Before this change the export let sqlite open the live ledger by name and wrote, reread, published and cleaned the clear zip by name in the destination. A ledger name swapped while sqlite opened it, or a destination folder moved or replaced while the zip was saved, could put another ledger in the zip or leave the zip somewhere the person never approved; receipt 0501 noted that the identity check around the sqlite open was not exercised by the suite.

## green

- `node --test scripts/lib/datos-fijo.test.mjs => 8 pass, 0 fail @ fd21026`. Another process holds the synthetic ledger in WAL mode, the harder case of a ledger in use (finco's own ledger keeps sqlite's default rollback journal), with a committed row only in its log and a read transaction open. The zip carries that row, its ledger passes `integrity_check` and needs no log, and the live ledger, log and index keep their inode and bytes. A ledger name swapped once opened or once copied, a log replaced by a file with the same bytes, a row written by another process during the copy, a same-size rewrite in place whose modification time is put back, and a journal that appears are each refused with `datos-cambio-en-curso`, leaving nothing in the chosen folder. A destination folder renamed, moved, or replaced at its place before the zip is placed, once placed and once published is refused with `datos-destino-cambio`, with nothing in the approved folder or at its old place and the working directory put back; so is a folder that starts to sync at each step, and a folder other than the one the caller checked. A confirmed replacement replaces, a saved zip is never overwritten, and a destination on another volume works; `FC_OTRO_VOLUMEN` names that volume's folder, such as a FAT32 disk image on a Mac. An import over a ledger in use saves its WAL rows in its safety zip, and an import whose backup folder is replaced meanwhile is refused with the household unchanged. The real `scripts/datos.mjs exportar` exports a held ledger end to end.
- `node --test scripts/lib/datos.test.mjs => 50 pass, 0 fail @ fd21026` and `node --test scripts/lib/datos-unidad.test.mjs => 7 pass, 0 fail @ fd21026`. The test of the zip writer's creation hook left with the hook, which no caller used once the zip is built in a private folder.
- Mutations, each restored afterwards (`mutaciones-r1.txt` in the task evidence): no recheck after the copy, no change-time comparison, the log not copied, a sidecar that appears ignored, the folder's place not rechecked while publishing, its classification not rechecked, no check once placed, no check after publishing, cleanup by the old absolute name, the caller's checked folder ignored, the working directory not put back, the private folder not removed, and the import not passing its hooks each fail a test of `datos-fijo.test.mjs`; a reread that does not compare the live ledger again fails `datos.test.mjs`. Dropping the change-time comparison fails the in-place rewrite case on any file system. Two survive by construction: dropping the name's inode comparison, because every way to swap the name also changes the held file's change time, and dropping the modification-time comparison, because every change of it also changes the change time.
- macOS's FAT driver gives every empty file one placeholder inode and a written file the number of its first cluster (`msdosfs_defileid` in Apple's published msdosfs source). The export took the other-volume temporary's identity while it was empty, so on a FAT32 drive the reread refused with `datos-zip-distinto` and the cleanup left the whole clear zip as a hidden temporary; it now retakes that identity after each write. An export to another volume whose empty files report one placeholder inode (emulated on Linux, `emular-fat.mjs` in the task evidence) leaves that hidden zip at the commit before the fix and publishes `x.zip` alone after it.

## note

Measured on synthetic data only; no real household was read. FC-Entry 095. The clear zip exists only in the export's private temporary folder (mode 0700), where it is built and reread, and in the approved folder; a process killed during an export can leave that private folder behind, as before. The Mac window and the `datos` program's arguments and answers are unchanged, so the window scenarios of receipt 0501 were not run again; the Linux machine this was verified on cannot run them.
