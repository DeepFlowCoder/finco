# receipts/

Aquí van los recibos: la prueba de que algo se verificó, un archivo `NNNN-<slug>.md` por entrega.

Este repositorio nació **sin recibos**: los anteriores quedaron en el repo de origen, archivado y privado, y
las reglas los citan como «recibo NNNN (archivo privado)». `registro/INICIO` guarda el último número que
tenía ese registro; el primer recibo de aquí es el siguiente.

- El número no se teclea: `node scripts/recibo.mjs nuevo <slug>` lo deriva, crea el recibo y su marcador
  `registro/NNNN` en un solo acto. `siguiente` y `auditar` completan el comando.
- Un recibo dice qué se verificó y con qué fixture sintética. **Nunca** lleva una medida sobre datos reales:
  esas se anotan en tu Mac, en una carpeta que git ignora (ver `AGENTS.md`).
