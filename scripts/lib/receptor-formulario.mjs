// The payroll form's pieces of the receiver: the draft's path, the label check that runs before the port
// opens, the account labels the form offers, and the run of the plan through the maintenance command.
// The receiver builds them once, after it has read the label and the ledger's path.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { archivoDeBorrador, DIR_BORRADORES } from "./formulario-nomina.mjs";
import { abrirLedgerLectura, leerCuentas, leerParticipantes } from "./ledger.mjs";
import { rutaHogar } from "./hogar-cerrado.mjs";

export function crearPiezasDelFormulario({ args, etiqueta, dbPath, CLI_MANTENIMIENTO }) {
  /**
   * La ruta del borrador. Por default se deriva de la etiqueta con el saneo de
   * `archivoDeBorrador` (que RECHAZA lo que no produce un nombre seguro, en vez de caer a un
   * default que mezclaría dos personas en un archivo). `--borrador <ruta>` existe para poder
   * falsarlo contra `/tmp` sin tocar `data/`.
   */
  function rutaDeBorrador() {
    if (args.borrador) return args.borrador;
    try {
      return rutaHogar(join(DIR_BORRADORES, archivoDeBorrador(etiqueta)));
    } catch {
      console.error(`onboarding-formulario: la etiqueta '${etiqueta}' no produce un nombre de archivo seguro para el borrador.`);
      console.error("  usa una etiqueta con letras, números, guión o guión bajo (o pasa --borrador <ruta>).");
      process.exit(2);
    }
  }

  /**
   * Las etiquetas de las cuentas que EXISTEN. `validarPrestacion` es fail-closed contra ellas, así
   * que ofrecerlas como lista evita un callejón sin salida en su teléfono. Son ETIQUETAS —la misma
   * frontera de `ops/perfil.sh ver`—, ni un peso. Sin base todavía, la lista va vacía y el campo
   * queda sin opciones, que es la respuesta honesta.
   */
  function etiquetasDeCuentas() {
    if (!existsSync(dbPath)) return [];
    try {
      return leerCuentas(abrirLedgerLectura(dbPath)).map((c) => c.etiqueta);
    } catch {
      return []; // base sin migrar todavía: no hay cuentas que ofrecer, y no es un error
    }
  }

  /**
   * LA ETIQUETA SE CAZA ANTES DE ABRIR NADA. Enmienda 2026-09-05, y costó una sesión entera.
   *
   * `tarjeta.titular` y `prestamo.titular` NO se guardan como texto: `persistirModelo` los
   * resuelve contra las etiquetas de `participante`, y lo que no encuentra cae a
   * `participante_id = NULL` ("mancomunada/desconocido"). El CLI reporta `campos=[…,titular,…]`
   * igual, así que una etiqueta que no corresponde a un participante deja las tarjetas de ella
   * SIN dueño, con salida de aspecto normal.
   *
   * Esto YA se avisaba — pero el aviso salía DESPUÉS del banner de encendido, se lo llevaba el
   * scroll, y nadie lo leyó hasta que el formulario ya estaba lleno y enviado con la etiqueta
   * equivocada. **Un aviso que llega cuando el error ya no se puede corregir no es un aviso: es
   * un registro.** Ahora es un RECHAZO, y ocurre antes de escuchar, antes de publicar en la
   * tailnet y antes de que el teléfono cambie de manos — que es el único momento en que
   * corregirlo cuesta teclear otra palabra.
   *
   * La salida está NOMBRADA (`--sin-participante`), no cerrada: un ingreso cuyo titular no es
   * participante del modelo es legítimo (alguien sin tarjetas propias que atribuir). Lo que no
   * puede pasar es que sea el DEFAULT silencioso.
   *
   * @returns {{ok:boolean, motivo:string|null, participantes:string[]}} — leak-safe: nombres del
   *   modelo, que es la misma frontera de `ops/perfil.sh ver`.
   */
  function comprobarEtiqueta() {
    if (!existsSync(dbPath)) return { ok: true, motivo: "sin-base", participantes: [] };
    let nombres = [];
    try {
      nombres = leerParticipantes(abrirLedgerLectura(dbPath)).map((p) => p.nombre);
    } catch {
      return { ok: true, motivo: "base-sin-migrar", participantes: [] }; // no hay nada que cruzar
    }
    if (!nombres.length) return { ok: true, motivo: "modelo-sin-participantes", participantes: [] };
    if (nombres.includes(etiqueta)) return { ok: true, motivo: null, participantes: nombres };
    return { ok: false, motivo: "etiqueta-no-es-participante", participantes: nombres };
  }

  /** Imprime el veredicto y, si es rechazo, ABORTA (salvo `--sin-participante`). */
  function exigirEtiquetaValida() {
    const r = comprobarEtiqueta();
    if (r.ok && r.motivo == null) {
      console.log(`onboarding-formulario: etiqueta OK — '${etiqueta}' es participante del modelo.`);
      return r;
    }
    if (r.ok) {
      console.log(`onboarding-formulario: etiqueta '${etiqueta}' sin cruzar — ${r.motivo} (no hay contra qué compararla todavía).`);
      return r;
    }
    const linea = (s) => (args["sin-participante"] ? console.log(s) : console.error(s));
    linea("");
    linea(`  ✗ ETIQUETA RECHAZADA — '${etiqueta}' no es un participante del modelo.`);
    linea(`      participantes que existen: ${r.participantes.join(", ")}`);
    linea("      el INGRESO entraría bien (se llavea por su propia etiqueta), pero las TARJETAS");
    linea("      quedarían SIN dueño: `titular` se resuelve contra participante y lo que no");
    linea("      coincide cae a NULL, sin ruido.");
    linea("");
    if (args["sin-participante"]) {
      console.log("      --sin-participante: sigues bajo tu propio riesgo, y queda dicho acá arriba.");
      return r;
    }
    console.error(`      arreglo: vuelve a abrirlo con una de esas etiquetas, p.ej.`);
    console.error(`        ops/formulario.sh abrir ${r.participantes[0]}`);
    console.error("      si de verdad quieres un ingreso que NO es de ningún participante:");
    console.error("        agrega --sin-participante (y sus tarjetas quedarán sin dueño).");
    process.exit(2);
  }

  /**
   * Ejecuta el plan por el carril auditado. Un paso por invocación, en orden (la prestación y la
   * tarjeta cuelgan del ingreso, que tiene que existir antes).
   *
   * NUNCA imprime `paso.args`: ahí van los montos. Lo que sale es lo que devuelve el CLI, que ya
   * es leak-safe por contrato, más el resumen por nombres de campo.
   */
  function ejecutar(plan) {
    const guardados = [];
    const fallidos = [];
    for (const paso of plan.pasos) {
      try {
        const salida = execFileSync(process.execPath, [CLI_MANTENIMIENTO, ...paso.args], {
          encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
        });
        process.stdout.write(salida);
        guardados.push(`${paso.entidad}/${paso.etiqueta}`);
      } catch (e) {
        // El CLI de mantenimiento rechaza con categorías + el arreglo concreto, ambos leak-safe.
        process.stderr.write(String(e.stderr ?? ""));
        fallidos.push(`${paso.entidad}/${paso.etiqueta}`);
      }
    }
    return { guardados, fallidos };
  }
  return { rutaDeBorrador, etiquetasDeCuentas, exigirEtiquetaValida, ejecutar };
}
