# Créditos y licencias de assets

## Origen y licencia

**Todos** los assets de esta carpeta (`tilesets/`, `sprites/`, `audio/`) fueron **generados
proceduralmente** por el script `tools/generate-assets.mjs` de este mismo repositorio. No provienen de
ningún pack de terceros, no se descargó ningún binario externo y no hay dependencias que los obtengan
en tiempo de build.

- Autoría: obra original de este proyecto
- Licencia: **MIT**, la misma del repositorio
- Atribución a terceros requerida: **ninguna**
- Regenerar: `npm run assets:generate` (equivale a `node tools/generate-assets.mjs`)

La generación es determinista (PRNG con semilla fija), así que regenerar produce los mismos bytes.

> **Nota:** son *placeholders funcionales*, no arte final. Cumplen la función mecánica (tiles
> distinguibles, 4 direcciones de caminado, iconos legibles, efectos de sonido audibles) y están
> pensados para ser **reemplazables** por un pack de arte con licencia permisiva. Mientras el
> reemplazo conserve las claves, los tamaños de frame, el orden de direcciones y los índices de tile
> documentados abajo, no hace falta tocar código de escenas.

La paleta sigue la referencia visual de `docs/mockups/village_ui.jpg` (tonos cálidos y terrosos para
el pueblo) y `docs/mockups/dungeon_ui.jpg` (azules y grises fríos y desaturados para la mazmorra).

## Manifiesto legible por código

`frontend/public/assets/manifest.json` contiene la misma información en JSON (rutas, dimensiones,
tamaño de frame, número de frames, índices de tile, formato de audio). Las tareas 2.2 (tilemaps) y
13.1 (boot-scene) deben leer de ahí en lugar de asumir valores.

Todas las rutas del manifest son relativas a `frontend/public/`, es decir, sirven directamente como
URL en Phaser (`assets/...`).

## Tileset

| Archivo | Tamaño imagen | Tile | Columnas | Margin / Spacing |
|---|---|---|---|---|
| `tilesets/world-tileset.png` | 64x32 px | 16x16 px | 4 | 0 / 0 |

Índices de tile (índice 0-based dentro de la imagen). En Tiled, con `firstgid: 1`, el **GID = índice + 1**:

| Índice | GID Tiled | Tile | Uso |
|---|---|---|---|
| 0 | 1 | `grass` | Césped de la plaza del pueblo |
| 1 | 2 | `path` | Camino de adoquines |
| 2 | 3 | `wall` | Muro de piedra del pueblo (colisión) |
| 3 | 4 | `shop` | Fachada de la tienda de Marin (colisión) |
| 4 | 5 | `gateClosed` | Portón de hierro cerrado (colisión + zona de transición) |
| 5 | 6 | `dungeonFloor` | Suelo de la mazmorra |
| 6 | 7 | `dungeonWall` | Muro de la mazmorra (colisión) |
| 7 | 8 | `altar` | Altar con la Gema del Sol |

## Spritesheets de personajes

Todas las hojas comparten layout: **frame de 32x32 px**, **3 columnas** (frames de caminado) x
**4 filas** (direcciones), imagen de **96x128 px**, 12 frames en total. Phaser carga con
`{ frameWidth: 32, frameHeight: 32 }` y numera los frames en orden row-major:

| Fila | Dirección | Frames |
|---|---|---|
| 0 | `down` | 0, 1, 2 |
| 1 | `left` | 3, 4, 5 |
| 2 | `right` | 6, 7, 8 |
| 3 | `up` | 9, 10, 11 |

El frame 0 de cada dirección es la pose de reposo (útil como frame estático cuando el personaje no
se mueve); los frames 1 y 2 son los pasos alternos.

| Archivo | Personaje | Silueta y paleta |
|---|---|---|
| `sprites/player.png` | Aventurero jugable | Complexión normal, túnica verde, sin tocado |
| `sprites/marin.png` | Comerciante Marin | Complexión ancha, túnica violeta, sombrero de ala ancha, morral |
| `sprites/aldor.png` | Guardia Aldor | Hombros anchos, armadura gris acero, yelmo con penacho rojo, lanza |
| `sprites/kaelen.png` | Sabio Kaelen | Silueta alta y delgada, túnica azul profundo con capucha, bastón con gema |

## Iconos

Imágenes sueltas de **32x32 px** con fondo transparente:

| Archivo | Uso |
|---|---|
| `sprites/icon-gate.png` | Portón (notificación de `open_gate` / `accept_bribe`) |
| `sprites/icon-altar.png` | Altar de la mazmorra |
| `sprites/icon-gem.png` | Gema del Sol (item `gema_del_sol`, pantalla de victoria) |
| `sprites/icon-torch.png` | Antorcha (item `antorcha` en el HUD de inventario) |
| `sprites/icon-coin.png` | Oro (contador del HUD, animación "-X oro") |

## Audio

Formato común: **WAV**, **PCM 16-bit**, **mono**, **22050 Hz**.

| Archivo | Duración | Uso (requisito) |
|---|---|---|
| `audio/trust-up.wav` | 550 ms | Efecto positivo cuando `trust_change > 0` (8.3) |
| `audio/trust-down.wav` | 500 ms | Efecto de alerta cuando `trust_change < 0` (8.3) |
| `audio/item-pickup.wav` | 320 ms | Item añadido al inventario (8.4) |
| `audio/coin-spend.wav` | 400 ms | Gasto de oro / animación "-X oro" (8.5) |
| `audio/gate-open.wav` | 1200 ms | Acción `open_gate` / `accept_bribe` ejecutada |
| `audio/victory-sting.wav` | 1500 ms | Pantalla de victoria, `gameStatus = "won"` (9.1) |
| `audio/defeat-sting.wav` | 1400 ms | Pantalla de Game Over, `gameStatus = "lost"` (9.2, 9.3) |

## Script generador

`tools/generate-assets.mjs` y sus módulos en `tools/lib/`:

| Archivo | Responsabilidad |
|---|---|
| `lib/png.mjs` | Encoder PNG mínimo (RGBA 8-bit) sobre `node:zlib` |
| `lib/wav.mjs` | Encoder WAV mínimo + síntesis (tonos, ruido, envolventes) |
| `lib/canvas.mjs` | Lienzo de píxeles RGBA y primitivas de dibujo + PRNG determinista |
| `lib/palette.mjs` | Paleta limitada (pueblo cálido, mazmorra fría, personajes) |
| `lib/draw-tiles.mjs` | Los 8 tiles del tileset |
| `lib/draw-characters.mjs` | Las 4 hojas de caminado de 4 direcciones |
| `lib/draw-icons.mjs` | Los 5 iconos |
| `lib/sounds.mjs` | Los 7 efectos de sonido |

Sin dependencias de terceros: sólo módulos nativos de Node.js (`node:fs`, `node:path`, `node:url`,
`node:zlib`). La cadena de suministro de assets queda vacía.

## Tilemaps (contrato para las tareas 13.1, 13.2 y 13.3)

Ambos mapas se generan con `tools/generate-tilemaps.mjs` (`npm run tilemaps:generate`; `npm run
assets:generate` ejecuta primero los assets y después los tilemaps). Formato **Tiled JSON 1.10**,
orientación ortogonal, tiles de 16x16, un único tileset externo embebido por referencia:
`../tilesets/world-tileset.png` con `firstgid: 1` (ruta relativa desde `assets/tilemaps/`).

Los tres tile layers tienen el mismo orden en los dos mapas: **`ground`** (base sólida de terreno,
sin huecos), **`decoration`** (adoquinado y detalles, no colisiona) y **`collision`** (muros, tienda,
portón y altar). La capa `collision` es la que **se dibuja** para esos elementos, así que no hay
tiles duplicados entre capas: la escena la renderiza y le aplica
`setCollisionByExclusion([-1])`. El anillo de muro perimetral es completo en las cuatro caras
(2 tiles de grosor en el norte), de modo que el área caminable queda cerrada y el jugador no puede
salir del mapa.

| Mapa | Archivo | Tiles | Píxeles | Tile layers | Object layer |
|---|---|---|---|---|---|
| Pueblo | `tilemaps/pueblo.json` | 40x30 | 640x480 | `ground`, `decoration`, `collision` | `objects` |
| Mazmorra | `tilemaps/mazmorra.json` | 32x24 | 512x384 | `ground`, `decoration`, `collision` | `objects` |

Tamaño elegido para una partida de 3-5 minutos: el pueblo (640x480 px) equivale a poco más de una
pantalla, así que la plaza, la tienda y el portón se ven casi de un vistazo y cruzarlo de spawn a
portón son unos 5 segundos de caminata; la mazmorra es más pequeña (512x384 px) porque la oscuridad
ya la hace sentir grande, pero conserva 240 px entre la entrada y Kaelen.

### Objetos del pueblo (`pueblo.json`, layer `objects`)

| Nombre | Tipo | Posición (px) | Uso |
|---|---|---|---|
| `spawn` | point | 328, 360 | Punto de aparición del jugador (Req. 1.6) |
| `npc-marin` | point | 136, 168 | Marin, delante de la fachada de la tienda |
| `npc-aldor` | point | 344, 56 | Aldor, junto al portón |
| `gate-transition` | rectangle | 304, 16, 32x32 | Zona de transición sobre el portón (Req. 1.3, 1.5) |

El portón cerrado (`gateClosed`, GID 5) ocupa los tiles (19,0)-(20,1) dentro de `collision`, así que
bloquea el paso mientras `gateOpen` es `false`. El rectángulo `gate-transition` cubre la fila del
portón y la fila caminable inmediatamente inferior, de modo que el jugador solapa la zona al empujar
contra el portón: con el portón abierto la escena retira la colisión de esos tiles y dispara la
transición a la mazmorra.

### Objetos de la mazmorra (`mazmorra.json`, layer `objects`)

| Nombre | Tipo | Posición (px) | Uso |
|---|---|---|---|
| `entry` | point | 264, 344 | Llegada del jugador a través del portón (Req. 1.3, 12.4) |
| `npc-kaelen` | point | 264, 104 | Kaelen, dos tiles delante del altar |

El altar (`altar`, GID 8) ocupa los tiles (15,3)-(16,4) en `collision`. La distancia `entry` →
`npc-kaelen` es de **240 px**, muy por encima del radio de 90 px de la luz de la antorcha: sin
antorcha el jugador tendría que avanzar a ciegas por el pasillo, y con antorcha el altar y Kaelen
entran juntos en el área iluminada (Req. 2.4).

`manifest.json` incluye la misma información bajo la clave `tilemaps` (dimensiones, layers, nombres
y coordenadas de objetos), así que las escenas pueden validar el contrato sin abrir los JSON.
