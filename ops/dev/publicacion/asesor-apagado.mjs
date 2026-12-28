// The release journey runs with the advisor off and proves it by a recorder in the install's HOME (`.local/bin`). The
// package looks for `claude` in its PATH first, so a `claude` in one of those folders would answer before the recorder
// and leave its log empty: such a folder is found here, without running anything, before the household starts.
import { accessSync, constants, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";

const esEjecutable = (ruta) => { try { accessSync(ruta, constants.X_OK); return statSync(ruta).isFile(); } catch { return false; } };

/** The executables named `claude` in the package's PATH folders, which the lookup reaches before the HOME's recorder. */
export const claudeAntesDelRegistrador = (carpetasDelPath) =>
  carpetasDelPath.filter((c) => c && isAbsolute(c)).map((c) => join(c, "claude")).filter(esEjecutable);
