# MIGA Estudio

Configurador de sofás para un estudio de interiorismo ficticio de Valencia. Permite comparar tres diseños, probar cinco colores y calcular el espacio libre antes de guardar una propuesta en PDF.

[Descargar proyecto](https://github.com/albertnieves/miga-estudio/archive/refs/heads/main.zip) · [Cómo probarlo](#cómo-probarlo) · [Albert Nieves](https://github.com/albertnieves)

![Configurador de escritorio con Nube en mandarina y los controles de color, tamaño y precio](docs/nube.jpg)

## ¿Cabe en el salón?

En una pared de **260 cm**, el sofá Nube de dos plazas deja **36 cm a cada lado**. Al cambiar al modelo de tres plazas, el simulador indica que faltan 4 cm. La vista en planta se ajusta al mover el control de ancho.

![Vista en planta de Nube de 188 cm centrado en una pared de 260 cm](docs/medidas.jpg)

## Tres diseños en móvil

<p>
  <img src="docs/mandarina.jpg" width="32%" alt="Nube en mandarina">
  <img src="docs/pistacho.jpg" width="32%" alt="Lino en pistacho">
  <img src="docs/azul.jpg" width="32%" alt="Duna en azul Klein">
</p>

Se puede deslizar el dedo para cambiar de pieza. La selección se guarda en el navegador y se puede recuperar desde **Mi pedido** para editarla, imprimirla o guardarla como PDF.

## Cómo probarlo

Descarga y descomprime el proyecto. Abre `index.html` o ejecuta este comando desde la carpeta del proyecto para probarlo con un servidor local.

```sh
python3 -m http.server 3000
```

Abre [localhost:3000](http://localhost:3000), selecciona un sofá y prueba el simulador en **Medidas**.

## Implementación

- **HTML, CSS y JavaScript** sin dependencias de ejecución ni compilación.
- **WebP y DM Sans** alojados en el proyecto. [Licencia de la fuente](OFL.txt).
- **Web Animations API** con soporte para la preferencia de movimiento reducido.
- **LocalStorage** para recuperar la selección y estilos de impresión para la ficha.

Las imágenes son conceptuales. Las medidas, los colores y los precios son orientativos. La demo no procesa pagos ni envía pedidos.

---

developed by [albert nieves](https://github.com/albertnieves)
