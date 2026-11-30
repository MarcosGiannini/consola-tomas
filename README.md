# La Consola de Tom

PWA estática y sin backend para guardar ROMs de juegos retro en el dispositivo y ejecutarlas con EmulatorJS. La interfaz está en español de España y está diseñada para pantallas táctiles, teclado y mandos USB/Bluetooth.

## Privacidad y ROMs

- El repositorio **no contiene ROMs**.
- Añade únicamente archivos que te pertenezcan o para los que tengas permiso de uso.
- Las ROMs, portadas y partidas se guardan en IndexedDB dentro del navegador. No se suben a ningún servidor.
- Borrar la caché o los datos del sitio elimina lo guardado. Usa la opción **Guardar** durante el juego para conservar la partida entre sesiones.
- EmulatorJS y sus núcleos se descargan desde el CDN oficial `https://cdn.emulatorjs.org/stable/data/`, por lo que la primera carga del emulador necesita conexión.

## Añadir juegos

1. En la pantalla **Mis Juegos**, mantén pulsado el botón con candado **Modo Adulto** durante 3 segundos. También puede hacerse manteniendo pulsadas la tecla `Intro` o la barra espaciadora.
2. Elige una ROM, escribe el título, selecciona un color y, si quieres, añade una imagen de portada.
3. Pulsa **Añadir a Mis Juegos**.
4. Desde la lista de juegos del Modo Adulto puedes editar los metadatos o borrar un juego. Los borrados siempre piden confirmación.

Las extensiones y núcleos compatibles son:

| Extensión | Consola | Núcleo EmulatorJS |
| --- | --- | --- |
| `.nes` | Nintendo NES | `fceumm` |
| `.sfc`, `.smc` | Super Nintendo | `snes9x` |
| `.gba` | Game Boy Advance | `mgba` |
| `.gb`, `.gbc` | Game Boy / Color | `gambatte` |

`fceumm` se usa expresamente para los archivos NES, incluidos los ROM hacks expandidos compatibles con ese núcleo.

## Jugar

Pulsa una tarjeta grande para entrar en la pantalla de juego. En dispositivos compatibles la app solicitará la orientación horizontal y el modo de pantalla completa.

- **Mando USB/Bluetooth:** EmulatorJS usa la Gamepad API. Un indicador verde aparece cuando el navegador detecta un mando conectado.
- **Móvil o tableta:** los controles táctiles los muestra EmulatorJS. Pon el dispositivo en horizontal para disponer de más espacio.
- **Guardar/Cargar:** la barra superior guarda un estado por juego en IndexedDB.
- **Salir a Juegos:** cierra la sesión activa y vuelve a la biblioteca.
- La barra superior se puede plegar con su botón de flecha.

## Ejecutar en local

Los Service Workers solo funcionan en HTTPS o `localhost`. Desde la raíz del proyecto puedes arrancar un servidor estático:

```sh
python3 -m http.server 8000
```

Después abre `http://localhost:8000`.

No se necesitan dependencias ni procesos de compilación.

## Publicar en GitHub Pages

1. Sube estos archivos a la rama que uses como origen de Pages (`main` suele ser la opción más sencilla).
2. En GitHub, abre **Settings** → **Pages**.
3. En **Build and deployment**, selecciona **Deploy from a branch**.
4. Elige la rama y la carpeta `/ (root)` y guarda.
5. Espera a que aparezca la URL del sitio. Por ejemplo: `https://usuario.github.io/consola-tomas/`.

Todas las referencias internas usan rutas `./`, de modo que la PWA funciona en la raíz o en una subcarpeta de GitHub Pages.

## Instalar la PWA

- **Android/PC (Chrome o Edge):** abre el menú del navegador y elige **Instalar aplicación**.
- **iOS/iPadOS (Safari):** abre **Compartir** → **Añadir a pantalla de inicio**.
- El shell de la app queda disponible sin conexión tras la primera visita. Los archivos del emulador siguen usando el CDN y pueden requerir conexión si su caché no está disponible.

## Estructura

```text
index.html    Interfaz, biblioteca, juego y Modo Adulto
styles.css    Diseño adaptable y accesible
app.js        Interfaz, EmulatorJS, Gamepad API y controles
db.js         Almacenamiento persistente en IndexedDB
manifest.json Configuración instalable
sw.js         Caché básica del shell offline
icons/        Iconos PWA
```