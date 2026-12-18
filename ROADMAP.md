# Roadmap de MIGA Estudio

**Estado actual · Portfolio de desarrollo en GitHub.** La demo se ejecuta en local y usa datos ficticios. El trabajo sigue en el repositorio. La fusión en `main` no supone un lanzamiento.

[Ver el proyecto y las capturas](README.md) · [Revisión técnica](docs/REVISION.md)

## 0. Base de portfolio · Completada

- [x] Configurador, simulador de medidas y solicitud de presupuesto.
- [x] CRM con historial, agenda, seguimiento de importes y presupuesto imprimible.
- [x] Persistencia en SQLite y separación entre el formulario y los datos del CRM.
- [x] Carrito persistente, importes calculados en servidor y pedidos con entrega, historial y reembolsos.
- [x] Simulador local e integración de Stripe Checkout en modo de prueba con [guía de verificación](docs/PAGOS.md). SDK probado con transporte simulado.
- [x] [Inventario y compras](docs/ALMACEN.md) con reservas por variante, reposición sugerida, costes netos, recepciones parciales, historial, filtros y CSV.
- [x] Pruebas reproducibles de la API y del recorrido en Chromium.

## 1. Recuperación de datos y evolución del esquema · Siguiente

**Riesgo actual.** La base usa la versión 1 del esquema. El inventario se añade en una transacción al abrir la base anterior. Quedan por automatizar las migraciones futuras y la recuperación ante fallos.

- [x] Introducir la versión del esquema y probar la actualización desde `4a4f626` con datos ficticios.
- [ ] Automatizar pruebas de migración entre versiones y de conciliación de saldos, reservas y pedidos.
- [ ] Añadir copia y restauración en un directorio aislado, con validación de integridad, permisos restrictivos y exclusión de Git.
- [ ] Simular una migración interrumpida y una copia dañada. Documentar cómo volver a la versión anterior.

**Cierre.** Restaurar en una instalación limpia, comprobar fichas, pedidos, existencias, movimientos, compras, eventos, notas, revisiones y totales, y demostrar que una restauración fallida deja intacta la base original.

## 2. Cuentas, permisos y privacidad

**Dependencia.** Las cuentas y la auditoría necesitan las migraciones de la fase 1.

- [ ] Sustituir la clave compartida por usuarios individuales. Separar permisos de consulta, edición y administración en el servidor.
- [ ] Incorporar altas y bajas, recuperación de acceso, revocación de sesiones y registro de quién cambió cada ficha.
- [ ] Probar exportación, rectificación y eliminación de datos de una persona, incluidas solicitudes vinculadas, notas y política de copias.
- [ ] Revisar límites de tráfico y protección frente a envíos automatizados en un entorno de prueba local.

**Cierre.** Cada rol supera las pruebas de acciones permitidas y denegadas. Al retirar una cuenta se bloquean todas sus sesiones. El ejercicio de eliminación no altera fichas ajenas.

## 3. Catálogo y presupuestos reproducibles

**Riesgo actual.** En los presupuestos se guarda el importe y se consultan el nombre, las medidas y el color del catálogo vigente. Los pedidos ya conservan una copia de sus líneas. Una edición futura podría cambiar una impresión antigua.

- [ ] Asignar identificadores estables a tejidos y variantes. Validar referencias, fotos, medidas y precios antes de guardar una edición.
- [ ] Conservar la configuración y las condiciones de cada versión de presupuesto, con fecha, vigencia, cantidades, IVA y transporte.
- [ ] Permitir convertir una consulta general en una propuesta, revisarla y marcar qué versión se acepta. Mantener el mensaje original.
- [ ] Generar y comprobar los PDF con nombres largos, importes decimales y varias piezas.

**Cierre.** Tras editar un precio y retirar un tejido, una oferta antigua conserva sus condiciones al reimprimirla. Los importes del PDF, la ficha y el panel concuerdan al céntimo.

## 4. Uso diario y calidad de la experiencia

Las pruebas de interfaz y accesibilidad pueden avanzar en paralelo con las fases anteriores.

- [ ] Mover búsquedas, filtros, agrupaciones y totales al servidor con paginación. Probar con un conjunto grande de datos sintéticos.
- [ ] Mantener borradores ante cortes de red y facilitar la comparación de dos ediciones en conflicto.
- [ ] Probar navegación por teclado, lector de pantalla, zoom al 200 %, contraste y movimiento reducido. Ampliar la cobertura a Firefox y WebKit.
- [ ] Ejecutar las pruebas automáticamente en GitHub Actions en cada propuesta de cambio, sin publicar la aplicación.
- [ ] Medir carga de imágenes y tiempos de respuesta. Guardar una referencia reproducible para detectar regresiones.
- [x] Preparar datos de ejemplo opcionales y una guía con `npm run demo`, sin credenciales de terceros.

**Cierre.** Completar el recorrido desde el configurador hasta la venta en los tres motores de navegador, sin pérdida de datos ni bloqueos de accesibilidad. Verificar los totales al filtrar y paginar.

## 5. Preparación para una posible venta · Sin lanzamiento

- [ ] Definir qué se entregaría a una tienda, qué partes serían personalizables y qué mantenimiento se incluiría. Documentar instalación, actualización, diagnóstico y recuperación.
- [ ] Verificar por escrito la procedencia y los derechos de uso comercial del código, las imágenes, la marca y la tipografía. El archivo `OFL.txt` cubre la fuente.
- [ ] Validar precios, IVA, transporte, garantía, devoluciones, textos legales y tratamiento de datos con responsables del negocio antes de usar información real.
- [ ] Completar el recorrido con una cuenta de Stripe Test y la CLI usando tarjetas de prueba. Verificar autenticación reforzada, rechazo, cancelación, caducidad, entrega de eventos sin retorno del comprador y devolución en el panel de Stripe.
- [ ] Conciliar eventos perdidos, reembolsos externos fallidos y disputas. Probar el cierre contable, los permisos de devolución y la trazabilidad por operador.
- [x] Probar reservas de existencias, liberaciones, caducidades, recepciones y salidas por envío y recogida.
- [ ] Validar el tratamiento de devoluciones físicas y reembolsos parciales por línea, la conciliación de reservas de Stripe y la asignación de permisos de compra.
- [ ] Añadir avisos transaccionales, seguimiento del transporte y facturación. Evaluar la gestión de varios almacenes, compras con varias referencias y albaranes de proveedor con un comercio piloto antes de ofrecer estas extensiones.
- [ ] Hacer una revisión final de seguridad y un ensayo completo de instalación, actualización y restauración con datos ficticios.

**Cierre.** Una persona ajena al desarrollo puede instalar la versión candidata siguiendo la guía. Cada requisito acordado tiene una prueba o evidencia, y no quedan defectos críticos, pérdidas de datos conocidas ni derechos de uso pendientes.

## Decisión de comercialización

Al cerrar cada fase se registrarán las mejoras pendientes, su impacto y la evidencia de las pruebas. Si aparece una mejora relevante que se pueda resolver en el proyecto, se incorpora antes de proponer la venta. Si requiere una decisión de negocio, se documenta como pendiente.

Una vez cumplidos los criterios, se revisará la versión candidata con el propietario. Cualquier despliegue, uso de datos reales o acción comercial queda pendiente de una decisión expresa. Hasta entonces, el único canal de publicación es GitHub.
