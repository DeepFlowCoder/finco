# decisions.md — canon append-only de finco

> **Ledger de decisiones ratificadas.** Append-only: una entry nunca se edita ni
> se renumera; una corrección se hace con una entry nueva que cita la anterior
> (`decisiones-anexo.test.mjs` lo niega).
>
> **Convención de acuñado:** el número de entry se acuña al commit, nunca en el
> borrador, y cada GO del titular del proyecto lleva UNA entry en el PR que lo aplica.

<!-- Las entries ratificadas se anexan debajo de esta línea, en orden. -->

## FC-Entry 084 — finco vive en este repositorio público; el canon anterior está archivado

**Ratifica:** que el trabajo diario de finco pasa a este repositorio, público y sin los datos de quien lo
usa, y que el repositorio de donde salió queda archivado y privado.

1. **El canon anterior no se copia.** Las entries `FC-Entry 001` a `FC-Entry 083`, los recibos
   `0001` a `0482` y las specs viven en el repositorio de origen (`finanzas-control`), archivado y
   privado con toda su historia. Las reglas de `AGENTS.md` y `docs/agentes/` citan esos archivos como
   «archivo privado»: la regla se sostiene sola.
2. **La numeración sigue.** La primera entry de aquí es la siguiente a la última archivada, y
   `receipts/registro/INICIO` hace que el primer recibo sea el que sigue a `0482`.
3. **Lo medido sobre datos reales no se versiona.** Se anota en la Mac de quien lo mide, en una carpeta que
   git ignora; ni un archivo rastreado, ni un recibo, ni un PR, ni un commit lo llevan. El pre-push y el
   check `pr-texto` son el piso mecánico.
