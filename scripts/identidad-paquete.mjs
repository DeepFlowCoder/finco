// Exit 0 when the Info.plist named by the argument is finco's own bundle: its ROOT `CFBundleIdentifier` is the identity that
// `ops/dev/empaquetar.sh` writes. Run by `ops/agentes-comun.sh` with the candidate node itself, so a terminal with no node on the
// PATH can still tell the installed finco.app from another application's node.
import { readFileSync } from "node:fs";
import { rootString } from "./lib/agentes-plist.mjs";

try { process.exit(rootString(readFileSync(process.argv[2], "utf8"), "CFBundleIdentifier") === "local.finco.instalable" ? 0 : 1); } catch { process.exit(1); }
