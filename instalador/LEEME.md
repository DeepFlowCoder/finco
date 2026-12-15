# finco

finco lee los estados de cuenta de tu hogar y te dice cómo van tus pagos, tu gasto y tus deudas.
Todo corre en tu Mac: tus datos no salen de ella.

## Instalar

1. Abre el archivo `finco-….dmg`.
2. Arrastra **finco** a **Aplicaciones**.
3. Abre finco desde Aplicaciones (la primera vez, ver el paso de abajo).

finco no necesita Homebrew, Node ni la Terminal: todo viene dentro de la app.

## La primera vez: «Abrir de todos modos»

finco no está notarizada por Apple (eso cuesta una membresía anual), así que macOS la bloquea la primera
vez. Se permite una sola vez:

1. Abre finco. macOS dice que no pudo verificarla: pulsa **Listo** (o «Cancelar»).
2. Abre **Ajustes del Sistema › Privacidad y seguridad**.
3. Baja hasta **Seguridad**: dirá que «finco» fue bloqueada. Pulsa **Abrir de todos modos**.
4. Confirma con tu contraseña o Touch ID y pulsa **Abrir**.

Desde entonces se abre con doble clic.

## Qué hace al abrir

- **La primera vez** copia su código a la carpeta `finco` de tu carpeta personal (`~/finco`), crea
  ahí un libro vacío y abre en **Tu registro**. La app que está en Aplicaciones nunca se modifica.
- **Tus datos viven en `~/finco`** (`data/`, `config/`, `output/`). Para actualizar, abre **Novedades** y elige **Buscar versión nueva**: finco consulta GitHub sólo cuando lo presionas,
  instala la versión con una confirmación, guarda la anterior (puedes **volver**) y no toca tus datos. También
  puedes arrastrar la app nueva a Aplicaciones.
- The phone, the iPhone shortcuts, the notices, the CFO, the CFO's weekly meeting, the Claude Desktop advisor
  and the encrypted backup come included and **off** (**apagados**). The phone is turned on from **Aparatos**; the notices, the CFO and the CFO's weekly meeting from
  **Tu registro › Lo que corre solo**, each after a confirmation that says what it does and how often. The
  Claude Desktop advisor and the encrypted backup are still turned on from the terminal (`ops/`), not from the app.
  Nothing turns on by itself after installing or importing.
- **Your data moves in a `.zip`**: in **Tu registro › Tus datos** pick **Exportar mis datos** (a plain `.zip`, with no
  password, so do not save it in a folder that syncs to the cloud) or **Importar una carpeta o un .zip** (also on the
  welcome screen, «Ya tengo datos de finco»). If you already have data, finco first saves a `.zip` of it in
  `antes-de-importar` inside `~/finco`. Phone access and pairings stay with each installation and are never moved.

## Quitar finco

Tira **finco** a la papelera. Tus datos quedan en `~/finco`; bórrala también si ya no los quieres.

Before removing the package, turn off avisos, CFO and the CFO's weekly meeting from **Tu registro › Lo que
corre solo**: they are background jobs of this Mac that keep pointing at the removed code until they are turned off.

## Requisitos

macOS @MINIMO@ o más reciente. Este instalador es para el chip `@CHIP@`: `arm64` es Apple Silicon (M1 y
posteriores) y `x86_64` es Intel. Si no sabes cuál tienes, mira en menú  › Acerca de esta Mac.

## Licenses

finco is free software (MIT license). It carries Node, poppler, tesseract and their libraries, each under
its own license. Their texts, exact versions and where their source code is are in
`finco.app/Contents/Resources/licenses` (in the Finder, right-click finco › **Show Package Contents**);
`NOTICES.txt` lists them.

## Para quien programa

Las instrucciones para correr finco desde el código fuente, con Homebrew, están en el README del repositorio.
