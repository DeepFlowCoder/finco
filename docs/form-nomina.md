# Formulario de nómina — plantilla imprimible

<!-- GENERADO por scripts/lib/formulario-nomina.mjs. No se edita a mano:
     `node scripts/onboarding-formulario.mjs --plantilla docs/form-nomina.md`. -->

Espejo en papel del formulario de teléfono (SPEC-PL§N1). Las dos superficies salen de la
misma tabla de preguntas, así que preguntan lo mismo. Esta existe para el caso en que la
pantalla estorba: preguntar en la mesa, con un lápiz, sin encender ningún receptor.

Lo capturado acá lo transcribe el capitán con `ops/perfil.sh` (o `ops/formulario.sh`). La
fuente es `declarado`: es la palabra de una persona, se REGISTRA y **no** verifica. Con el
recibo de nómina al lado, el mismo campo se repite con `--fuente recibo-nomina`, que sí
verifica.

**Vacío = “no lo dijo”.** Un campo en blanco queda AUSENTE en el modelo, nunca en cero.

## 1 · Tu sueldo

Lo único obligatorio son las dos primeras. Lo demás, si no lo sabes de memoria, déjalo en blanco: en blanco queda como “no lo dijo”, nunca como cero.

- El monto que vas a poner abajo… **(obligatorio)**
  - [ ] Es lo que me DEPOSITAN (ya con los descuentos)
  - [ ] Es lo que dice mi contrato, ANTES de descuentos
- ¿Cuánto es al mes? **(obligatorio)**
  - _Sólo el número, sin signo de pesos_
  - `____________________`
- ¿Cada cuándo te pagan?
  - [ ] Cada quincena (dos veces al mes)
  - [ ] Una vez al mes
- ¿Qué día del mes te pagan?
  - _Un número del 1 al 31. Si te pagan por quincena, el PRIMERO de los dos_
  - `____________________`
- Si te pagan por quincena, ¿cuál es el segundo día?
  - _Déjalo en blanco si te pagan una sola vez al mes_
  - `____________________`
- ¿Cuándo entraste a trabajar ahí?
  - `____________________`
- ¿Cuántos días de aguinaldo te dan?
  - _Por ley son 15_
  - `____________________`
- ¿Cuántos días de vacaciones tienes al año?
  - `____________________`
- Prima vacacional (%)
  - _Por ley es 25_
  - `____________________`

## 2 · Fondo de ahorro y otras prestaciones

Un bloque por prestación. Sáltate esta parte si no tienes ninguna, y deja en blanco los bloques que te sobren.

### Prestación 1

- ¿Cuál es?
  - [ ] Fondo de ahorro
  - [ ] Vales / despensa
  - [ ] Prima vacacional
  - [ ] Bono
- ¿Qué pasa con ese dinero?
  - [ ] Me lo depositan y lo puedo gastar
  - [ ] Se va a una cuenta de ahorro (no lo gasto)
  - [ ] Me lo dan en vales o despensa (gasto menos de mi sueldo)
  - [ ] Existe, pero todavía no lo tengo
- ¿De cuánto es?
  - _Si es un monto fijo. Si son porcentajes, usa las dos casillas de abajo_
  - `____________________`
- ¿Qué % aportas tú?
  - _Ej: 6.5_
  - `____________________`
- ¿Qué % aporta la empresa?
  - `____________________`
- ¿Cada cuándo te lo dan o te lo descuentan?
  - [ ] Cada quincena (dos veces al mes)
  - [ ] Cada mes
  - [ ] Una vez al año
- ¿Desde qué mes cuenta?
  - _Obligatorio si escogiste “vales o despensa”_
  - `____________________`
- ¿A qué cuenta se va?
  - _Obligatorio si escogiste “se va a una cuenta de ahorro”_
  - `____________________`
- En el sueldo que pusiste arriba, ¿ya te descontaron lo que aportas al fondo?
  - [ ] Sí, al monto de arriba ya se lo descontaron
  - [ ] No, todavía no se lo descuentan
- ¿En qué meses lo puedes sacar?
  - _Marca TODOS los que apliquen. Si lo puedes sacar dos veces al año, marca los dos meses, sean cuales sean. Sólo si es un dinero que se acumula (como el fondo de ahorro)_
  - [ ] Enero
  - [ ] Febrero
  - [ ] Marzo
  - [ ] Abril
  - [ ] Mayo
  - [ ] Junio
  - [ ] Julio
  - [ ] Agosto
  - [ ] Septiembre
  - [ ] Octubre
  - [ ] Noviembre
  - [ ] Diciembre
- ¿Hay alguna otra condición para sacarlo?
  - _Ej: sólo al salir de la empresa, o sólo martes y jueves_
  - `____________________`

### Prestación 2

- ¿Cuál es?
  - [ ] Fondo de ahorro
  - [ ] Vales / despensa
  - [ ] Prima vacacional
  - [ ] Bono
- ¿Qué pasa con ese dinero?
  - [ ] Me lo depositan y lo puedo gastar
  - [ ] Se va a una cuenta de ahorro (no lo gasto)
  - [ ] Me lo dan en vales o despensa (gasto menos de mi sueldo)
  - [ ] Existe, pero todavía no lo tengo
- ¿De cuánto es?
  - _Si es un monto fijo. Si son porcentajes, usa las dos casillas de abajo_
  - `____________________`
- ¿Qué % aportas tú?
  - _Ej: 6.5_
  - `____________________`
- ¿Qué % aporta la empresa?
  - `____________________`
- ¿Cada cuándo te lo dan o te lo descuentan?
  - [ ] Cada quincena (dos veces al mes)
  - [ ] Cada mes
  - [ ] Una vez al año
- ¿Desde qué mes cuenta?
  - _Obligatorio si escogiste “vales o despensa”_
  - `____________________`
- ¿A qué cuenta se va?
  - _Obligatorio si escogiste “se va a una cuenta de ahorro”_
  - `____________________`
- En el sueldo que pusiste arriba, ¿ya te descontaron lo que aportas al fondo?
  - [ ] Sí, al monto de arriba ya se lo descontaron
  - [ ] No, todavía no se lo descuentan
- ¿En qué meses lo puedes sacar?
  - _Marca TODOS los que apliquen. Si lo puedes sacar dos veces al año, marca los dos meses, sean cuales sean. Sólo si es un dinero que se acumula (como el fondo de ahorro)_
  - [ ] Enero
  - [ ] Febrero
  - [ ] Marzo
  - [ ] Abril
  - [ ] Mayo
  - [ ] Junio
  - [ ] Julio
  - [ ] Agosto
  - [ ] Septiembre
  - [ ] Octubre
  - [ ] Noviembre
  - [ ] Diciembre
- ¿Hay alguna otra condición para sacarlo?
  - _Ej: sólo al salir de la empresa, o sólo martes y jueves_
  - `____________________`

### Prestación 3

- ¿Cuál es?
  - [ ] Fondo de ahorro
  - [ ] Vales / despensa
  - [ ] Prima vacacional
  - [ ] Bono
- ¿Qué pasa con ese dinero?
  - [ ] Me lo depositan y lo puedo gastar
  - [ ] Se va a una cuenta de ahorro (no lo gasto)
  - [ ] Me lo dan en vales o despensa (gasto menos de mi sueldo)
  - [ ] Existe, pero todavía no lo tengo
- ¿De cuánto es?
  - _Si es un monto fijo. Si son porcentajes, usa las dos casillas de abajo_
  - `____________________`
- ¿Qué % aportas tú?
  - _Ej: 6.5_
  - `____________________`
- ¿Qué % aporta la empresa?
  - `____________________`
- ¿Cada cuándo te lo dan o te lo descuentan?
  - [ ] Cada quincena (dos veces al mes)
  - [ ] Cada mes
  - [ ] Una vez al año
- ¿Desde qué mes cuenta?
  - _Obligatorio si escogiste “vales o despensa”_
  - `____________________`
- ¿A qué cuenta se va?
  - _Obligatorio si escogiste “se va a una cuenta de ahorro”_
  - `____________________`
- En el sueldo que pusiste arriba, ¿ya te descontaron lo que aportas al fondo?
  - [ ] Sí, al monto de arriba ya se lo descontaron
  - [ ] No, todavía no se lo descuentan
- ¿En qué meses lo puedes sacar?
  - _Marca TODOS los que apliquen. Si lo puedes sacar dos veces al año, marca los dos meses, sean cuales sean. Sólo si es un dinero que se acumula (como el fondo de ahorro)_
  - [ ] Enero
  - [ ] Febrero
  - [ ] Marzo
  - [ ] Abril
  - [ ] Mayo
  - [ ] Junio
  - [ ] Julio
  - [ ] Agosto
  - [ ] Septiembre
  - [ ] Octubre
  - [ ] Noviembre
  - [ ] Diciembre
- ¿Hay alguna otra condición para sacarlo?
  - _Ej: sólo al salir de la empresa, o sólo martes y jueves_
  - `____________________`

### Prestación 4

- ¿Cuál es?
  - [ ] Fondo de ahorro
  - [ ] Vales / despensa
  - [ ] Prima vacacional
  - [ ] Bono
- ¿Qué pasa con ese dinero?
  - [ ] Me lo depositan y lo puedo gastar
  - [ ] Se va a una cuenta de ahorro (no lo gasto)
  - [ ] Me lo dan en vales o despensa (gasto menos de mi sueldo)
  - [ ] Existe, pero todavía no lo tengo
- ¿De cuánto es?
  - _Si es un monto fijo. Si son porcentajes, usa las dos casillas de abajo_
  - `____________________`
- ¿Qué % aportas tú?
  - _Ej: 6.5_
  - `____________________`
- ¿Qué % aporta la empresa?
  - `____________________`
- ¿Cada cuándo te lo dan o te lo descuentan?
  - [ ] Cada quincena (dos veces al mes)
  - [ ] Cada mes
  - [ ] Una vez al año
- ¿Desde qué mes cuenta?
  - _Obligatorio si escogiste “vales o despensa”_
  - `____________________`
- ¿A qué cuenta se va?
  - _Obligatorio si escogiste “se va a una cuenta de ahorro”_
  - `____________________`
- En el sueldo que pusiste arriba, ¿ya te descontaron lo que aportas al fondo?
  - [ ] Sí, al monto de arriba ya se lo descontaron
  - [ ] No, todavía no se lo descuentan
- ¿En qué meses lo puedes sacar?
  - _Marca TODOS los que apliquen. Si lo puedes sacar dos veces al año, marca los dos meses, sean cuales sean. Sólo si es un dinero que se acumula (como el fondo de ahorro)_
  - [ ] Enero
  - [ ] Febrero
  - [ ] Marzo
  - [ ] Abril
  - [ ] Mayo
  - [ ] Junio
  - [ ] Julio
  - [ ] Agosto
  - [ ] Septiembre
  - [ ] Octubre
  - [ ] Noviembre
  - [ ] Diciembre
- ¿Hay alguna otra condición para sacarlo?
  - _Ej: sólo al salir de la empresa, o sólo martes y jueves_
  - `____________________`

## 3 · Tarjetas y créditos

Una por bloque. Deja en blanco los que no uses.

### Tarjeta 1

- ¿Cómo le dices?
  - _Ej: mi Banamex azul_
  - `____________________`
- ¿De qué banco es?
  - `____________________`
- ¿Cuánto debes hoy?
  - _Sólo el número, sin signo_
  - `____________________`
- ¿Cuál es tu límite?
  - `____________________`
- Tasa de interés anual (%)
  - _Viene en tu estado de cuenta_
  - `____________________`
- ¿Qué día corta?
  - `____________________`
- ¿Qué día se paga?
  - `____________________`
- ¿Tienes compras a meses?
  - _Escríbelo como te acuerdes_
  - `____________________`

### Tarjeta 2

- ¿Cómo le dices?
  - _Ej: mi Banamex azul_
  - `____________________`
- ¿De qué banco es?
  - `____________________`
- ¿Cuánto debes hoy?
  - _Sólo el número, sin signo_
  - `____________________`
- ¿Cuál es tu límite?
  - `____________________`
- Tasa de interés anual (%)
  - _Viene en tu estado de cuenta_
  - `____________________`
- ¿Qué día corta?
  - `____________________`
- ¿Qué día se paga?
  - `____________________`
- ¿Tienes compras a meses?
  - _Escríbelo como te acuerdes_
  - `____________________`

### Tarjeta 3

- ¿Cómo le dices?
  - _Ej: mi Banamex azul_
  - `____________________`
- ¿De qué banco es?
  - `____________________`
- ¿Cuánto debes hoy?
  - _Sólo el número, sin signo_
  - `____________________`
- ¿Cuál es tu límite?
  - `____________________`
- Tasa de interés anual (%)
  - _Viene en tu estado de cuenta_
  - `____________________`
- ¿Qué día corta?
  - `____________________`
- ¿Qué día se paga?
  - `____________________`
- ¿Tienes compras a meses?
  - _Escríbelo como te acuerdes_
  - `____________________`

## 4 · Gastos fijos de cada mes

Lo que sale todos los meses por un monto que ya sabes. Uno por bloque; deja en blanco los que sobren.

**¿Se te olvida alguno? Suele haber:**

- suscripciones que se cobran solas
- gimnasio o mensualidad médica
- teléfono, internet, cable
- renta o hipoteca, mantenimiento o condominio
- manutención de dependientes
- luz, agua, gas
- colegiaturas y cursos
- seguros (auto, gastos médicos, vida)
- ahorro o plan de retiro (PPR, aportaciones voluntarias)

### Gasto fijo 1

- ¿Qué es?
  - _Ej: colegiatura de Ana, plan de retiro, luz_
  - `____________________`
- ¿Cuánto es al mes?
  - _Sólo el número, sin signo de pesos_
  - `____________________`
- ¿Qué pasa con ese dinero?
  - [ ] Se gasta: sale y ya no vuelve (renta, colegiatura, manutención)
  - [ ] Se ahorra: sale de la cuenta pero sigue siendo mío (plan de retiro, ahorro)
- Si se ahorra, ¿a qué cuenta se va?
  - _Obligatorio si escogiste “se ahorra”. Si la cuenta no está en la lista, avísale a quien te pasó este enlace: hay que darla de alta antes_
  - `____________________`
- ¿Hasta cuándo lo vas a estar pagando?
  - _Si no se acaba nunca (como la renta o la luz), marca la casilla_
  - [ ] No se acaba: lo voy a seguir pagando siempre
  - o el mes en que termina: `______ / 20__`

### Gasto fijo 2

- ¿Qué es?
  - _Ej: colegiatura de Ana, plan de retiro, luz_
  - `____________________`
- ¿Cuánto es al mes?
  - _Sólo el número, sin signo de pesos_
  - `____________________`
- ¿Qué pasa con ese dinero?
  - [ ] Se gasta: sale y ya no vuelve (renta, colegiatura, manutención)
  - [ ] Se ahorra: sale de la cuenta pero sigue siendo mío (plan de retiro, ahorro)
- Si se ahorra, ¿a qué cuenta se va?
  - _Obligatorio si escogiste “se ahorra”. Si la cuenta no está en la lista, avísale a quien te pasó este enlace: hay que darla de alta antes_
  - `____________________`
- ¿Hasta cuándo lo vas a estar pagando?
  - _Si no se acaba nunca (como la renta o la luz), marca la casilla_
  - [ ] No se acaba: lo voy a seguir pagando siempre
  - o el mes en que termina: `______ / 20__`

### Gasto fijo 3

- ¿Qué es?
  - _Ej: colegiatura de Ana, plan de retiro, luz_
  - `____________________`
- ¿Cuánto es al mes?
  - _Sólo el número, sin signo de pesos_
  - `____________________`
- ¿Qué pasa con ese dinero?
  - [ ] Se gasta: sale y ya no vuelve (renta, colegiatura, manutención)
  - [ ] Se ahorra: sale de la cuenta pero sigue siendo mío (plan de retiro, ahorro)
- Si se ahorra, ¿a qué cuenta se va?
  - _Obligatorio si escogiste “se ahorra”. Si la cuenta no está en la lista, avísale a quien te pasó este enlace: hay que darla de alta antes_
  - `____________________`
- ¿Hasta cuándo lo vas a estar pagando?
  - _Si no se acaba nunca (como la renta o la luz), marca la casilla_
  - [ ] No se acaba: lo voy a seguir pagando siempre
  - o el mes en que termina: `______ / 20__`

### Gasto fijo 4

- ¿Qué es?
  - _Ej: colegiatura de Ana, plan de retiro, luz_
  - `____________________`
- ¿Cuánto es al mes?
  - _Sólo el número, sin signo de pesos_
  - `____________________`
- ¿Qué pasa con ese dinero?
  - [ ] Se gasta: sale y ya no vuelve (renta, colegiatura, manutención)
  - [ ] Se ahorra: sale de la cuenta pero sigue siendo mío (plan de retiro, ahorro)
- Si se ahorra, ¿a qué cuenta se va?
  - _Obligatorio si escogiste “se ahorra”. Si la cuenta no está en la lista, avísale a quien te pasó este enlace: hay que darla de alta antes_
  - `____________________`
- ¿Hasta cuándo lo vas a estar pagando?
  - _Si no se acaba nunca (como la renta o la luz), marca la casilla_
  - [ ] No se acaba: lo voy a seguir pagando siempre
  - o el mes en que termina: `______ / 20__`

### Gasto fijo 5

- ¿Qué es?
  - _Ej: colegiatura de Ana, plan de retiro, luz_
  - `____________________`
- ¿Cuánto es al mes?
  - _Sólo el número, sin signo de pesos_
  - `____________________`
- ¿Qué pasa con ese dinero?
  - [ ] Se gasta: sale y ya no vuelve (renta, colegiatura, manutención)
  - [ ] Se ahorra: sale de la cuenta pero sigue siendo mío (plan de retiro, ahorro)
- Si se ahorra, ¿a qué cuenta se va?
  - _Obligatorio si escogiste “se ahorra”. Si la cuenta no está en la lista, avísale a quien te pasó este enlace: hay que darla de alta antes_
  - `____________________`
- ¿Hasta cuándo lo vas a estar pagando?
  - _Si no se acaba nunca (como la renta o la luz), marca la casilla_
  - [ ] No se acaba: lo voy a seguir pagando siempre
  - o el mes en que termina: `______ / 20__`

### Gasto fijo 6

- ¿Qué es?
  - _Ej: colegiatura de Ana, plan de retiro, luz_
  - `____________________`
- ¿Cuánto es al mes?
  - _Sólo el número, sin signo de pesos_
  - `____________________`
- ¿Qué pasa con ese dinero?
  - [ ] Se gasta: sale y ya no vuelve (renta, colegiatura, manutención)
  - [ ] Se ahorra: sale de la cuenta pero sigue siendo mío (plan de retiro, ahorro)
- Si se ahorra, ¿a qué cuenta se va?
  - _Obligatorio si escogiste “se ahorra”. Si la cuenta no está en la lista, avísale a quien te pasó este enlace: hay que darla de alta antes_
  - `____________________`
- ¿Hasta cuándo lo vas a estar pagando?
  - _Si no se acaba nunca (como la renta o la luz), marca la casilla_
  - [ ] No se acaba: lo voy a seguir pagando siempre
  - o el mes en que termina: `______ / 20__`

## 5 · Compromisos con fecha

Cosas que se pagan hasta una fecha y después se acaban, o que tienen un día marcado: una boda, un terreno, la tenencia. Uno por bloque.

### Compromiso 1

- ¿Cómo le dices?
  - _Ej: terreno, boda_
  - `____________________`
- ¿Qué es?
  - _Una línea, con tus palabras_
  - `____________________`
- ¿Para cuándo?
  - _El mes en que se acaba o en que cae. Si es algo que no termina, marca la casilla_
  - [ ] No se acaba: lo voy a seguir pagando siempre
  - o el mes en que termina: `______ / 20__`

### Compromiso 2

- ¿Cómo le dices?
  - _Ej: terreno, boda_
  - `____________________`
- ¿Qué es?
  - _Una línea, con tus palabras_
  - `____________________`
- ¿Para cuándo?
  - _El mes en que se acaba o en que cae. Si es algo que no termina, marca la casilla_
  - [ ] No se acaba: lo voy a seguir pagando siempre
  - o el mes en que termina: `______ / 20__`

### Compromiso 3

- ¿Cómo le dices?
  - _Ej: terreno, boda_
  - `____________________`
- ¿Qué es?
  - _Una línea, con tus palabras_
  - `____________________`
- ¿Para cuándo?
  - _El mes en que se acaba o en que cae. Si es algo que no termina, marca la casilla_
  - [ ] No se acaba: lo voy a seguir pagando siempre
  - o el mes en que termina: `______ / 20__`

## Lo que este formulario NO pregunta, y por qué

- `gasto_fijo.dia_pago` — no se pregunta todavía: el día de pago de un gasto fijo entra por `set-gasto-fijo --dia-pago` (ops/gasto.sh) o leído del contrato (SPEC-finanzas§documentos).
- `gasto_fijo.periodicidad` — este formulario registra gastos mensuales; los apartados del año se declaran por set-gasto-fijo --periodicidad anual (D-R3).
- `gasto_fijo.mes_de_pago` — el mes anual exige su periodicidad en el mismo acto: set-gasto-fijo --mes-de-pago (D-R3); aquí sólo se preguntan gastos mensuales.
- `ingreso.pct_destinado_aguinaldo` — es una DECISIÓN del hogar (qué parte del aguinaldo va al préstamo), no un hecho que ella tenga. La toma el capitán por ops/perfil.sh.
- `prestacion.titular` — no se pregunta: se DERIVA de la etiqueta del ingreso de este mismo envío. Pedirle que teclee una etiqueta que ya tiene que existir es una trampa fail-closed en su teléfono.
- `tarjeta.titular` — no se pregunta: se DERIVA de la etiqueta del ingreso de este mismo envío — la tarjeta es de quien llena el formulario.
- `tarjeta.cat` — no se pregunta: el CAT no se contesta de memoria. Este formulario escribe con fuente `declarado` y el CAT sólo entra desde el estado de cuenta o el contrato (ops/verificar.sh, señalar).
- `tarjeta.pago_minimo` — no se pregunta: el pago mínimo es de cada corte y sólo lo confirma el estado de cuenta. Este formulario escribe con fuente `declarado`; el mínimo entra desde el estado (ops/verificar.sh).

