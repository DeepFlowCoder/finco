# Hogar de oro — hoja de derivación sintética

Todo aquí es inventado. La hoja numérica congelada es `hoja.json`; `sembrar.mjs` sólo aporta
entradas. La prueba `scripts/lib/hogar-de-oro.test.mjs` coteja esa hoja con el armado real
`leerTableroHogar` y con una cuenta ingenua independiente. No se bendice la salida del motor.
Si cambia una cifra esperada, cambia esta hoja en el mismo PR y explica la razón en su recibo.

Los importes son **centavos enteros**. `R(x)` significa redondear al entero más próximo,
con mitades hacia arriba para estas cantidades positivas. La hoja se calculó por división entera
(`R(n/d) = (2n+d) // (2d)`), sin importar módulos de cálculo del proyecto. La cuenta independiente
de amortización en la prueba usa `BigInt`, intereses separados del saldo y columnas fijas;
no importa las tasas, el orden ni el redondeo del motor y nunca reescribe esta hoja.

## Entradas y composición

Hoy fijo: **6 oct 2026**. Un ingreso mensual de **1000000**, pagado los días **10 y 25**.
Tres meses completos idénticos: julio, agosto y septiembre. En cada uno:

| Concepto sintético | Cubeta | Centavos |
|---|---|---:|
| Renta | necesario | 300000 |
| Farmacia | necesario | 100000 |
| Cine | discrecional | 200100 |
| Compras | mixto | 100000 |
| QZW, sin regla | sin categoría | 80000 |
| Interés cobrado | deuda | 20000 |
| Pago recibido | mecánica, abono | 800100 |

Los cargos suman **800100** y el pago los compensa: no cambia el saldo del estado.
Los abonos de mecánica no son ingreso del hogar ni gasto. Los tres meses iguales hacen que
el promedio sea cada una de esas cubetas, sin redondeos ni meses flojos.

El gasto anual inventado de **30000**, en diciembre, exige tres aportaciones contando octubre:
`30000 / 3 = 10000` al mes. No hay metas. La cuenta de gasto, verificada hoy, tiene **40000**;
es el piso de caja y no es un ingreso adicional ni cambia el tope histórico.

Deudas al empezar: Alfa **500003** al **36 % anual**, Beta **300007** al **24 % anual** y Familiar
**200000** al **0 %**, marcada prioritaria, a diez meses. Total: **1000010**.
Mensualidad del préstamo: `200000 / 10 = 20000`. Las tarjetas tienen diferido **medido en cero**;
no se supone que falte ni se añade un tramo MSI.

## Presupuesto y variantes

Sean `M` el porcentaje necesario de mixto y `S` el de sin categoría:

```
necesario = 400000 + 100000*M/100 + 80000*S/100 + 20000
libre = 200100 + 100000*(100-M)/100 + 80000*(100-S)/100
tope = R(libre * nivel/100)           nivel = 100, 60, 30
a_deuda = 1000000 - necesario - tope - 10000
abono recomendado = a_deuda - 20000
centro diario mensual = R((tope - 10000)/31)
rango mensual = [R(centro*85/100), R(centro*115/100)]
```

`hoja.json` fija las variantes **50/50, 20/80, 80/20, 0/100 y 100/0**, los tres niveles y ambos
órdenes. La prueba separa la ausencia de declaración de un 50/50 explícito: mismo importe,
distinta procedencia. Las cubetas mixto y sin categoría son diferentes para que invertir
cualquiera de los porcentajes produzca un fallo observable.

Ejemplo 50/50 moderado: necesario **510000**, libre **290100**, tope **174060**,
a deuda **305940** y abono recomendado **285940**. La capacidad del nivel fijado es el abono,
mientras la cifra «A deudas al mes» incluye la mensualidad programada del préstamo.
El rango mensual parte de `R(164060/31) = 5292`: **4498 a 6086**.

Actividad provisional: cine **20010** el 2 oct, compras **10000** el 4 oct, QZW **8000** el 5 oct.
La ventana del último pago es **25 sep a 9 oct**; no hay gastos posteriores al 24 sep en el
mes cerrado. Quedan cuatro días contando hoy. Con 50/50:

```
gastado = 20010 + 10000/2 + 8000/2 = 29010
tope quincena = 174060/2 = 87030
apartado quincena = 10000/2 = 5000
antes de caja = 87030 - 29010 - 5000 = 53020
disponible = min(53020, 40000) = 40000
centro = R(40000/4) = 10000 → rango [8500, 11500]
```

Las columnas `diario` del JSON son `[mínimo, máximo]` mensuales; `quincena` es
`[antes de caja, disponible, mínimo diario, máximo diario]`. En el nivel agresivo manda
el presupuesto (menos que la caja); en los otros dos manda la caja. `recomendado` y
`alternativa` son `[interés total, meses]`, comenzando en noviembre de 2026.

## Amortización de las tres deudas

Cada mes capitaliza **3 %** en Alfa y **2 %** en Beta, redondeando por deuda. Familiar no genera
interés. El recomendado paga primero la mensualidad Familiar y reparte el abono entre
Alfa → Beta → Familiar. Al saldar una, el sobrante rueda ese mismo mes. La alternativa
reparte todo `a_deuda` entre Familiar → Alfa → Beta, sin programado adicional.

Las dos tablas `amortizacion_moderada` del JSON son noviembre, diciembre, enero y febrero.
Cada fila tiene estas columnas, siempre en orden Alfa, Beta, Familiar:

```
[interés Alfa, interés Beta, programado Familiar,
 abono Alfa, abono Beta, abono Familiar,
 saldo Alfa, saldo Beta, saldo Familiar]
```

En noviembre recomendado: intereses `R(500003*3/100)=15000` y `R(300007*2/100)=6000`.
Tras programado y abono quedan **229063, 306007 y 180000**. En diciembre el interés Alfa es
`R(229063*3/100)=6872`; Alfa recibe **235935**, y los **50005** restantes van a Beta ese mes.
En enero se salda Beta y **18576** ruedan a Familiar. En febrero sólo se pagan **101424** de
abono y **20000** programados; el abono mensual completo ya no es necesario.

| Resultado moderado 50/50 | Recomendado | Alternativa |
|---|---:|---:|
| Meses | 4 | 4 |
| Intereses | 39234 | 51723 |
| Programado total | 80000 | 0 |
| Abonado total | 959244 | 1051733 |
| Pagado total = principal + interés | 1039244 | 1051733 |
| Saldados Alfa / Beta / Familiar | dic / ene / feb | ene / feb / nov |

La prueba también compara calendarios e hitos de los otros niveles y porcentajes contra la
cuenta independiente. Una tasa ausente se prueba separadamente, detrás de una conocida y de
un préstamo al 0 % sin marca: **ausencia de tasa y tasa cero son cosas distintas**.

## Reproducir

`node --test scripts/lib/hogar-de-oro.test.mjs`

No hay una pantalla nueva ni cambios de producción. El recibo 0371 documenta la falsación
de los huecos S03, S12 y S16 y del orden con tasa desconocida S05 del plan aprobado.
