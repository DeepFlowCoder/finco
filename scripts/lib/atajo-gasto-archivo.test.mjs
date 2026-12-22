// Tests de atajo-gasto-archivo — node:test, sin deps. Cada prueba fija sobre los atajos generados
// una frase de la receta de `docs/atajo-gasto.md` o del contrato `SPEC-onboarding§atajo-gasto`.
// Que Atajos los abra lo comprueba WorkflowKit en la Mac (recibo 0461), no esta suite.
//
// Correr: node --test scripts/lib/atajo-gasto-archivo.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OBJETO, accionesEmparejar, accionesGasto, atajosGasto, plistXML } from "./atajo-gasto-archivo.mjs";

const DOC = readFileSync(fileURLToPath(new URL("../../docs/atajo-gasto.md", import.meta.url)), "utf8");

const id = (a) => a.WFWorkflowActionIdentifier.replace("is.workflow.actions.", "");
const p = (a) => a.WFWorkflowActionParameters;
const nombre = (ref) => (ref.Type === "ActionOutput" ? ref.OutputName : ref.Type === "ExtensionInput" ? "Shortcut Input" : ref.VariableName);

/** Todas las referencias de un tipo («ActionOutput» o «Variable») dentro de un valor. */
function referencias(valor, tipo, halladas = []) {
  if (Array.isArray(valor)) valor.forEach((v) => referencias(v, tipo, halladas));
  else if (valor && typeof valor === "object") {
    if (valor.Type === tipo) halladas.push(valor);
    Object.values(valor).forEach((v) => referencias(v, tipo, halladas));
  }
  return halladas;
}

/** Un parámetro como lo lee una persona: cada variable entre «» en su lugar del texto. */
function leer(v) {
  if (typeof v === "string") return v;
  if (v.WFSerializationType === "WFTextTokenAttachment") return `«${nombre(v.Value)}»`;
  if (v.WFSerializationType === "WFTextTokenString") {
    const { string, attachmentsByRange = {} } = v.Value;
    return [...string].map((c, i) => (c === OBJETO ? `«${nombre(attachmentsByRange[`{${i}, 1}`])}»` : c)).join("");
  }
  if (v.Type === "Variable" && v.Variable) return leer(v.Variable);
  throw new Error(`parámetro sin lectura: ${JSON.stringify(v)}`);
}

function campos(diccionario) {
  return Object.fromEntries(
    diccionario.Value.WFDictionaryFieldValueItems.map((c) => {
      const valor = c.WFItemType !== 2 ? leer(c.WFValue)
        : c.WFValue.WFSerializationType === "WFArrayParameterState" ? c.WFValue.Value.map((x) => (x.WFItemType === 1 ? campos(x.WFValue) : leer(x.WFValue)))
        : leer(c.WFValue.Value);
      return [leer(c.WFKey), valor];
    }),
  );
}

const CONDICION = { 4: "es", 99: "contiene", 100: "tiene algún valor", 101: "no tiene ningún valor" };

/** Para cada acción, los bloques que la encierran, de afuera hacia adentro: «Repetir con «X»», «Si … : si no». */
function bloques(acciones) {
  const pila = [];
  return acciones.map((a) => {
    const modo = p(a).WFControlFlowMode;
    if (modo === 2) pila.pop();
    if (modo === 1) pila.at(-1).rama = p(a).WFMenuItemTitle ?? "si no";
    const aqui = pila.map(({ texto, rama }) => (rama ? `${texto}: ${rama}` : texto));
    if (modo === 0 && id(a) === "repeat.each") pila.push({ texto: `Repetir con ${leer(p(a).WFInput)}` });
    if (modo === 0 && id(a) === "choosefrommenu") pila.push({ texto: `Menú «${p(a).WFMenuPrompt}»`, rama: "" });
    if (modo === 0 && id(a) === "conditional") {
      const q = p(a);
      const comparado = q.WFConditionalActionString === undefined ? "" : ` ${leer(q.WFConditionalActionString)}`;
      pila.push({ texto: `Si ${leer(q.WFInput)} ${CONDICION[q.WFCondition]}${comparado}`, rama: "si" });
    }
    return aqui;
  });
}

test("cada atajo tiene las acciones que promete su encabezado en docs/atajo-gasto.md", () => {
  for (const { nombre: atajo, atajo: archivo } of atajosGasto()) {
    const m = DOC.match(new RegExp(`### Atajo «${atajo}» \\((\\d+) acciones\\)`));
    assert.ok(m, `docs/atajo-gasto.md no tiene el encabezado de «${atajo}»`);
    assert.equal(archivo.WFWorkflowActions.length, Number(m[1]), atajo);
  }
});

test("toda variable mágica apunta a una acción ANTERIOR, con el nombre que esa acción le da", () => {
  for (const { nombre: atajo, atajo: archivo } of atajosGasto()) {
    const salidas = new Map();
    archivo.WFWorkflowActions.forEach((a, i) => {
      for (const ref of referencias(p(a), "ActionOutput")) {
        assert.ok(salidas.has(ref.OutputUUID), `«${atajo}» acción ${i + 1} cita una salida que no la precede`);
        const propio = salidas.get(ref.OutputUUID);
        if (propio) assert.equal(ref.OutputName, propio, `«${atajo}» acción ${i + 1}`);
      }
      if (p(a).UUID) salidas.set(p(a).UUID, p(a).CustomOutputName);
    });
  }
});

test("toda variable con nombre se establece antes de usarse, y el elemento de repetición sólo dentro de un «Repetir»", () => {
  for (const { nombre: atajo, atajo: archivo } of atajosGasto()) {
    const establecidas = new Set();
    const dentro = bloques(archivo.WFWorkflowActions);
    archivo.WFWorkflowActions.forEach((a, i) => {
      for (const ref of referencias(p(a), "Variable").filter((r) => typeof r.VariableName === "string")) {
        if (ref.VariableName.startsWith("Repeat ")) {
          assert.ok(dentro[i].some((b) => b.startsWith("Repetir")), `«${atajo}» acción ${i + 1} usa ${ref.VariableName} fuera de un «Repetir»`);
        } else {
          assert.ok(establecidas.has(ref.VariableName), `«${atajo}» acción ${i + 1} usa ${ref.VariableName} antes de establecerla`);
        }
      }
      if (id(a) === "setvariable") establecidas.add(p(a).WFVariableName);
    });
  }
});

test("la llave y la cola viven en «En mi iPhone» (no iCloud): sin selector, sin preguntar dónde, sobrescribiendo", () => {
  const ubicacion = (v) => `${v.fileLocation.WFFileLocationType} ${v.fileLocation.fileProviderDomainID} «${v.fileLocation.relativeSubpath}»`;
  const enMiIphone = "LocalStorage com.apple.FileProvider.LocalStorage «»";
  const todas = [...accionesEmparejar(), ...accionesGasto()];
  assert.deepEqual(
    todas.filter((a) => id(a) === "documentpicker.save").map((a) => [p(a).WFFileDestinationPath, ubicacion(p(a).WFFolder), p(a).WFAskWhereToSave, p(a).WFSaveFileOverwrite]),
    [
      ["gasto-llave.json", enMiIphone, false, true],
      ["gasto-pendiente.json", enMiIphone, false, true],
      ["gasto-pendiente.json", enMiIphone, false, true],
    ],
  );
  // Preguntar por la llave («¿ya hay puerta conocida?», «¿falta emparejar?») no es error: quien la lee para mandar
  // ya pasó por el emparejamiento. Sin cola, la cola es vacía: sin error.
  assert.deepEqual(
    todas.filter((a) => id(a) === "documentpicker.open").map((a) => [p(a).WFGetFilePath, ubicacion(p(a).WFFile), p(a).WFShowFilePicker, p(a).WFFileErrorIfNotFound]),
    [
      ["gasto-llave.json", enMiIphone, false, false],
      ["gasto-llave.json", enMiIphone, false, false],
      ["gasto-llave.json", enMiIphone, false, false],
      ["gasto-llave.json", enMiIphone, false, true],
      ["gasto-pendiente.json", enMiIphone, false, false],
    ],
  );
});

test("emparejar canjea el código del QR con POST <puerta>/atajo/emparejar y cuerpo JSON {codigo}", () => {
  const acciones = accionesEmparejar();
  const peticiones = acciones.filter((a) => id(a) === "downloadurl").map(p);
  assert.deepEqual(
    peticiones.map((q) => [leer(q.WFURL), q.WFHTTPMethod, q.WFHTTPBodyType, campos(q.WFJSONValues), q.WFHTTPHeaders]),
    [["«Puerta»/atajo/emparejar", "POST", "JSON", { codigo: "«Código»" }, undefined]],
  );
  const separadores = acciones.filter((a) => id(a) === "text.split").map((a) => p(a).WFTextCustomSeparator);
  assert.deepEqual(separadores, ["codigo=", "/atajo/emparejar"]);
});

test("emparejar no guarda una llave vacía: si no vino llave, avisa y se detiene antes de guardar", () => {
  const acciones = accionesEmparejar();
  const dentro = bloques(acciones);
  const bajoSinLlave = acciones.filter((_, i) => dentro[i].includes("Si «Llave» no tiene ningún valor: si")).map(id);
  assert.equal(bajoSinLlave.at(-2), "alert");
  assert.equal(bajoSinLlave.at(-1), "exit");
  const guardar = acciones.findIndex((a) => id(a) === "documentpicker.save");
  assert.deepEqual(campos(p(acciones[guardar - 1]).WFItems), { puerta: "«Puerta»", llave: "«Llave»" });
  assert.deepEqual(dentro[guardar], []);
});

test("cada renglón dictado entra a la cola con id, texto y el día en que se dictó, y la cola se guarda ANTES de enviar", () => {
  const acciones = accionesGasto();
  const dentro = bloques(acciones);
  const lineas = acciones.filter((a, i) => id(a) === "dictionary" && dentro[i].includes("Repetir con «Renglones»"));
  assert.deepEqual(lineas.map((a) => campos(p(a).WFItems)), [
    { id: "«Texto»", texto: "«Repeat Item»", capturada: "«Hoy»" },
  ]);
  const ids = acciones.filter((a, i) => id(a) === "gettext" && dentro[i].includes("Repetir con «Renglones»")).map((a) => leer(p(a).WFTextActionText));
  assert.deepEqual(ids, ["«Fecha con formato»-«Repeat Index»"]);
  const guardar = acciones.findIndex((a) => id(a) === "documentpicker.save");
  const enviar = acciones.findIndex((a) => id(a) === "downloadurl");
  assert.ok(guardar >= 0 && guardar < enviar, "la cola debe quedar en el iPhone antes de la primera petición");
  assert.deepEqual(campos(p(acciones[guardar - 1]).WFItems), { lineas: "«Cola»" });
});

test("cada línea de la cola va en su propia petición POST <puerta>/anotar/linea con Bearer <llave> y {lineas:[línea]}", () => {
  const acciones = accionesGasto();
  const dentro = bloques(acciones);
  const peticiones = acciones.flatMap((a, i) => (id(a) === "downloadurl" ? [[p(a), dentro[i]]] : []));
  // La línea va como OBJETO con sus tres campos: un elemento de texto que cita el diccionario llega a finco
  // como cadena JSON y finco la niega con `id-invalido` (recibo 0467).
  assert.deepEqual(
    peticiones.map(([q, b]) => [b, leer(q.WFURL), q.WFHTTPMethod, q.WFHTTPBodyType, campos(q.WFHTTPHeaders), campos(q.WFJSONValues)]),
    [[
      ["Repetir con «Cola»"], "«Puerta»/anotar/linea", "POST", "JSON", { Authorization: "Bearer «Llave»" },
      { lineas: [{ id: "«Id enviado»", texto: "«Texto enviado»", capturada: "«Capturada»" }] },
    ]],
  );
  const leidos = acciones.filter((a, i) => id(a) === "getvalueforkey" && leer(p(a).WFInput) === "«Repeat Item»" && dentro[i].includes("Repetir con «Cola»"));
  assert.deepEqual(leidos.map((a) => [p(a).WFDictionaryKey, p(a).CustomOutputName]), [["id", "Id enviado"], ["texto", "Texto enviado"], ["capturada", "Capturada"]]);
});

test("ningún «Si … es …» compara un «Valor del diccionario»: WorkflowKit detiene el atajo y pide «un valor para cada parámetro»", () => {
  for (const { nombre: atajo, atajo: archivo } of atajosGasto()) {
    const porUuid = new Map(archivo.WFWorkflowActions.filter((a) => p(a).UUID).map((a) => [p(a).UUID, a]));
    for (const a of archivo.WFWorkflowActions.filter((x) => id(x) === "conditional" && p(x).WFCondition === 4)) {
      const entrada = porUuid.get(p(a).WFInput.Variable.Value.OutputUUID);
      assert.notEqual(entrada && id(entrada), "getvalueforkey", `«${atajo}»: «Si ${leer(p(a).WFInput)} es …» sobre un «Valor del diccionario»`);
    }
  }
});

test("una línea sólo sale de la cola cuando su id vuelve con un estado distinto de `pendiente`", () => {
  const acciones = accionesGasto();
  const dentro = bloques(acciones);
  const quedan = acciones.flatMap((a, i) =>
    id(a) === "appendvariable" && p(a).WFVariableName === "Quedan" ? [[leer(p(a).WFInput), ...dentro[i]]] : [],
  );
  assert.deepEqual(quedan, [
    ["«Repeat Item»", "Repetir con «Cola»", "Si «Id contestado» es «Id enviado»: si", "Si «Estado» es pendiente: si"],
    ["«Repeat Item»", "Repetir con «Cola»", "Si «Id contestado» es «Id enviado»: si no"],
  ]);
  const guardados = acciones.filter((a) => id(a) === "documentpicker.save");
  const ultimo = acciones.indexOf(guardados.at(-1));
  assert.deepEqual(campos(p(acciones[ultimo - 1]).WFItems), { lineas: "«Quedan»" });
});

// Las pruebas de abajo salen del plan aprobado de FIC-128 («a prueba de usuario»): cada falla dice la causa y el paso.

/** Las acciones de un atajo con el bloque que las encierra, para citar «lo que hay bajo tal Si». */
function bajo(acciones, encierra) {
  const dentro = bloques(acciones);
  return acciones.filter((_, i) => dentro[i].includes(encierra));
}

const mensajeDe = (a) => leer(p(a).WFAlertActionMessage);

test("«Gasto» sin gasto-llave.json avisa «Este iPhone aún no está emparejado con finco», corre «Gasto emparejar» y sigue con el gasto", () => {
  const acciones = accionesGasto();
  const sinLlave = bajo(acciones, "Si «Archivo» no tiene ningún valor: si");
  const primerAviso = sinLlave.find((a) => id(a) === "alert");
  assert.match(mensajeDe(primerAviso), /^Este iPhone aún no está emparejado con finco\./);
  assert.equal(p(primerAviso).WFAlertActionCancelButtonShown, true);
  assert.deepEqual(sinLlave.filter((a) => id(a) === "runworkflow").map((a) => p(a).WFWorkflowName), ["Gasto emparejar"]);
  // Tras emparejar, la llave se lee DE NUEVO con error si falta: lo que sigue es el gasto de siempre.
  const primeraAbierta = acciones.findIndex((a) => id(a) === "documentpicker.open" && p(a).WFFileErrorIfNotFound);
  const correr = acciones.findIndex((a) => id(a) === "runworkflow");
  const pedir = acciones.findIndex((a) => id(a) === "ask");
  assert.ok(correr < primeraAbierta && primeraAbierta < pedir);
  // Si el emparejamiento no terminó, se dice y se detiene, sin «file not found».
  const trasCorrer = sinLlave.slice(sinLlave.findIndex((x) => id(x) === "runworkflow") + 1).filter((x) => ["alert", "exit"].includes(id(x)));
  assert.match(mensajeDe(trasCorrer[0]), /no terminó/);
  assert.equal(id(trasCorrer[1]), "exit");
});

test("«Gasto» avisa que lo dictado ya quedó guardado en el iPhone antes de la primera petición", () => {
  const acciones = accionesGasto();
  const guardar = acciones.findIndex((a) => id(a) === "documentpicker.save");
  const aviso = acciones.findIndex((a) => id(a) === "notification");
  const enviar = acciones.findIndex((a) => id(a) === "downloadurl");
  assert.ok(guardar < aviso && aviso < enviar, "el aviso va entre guardar la cola y enviar");
  assert.match(p(acciones[aviso]).WFNotificationActionTitle, /guardado en este iPhone/);
  assert.match(p(acciones[aviso]).WFNotificationActionBody, /no se pierde/);
});

test("si la puerta niega la llave, «Gasto» dice que el iPhone dejó de estar emparejado, cuántos esperan y ofrece emparejar", () => {
  const acciones = accionesGasto();
  const bucle = bajo(acciones, "Repetir con «Cola»");
  const marcan = [];
  acciones.forEach((a, i) => {
    if (id(a) === "setvariable" && p(a).WFVariableName === "Desemparejado" && bloques(acciones)[i].length) marcan.push(bloques(acciones)[i].at(-1));
  });
  assert.deepEqual(marcan, [
    "Si «Motivo» es sin-sesion: si", "Si «Motivo» es sesion-caducada: si",
    "Si «Motivo» es sesion-revocada: si", "Si «Motivo» es nodo-cambio: si", "Si «Motivo» es dispositivo-distinto: si",
  ]);
  assert.ok(bucle.length > 0);
  const oferta = bajo(acciones, "Si «Desemparejado» tiene algún valor: si");
  assert.deepEqual(oferta.map(id), ["alert", "runworkflow"]);
  assert.equal(p(oferta[0]).WFAlertActionCancelButtonShown, true);
  assert.match(mensajeDe(oferta[0]), /¿Emparejar otra vez\?/);
  assert.match(mensajeDe(oferta[0]), /«Conteo»/);
  assert.equal(p(oferta[1]).WFWorkflowName, "Gasto emparejar");
  // Sin negativa de llave el cierre de siempre: cuántas quedan sin enviar.
  assert.deepEqual(bajo(acciones, "Si «Desemparejado» tiene algún valor: si no").filter((a) => id(a) === "showresult").map((a) => leer(p(a).Text)), ["Quedan sin enviar: «Conteo»"]);
});

test("«Gasto emparejar» toma el enlace de la entrada, luego del portapapeles con /atajo/emparejar?codigo=, luego del QR", () => {
  const acciones = accionesEmparejar();
  const dentro = bloques(acciones);
  const enlace = acciones.flatMap((a, i) => (id(a) === "setvariable" && p(a).WFVariableName === "Enlace" ? [[leer(p(a).WFInput), dentro[i]]] : []));
  assert.deepEqual(enlace, [
    ["«Nada»", []],
    ["«Shortcut Input»", ["Si «Shortcut Input» contiene /atajo/emparejar?codigo=: si"]],
    ["«Portapapeles»", ["Si «Enlace» no tiene ningún valor: si", "Si «Portapapeles» contiene /atajo/emparejar?codigo=: si"]],
    ["«Código escaneado»", ["Si «Enlace» no tiene ningún valor: si", "Si «Archivo» no tiene ningún valor: si"]],
    ["«Código escaneado»", ["Si «Enlace» no tiene ningún valor: si", "Si «Archivo» no tiene ningún valor: si no", "Menú «¿Cómo das el código?»: Escanear el QR"]],
    ["«Texto»", ["Si «Enlace» no tiene ningún valor: si", "Si «Archivo» no tiene ningún valor: si no", "Menú «¿Cómo das el código?»: Escribir el código"]],
  ]);
  const escribir = bajo(acciones, "Menú «¿Cómo das el código?»: Escribir el código");
  assert.deepEqual(escribir.filter((x) => id(x) !== "choosefrommenu").map(id), ["ask", "gettext", "setvariable"]);
  assert.equal(leer(p(escribir.find((x) => id(x) === "gettext")).WFTextActionText), "«Puerta anterior»/atajo/emparejar?codigo=«Entrada proporcionada»");
});

test("las variables que se prueban con «no tiene ningún valor» o «tiene algún valor» arrancan en «Nada», no en un texto vacío", () => {
  // El motor de Atajos (WorkflowKit, recibo 0468) cuenta un «Texto» vacío como «con valor»: una alerta falsa de «dejó de estar emparejado».
  for (const [acciones, variable] of [[accionesEmparejar(), "Enlace"], [accionesGasto(), "Desemparejado"]]) {
    const inicio = acciones.findIndex((a) => id(a) === "setvariable" && p(a).WFVariableName === variable);
    assert.equal(id(acciones[inicio - 1]), "nothing", variable);
  }
});

test("«Gasto emparejar» acepta un texto de entrada y no aparece en Compartir", () => {
  const [emparejar, gasto] = atajosGasto().map((x) => x.atajo);
  assert.deepEqual(emparejar.WFWorkflowInputContentItemClasses, ["WFStringContentItem"]);
  assert.equal(emparejar.WFWorkflowHasShortcutInputVariables, true);
  assert.deepEqual(emparejar.WFWorkflowTypes, []);
  assert.deepEqual(gasto.WFWorkflowInputContentItemClasses, []);
  assert.deepEqual(gasto.WFWorkflowTypes, []);
});

test("«Mandar a finco» sale en Compartir con texto, no pregunta el gasto y manda por la misma ruta y la misma llave que «Gasto»", () => {
  const todos = Object.fromEntries(atajosGasto().map((x) => [x.nombre, x.atajo]));
  const compartir = todos["Mandar a finco"];
  assert.deepEqual(compartir.WFWorkflowTypes, ["ActionExtension"]);
  assert.deepEqual(compartir.WFWorkflowInputContentItemClasses, ["WFStringContentItem"]);
  for (const otro of ["Gasto", "Gasto emparejar"]) assert.ok(!todos[otro].WFWorkflowTypes.includes("ActionExtension"), `«${otro}» no va en Compartir`);
  const acciones = compartir.WFWorkflowActions;
  assert.ok(!acciones.some((a) => id(a) === "ask"), "el gasto llega de Compartir: no se pregunta");
  const partir = acciones.find((a) => id(a) === "text.split");
  assert.deepEqual(p(partir).text.Value, { Type: "ExtensionInput" });
  assert.equal(acciones.length, accionesGasto().length - 1);
  const rutasPedidas = (as) => as.filter((a) => id(a) === "downloadurl").map((a) => JSON.stringify([p(a).WFURL, p(a).WFHTTPMethod, p(a).WFHTTPHeaders]).replace(/[0-9A-F]{8}-[0-9A-F-]{27}/g, "uuid"));
  assert.deepEqual(rutasPedidas(acciones), rutasPedidas(accionesGasto()));
  assert.equal(rutasPedidas(acciones).length, 1);
  assert.match(rutasPedidas(acciones)[0], /\/anotar\/linea/);
});

test("cada negativa del canje se dice con su causa y su paso, y una sin motivo dice qué revisar", () => {
  const acciones = accionesEmparejar();
  const dentro = bloques(acciones);
  const mensajes = acciones.flatMap((a, i) =>
    id(a) === "gettext" && dentro[i].some((b) => b.startsWith("Si «Motivo» es")) ? [[dentro[i].at(-1), p(a).WFTextActionText]] : [],
  );
  const dice = Object.fromEntries(mensajes);
  // FIC-128 (respuesta del capitán a la revisión FIC-143): el atajo sirve dos caminos. Las negativas del canje nombran los dos (finco en el iPhone o
  // «Aparatos» en la Mac); `otro-nodo` sólo nace de una ventana pedida desde el iPhone y nombra sólo finco.
  const AMBOS = /«Conectar el atajo «Gasto»».*«Aparatos»/;
  assert.match(dice["Si «Motivo» es sin-ventana: si"], /venció o ya se usó.*«Conectar el atajo «Gasto»».*«Aparatos»/);
  assert.match(dice["Si «Motivo» es codigo-incorrecto: si"], /tres fallos cierran el código.*«Conectar el atajo «Gasto»».*«Aparatos»/);
  assert.match(dice["Si «Motivo» es ventana-cerrada: si"], /Tres fallos cerraron el código.*«Conectar el atajo «Gasto»».*«Aparatos»/);
  assert.match(dice["Si «Motivo» es nodo-desconocido: si"], /no aparece en Tailscale/);
  assert.match(dice["Si «Motivo» es otro-nodo: si"], /otro aparato y se cerró.*«Conectar el atajo «Gasto»»/);
  assert.ok(!dice["Si «Motivo» es otro-nodo: si"].includes("«Aparatos»"), "otro-nodo sólo se pide en finco");
  assert.equal(mensajes.length, 5);
  const general = acciones.find((a, i) => id(a) === "gettext" && typeof p(a).WFTextActionText === "string" && dentro[i].length === 1 && dentro[i][0] === "Si «Llave» no tiene ningún valor: si");
  assert.match(p(general).WFTextActionText, /Mac esté encendida.*Tailscale/);
  assert.match(p(general).WFTextActionText, AMBOS);
  const final = bajo(acciones, "Si «Llave» no tiene ningún valor: si").filter((a) => id(a) === "alert");
  assert.deepEqual(final.map(mensajeDe), ["«Mensaje»"]);
});

test("los archivos no llevan la dirección de la puerta: el atajo la lee del QR al emparejar", () => {
  for (const { nombre: atajo, atajo: archivo } of atajosGasto()) {
    const acciones = JSON.stringify(archivo.WFWorkflowActions);
    assert.equal(acciones.match(/https?:\/\/|:8094|\.ts\.net|\b\d{1,3}(\.\d{1,3}){3}\b/)?.[0], undefined, atajo);
  }
});

test("el plist escapa & < > y conserva el marcador U+FFFC de las variables", () => {
  assert.match(plistXML({ k: `a & <b> ${OBJETO}` }), new RegExp(`<string>a &amp; &lt;b&gt; ${OBJETO}</string>`));
});
