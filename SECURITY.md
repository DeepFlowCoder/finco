# Seguridad

finco corre en tu Mac, guarda todo en un archivo local y no manda tus datos a ningún servidor de finco. Hacia Anthropic sólo sale, si preguntas al CFO, el sobre del asesor y lo que tú escribes en la pregunta. Aun así,
un defecto puede exponer datos financieros: una ruta de la app local que responda a quien no debe, un
archivo con datos reales que llegue a este repositorio público, una dependencia del instalador.

## Cómo reportar una vulnerabilidad

**No abras un issue público.** Usa el reporte privado de GitHub:
[Reportar una vulnerabilidad](https://github.com/DeepFlowCoder/finco/security/advisories/new)
(pestaña *Security* › *Report a vulnerability*). Solo el mantenedor lo ve.

Incluye qué versión, qué pasos reproducen el problema y qué dato quedaría expuesto, **sin** pegar datos
reales: describe su forma, no su valor.

## Si subiste datos reales por error

Dilo por el mismo reporte privado, aunque ya hayas borrado el comentario o el commit: en un repositorio
público lo publicado puede haberse copiado. El mantenedor decide con tu ayuda qué hay que reescribir o
rotar. Nunca «arregles» el problema subiendo un segundo commit que lo menciona con el valor.

## Qué esperar

El mantenedor acusa recibo del reporte y te dice si lo considera una vulnerabilidad. Cuando hay una
corrección se publica en una versión nueva y las notas lo mencionan sin los datos del reporte. finco es un
proyecto personal sin garantía (licencia MIT): no hay plazos comprometidos.
