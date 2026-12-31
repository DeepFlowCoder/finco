// The banner the receiver prints once it listens: which surface serves, until when, and how to close it.
import { codigoParaLeer } from "./pagos-app.mjs";
import { horaDeReloj } from "./formulario-nomina-paginas.mjs";
import { BORRADOR_CADUCA_DIAS } from "./formulario-nomina.mjs";

export function anunciarEncendido({
  cuando, puerto, etiqueta, espera, args, MODO_TABLERO, MODO_PAGOS, MODO_APP_LOCAL, TECHO_DEL_MODO, TAILNET_HOST, PUERTA, BORRADOR,
  acunarEntrada,
}) {
  console.log("");
  console.log("  ███ ENCENDIDO — el receptor está escuchando");
  const quien = MODO_TABLERO ? "el TABLERO del teléfono (puerta permanente)" : MODO_PAGOS ? "«Pagos y deuda» (pantalla de sesión)" : MODO_APP_LOCAL ? "la APP LOCAL" : `ingreso '${etiqueta}'`;
  console.log(`      127.0.0.1:${puerto}  ·  PID ${process.pid}  ·  ${quien}`);
  if (MODO_TABLERO) {
    // Sin reloj, sin código impreso (lo abre `ops/tablero.sh enrolar`), sin la cuenta de la tailnet
    // (esta salida va a `_audit/tablero.log`). Sólo lo que el capitán necesita para ubicarse.
    console.log(`      ${new Date().toISOString().slice(0, 19)}Z · SIN reloj: la levanta launchd y la apaga sh ops/tablero.sh apagar.`);
    console.log("      enrolar un teléfono: sh ops/tablero.sh enrolar (el código sale en ESA terminal).");
    console.log("      sólo lectura; montos visibles con sesión; el registro ve métodos, rutas, códigos y motivos.");
    console.log("");
    return;
  }
  if (MODO_PAGOS) {
    console.log(`      se apaga SOLA tras ${espera}s SIN señales de vida (techo: ${TECHO_DEL_MODO}s desde ahora),`);
    console.log("      o al tercer código fallido. Una petición sin sesión no la mantiene viva.");
    if (TAILNET_HOST) console.log(`      EN TU TELÉFONO (misma tailnet):  http://${TAILNET_HOST}:${puerto}/`);
    console.log(`      en esta Mac:                     http://127.0.0.1:${puerto}/`);
    console.log("");
    console.log(`      CÓDIGO DE SESIÓN:  ${codigoParaLeer(PUERTA.codigo)}`);
    console.log("      se teclea UNA vez, en la pantalla; después ya no abre nada.");
    console.log("");
    console.log(`      montos: ${args.montos === true ? "VISIBLES tras el código" : "OCULTOS (·····) en este modo histórico de prueba"}`);
    console.log("      sólo lectura: ninguna ruta escribe el ledger, y la página no se guarda en disco.");
    console.log("      esta terminal ve métodos, rutas, códigos y motivos — ni una cifra.");
    console.log("      apagar: Ctrl-C acá o el botón de la pantalla; ops/pagos.sh cerrar fue retirado.");
    console.log("");
    return;
  }
  console.log(`      se apaga SOLO ${MODO_APP_LOCAL ? "cuando se lo pides" : "con el primer envío"}, o tras ${espera}s SIN señales de vida.`);
  console.log(`      el reloj se reinicia cada vez que la página se abre (techo: ${TECHO_DEL_MODO}s desde ahora).`);
  console.log(`      si nadie la abre, se apaga a las ${horaDeReloj(cuando)}.`);
  if (MODO_APP_LOCAL) {
    // La ENTRADA se acuña recién ahora, ESCUCHANDO: `ops/app.sh` espera a que aparezca el archivo
    // para abrir el navegador, así que no puede abrirlo contra un puerto que todavía no contesta.
    acunarEntrada();
    console.log("      se entra SÓLO por la URL de un solo uso que abre `sh ops/app.sh abrir`;");
    console.log("      sin la cookie que deja, toda ruta contesta 403 (también la portada).");
    console.log("      esta terminal ve método · ruta · código y motivos — ni un monto, ni una descripción.");
    console.log("      NO se publica en ningún lado: sólo 127.0.0.1, sólo esta Mac.");
    console.log("      apagar: el botón de la pantalla, Ctrl-C acá, o sh ops/app.sh cerrar");
    console.log("");
    return;
  }
  console.log(`      apagarse ya NO tira su trabajo: "Guardar y seguir después" deja lo tecleado`);
  console.log(`      en ${BORRADOR} (0600, caduca a los ${BORRADOR_CADUCA_DIAS} días) y vuelve al reabrir.`);
  console.log("");
  console.log("      si lo abriste con `sh ops/formulario.sh abrir`, esa orden publica con `tailscale serve` en primer plano y,");
  console.log("      al salir, termina sólo el acceso de esa ejecución. Si lo lanzaste a mano, este receptor no crea, comprueba");
  console.log("      ni retira ningún acceso de red: para ofrecerlo en el teléfono, ciérralo con Ctrl-C y usa `sh ops/formulario.sh abrir <etiqueta>`.");
  console.log("");
}
