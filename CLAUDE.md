# Moko / SaltaPlay — Guía Conceptual y Técnica del Proyecto

> Documento de referencia del proyecto **Moko (SaltaPlay — Brain Break Motion)** para contextualizar rápidamente a cualquier desarrollador o asistente (como Claude) sobre **qué es el producto, cómo funciona, su arquitectura y las decisiones clave de diseño y compatibilidad con Smart TV**.

---

## 1. Concepto e Idea del Producto

**Moko** es una **consola web de videojuegos activos por movimiento (*exergaming* / *Brain Break* familiar)** inspirada en experiencias tipo *EyeToy / Kinect / Ring Fit / Just Dance*, pero **sin hardware dedicado ni mandos físicos**.

La premisa central es que cualquier familia, colegio o grupo de amigos pueda convertir la **televisión del salón (o monitor)** en una consola de movimiento usando únicamente:
1. **Un navegador en la TV (o PC conectado a TV)** para ver el menú ilustrado y los juegos a pantalla completa.
2. **Un teléfono móvil** apoyado frente a los jugadores, que actúa simultáneamente como:
   - **Cámara con Inteligencia Artificial** (detección corporal y de manos en tiempo real en el propio móvil con MediaPipe).
   - **Mando a distancia táctil y espejo sincronizado** de la TV.
   - **Micrófono con comandos de voz en español** (pausa, reanudar, salir, jugar otra vez).

También existe un **modo de pantalla única** para jugar directamente frente a un ordenador o tablet con webcam integrada.

### Público y Estética
- Público infantil y familiar (1 o 2 jugadores simultáneos en la misma habitación).
- Estética **cartoon brillante, amigable y táctil** encabezada por las mascotas **Moko** (azul, rojo y amarillo), tipografía redondeada (`Fredoka` / `Outfit`), botones grandes estilo arcade, efectos de sonido propios y recompensas visuales inmediatas.

---

## 2. Arquitectura General y Modos de Ejecución

El punto de entrada (`src/App.tsx`) enruta mediante query params (`?mode=tv | mobile | single`):

### A. Modo TV (`?mode=tv` o ruta por defecto `/`) — `src/components/TvScreenMode.tsx`
- Es la **pantalla principal** (no abre webcam propia).
- Muestra el menú ilustrado interactivo de Moko (`src/components/mokoMenu/MokoTvMenu.tsx`) con música ambiental en bucle (`Playtime_Bell`), selección de 1 o 2 jugadores, ajustes, récords, logros y un código QR / sala de 4 dígitos para vincular el móvil.
- Entra automáticamente en **pantalla completa** en la primera interacción válida sin obligar a pulsar el botón de ampliar.
- Recibe la telemetría de movimiento del móvil en tiempo real, ejecuta la lógica/renderizado 2D o 3D (Three.js) de cada minijuego y emite `GameStateSnapshot` hacia el móvil para mantener ambos dispositivos sincronizados.
- Al terminar cualquier juego (fuera de copas), muestra el popup ilustrado animado de victoria y replay (`src/components/MokoPlayAgainModal.tsx`) con sonido celebratorio.

### B. Modo Móvil (`?mode=mobile&room=XXXX`) — `src/components/MobileControllerMode.tsx`
- Se abre escaneando el QR de la TV o introduciendo el código de sala.
- Ejecuta MediaPipe en el propio móvil y envía paquetes ligeros (`TelemetryPacket`) a la TV por WebSocket/WebRTC en lugar de retransmitir vídeo pesado.
- **Espejo y control remoto**: refleja el estado actual de la TV (menú, juego en curso, pausa, pantalla final con botones *Sí / No*).
- **Estabilidad inteligente del teléfono (`src/hooks/usePhoneStability.ts`)**: el puntero por movimiento de mano en los menús de la TV solo se activa cuando el móvil está físicamente quieto/apoyado (`handPointerReady`), evitando que el cursor salte mientras el usuario sostiene el teléfono con la mano.
- **Comandos de voz (`src/hooks/useMobileVoiceCommands.ts`)**: reconocimiento continuo en español (`es-ES`) para controlar la partida a distancia sin tocar el móvil:
  - Durante el juego: `«Pausa»`, `«Seguir jugando»`, `«Salir del juego»`.
  - Al terminar la partida (de forma silenciosa, sin texto intrusivo en pantalla): `«Sí»` (jugar otra vez) / `«No»` (volver al menú).

### C. Modo Pantalla Única (`?mode=single`) — `src/components/SingleScreenMode.tsx`
- Pensado para jugar con webcam conectada directamente al mismo dispositivo (PC/TV/portátil).
- Arranca directamente a pantalla completa con puerta de calibración vertical previa (`CalibrationGateOverlay.tsx`), mini preview PiP en una esquina y el mismo popup animado `MokoPlayAgainModal` al terminar.

---

## 3. Comunicación en Tiempo Real y Backend (`server.ts`)

- **Backend Express + WebSocket (`server.ts`, `server/roomManager.ts`)**:
  - Gestiona salas de 4 dígitos (`/ws`) emparejando `tv` y `mobile`.
  - Sirve localmente los archivos WASM de `@mediapipe/tasks-vision` (`/mediapipe-wasm`) y cachea en memoria el modelo `pose_landmarker_lite.task` (`/api/mediapipe/pose_landmarker_lite.task`) para que los móviles en Wi-Fi local carguen al instante sin depender de CDNs lentos.
  - Expone `/api/network-info` (IP LAN local para generar un QR válido cuando se prueba desde `localhost`).
  - Expone `/api/analyze-youtube` (`server/youtubeAnalyzer.ts`) para generar secuencias de retos de movimiento sobre vídeos de YouTube (modo *Brain Break*).
- **Cliente de sala (`src/utils/wsClient.ts`)** y buses locales (`src/utils/telemetryBus.ts`, `src/utils/remoteCommandBus.ts`):
  - Soporta transporte por **WebSocket (`/ws`)** y conexión **P2P WebRTC (`peerjs`)** para baja latencia en telemetría.

---

## 4. Visión Artificial y Seguimiento Corporal (`src/motion/`)

- **`src/motion/poseTracker.ts` + `src/motion/FullBodyMotionDetector.ts` + `src/utils/handSkeleton.ts`**:
  - Basado en **MediaPipe Pose Landmarker** (`@mediapipe/tasks-vision`) con soporte de `maxPoses: 1 | 2`.
  - **Calibración vertical**: verifica que el jugador esté de pie, centrado y quieto antes de marcar `calibrated: true`.
  - **Acciones detectadas (`MotionAction` en `src/types/game.ts`)**:
    - `MOVE_LEFT`, `MOVE_RIGHT`, `JUMP`, `DUCK`, `PUNCH`, `HANDS_UP`, `FREEZE`, `RUN_IN_PLACE`.
  - **Esqueleto compacto (`MiniSkeletonPoint[]`)**: envía 11 puntos clave (nariz, hombros, codos, muñecas, caderas, rodillas) para dibujar el mini esqueleto en TV y calcular coordenadas precisas de **manos/guantes** sin saturar la red.
  - **Soporte 2 Jugadores**:
    - Asignación y estabilización espacial (Jugador 1 Izquierda / Azul · Jugador 2 Derecha / Rojo) para evitar intercambio de identidades o cruce de manos cuando hay dos personas en cámara.

---

## 5. Catálogo de Minijuegos y Modos (`src/types/game.ts`)

Todos los minijuegos comparten `onGameStateChange` (reportando `READY | COUNTDOWN | PLAYING | FINISHED`, puntuaciones P1/P2 y tiempo) y `externalPaused`:

### Deportes y Reflejos con Manos
- **Súper Portero** (`SuperPorteroGame.tsx` + `src/three/superPortero/`):
  - 3 variantes: `super-goalkeeper` (3D), `super-goalkeeper-2d` (2D con música propia `la-atajo`), `super-goalkeeper-strikers` (3D con delanteros).
  - Modos de partida: partido por tiempo/vidas o entrenamiento.
  - **Modo 1 Jugador**: 2 guantes controlados por las manos del jugador.
  - **Modo 2 Jugadores**: ambos jugadores comparten **el mismo campo y la misma portería** (sin pantalla dividida), mostrando **4 guantes en total** (2 guantes **azules** para J1 y 2 guantes **rojos** para J2) con contadores de paradas independientes.
- **Cazafrutas** (`CazafrutasGame.tsx`, `Cazafrutas3DGame.tsx`): atrapar frutas y evitar bombas en 2D o 3D.
- **Fruit Saber** (`FruitSaberGame.tsx`): cortar fruta con los brazos (`arrows` direccional o `libre`).
- **Topo Loco** (`TopoLocoGame.tsx`): golpear topos con las manos a velocidad creciente.
- **Limpia Pantalla** (`LimpiaPantallaGame.tsx`): limpiar manchas/espuma de la pantalla moviendo las manos.
- **Bloques AR** (`ArBlocksGame.tsx`): interacción en realidad aumentada con bloques sobre el vídeo.

### Aventuras, Carreras y Saltos (Cuerpo Completo)
- **Speed Run 3D** (`SpeedRun3DGame.tsx`): carrera infinita esquivando carriles, saltando y agachándose.
- **Huida Jurásica** (`JurassicEscapeGame.tsx` y `JurassicJungleEscapeGame.tsx`): huir del T-Rex corriendo en el sitio y esquivando obstáculos.
- **El Suelo es Lava 3D** (`FloorIsLava3DGame.tsx`): saltar sobre plataformas seguras.
- **Monky Jump** (`MonkyJumpGame.tsx`), **Concurso de Saltos** (`JumpContestGame.tsx`), **Cartoon Jump** (`CartoonJumpGame.tsx`): retos de salto vertical y resistencia.

### Ritmo, Poses y Torneos
- **Pose Dojo 2D / 3D** (`PoseDojo2DGame.tsx`, `PoseDojo3DGame.tsx`): imitar la silueta/pose objetivo antes de que acabe el tiempo.
- **Que No Te Pille** (`QueNoTePilleGame.tsx`): estilo luz verde / luz roja (`FREEZE` cuando mira el guardián).
- **Moko Dance / Moko Disco** (`MokoDanceGame.tsx`, `MokoDiscoGame.tsx`): baile libre y retos rítmicos con Moko.
- **YouTube Brain Break** (`YouTubePlayerBox.tsx` + `PauseChallengeOverlay.tsx`): sincroniza retos de movimiento sobre cualquier vídeo de YouTube.
- **Torneos y Hub de Todos los Juegos** (`TorneosHubGame.tsx`): selector completo por categorías (`deportes`, `aventuras`, `musica`, `puzzle`) y **Copas** multi-prueba encadenadas.

---

## 6. Progreso, Audio y Pantallas Compartidas

- **Progreso (`src/utils/mokoProgress.ts`)**: guardado en `localStorage` (récords por juego, partidas totales y logros desbloqueables `MOKO_ACHIEVEMENTS`).
- **Audio (`src/audio/soundEffects.ts`)**: efectos sintetizados por Web Audio API sin latencia (cuenta atrás, paradas, golpes, fanfarria y sonido de aparición del popup de victoria `playVictoryPopup()`).
- **Pantalla de Carga (`src/components/MokoLoadingScreen.tsx`)** y **Progress Hook (`src/utils/loadingProgress.ts`)**: barra de carga real sincronizada con montaje de chunks y primer frame WebGL/Canvas.
- **Popup Universal de Victoria (`src/components/MokoPlayAgainModal.tsx`)**: overlay ilustrado animado con botones táctiles *Sí* / *No*, aura luminosa, destellos y estadísticas de puntuación/paradas y récord.

---

## 7. Reglas Técnicas Críticas (Especialmente para Smart TVs)

Durante el desarrollo se detectaron particularidades importantes de los navegadores de **Smart TV / Android TV WebView**:

1. **Cero `backdrop-blur` y cero `filter: drop-shadow` sobre WebGL en TV**:
   - Aplicar `backdrop-filter: blur(...)` o `filter: drop-shadow(...)` sobre imágenes grandes encima de un `<canvas>` WebGL provoca en muchas TVs que el compositor GPU oculte o corrompa la imagen del popup. Usar fondos translúcidos sólidos (`bg-[#061529]/82`) y gradientes radiales limpios sin `blur`.
2. **Dimensiones explícitas en overlays con imagen**:
   - No depender solo de `dvh` + `aspect-ratio` + hijos `position: absolute` en contenedores flex; calcular dimensiones explícitas en píxeles (`width` / `height`) y mantener el `<img>` en flujo normal (`block w-full h-full`) con precarga (`preloadMokoVictoryArt()` y `<link rel="preload">`).
3. **Rendimiento WebGL adaptativo (`src/utils/tvPerformance.ts`)**:
   - Detecta GPUs de TV / software WebGL y adapta materiales (Phong/Lambert cartoon rápido), sombras y antialias manteniendo resolución nativa nítida (sin degradar pixelRatio por debajo de 1).
4. **Limpieza de memoria (`src/utils/memoryCleanup.ts`)**:
   - Al navegar entre juegos o volver al menú se detienen streams de cámara, contextos Web Audio y WebSockets para evitar fugas de memoria en TVs con RAM limitada.

---

## 8. Stack y Comandos de Desarrollo

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Three.js, MediaPipe Tasks Vision, PeerJS, Lucide Icons, Lottie.
- **Backend**: Node.js + Express + `ws` (`server.ts`).
- **Scripts (`package.json`)**:
  - `npm run dev` — arranca `server.ts` con Vite middleware en desarrollo (puerto 3000).
  - `npm run build` — compila la aplicación cliente en `dist/`.
  - `npm run lint` — verificación estática de tipos (`tsc --noEmit`).
  - `npm start` — arranca el servidor en producción (`node server.ts`).
