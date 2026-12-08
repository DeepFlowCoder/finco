#!/bin/sh
# finco.app no trae git. Sin él, el /usr/bin/git de una Mac sin herramientas de Apple abre un diálogo de
# instalación; este programa, que el PATH del paquete encuentra primero, contesta que no hay repositorio.
exit 128
