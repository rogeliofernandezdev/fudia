# Corrección del bucle de introducción

La versión entregada fue rechazada: repetía la introducción y el chatbot. Las
comprobaciones de códec y duración no detectaban el contenido incorrecto.

Remotion utiliza `composition.props` como propiedades resueltas. El render por
fragmentos conservaba la composición del video completo y solo cambiaba
`inputProps`; cada fragmento empezaba nuevamente por la primera escena.

Se corrigió el render para resolver una composición nueva por cada escena local.
Se cambió la versión de la clave de caché para no reutilizar fragmentos defectuosos.
La prueba `scripts/test-scene-render.ts` verifica las propiedades resueltas y
genera un MP4 corto de cocina antes de repetir el comercial completo.

La corrección aún requiere ejecución y revisión de fotogramas del MP4 final,
incluyendo cocina, caja y la venta pagada. No se considera terminado el video.

El acceso a herramientas volvió a funcionar después del bloqueo temporal por
créditos. Se ejecutó el piloto de cocina y se comprobó un fotograma decodificado
del MP4: contiene la comanda real y su narración correspondiente. La auditoría
del video anterior detectó correctamente `encoded_video_repeats_intro`.

La primera exportación corregida guardó introducción y asistente, pero falló al
abrir otra instancia de Chrome (timeout de conexión). El renderizador ahora
reutiliza un navegador y lo cierra en `finally`. Los fragmentos corregidos se
conservan en caché para reanudar la producción.

Estado operativo al bloqueo: el proceso de síntesis local de tutoriales está
temporalmente suspendido y registrado en `.cache/qwen/suspended-worker.json`.
El render anterior sin subtítulos también es defectuoso. No se deben registrar más pedidos
ni pagos. El único pedido de S/ 10 ya terminó y se verificó un solo pago ficticio.
