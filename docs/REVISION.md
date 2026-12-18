# Revisión técnica de la versión de portfolio

[Resumen del proyecto](../README.md) · [Fases pendientes](../ROADMAP.md)

Se revisó el código de la rama del CRM a partir de `e116a9b`. El alcance incluye catálogo, tienda, panel, estilos de pantalla e impresión, API, persistencia, configuración y pruebas. Las comprobaciones usan datos ficticios. Esta revisión interna no certifica seguridad, accesibilidad ni cumplimiento legal para producción.

## Ampliación de compra sobre `388be3e`

La [guía de pagos](PAGOS.md) recoge los límites y la verificación externa pendiente. Se revisaron las entradas públicas, la consulta privada del CRM, el cálculo de las líneas y las transiciones de pago y entrega. Las pruebas reproducen importes alterados, firmas inválidas, eventos repetidos, rechazos, reembolsos, revisiones obsoletas y pérdidas de conexión. El servidor compara el origen del navegador con el retorno configurado en Stripe para que el comprador conserve el acceso al volver.

## Hallazgos corregidos

| Problema observado | Cambio | Cómo comprobarlo |
| --- | --- | --- |
| La API devolvía éxito tras ignorar un envío con la misma clave y datos distintos. | La primera alta devuelve 201. Un reintento idéntico devuelve 200 y un conflicto devuelve 409. | Repetir un envío, cambiar el mensaje y comprobar que la ficha original permanece intacta. |
| Otra pestaña mantenía visible una ficha después de cerrar sesión. Una pantalla inactiva podía conservar datos pasadas ocho horas. | El CRM propaga el cierre entre pestañas, limpia los datos del panel y usa el tiempo de sesión restante del servidor para bloquear la pantalla. | Abrir dos pestañas y cerrar sesión en una. Adelantar el reloj del navegador en una sesión nueva. |
| El menú móvil se abría pero Tab saltaba el primer enlace. | Se ajustó el orden de los controles y Escape devuelve el foco al botón. | Recorrer el menú con Enter, Tab y Escape. |
| El navegador aceptaba cero para una venta ganada y el servidor lo rechazaba. | El mínimo del campo refleja el estado de la ficha. El servidor sigue validando los importes. | Cambiar a Presupuestada o Ganada y probar cero y un importe positivo. |
| Faltaban pruebas repetibles del recorrido y de la persistencia tras reiniciar. | Se añadieron pruebas de disco temporal y de navegador con bases aisladas. | Ejecutar las dos baterías descritas en el README. |

## Decisiones y límites

- **Catálogo.** El servidor calcula la estimación y descarta importes comerciales del formulario público. El historial conserva la estimación, pero depende de identificadores y posiciones del catálogo actual.
- **Datos.** Las modificaciones y sus notas se guardan en una transacción. La revisión de la ficha evita sobrescribir una edición concurrente. La clave de reintento se conserva mientras el mismo formulario siga abierto.
- **Privacidad.** El CRM requiere una sesión para leer o cambiar fichas. El acceso sigue siendo compartido. El correo agrupa solicitudes, sin verificar la identidad del remitente.
- **Escala.** El panel carga la lista completa y filtra en el navegador. El servidor usa una instancia de SQLite y sesiones en memoria.
- **Cobertura.** Las pruebas de navegador comprueban el contenido imprimible y los controles principales en Chromium. Quedan pendientes otras tecnologías de asistencia, navegadores y pruebas de restauración.

La siguiente prioridad es poder recuperar la información y migrar el esquema antes de introducir cuentas individuales o versiones de presupuesto.

## Inventario sobre `4a4f626`

La actualización incorpora el esquema 1 de SQLite y tablas de saldos, reservas, compras y movimientos. Se generó una base temporal con el servidor de `4a4f626`, una solicitud y un pedido pagado en el simulador. Tras dos arranques con la actualización se compararon las filas de las cinco tablas existentes. Se conservaron los datos, las 25 variantes se inicializaron bajo pedido y las comprobaciones de integridad y claves ajenas de SQLite pasaron sin incidencias.

[Las pruebas de inventario](../inventory.test.js) cubren dos compras simultáneas de la última unidad, la reversión de un carrito incompleto, reintentos, cancelaciones, reembolsos, recepciones parciales, costes, caducidad y reinicio. El recorrido en Chromium comprueba la limpieza de datos entre pestañas, la exportación filtrada y el acceso al pedido desde la reserva. La [guía del almacén](ALMACEN.md) detalla las limitaciones operativas.
