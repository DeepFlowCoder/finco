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
- El teléfono, los atajos del iPhone, el asesor de Claude Desktop y el respaldo cifrado vienen incluidos
  y **apagados**: ninguno se enciende hasta que lo pidas desde la app.

## Quitar finco

Tira **finco** a la papelera. Tus datos quedan en `~/finco`; bórrala también si ya no los quieres.

## Requisitos

macOS @MINIMO@ o más reciente. Este instalador es para el chip `@CHIP@`: `arm64` es Apple Silicon (M1 y
posteriores) y `x86_64` es Intel. Si no sabes cuál tienes, mira en menú  › Acerca de esta Mac.

## Licencias

finco es software libre (licencia MIT). Lleva dentro Node, poppler, tesseract y sus bibliotecas, cada uno
bajo su propia licencia. Sus textos, su versión exacta y dónde está su código fuente están en
`finco.app/Contents/Resources/licencias` (en el Finder, clic derecho en finco › **Mostrar contenido del
paquete**); `AVISOS.txt` los enumera.

## Para quien programa

Las instrucciones para correr finco desde el código fuente, con Homebrew, están en el README del repositorio.
