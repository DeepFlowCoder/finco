// Los estados sintéticos de «Aparatos» (FIC-38) y, sobre el mismo hogar, los de «Lo que sale de esta Mac» y «Ocultar montos»,
// aparte de app-local-sintetica.mjs para no pasar del tope de líneas.
import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { RUTAS } from "../../scripts/lib/app-local/contrato.mjs";
import { guardarPersonas, rutasDePersona } from "../../scripts/lib/hogar-disco.mjs";
import { escribirSesiones } from "../../scripts/lib/sesiones-disco.mjs";
import { escribirPrivacidad } from "./app-local-sintetica-privacidad.mjs";

export async function escribirAparatos({ escribir, pedir, ctx, personas, salida }) {
  // «Aparatos» (FIC-38): la puerta del hogar encendida con un emparejamiento abierto y un aparato, y la puerta
  // apagada. Personas, nombre de tailnet y código inventados; la ventana se abre en un hogar de descarte.
  {
    const raizAp = mkdtempSync(join(salida, "aparatos-"));
    const dirHogar = join(raizAp, "data", "hogar");
    mkdirSync(dirHogar, { recursive: true, mode: 0o700 });
    guardarPersonas(dirHogar, personas);
    const ahoraAp = new Date("2026-10-06T18:00:00Z");
    // Who is on the Tailscale network is a reading too: outside the test runner the default would ask this Mac's own Tailscale.
    const deps = (estado, tailnet = { nombre: "mac-sint.tailnet-sint.ts.net", motivo: null }, enLaRed = new Set(personas.map((p) => p.login))) => ({ puerta: async () => ({ estado, programa: null, ...(estado === "encendida" && tailnet.nombre ? { host: "mac-sint.tailnet-sint.ts.net" } : {}) }), nombreTailnet: async () => tailnet, cuentasEnLaRed: async () => enLaRed, ahora: () => ahoraAp, sortear: () => "ABCDEFGH" });
    const ctxAp = (estado, tailnet) => ({ ...ctx, raiz: raizAp, aparatos: deps(estado, tailnet) });
    escribir("aparatos-apagada", await pedir(ctxAp("apagada"), "GET", RUTAS.aparatos));
    // Sin terminal (FIC-128): confirmar antes de encender, el atajo con su «Copiar enlace», y Tailscale caído.
    escribir("aparatos-confirmando", await pedir(ctxAp("apagada"), "POST", RUTAS.aparatosEmparejarAtajo, { cuerpo: { persona: "titular" } }));
    escribir("aparatos-atajo-con-qr", await pedir(ctxAp("encendida"), "POST", RUTAS.aparatosEmparejarAtajo, { cuerpo: { persona: "titular" } }));
    escribir("aparatos-tailscale-caido", await pedir(ctxAp("apagada", { nombre: null, motivo: "sin-nombre" }), "POST", RUTAS.aparatosEncender, { cuerpo: { confirmar: "1" } }));
    escribir("aparatos-emparejando", await pedir(ctxAp("encendida"), "POST", RUTAS.aparatosEmparejar, { cuerpo: { persona: "pareja" } }));
    // Sin QR: finco no encuentra el programa de Tailscale (el atajo) o Tailscale no da el nombre (un aparato).
    escribir("aparatos-sin-programa", await pedir(ctxAp("encendida", { nombre: null, motivo: "sin-programa" }), "POST", RUTAS.aparatosEmparejarAtajo, { cuerpo: { persona: "titular" } }));
    escribir("aparatos-sin-nombre", await pedir(ctxAp("encendida", { nombre: null, motivo: "sin-nombre" }), "POST", RUTAS.aparatosEmparejar, { cuerpo: { persona: "titular" } }));
    const rp = rutasDePersona(dirHogar, "pareja");
    escribirSesiones(rp.sesiones, [{ id: "s-sint-1", hash_token: "0".repeat(64), nodo_id: "nodo-sint", nodo_nombre: "iPhone sintético", ip: "100.64.0.2",
      creada: "2026-10-05T12:00:00.000Z", ultima_vez: "2026-10-06T17:00:00.000Z", vence: "2027-01-03T12:00:00.000Z", whois_en: "2026-10-06T17:00:00.000Z", revocada_en: null, revocada_motivo: null, revisar_en: null }]);
    escribir("aparatos-con-aparato", await pedir(ctxAp("encendida"), "GET", RUTAS.aparatos));

    // The parents' household (the plan for two households): per sibling, what is still missing before their phone opens it. The sister has a
    // paired phone, the brother accepted the Tailscale invitation and has none, the aunt has not accepted it yet.
    const raizPadres = mkdtempSync(join(salida, "aparatos-padres-"));
    const dirPadres = join(raizPadres, "data", "hogar");
    mkdirSync(dirPadres, { recursive: true, mode: 0o700 });
    const hermanos = [personas.find((p) => p.persona === "titular"),
      { login: "hermana@ejemplo.invalid", persona: "hermana", nombre: "Hermana sintética", rol: "lectura" },
      { login: "hermano@ejemplo.invalid", persona: "hermano", nombre: "Hermano sintético", rol: "escritura" },
      { login: "tia@ejemplo.invalid", persona: "tia", nombre: "Tía sintética", rol: "lectura" }];
    guardarPersonas(dirPadres, hermanos);
    escribirSesiones(rutasDePersona(dirPadres, "hermana").sesiones, [{ id: "s-sint-2", hash_token: "1".repeat(64), nodo_id: "nodo-sint-2", nodo_nombre: "Android sintético", ip: "100.64.0.4",
      creada: "2026-10-05T12:00:00.000Z", ultima_vez: "2026-10-06T17:00:00.000Z", vence: "2027-01-03T12:00:00.000Z", whois_en: "2026-10-06T17:00:00.000Z", revocada_en: null, revocada_motivo: null, revisar_en: null }]);
    const ctxPadres = (enLaRed) => ({ ...ctx, raiz: raizPadres, aparatos: deps("encendida", undefined, enLaRed) });
    escribir("aparatos-hermanos", await pedir(ctxPadres(new Set(hermanos.slice(0, 3).map((p) => p.login))), "GET", RUTAS.aparatos));
    escribir("aparatos-hermanos-sin-tailscale", await pedir(ctxPadres(null), "GET", RUTAS.aparatos));
  }
  await escribirPrivacidad({ escribir, pedir, ctx });
}
