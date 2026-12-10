# Categorización, grupos y ledger: detalle de las reglas

Índice en AGENTS.md (sección «Áreas»). Cada bloque es la sección original, sin cambios de texto.

## Categorización v4: el LADO es un contrato, lo del hogar vive LOCAL
Cuatro capas compuestas UNA vez en `scripts/lib/categorizacion-ledger.mjs`: taxonomía (lado como
contrato) → reglas locales (`categorizacion-local.mjs`) → ESTRUCTURA (`emparejar.mjs`: par de
traspasos, ligadura MSI) → overrides por `linea_hash`. **El lado es el SIGNO, calculado en SQL**
(`leerTransacciones`). Las reglas locales GANAN a la taxonomía y pierden con un override. **El
orden del archivo decide; dos marcas POR REGLA lo afinan** (`preceden: {antes_de, reglas}`,
`borde_al_final`, recibo 0296): no las generalices, cambiarían filas que hoy casan. Una FORMA DE
PAGAR (`mercado pago`) no es comercio: va en `pasarelas` y se salta antes de las reglas (0323). →
recibo 0236 (archivo privado), recibo 0296 (archivo privado), recibo 0323 (archivo privado).
**Una transferencia de salida dice POR DÓNDE, no A DÓNDE**: no se adivina, se MIDE (sólo conteos): lo que el estado imprime debajo, `sh ops/dev/sondeo-transferencias.sh` (D4, recibo 0325); la forma de lo que el ledger ya tiene, `sh ops/categorias.sh formas [abonos]` (recibo 0326).
**El A DÓNDE ya se lee** (0327): el detalle bajo la salida va a `transferencia_detalle` (terminación de 4, sin RFC ni rastreo; `descripcion`/`linea_hash` intactos), la cola es UNA (`movimientosConCola`); relleno `sh ops/transferencias.sh rellenar [ya]`. **Y la ENTRADA SPEI también** (0332): la cola `RECIBIDO DE · DE LA CUENTA · DEL CLIENTE` se lee por el mismo carril, cada fila lleva `lado` (migración 0044) y en una entrada `beneficiario` ES el remitente; un remitente NO es destinatario de grupos.
**Y el A DÓNDE decide** (0328): capa 3 `destino-transferencia.mjs` (terminación de tu tarjeta ⇒ pago-deuda, de `cuentas_propias` ⇒ traspaso, en las DOS piernas; si no, el concepto por la taxonomía); el destinatario se agrupa SÓLO en la pantalla, jamás en la terminal (falsador `sh tests/herramientas/falsar-destino-transferencia.sh`).
**Y A TI MISMO, por tu nombre** (0329): el beneficiario de una salida (o la descripción de una entrada, entero y seguido) que es un nombre del hogar ⇒ traspaso-propio; el nombre vive SÓLO en `nombres_propios` local (`sh ops/categorias.sh nombre-propio`, STDIN) y JAMÁS sale a una salida; lo parcial no se adivina. Por qué una entrada NO se movió lo desglosa `probar` (`diagnosticoEntradas`, 0330); desde 0332 tu nombre en el REMITENTE (`DEL CLIENTE` de la cola) también ata, con el guard del banco (si TODAS las entradas de una carpeta lo llevan sólo ahí, no discrimina).

## La vivienda es un TOTAL por mes, no una lista de importes
Capa 2b (`vivienda-mensual.mjs`): por mes, la ÚNICA combinación de 2..3 retiros + exactamente una
transferencia que cabe en total ± tolerancia. **El total entra por STDIN, jamás por argv.** Un mes
AMBIGUO o sin combinación queda como antes (no hay «la más cercana»); `marcar` lo resuelve con UN
acto. → recibo 0237 (archivo privado).

## La SESIÓN DE GRUPOS (P2)
`grupos-residuo.mjs` + formato del banco en `descriptor.mjs`; cada respuesta es una regla local
ACOTADA escrita en el acto. El MENÚ se ordena por USO y CONGELA su número al empezar (la terminal
congela; la app recalcula por id). La cabeza es la primera palabra que NOMBRA (≥4 letras, sin
dígitos); SPEI y variantes OCR se unifican con mapa CERRADO sólo para agrupar; robar ⇒ PREGUNTA
antes de guardar (`efectoDeRegla`). → recibo 0246 (archivo privado).

## Las ETIQUETAS: beneficiario y atribución manuales, ORTOGONALES a la categoría (recibo 0346)
`lib/etiquetas.mjs` (PURO, catálogos CERRADOS `padres` / `propia|hermano`; `validarMarca` juzga
registros, `validarOperacion` admite «quitar») + acto `acciones/etiquetas.mjs` + CLI `etiquetas.mjs`
+ `sh ops/etiquetas.sh` + PANTALLA `/etiquetas` (`app-local/pantallas/etiquetas.mjs`, enlace en la
portada). Viven en `data/etiquetas.json`, HERMANO de `reclasificaciones.json`. `ponerMarca`
FUSIONA: dimensiones independientes y la ausencia es «sin asignar» visible, jamás default. La vista
separa la BASE (intacta) de la VISTA (subconjunto): filtrar no reduce la deuda ni mueve la
categoría. En la app, casilla y selector viajan juntos y el plan guarda el ESTADO DESEADO entero
por fila aceptada (el guardar re-deriva el MISMO plan; el token cierra). El rol «adicional» NO
atribuye nada y la columna de titular del export se DESCARTA (`ingesta-adaptador.mjs`): la
atribución AUTOMÁTICA es follow-up; la pantalla NO lo es. → recibo 0346 (archivo privado).

## La MEMORIA de lo ya confirmado: `memoria-categoria.mjs`
Preselecciona lo que el capitán YA confirmó y JAMÁS escribe (`entrenarMemoria`/`sugerir`): sólo
texto, el lado es un GUARD (no rasgo), abstención NOMBRADA. La sugerencia se ACOTA al menú
(`sugerenciaDelMenu`; una `solo_override` no se sugiere). Lo automático es una REGLA que el capitán
aprueba (`propuestas.mjs`); única excepción, el CFO la aplica solo con cinco confirmaciones sin
corregir y se deshace (FC-Entry 064). → `scripts/lib/memoria-categoria.mjs`; `scripts/lib/propuestas.mjs`.

## La BODA: una categoría de override que NO se suma con su tabla
`gasto.boda` es `solo_override` (0 movimientos dicen «boda»; una regla de texto sería ruido); se
marca en lote con `reclasificar --marcar` (`sh ops/categorias.sh boda`). Ledger y `boda_pago` son
DOS preguntas y ningún consumidor las combina (`lib/boda-ledger.mjs` lo mide y avisa). → recibo 0243 (archivo privado).

## Una regla puede GANAR y no ALCANZAR: el guard de ambigüedad
`retiro` nombra dos cosas opuestas; `categorizar()` es substring-primer-match-gana, así que la
regla se quedaba con las dos. `lib/ambiguedad-categoria.mjs` DETECTA que la evidencia no alcanza y
frena con motivo (`ambiguo:<cat>/<regla>`): PENDIENTE ≠ SIN REGLA; el match ambiguo FRENA ahí (no
se sigue buscando). → recibo 0123 (archivo privado).

## El PUENTE a beancount: Fava es la SUPERFICIE, jamás el modelo
`exportar-beancount.mjs` abre el ledger `readOnly` (una sola dirección). Adoptar beancount como
modelo se MIDIÓ y DESCARTÓ (afloja cada garantía cara). `option "tolerance_multiplier" "0"` es
LOAD-BEARING. Lo que no cruza se cuenta; NO CLASIFICA (la contraparte es `Equity:SinContraparte`).
El archivo exportado no puede acabar en un commit (`permisoDeSalida` + `O_NOFOLLOW`). →
recibo 0156 (archivo privado).
