#!/usr/bin/env node
// Administración local de P2; ninguna ruta del receptor `--hogar` administra personas o sesiones (sólo la app de la Mac, `/aparatos`, abre una ventana de enrolamiento y revoca).
import { retainedPath } from "./lib/volumen-estado.mjs";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { leerPersonas, guardarPersonas, abrirEnrolamiento, sesionesDeHogar, revocarHogar,
  ETIQUETA_HOGAR } from "./lib/hogar-disco.mjs";
import { tomarCandados } from "./lib/candado-escritura.mjs";
import { sortearCodigo, codigoParaLeer } from "./lib/pagos-app.mjs";
import { horaLocal } from "./lib/fecha-local.mjs";
import { revocarTodoHogar } from "./lib/atajo-disco.mjs";

const BANDERAS = new Set(["dir", "raiz", "path", "registro", "datos"]);
const a = parseArgsCLI("hogar", process.argv.slice(2), new Set(), BANDERAS);
const [sub, persona, valor, ...sobran] = a._;
const dir = resolve(a.dir ?? "data/hogar");
const fail = () => { throw new Error("uso-invalido"); };
const xml = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

try {
  if (sobran.length) fail();
  if (sub === "persona") {
    if (valor || !["titular", "pareja"].includes(persona)) fail();
    const p = JSON.parse(readFileSync(0, "utf8"));
    if (Object.keys(p).sort().join(",") !== "login,nombre") fail();
    const c = tomarCandados([retainedPath(join(dir, "personas.json"))], { quien: "titular", dispositivo: "mac" });
    try {
      const lista = leerPersonas(dir), previa = lista.find((x) => x.persona === persona);
      if (previa && previa.login !== p.login) revocarTodoHogar(dir, persona);
      guardarPersonas(dir, [...lista.filter((x) => x.persona !== persona), { ...p, persona,
        rol: previa?.login === p.login ? previa.rol : persona === "titular" ? "capitan" : "lectura" }]);
    } finally { c.liberar(); }
    console.log("Persona guardada; la pareja empieza en lectura.");
  } else if (sub === "rol" || sub === "retirar-persona") {
    if (!["titular", "pareja"].includes(persona) || (sub === "rol" ? persona !== "pareja" || !["lectura", "escritura"].includes(valor) : !!valor)) fail();
    const c = tomarCandados([retainedPath(join(dir, "personas.json"))], { quien: "titular", dispositivo: "mac" });
    try {
      const lista = leerPersonas(dir);
      if (!lista.some((p) => p.persona === persona)) fail();
      if (sub === "retirar-persona") revocarTodoHogar(dir, persona);
      guardarPersonas(dir, sub === "rol" ? lista.map((p) => p.persona === persona ? { ...p, rol: valor } : p) : lista.filter((p) => p.persona !== persona));
    } finally { c.liberar(); }
    console.log("Autorización guardada; rige desde la próxima petición.");
  } else if (sub === "enrolar") {
    if (valor) fail();
    const codigo = sortearCodigo();
    abrirEnrolamiento(dir, persona, codigo);
    console.log(`CÓDIGO DE ENROLAMIENTO: ${codigoParaLeer(codigo)}`);
    console.log("Vale dos minutos y una vez. Entrégalo en persona; abre /entrar en ese dispositivo.");
  } else if (sub === "sesiones") {
    if (persona) fail();
    for (const [i, s] of sesionesDeHogar(dir).entries()) console.log(`${i + 1} · ${s.persona} · ${s.estado} · ${horaLocal(s.ultima_vez)}`);
  } else if (sub === "revocar") {
    if (valor) fail();
    const lista = sesionesDeHogar(dir);
    const s = /^\d+$/.test(persona ?? "") ? lista[Number(persona) - 1] : null;
    if (persona !== "todo" && !s) fail();
    const n = persona === "todo" ? ["titular", "pareja"].reduce((n, p) => n + revocarTodoHogar(dir, p), 0) : revocarHogar(dir, s.persona, s.id);
    console.log(`Sesiones revocadas: ${n}`);
  } else if (sub === "comprobar") {
    if (persona || !a.datos) fail();
    // Loaded here, not at the top: that module reads the household on import, and revoking access (above) must work
    // from this installation's own state alone, even while a household migration is pending.
    const fuera = (await import("./lib/hogar-receptor.mjs")).exigirVersionHogar(resolve(a.datos))?.fuera_del_motor;
    if (!leerPersonas(dir).some((p) => p.persona === "titular")) fail();
    console.log("Versión aprobada y personas válidas.");
    if (fuera) console.log("⊘ Esta versión se copió sobre la app sin pasar por «Buscar versión nueva»: su firma no se comprobó.");
  } else if (sub === "plist") {
    if (persona || !a.raiz || !a.path || !a.registro || !a.datos) fail();
    const raiz = resolve(a.raiz), datos = resolve(a.datos);
    // Sólo rutas de descarte explícitas; no hereda NODE_OPTIONS, credenciales o
    // identidad de la terminal. PATH conserva los stubs durante las pruebas.
    const env = { PATH: a.path, FC_RAIZ: resolve(datos, ".."), FC_HOGAR_DIR: dir, FC_REGISTRO_ESCRITURA: join(datos, "invocaciones-escritura.log") };
    const plantilla = readFileSync(new URL("../ops/com.finanzas-control.hogar.plist.plantilla", import.meta.url), "utf8");
    let t = plantilla.replaceAll("@@RAIZ@@", xml(raiz)).replaceAll("@@REGISTRO@@", xml(resolve(a.registro)))
      .replaceAll("@@ETIQUETA@@", ETIQUETA_HOGAR).replaceAll("@@ENTORNO@@", Object.entries(env).map(([k, v]) => `<key>${k}</key><string>${xml(v)}</string>`).join("\n"));
    if (/@@[A-Z]+@@/.test(t)) fail();
    process.stdout.write(t);
  } else fail();
} catch (e) {
  // Ningún valor de stdin, login, nombre o error de proceso se imprime.
  console.error(`hogar: RECHAZADO [${e.motivo ?? e.codigo ?? "uso-o-archivo-invalido"}]`);
  process.exitCode = 2;
}
