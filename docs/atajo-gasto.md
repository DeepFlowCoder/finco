# Atajo «Gasto» del iPhone

Un atajo de la app Atajos del iPhone que pregunta un gasto en una línea («230 tacos amex»), por Siri o por
teclado, y lo manda a finco. Cada mensaje es un gasto NUEVO. Lo que finco lee completo se guarda al instante
como provisional (se retira con un toque en «Anota un gasto»); lo demás queda en «Por revisar».
Contrato: `specs/SPEC-onboarding.md§atajo-gasto`. Recibo: `receipts/0452-atajo-gasto-iphone.md`.

## Emparejar

1. En la Mac, «Aparatos» → «Emparejar el atajo «Gasto» de <persona>» (una persona en lectura no lo ve).
   Sale un QR y un código de un uso: dura 2 minutos y tres fallos cierran la ventana.
2. The QR carries `http://<door>:<door port>/atajo/emparejar?codigo=<code>` (door port 8094 for the first household, 8194 for the second). That GET does nothing: the shortcut
   reads it (action «Dividir texto» on `?codigo=`) and sends `POST <door>/atajo/emparejar` with JSON `{"codigo": "…"}`.
   «Gasto emparejar» toma ese enlace, en este orden, de su ENTRADA (texto), del PORTAPAPELES si trae
   `/atajo/emparejar?codigo=` (el «Copiar enlace» de la Mac llega por el portapapeles universal) o del QR. Si ya conoce
   la puerta de un emparejamiento anterior, ofrece también escribir el código de 8 caracteres.
   Si «Gasto» no encuentra `gasto-llave.json`, avisa «Este iPhone aún no está emparejado con finco» y corre «Gasto
   emparejar» solo; al terminar sigue con el gasto.
3. Respuesta `200 {"estado":"emparejado","llave":"…","ruta":"/anotar/linea","vence":"…"}`. La llave viaja
   UNA vez: el atajo la guarda, con la dirección de la puerta, en un archivo de «En mi iPhone» (no iCloud).
   **Desde el iPhone, sin Mac (FIC-128):** con finco abierto en un iPhone ya emparejado, quien escribe ve «Conectar el atajo
   «Gasto»» en «Anota un gasto». Al tocarlo, la página trae un enlace «Abrir «Gasto emparejar»» a
   `shortcuts://run-shortcut?name=Gasto%20emparejar&input=text&text=<enlace de emparejar>`: Atajos corre «Gasto emparejar» con
   el enlace como entrada, sin QR. La ventana es de un uso y 2 minutos y sólo la canjea el nodo de Tailscale de esa sesión;
   otro nodo recibe `otro-nodo` y el código se cierra. Una persona en lectura no ve el botón.
4. La llave queda atada al nodo del iPhone (whois de Tailscale), a la persona y a UNA ruta. Se ve en
   «Aparatos» como un aparato («Atajo «Gasto» · <aparato>») y se revoca ahí; caduca a los 30 días sin uso o
   a los 90 absolutos, como una sesión.

## Mandar

El atajo, en este orden:

1. Pide lo que se dicta o se teclea y lo PARTE por renglón: cada renglón es un gasto y lleva su propio id.
2. AÑADE `{"id": "<fecha-hora>-<n>", "texto": "<renglón>", "capturada": "<AAAA-MM-DD de hoy en el iPhone>"}` a un archivo
   pendiente de «En mi iPhone», ANTES de enviar. `capturada` es el día en que se dictó: finco lo usa como «hoy» de
   esa línea («ayer» sigue siendo el día anterior al dictado), aunque la línea espere días sin red. Una fecha
   futura o mal formada se ignora; una de más de 7 días de espera va a «Por revisar» con el motivo `espero-en-el-iphone`
   y el día dictado ya leído, para que «Completar» lo proponga.
3. Manda lo pendiente de a 50 como máximo por petición y repite hasta vaciar: `POST <puerta>/anotar/linea`,
   `Authorization: Bearer <llave>`, `Content-Type: application/json`, cuerpo `{"lineas":[{"id":"…","texto":"…","capturada":"…"}, …]}`
   (`id` de 8 a 64 caracteres `A-Za-z0-9-`; texto de un solo renglón y hasta 300).
3b. Antes de enviar, avisa con una notificación que lo dictado ya quedó guardado en el iPhone. Si la puerta niega la
   llave (`sin-sesion`, `sesion-caducada`, `sesion-revocada` o `nodo-cambio`), dice que el iPhone dejó de estar
   emparejado, cuántos gastos esperan, y ofrece emparejar otra vez.
4. Quita del archivo sólo las líneas cuyo id vuelve en `resultados` con un `estado` distinto de `pendiente`. Todo lo
   demás se conserva y se reintenta: una respuesta que no es `200` (sin red, `409` por una escritura en curso, `403`)
   no quita nada.

Respuesta `200 {"resultados":[{"id","estado","resumen","glosa","motivos","falta","motivo"}]}` con `estado`:
`anotado`, `por-revisar` (con `motivos`), `negado` (con `motivo`: `id-invalido`, `texto-invalido`, `varias-lineas`,
`id-reusado`; no se arregla reenviando) o `pendiente` (finco no pudo guardarla ahora: se conserva y se reintenta).
Reenviar el mismo id es seguro: devuelve la misma respuesta y no anota de nuevo; si un corte dejó dudoso si una
línea se anotó, el reenvío la manda a «Por revisar» como `posible-duplicado` en vez de duplicarla. El mismo id con
otro texto se niega (`id-reusado`). Un lote mal formado es `400` sin escribir; una llave inválida, vencida,
revocada, de otro nodo o de una persona en lectura es `403` sin escribir.

## Lo que la llave NO hace

Abre sólo `POST /anotar/linea`, en JSON. Cualquier otra ruta o página con la llave es `403` sin despachar.
La puerta exige `Origin` de la propia puerta a todo POST; esa excepción (sin `Origin`) existe sólo para dos rutas,
en JSON: `POST /anotar/linea` con llave y `POST /atajo/emparejar` con código (`EXCEPCIONES_DE_ORIGEN` en `rutas-hogar.mjs`).

## The native app as a second client of this key

The iPhone app (`docs/iphone.md`) redeems the same «Gasto» pairing and sends with the same key; the door does not change.
It serves Siri («Anota un gasto en finco», Shortcuts, the Action button) and the times the Mac does not answer; with a
connection the message flow above stays the way to note an expense.

- **Pairing:** `POST /atajo/emparejar` with the code from the «Aparatos» QR (`/atajo/emparejar?codigo=…`), typed, or from
  the link the phone page's «Conectar el atajo «Gasto»» button offers, which the app takes instead of opening Shortcuts.
  It reads only `estado`, `llave` and `ruta`. A person who only reads gets `rol-sin-permiso` and no key; the screen says
  the owner can allow it in «Aparatos».
- **The key:** kept in its own Keychain item with no biometry, readable after the first unlock and on this device only, so
  Siri works while the iPhone is locked. It opens only `POST /anotar/linea`. The session key behind Face ID is another item.
- **The queue:** every line (one line, one expense) is added to an on-device file, excluded from backup, with its `id`, its
  `capturada` date, and the door (host and port) and household it was noted in, before it is sent. Lines go only to their
  own door with that door's key, in batches of 50; only results whose `estado` is not `pendiente` leave the queue, the rest
  stay and are resent, which the door takes safely by `id`. A line never moves to another door when the household changes.
  With two households the screen and Siri ask «¿En qué hogar?».
- **Names:** the «Gasto» key's answers name no household, so the screen, its «Listo» after pairing and Siri name each door
  by the name the app last read from that door's manifest (`hogar`, the name its pages say; `docs/iphone.md`,
  «Households»). Each time the app opens a household, after Face ID, it keeps that name beside the keys in their own
  Keychain item, even before the door's key is paired, so Siri reads it with the iPhone locked; the pairing's own item,
  which also carries the name, is not read then. A door the app never opened goes by its row in the installations'
  table: «Hogar 1» for 8094, «Hogar 2» for 8194. A line keeps the name its household went by when it was noted.
- **Refusals:** `sin-sesion`, `sesion-caducada`, `sesion-revocada`, `nodo-cambio` and `dispositivo-distinto` mean the
  iPhone stopped being paired: the queue is kept, the screen says how many expenses wait and offers pairing again.
- **Shown:** only the door's own words, «Anotado», «Por revisar» and «Negado», and what happened to the line on the iPhone.
- **Tested:** `scripts/lib/atajo-gasto-iphone.test.mjs` pins the link and the response fields the app parses, read from
  finco's own source and door; `ios/FincoCore` tests the queue rules and the names; journey case 15 notes an expense
  against the real door, and case 16 pairs the key from the phone page under the household's name, then a second
  household's key as «Hogar 2», and finds «¿En qué hogar?» naming both.

## Compartir: «Mandar a finco»

Un tercer atajo, «Mandar a finco», sale en la hoja Compartir del iPhone (`ActionExtension`, entrada de texto): desde
cualquier app, Compartir → «Mandar a finco» manda el texto compartido a finco como un gasto, igual que «Gasto» manda lo
que se dicta, y por el mismo camino: la misma llave de «Gasto emparejar», la misma cola `gasto-pendiente.json` y la misma
ruta `POST /anotar/linea`. No abre nada nuevo en la puerta. Cada renglón compartido es un gasto; si no se comparte texto
sólo manda lo pendiente. Un PDF de estado de cuenta NO viaja por aquí: esa llave abre una sola ruta de JSON, y mandar
un PDF con llave sería otra ruta y otro permiso, que el capitán decide aparte.

## HTTP dentro de la tailnet

The shortcut uses `http://` inside Tailscale (door 8094 is row 1's in `scripts/lib/instalaciones-hogar.mjs` and does not change; row 2's household uses 8194). If Shortcuts does not accept it, it does NOT switch to
https on its own: ask the captain.

## Instalar con AirDrop

Los tres atajos salen del repo como archivos: `scripts/lib/atajo-gasto-archivo.mjs` arma cada uno con las acciones de la
receta de abajo, en el mismo orden (`atajo-gasto-archivo.test.mjs` fija el conteo, los archivos, las peticiones y qué
sale de la cola). Atajos sólo importa un archivo FIRMADO, y lo firma `shortcuts sign` de macOS con la cuenta de iCloud
de la Mac, en modo «cualquiera» (`--mode anyone`): Apple valida una copia de las acciones en iCloud y devuelve el
archivo firmado. La copia no lleva la llave ni la dirección de la puerta (las pone el emparejamiento en el iPhone). El
modo «personas que me conocen» no sirve en macOS 15.7: dice que firmó y no deja archivo.

1. En la Mac con sesión de iCloud: `node scripts/atajo-gasto-archivo.mjs <carpeta> --firmar` deja `Gasto emparejar.shortcut`,
   `Gasto.shortcut` y `Mandar a finco.shortcut` en `<carpeta>`. El archivo firmado lleva la identidad de quien lo firmó: `*.shortcut` está en
   `.gitignore` y no se sube. Sin `--firmar` deja el plist sin firmar (`.plist`), que sólo sirve para revisarlo.
2. Mandar cada archivo por AirDrop al iPhone y tocar «Añadir atajo».
3. En Atajos, abrir los tres y mirar que cada «Obtener archivo» y «Guardar archivo» diga «En mi iPhone»; si dice otra
   carpeta, elegir ahí «En mi iPhone».

## Receta de acciones en Atajos

Es lo que llevan los archivos, y el camino para armarlos a mano si AirDrop no sirve: TRES atajos con las acciones de
abajo, en orden (nombres de la app en español; un nombre puede variar un poco). Cada acción cita la salida de otra
por su nombre (variable mágica) o por una variable con el nombre que se indica.

### Atajo «Gasto emparejar» (71 acciones)

Ajustes del atajo: acepta un TEXTO de entrada (el enlace) y NO aparece en la hoja de Compartir. Las acciones, en orden
(el archivo generado manda sobre el detalle; esto es para armarlo a mano):

1. Acciones 1 a 11 · el ENLACE, en este orden. «Nada» → `Establecer variable` `Enlace` (no un «Texto» vacío: el motor de Atajos lo cuenta como «con valor»). «Si» la entrada del
   atajo «contiene» `/atajo/emparejar?codigo=` (así una salida ajena que Atajos pase sola no pasa por enlace): `Enlace` = la entrada. «Si» `Enlace` «no tiene ningún valor»: «Obtener portapapeles» y,
   si «contiene» `/atajo/emparejar?codigo=` (el «Copiar enlace» de la Mac llega por el portapapeles universal),
   `Enlace` = el portapapeles.
2. Acciones 12 a 30 · si `Enlace` sigue sin valor, el QR. «Obtener archivo» `gasto-llave.json` («En mi iPhone», sin
   error si falta). Sin archivo: «Escanear código QR o de barras» → `Enlace`. Con archivo (ya hubo un emparejamiento y
   se conoce la puerta): «Elegir del menú» «¿Cómo das el código?» con «Escanear el QR» (lo mismo) y «Escribir el
   código» («Pedir entrada» de texto: «Código de 8 caracteres (está en «Aparatos»)»; `Enlace` = la `puerta` del archivo
   + `/atajo/emparejar?codigo=` + lo escrito). La puerta se lee del archivo: nunca va dentro del atajo.
3. Acciones 31 a 34 · «Si» `Enlace` «no tiene ningún valor»: «Mostrar alerta» «No se leyó ningún enlace ni código…» y
   «Detener este atajo».
4. Acciones 35 a 38 · `Código`: «Dividir texto» de `Enlace` por `codigo=` y «Último elemento»; `Puerta`: «Dividir
   texto» por `/atajo/emparejar` y «Primer elemento».
5. Acciones 39 y 40 · «Obtener contenido de URL»: URL = `Puerta` + `/atajo/emparejar`; `POST`; cuerpo `JSON` con un
   campo «Texto» `codigo` = `Código`. «Obtener valor del diccionario» `llave` → `Llave`.
6. Acciones 41 a 68 · «Si» `Llave` «no tiene ningún valor» (la puerta negó el canje, con `403 {"estado":"negado","motivo":…}`):
   `Motivo` = «Texto» con el valor `motivo` de la respuesta; `Mensaje` = «No se pudo emparejar. Revisa que la Mac esté encendida y
   este iPhone en Tailscale; si sigue, pide otro código con «Conectar el atajo «Gasto»» en finco en este iPhone, o en «Aparatos» en la Mac.» y, por cada motivo, un «Si» `Motivo` «es»:
   `sin-ventana` (el código venció o ya se usó: pide otro con «Conectar el atajo «Gasto»» en finco en el iPhone, o en «Aparatos» en la Mac), `codigo-incorrecto` (tres fallos
   cierran el código), `ventana-cerrada` (tres fallos cerraron el código), `nodo-desconocido` (este iPhone no aparece en
   Tailscale: abre Tailscale, conéctala y reintenta), `otro-nodo` (el código era de otro aparato y se cerró: pide uno nuevo sólo en
   finco) que cambia `Mensaje`. Luego «Mostrar alerta» con `Mensaje` y
   «Detener este atajo». Sin esto una llave vacía reemplazaría a la buena.
7. Acciones 69 a 71 · «Diccionario» con `puerta` = `Puerta` y `llave` = `Llave`; «Guardar archivo»: el diccionario,
   `gasto-llave.json`, «En mi iPhone» (no iCloud), «Sobrescribir» activo, «Preguntar dónde guardar» apagado;
   «Mostrar resultado»: «Emparejado».

Emparejar de nuevo no toca la cola pendiente: es lo que hace falta cuando la llave venció o se revocó y lo
pendiente ya se llenó de `403`.

### Atajo «Gasto» (87 acciones)

La cola vive en `gasto-pendiente.json` como UN solo diccionario `{"lineas": [...]}` (nunca una lista suelta: Atajos
la trata como varios elementos). Si el archivo no existe, la cola es vacía. Las acciones, en orden:

1. Acciones 1 a 10 · SIN EMPAREJAR. «Obtener archivo» `gasto-llave.json` («En mi iPhone», sin error si falta). «Si» no
   tiene valor: «Mostrar alerta» (con «Cancelar», que detiene) «Este iPhone aún no está emparejado con finco. Se abre
   «Gasto emparejar» y, al terminar, sigue tu gasto.»; «Ejecutar atajo» «Gasto emparejar»; otra vez «Obtener archivo»
   y, si sigue sin valor, alerta «El emparejamiento no terminó…» y «Detener este atajo». Ejecutar atajo espera a que
   termine, y el «Detener» de «Gasto emparejar» no detiene a «Gasto»: por eso se vuelve a mirar el archivo.
2. Acciones 11 a 14 · «Obtener archivo» `gasto-llave.json`, ahora con error si falta; «Obtener diccionarios de
   entrada»; «Obtener valor del diccionario» `puerta` → `Puerta` y `llave` → `Llave`.
3. Acciones 15 y 16 · «Pedir entrada»: tipo «Texto», varias líneas, pregunta «¿Qué gasto?» (se dicta o se teclea)
   → `Entrada proporcionada`; «Dividir texto» por «Nuevas líneas» → `Renglones`. Una entrada VACÍA sólo manda lo
   pendiente: su renglón vacío se niega como `texto-invalido` sin escribir nada.
4. Acciones 17 a 24 · «Obtener archivo» `gasto-pendiente.json` (error si falta APAGADO). «Si» no tiene valor:
   «Diccionario» con `lineas` = «Lista» vacía y «Establecer variable» `Pendiente`; «Si no»: «Obtener diccionarios de
   entrada» y `Pendiente`; «Fin de Si».
5. Acciones 25 a 30 · `Cola` = el valor `lineas` de `Pendiente`; `Quedan` = «Lista» vacía; `Desemparejado` = «Nada».
6. Acciones 31 a 39 · `Hoy` = fecha actual con formato `yyyy-MM-dd`. «Repetir con cada elemento» de `Renglones`: fecha con
   formato `yyyyMMddHHmmssSSS`; «Texto» esa fecha + `-` + `Índice de repetición` (el `id`, 8 a 64 caracteres
   `A-Za-z0-9-`); «Diccionario» con `id`, `texto` = `Elemento de repetición`, `capturada` = `Hoy`; «Añadir a variable» `Cola`.
7. Acciones 40 a 42 · «Diccionario» con `lineas` = `Cola`; «Guardar archivo» `gasto-pendiente.json` («Sobrescribir»
   activo): la línea queda en el iPhone ANTES de enviar. «Mostrar notificación» «Gasto guardado en este iPhone»: «Si
   falla la conexión no se pierde…». Un error de conexión de «Obtener contenido de URL» detiene el atajo sin más
   palabras; el aviso evita que parezca un gasto perdido.
8. Acciones 43 a 78 · «Repetir con cada elemento» de `Cola` (una petición por línea: nunca pasa de 50): `Id enviado`,
   `Texto enviado` y `Capturada` = los valores `id`, `texto` y `capturada` de `Elemento de repetición`.
   «Obtener contenido de URL»: URL = `Puerta` + `/anotar/linea`; `POST`; encabezado `Authorization` = `Bearer ` +
   `Llave`; cuerpo `JSON` con el campo «Lista» `lineas` que contiene UN elemento de tipo «Diccionario» con los campos de
   texto `id`, `texto` y `capturada` (un elemento de tipo «Texto» mandaría la línea como cadena JSON y finco la niega
   con `id-invalido`). `Motivo` = «Texto» con el valor `motivo` de la respuesta; por cada uno de `sin-sesion`, `sesion-caducada`,
   `sesion-revocada`, `nodo-cambio` y `dispositivo-distinto` (el iPhone cambió de IP en Tailscale), «Si» `Motivo` «es» eso: `Desemparejado` = `Motivo`. Después `resultados` →
   «Primer elemento»; `Estado` e `Id contestado` = «Texto» con el valor `estado` e `id` de ese elemento (un «Si … es
   …» sobre un «Valor del diccionario» detiene el atajo: «Selecciona un valor para cada parámetro de esta acción»);
   «Si» `Id contestado` «es» `Id enviado` (una respuesta mal formada, sin `id` o de otra línea no la quita): «Si»
   `Estado` «es» `pendiente`: «Añadir a variable» `Quedan`; «Si no» «Añadir a variable» `Quedan`.
9. Acciones 79 a 87 · «Diccionario» con `lineas` = `Quedan`; «Guardar archivo» `gasto-pendiente.json` («Sobrescribir»
   activo); «Contar» `Quedan`. «Si» `Desemparejado` «tiene algún valor»: «Mostrar alerta» (con «Cancelar»)
   «finco ya no reconoce la llave de este iPhone. Gastos que esperan, guardados aquí y sin perder ninguno: <conteo>.
   ¿Emparejar otra vez? Al terminar, abre «Gasto» para enviarlos.» y «Ejecutar atajo» «Gasto emparejar». «Si no»:
   «Mostrar resultado» `Quedan sin enviar: ` + el conteo.

Una respuesta que no es `200` (sin red, `409`, `403`) no trae `id` y la línea queda en `Quedan`; sólo se quita la
línea cuyo `id` vuelve en `resultados` con un `estado` distinto de `pendiente`.

### Atajo «Mandar a finco» (86 acciones)

Es «Gasto» con una diferencia: no hay «Pedir entrada» (la acción 15 de «Gasto»). «Dividir texto» parte directamente la
`Entrada del atajo` (`Shortcut Input`, texto que entrega Compartir) por «Nuevas líneas» → `Renglones`. Las demás
acciones, en el mismo orden, con «Mandar a finco» donde «Gasto» dice su propio nombre en un aviso («Abre «Mandar a finco»
otra vez…»). Se declara para la hoja Compartir (`WFWorkflowTypes` = `ActionExtension`) con entrada de texto.

## Sin comprobar en el iPhone

Lo que sólo se ve en el iPhone y se prueba con el capitán al reinstalar los dos atajos. Ya comprobado en el iPhone
(recibo 0467): que importe el archivo firmado con «En mi iPhone» ya puesto, `http://` dentro de la tailnet, «Obtener
archivo» sin error con la cola ausente, y que la línea vaya como objeto. Sin comprobar: que «Pedir entrada» acepte una
entrada vacía (si no, un «Si» que salte el añadido cuando `Entrada proporcionada` no tenga valor) y los nombres exactos
de las acciones. De los atajos que guían:

- «Ejecutar atajo» encuentra «Gasto emparejar» por su NOMBRE (si la persona lo renombra, falla) y devuelve el control
  a «Gasto» al terminar.
- «Mostrar notificación» llega sin pedir otro permiso más que el de la primera vez, y es legible antes de que salga un
  error de conexión.
- El menú «¿Cómo das el código?» y escribir el código (la puerta conocida sale de `gasto-llave.json`).
- Que «Gasto emparejar» reciba el enlace como entrada desde otro atajo y no aparezca en Compartir.
- Que «Mandar a finco» aparezca en la hoja Compartir de Safari y de Notas con un texto seleccionado, y que «Compartir» con una
  imagen o un PDF no lo ofrezca (sólo acepta texto).
- Que «Ejecutar» el enlace `shortcuts://run-shortcut?...&input=text&text=` entregue ese texto como entrada de «Gasto emparejar»
  desde Safari o desde la app instalada de finco (con el capitán). Si no la entrega, «Gasto emparejar» cae al portapapeles o
  al QR, y los caminos de la Mac siguen.
- El «Copiar enlace» de la Mac llega al portapapeles del iPhone por el portapapeles universal (Handoff). Un enlace
  viejo en el portapapeles se usa antes que el QR y puede repetir «el código venció o ya se usó»: si pasa, copiar el
  enlace nuevo o vaciar el portapapeles.

Comprobado con el motor de Atajos de la Mac (WorkflowKit, recibo 0468, contra una puerta de prueba): las condiciones
«contiene», «es» y «tiene algún valor»; que «Nada» (y no un «Texto» vacío) deja una variable sin valor; que un `200` no
dispara la alerta de llave negada y un `403` con cada motivo de arriba sí, con el conteo; que «Gasto emparejar» toma el
enlace de la entrada, del portapapeles o del QR, ignora una entrada que no es un enlace, y dice cada negativa del
canje. «Ejecutar atajo», las alertas y la notificación se sustituyeron por un registro: su efecto real sólo se ve en el
iPhone.

## Paso del capitán

Instalar los tres atajos con AirDrop (arriba) o, si no se puede, armarlos a mano una vez con la receta (244 acciones
en total), y emparejar escaneando el QR (con FIC-52 hecho, que deja la puerta del hogar encendida). Quien ya los tiene
debe reinstalar los TRES: «Gasto» llama a «Gasto emparejar» por su nombre y la versión anterior no sabe guiar.
