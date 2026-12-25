// The package's own identity and the reconciliation of the version record with it: what version the installed
// finco.app is (`Resources/version` and `Resources/commit`), and the record that says what runs. The package engine
// consumes both; the record itself is read and written by version-registro.mjs.
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { leerEstadoVersion, guardarEstado } from "./version-registro.mjs";
import { falloVersion } from "./version-restaurar.mjs";
import { crearCarpetaPrivada } from "./permisos-hogar.mjs";

const RE_SHA = /^[a-f0-9]{40}$/;
const CARPETA = ".versiones";

export function leerPaquete(paquete) {
  const res = join(paquete, "Contents/Resources");
  let version, commit;
  try {
    version = readFileSync(join(res, "version"), "utf8").trim();
    commit = readFileSync(join(res, "commit"), "utf8").trim();
  } catch { throw falloVersion("version-paquete-invalido"); }
  const m = /^(v\d+\.\d+(?:\.\d+)?)-[0-9a-f]{7,40}$/.exec(version);
  if (!m || !RE_SHA.test(commit)) throw falloVersion("version-paquete-invalido");
  return { version: m[1], commit };
}

// `fuera_del_motor` marks a record made here for a package that replaced an installed one without the engine: nobody
// checked its signature. The first record of an installation, the engine's records and the phone's recording act carry no
// mark; going back keeps the mark of the copy it returns to (it travels on `anterior`). Novedades and the phone door read it.
const registroNuevo = (p, ahora, fueraDelMotor) => ({ formato: 1, fase: "instalada", actual: { version: p.version, commit: p.commit }, anterior: null, servicios: [], instalada_en: ahora.toISOString(),
  ...(fueraDelMotor ? { fuera_del_motor: true } : {}) });

/**
 * A manually replaced bundle invalidates the saved previous version. Never reconcile a pending journal:
 * the interrupted operation still needs it to finish or roll back.
 */
export function conciliarRegistro({ raiz, paquete, ahora = new Date() }) {
  const datos = join(raiz, "data");
  const p = leerPaquete(paquete);
  let e;
  try { e = leerEstadoVersion(datos); } catch { return { estado: "ilegible" }; }
  if (e && (e.fase !== "instalada" || e.actual.commit === p.commit)) return { estado: "listo", registro: e };
  crearCarpetaPrivada(datos);
  const nuevo = registroNuevo(p, ahora, e !== null);
  guardarEstado(datos, nuevo);
  rmSync(join(raiz, CARPETA, "anterior"), { recursive: true, force: true });
  return { estado: "listo", registro: nuevo };
}
