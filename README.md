# Fader TV

Canal de televisión online ([luisfader31.github.io/fadertv](https://luisfader31.github.io/fadertv/)) que transmite las 24 horas los videos de [Luis Fader en YouTube](https://www.youtube.com/@LocodelSur), con **programación fija**: todos los espectadores ven lo mismo en el mismo momento, como en la tele.

Funciona igual que [Radio Fader](https://github.com/luisfader/radiofader): no hay servidor de emisión. La grilla es un archivo JSON y el reproductor web mira la hora del canal, busca qué está al aire y salta al segundo exacto.

## Cómo funciona

1. **Catálogo** (`catalog/videos.json`): todos los videos del canal de YouTube, con su duración y vistas. `include: true` = sale al aire.
2. **Canal** (`channel.json`): nombre, zona horaria, franjas del día, reglas de rotación y qué videos entran solos (`selection`).
3. **Grilla** (`schedule.json`): la genera `tools/build-schedule.mjs`. Es una semana fija, domingo a sábado. Antes de cada video va una cortina de 6 segundos con el logo de Fader TV, que da tiempo a cargar el siguiente.
4. **Reproductor** (`index.html` + `player/`): usa el reproductor oficial de YouTube. Si un video se atrasa (red lenta o publicidad) lo vuelve a poner en hora; si un video no se puede mostrar, deja la cortina hasta que empiece el siguiente.

## Qué está al aire

Entran solos los videos de al menos 20 segundos y 25 vistas, salvo los de título genérico («Another Video», «My Edited Video», «Loco's video»). Hoy son 38 de 62 videos, unas 2 h 47 min que rotan sin repetir un video antes de 20 emisiones.

Para sumar o sacar un video a mano, en `catalog/videos.json`:

```json
{ "id": "t_JHkl3MF9U", "title": "Linita", "include": true, "manual": true }
```

`manual: true` hace que el importador respete esa decisión. Después:

```sh
node tools/build-schedule.mjs
```

## Discos en pantalla

Debajo de la pantalla hay un botón «Escuchar» por disco, que lo pone en lugar del vivo. También se entra directo: [`#misterio`](https://luisfader31.github.io/fadertv/#misterio) (la banda sonora de El misterio de los Fader), [`#volny`](https://luisfader31.github.io/fadertv/#volny) (Волны любви), [`#onde`](https://luisfader31.github.io/fadertv/#onde) (Onde d'amore) y [`#maschera`](https://luisfader31.github.io/fadertv/#maschera) (Maschera di Venezia). Al tocar «Volver al vivo», el canal retoma en el segundo que corresponde.

- `albums/<disco>/album.json`: lista de canciones, generada. Los MP3 no están en este repo: se reproducen desde donde los publica [luisfadermusica](https://github.com/luisfader/luisfadermusica).
- `albums/<disco>/scenes.json`: las escenas, a mano. Si hay más de una, cambian con cada canción; las que llevan `mood` son solo para las canciones de ese ánimo (`M` = misterio; la letra viene de `mood` en `luisfadermusica/data.js`), y la que lleva `track` es solo para esa canción (el nombre de su MP3, o una lista de nombres). `effect`: `water`, `snow`, `clouds` (nubes que corren despacio), `dust` (interior con sol: hojas tras la ventana y polvo en la luz) o `rain` (tormenta con nubes y relámpagos suaves); `leaves`, `snow`, `drops` y `dust`: cuántas hojas, copos, gotas o motas de polvo hay; `light`: la luz a lo largo de la canción.
- Cada imagen tiene su máscara: rojo = agua, cielo o donde nieva, verde = luces o rayos de sol, azul = halo.
- `player/album.js`: audio y controles. `player/scene.js`: agua, nieve, hojas, luz y espectro.
- Para gastar poco: se dibuja a 24 cuadros por segundo y a 1280 px como máximo, nada se dibuja en pausa o con la pestaña oculta, YouTube se detiene mientras suena un disco, y el código, los audios y las escenas se cargan recién al tocar «Escuchar».

Si cambiás algo en `player/`, corré `node tools/version.mjs` antes de publicar: así nadie se queda con una mezcla de archivos viejos y nuevos (`npm test` lo revisa).

Si un disco suma canciones:

```sh
node tools/import-album.mjs volny   # o misterio, onde, maschera
```

### Subtítulos

Las canciones que tienen letra en luisfadermusica la muestran en pantalla, verso por verso, en su idioma original. El botón «Subtítulos» los apaga y la elección queda guardada.

- `albums/<disco>/subs/<canción>.json`: un verso por línea, `[desde, hasta, texto]` en segundos. Se puede corregir a mano.
- `albums/<disco>/letras/<canción>.txt`: letras que no están en luisfadermusica.
- Los tiempos los calcula `tools/sync-lyrics.py`, que busca cada verso de la letra en la voz de la canción. El texto es el de la letra, no una transcripción: si en la canción se canta algo que no está en la letra, no aparece. Las estrofas que están en la letra pero no se cantan quedan afuera. En 17 canciones difíciles se analizó además la voz separada de la música, paso que la herramienta no hace: si las rehacés, revisá el resultado.

Para sumar canciones nuevas, después de importar el disco:

```sh
pip install numpy onnxruntime        # y ffmpeg
python3 tools/sync-lyrics.py volny   # solo las que falten; avisa qué versos conviene revisar
node tools/import-album.mjs volny    # marca las que ya tienen subtítulos
```

## Cuando subís videos nuevos a YouTube

```sh
yt-dlp --flat-playlist -J "https://www.youtube.com/@LocodelSur/videos" > /tmp/canal.json
node tools/import-youtube.mjs /tmp/canal.json
node tools/build-schedule.mjs
npm test
```

Cada video tiene que ser público o no listado y tener activada «Permitir inserción» en YouTube Studio.

## Probar en la compu

```sh
python3 -m http.server 8000   # y abrir http://localhost:8000
npm test                      # revisa que la grilla cubra las 24 horas sin huecos
```
