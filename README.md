<div align="center">

# PXM Explorer

**Mapa ilustrado e interactivo de la costa de Puerto Escondido, Oaxaca.**

[**Abrir el mapa →**](https://edgisryz.github.io/PXM_Unknown/)

</div>

---

## La idea

Una guía que se recorre como un mapa de aventura. En lugar de una lista de playas con chinchetas, hay una costa dibujada en pixel art que puedes arrastrar, ampliar y recorrer, con once lugares reales esperando a que los toques.

Cada lugar abre una ficha con qué es, cuándo ir, cómo llegar y un enlace directo a Google Maps.

## Qué puedes hacer

- **Recorrer la costa** de Zicatela y la bahía de Puerto Escondido: 4,7 km de litoral dibujado sobre un mundo de 4.608 × 2.048 píxeles.
- **Visitar once lugares**: el Columpio de Zicatela, la Piedra de la Iguana, Cactus Beach Club, el Arco de Piedra, Bahía de los Poetas, Carrizalillo, Puerto Piedra, el Mirador Romance de Verano, Las Manos, la Heladería y las Letras de Zicatela.
- **Cambiar la hora**: Día, Atardecer y Noche cambian la luz del mapa.
- **Seguir al explorador**, que espera, camina, piensa y lee según lo que estés haciendo.
- **Escuchar música** de fondo, sintetizada en el navegador, que puedes silenciar desde la cabecera.
- **Ver el tour** de bienvenida, que enseña en cuatro pasos cómo moverse por el mapa.

## Cómo está construido

Lo que hace especial a este proyecto no es el mapa, es **cómo se produce**:

> **El arte no está dibujado a mano: lo generan scripts.**

`design/zicatela-world/.build/art/` contiene generadores deterministas de Python, sin dependencias, que dibujan las teselas de terreno, los props, los animales y las personas. Un pintor los compone sobre un mundo de 4.608 × 2.048 píxeles y un paso de horneado lo parte en **49 trozos** repartidos en tres niveles de detalle, que el navegador descarga solo cuando los necesita.

Cualquier PNG del repositorio se puede reconstruir desde esos scripts.

- **Frontend**: React 19 + TypeScript + Vite, sin backend.
- **Mapa**: canvas con cámara propia (arrastre, rueda, pinza táctil, teclado) y capa DOM para las etiquetas y las fichas, para que el texto sea texto.
- **Música**: Web Audio, sintetizada en vivo. Cero archivos de audio.
- **Despliegue**: GitHub Pages mediante GitHub Actions.

## Cómo correrlo

```bash
npm install
npm run dev        # desarrollo en localhost:5173
npm run build      # build de producción en dist/
npm run preview    # sirve el build en localhost:4173/PXM_Unknown/
npm test           # las pruebas
npm run og:card    # regenera la tarjeta que se ve al compartir el enlace
```

## Estructura

| Carpeta | Qué contiene |
| :-- | :-- |
| `src/` | La aplicación: cámara, mundo, catálogo, fichas, tour, música |
| `design/` | El pipeline de arte y el mundo horneado que consume la app |
| `scripts/` | Herramientas de build, como la tarjeta de compartir |
| `public/` | Lo que se sirve tal cual: el paquete del mundo y la imagen de compartir |

## Datos y precisión

Los once lugares provienen de coordenadas tomadas por el autor. El mapa es una ilustración, no una carta náutica: la georreferencia se ajustó con puntos de control y **tiene un margen de decenas de metros**.

Por eso las fichas enlazan a Google Maps con la **coordenada real** del lugar, nunca con la posición dibujada. Y por eso cada ficha lo dice.

## Límites conocidos

- El mapa cubre Zicatela y la bahía, no todo Puerto Escondido.
- La vegetación y el agua están por pulir: es donde más se nota el generador y menos el dibujo.
- Algunas posiciones están marcadas como pendientes de verificar, tal como llegaron.
- La música y el arte son generados por código: no compiten con un artista humano, y no pretenden.

## Licencia

**MIT** para el código, el arte y la música.

Esto incluye los generadores de arte y los PNG que producen, las tablas del mundo horneado y la síntesis de audio. Puedes usarlo, modificarlo y construir sobre ello.

## Créditos

Hecho por [EdGisRyz](https://github.com/EdGisRyz). El mapa representa lugares reales de Puerto Escondido, Oaxaca, y las coordenadas las levantó el autor sobre el terreno.

El siseo de vinilo y el carácter del sintetizador están inspirados en la música generativa de [gentle-stream](https://github.com/Gentleman-Programming/gentle-stream), que usa el soundfont FluidR3 (MIT).
