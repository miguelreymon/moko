# Moko — Documento Maestro de Producto, Arquitectura y Estrategia (Kids, Fitness Adultos y YouTube)

Este documento reúne la visión completa del ecosistema **Moko**: cómo funciona técnicamente el sistema TV + cámara móvil, las dos líneas de producto (**Moko Kids** y **Action Fit HIIT para Adultos**), la estrategia de creación y monetización de **canales de YouTube** generados directamente desde el motor 3D, y la hoja de ruta para integrar nuevos mundos y modelos 3D.

---

## 1. Cómo funciona Moko a nivel técnico

Moko es una plataforma de videojuegos activos en 3D basada en navegador (**React + Vite + Three.js + MediaPipe Pose + WebSockets**) pensada para jugar en el salón sin consolas ni mandos especiales.

### 1.1 Arquitectura TV + Móvil (Cámara como sensor de movimiento)
1. **Pantalla TV (`TvScreenMode.tsx`)**:
   - Abre el juego a pantalla completa en cualquier Smart TV, Chromecast, PC o navegador conectado a la tele.
   - Genera un **código de sala** y un **QR** para emparejar el móvil en segundos por WebSocket (`/ws`).
2. **Móvil como Mando + Sensor (`MobileControllerMode.tsx` + `src/motion/poseTracker.ts`)**:
   - Al navegar por el menú actúa como mando táctil.
   - Al empezar un juego, activa la cámara frontal con detección corporal en tiempo real (`JUMP`, `DUCK`, `MOVE_LEFT`, `MOVE_RIGHT`, `RUN_IN_PLACE`, `PUNCH`, `HANDS_UP`, `FREEZE`).
   - En modo detector de movimiento la interfaz queda completamente limpia: solo aparece un botón flotante de **Ajustes** para recalibrar, cambiar 1/2 jugadores, pausar, gestionar voz/sonido o volver al mando.
   - El arranque de cámara usa liberación serializada de stream y fallbacks progresivos de `getUserMedia`, y retrasa el reconocimiento de voz hasta que la cámara está lista para evitar bloqueos en Android/iOS.
3. **Modo Pantalla Única (`SingleScreenMode.tsx`)**:
   - Permite jugar o probar cualquier juego directamente en un ordenador/portátil usando cámara integrada o teclado (`Espacio/W`, `S/↓`, `A/←`, `D/→`, `F` puñetazo).

### 1.2 Rendimiento y Estilo Visual en Smart TV (*Toon + Ink*)
- **Estilo por defecto (`src/utils/tvPerformance.ts` + `src/three/tvToonInkPipeline.ts`)**:
  - Por defecto está activado **`toon-ink`** (sombreado cartoon por bandas `MeshToonMaterial` + contornos de tinta).
  - En Smart TVs y GPUs modestas se desactivan sombras dinámicas pesadas, `PMREM` y `ACES`, limitando la resolución interna a 720p/1080p con `pixelRatio = 1`.
- **Optimización de memoria para Ciudad 3D (`src/three/citySpeedRun/cityAssets.ts`)**:
  - Los modelos `.glb` de la ciudad compartían decenas de copias incrustadas de las mismas texturas (`Textures1.png`, `Roads.png`), lo que superaba los 300 MB de VRAM y cerraba el navegador de la Smart TV por falta de memoria (OOM).
  - Ahora se cargan **una sola vez** las texturas compartidas (escaladas a 512px y sin mipmaps en TV), se sustituyen y liberan las texturas duplicadas (`ImageBitmap.close()` + `dispose()`), los GLBs se cargan de forma secuencial en TV con alias de variantes ligeras y se desactivan contornos duplicados (`__noOutline = true`) en edificios y calles.

---

## 2. Línea 1: Moko Kids (Juegos activos para niños en TV)

### 2.1 Juegos clave ya integrados
- **Speed Run 3D · Nubes** (`speed-run-3d`) y **Speed Run Ciudad 3D** (`speed-run-ciudad`): ambos permiten elegir antes de empezar entre **3.ª Persona** y **1.ª Persona**.
- **Huida Jurásica 3D** (`huida-jurasica` y `huida-jurasica-jungla`): persecución con el dinosaurio 3D `public/D_Rex.obj`.
- Deportes, reflejos y baile: **Súper Portero**, **Moko Basket**, **Moko Remo**, **Cazafrutas**, **Ninja de Frutas**, **Moko Dance / Disco**, **Espejo Loco**, **El Suelo es Lava** y **YouTube Brain Break**.

### 2.2 Mejoras recomendadas para *Speed Run Ciudad*
- **Líneas de velocidad anime** en bordes durante sprints y turbos.
- **Jefe gigante en el horizonte** (robot gigante, camión de bomberos o D-Rex) dando escala y tensión visual.
- **Eventos vivos de calle**: alcantarillas con vapor que impulsan hacia arriba, barreras de obras, drones/helicópteros cruzando y coches con sirena.
- **Power-ups**: imán de monedas, patinete/monopatín temporal y modo gigante.
- **Progresión visual por nivel**: Nivel 1 día, Nivel 2 atardecer naranja, Nivel 3 noche con neones.

### 2.3 Nuevos mundos planificados (packs 3D low-poly ligeros para TV)
1. **Wild West Speed Run (Oeste Salvaje)**:
   - Ideal para Smart TV por ser low-poly muy ligero y colorido.
   - Carrera por la calle del pueblo huyendo de un tren o estampida: saltar cactus/barriles, agacharse bajo carteles de *Saloon* y esquivar carretas.
2. **Aventura en la Granja / Pueblo de Puentes**:
   - Casas de madera/piedra, graneros y puentes sobre ríos.
   - Mecánica de elegir caminos entre puentes rápidos (más monedas) o seguros, saltando fardos de heno y carros.
3. **Persecución Retro Urbana**:
   - Estética low-poly retro con selección de disfraces propios para el corredor (inspiración clásica sin usar personajes con copyright de terceros).

---

## 3. Línea 2: Action Fit — Fitness Cinemático HIIT para Adultos

### 3.1 Concepto diferencial ("Película de Acción Interactiva")
El fitness doméstico para adultos en TV/YouTube suele fallar por aburrimiento. **Action Fit** convierte rutinas reales de **HIIT / Cardio** en escenas cinematográficas en primera persona donde cada ejercicio tiene un motivo dramático y divertido:

| Escena de Película | Ejercicio Real de Fitness | Movimiento Detectado |
| :--- | :--- | :--- |
| **Persecución en la Avenida** | Trote / High Knees + saltos | `RUN_IN_PLACE`, `JUMP`, `MOVE_LEFT/RIGHT` |
| **Emboscada en la Ventana (corte a los pies 3D)** | Skipping rápido / Fast Feet | `JUMP` / `RUN_IN_PLACE` rápido |
| **Dron de Asalto · Barrido Láser Rojo** | Sentadillas (Squats) | `DUCK` |
| **Dron de Asalto · Muro Láser Vertical** | Desplazamientos / Zancadas laterales | `MOVE_LEFT` / `MOVE_RIGHT` |
| **Enjambre de Mini-Drones** | Boxeo / Cardio tren superior | `PUNCH` / `HANDS_UP` |
| **Fuga Final con Sirenas** | Sprint HIIT máximo | Combinado a alta velocidad |

### 3.2 Prototipo ya implementado (`action-fit-city`)
Ubicación en el código:
- Componente principal: `src/components/ActionFitCityGame.tsx`
- Escenario 3D y entidades (villano en ventana, zapatillas 3D, dron láser, mini-drones, guantes 1.ª persona): `src/three/actionFitCity/actionCityScene.ts`
- Director de escenas y cronograma HIIT (2 min 30 s · 6 escenas): `src/three/actionFitCity/actionDirector.ts`
- Motor de audio HIIT procedural (ritmo electrónico dinámico + efectos + voz guía en español): `src/three/actionFitCity/actionAudio.ts`

#### Modos incluidos en el prototipo
1. **Modo Interactivo (Cámara / Teclado)**: detecta saltos, sentadillas, esquivas y puñetazos en tiempo real, calcula precisión, combos y calorías estimadas.
2. **Modo Vídeo / YouTube (Piloto Automático)**: ejecuta toda la coreografía en 1.ª persona con timing perfecto, avisos gigantes en pantalla, temporizador HIIT, calorías, barra de capítulos y voz guía. Listo para seguir en TV sin sensores o grabar directamente en vídeo.
3. **Accesos de prueba rápida**: botones directos en la pantalla previa para saltar a la **Escena de la Ventana** (`0:24`) o al **Dron Láser** (`1:08`).

#### Cómo sustituir los modelos procedurales por diseños 3D propios (.glb / .obj)
En `src/three/actionFitCity/actionCityScene.ts` cada actor está encapsulado en su propio grupo independiente (`villain`, `feet`, `gloves`, `bossDrone`, `miniDrones`). Cuando se incorporen modelos 3D externos:
- Sustituir el contenido interno de cada grupo manteniendo el punto de pivote y escala (`height ~ 1.7m` para el villano en la ventana, `0.7m` para zapatillas, `2.2m` envergadura para dron jefe).
- Reutilizar la estrategia de texturas compartidas y `userData.__noOutline = true` en mallas complejas para mantener la compatibilidad con Smart TV.

---

## 4. Estrategia de Canales de YouTube (Producción desde el propio motor)

El motor 3D de Moko permite producir episodios completos de 5 a 15 minutos en una fracción del tiempo que requeriría animarlos en Blender o Unreal.

### 4.1 Regla de oro: DOS canales totalmente separados
Nunca mezclar contenido infantil y fitness adulto en el mismo canal:
1. **Canal 1 — Moko Kids / Brain Break (Niños y Colegios)**:
   - Formato estilo *Escapify / Brain Break*: carreras en 1.ª persona, iconos gigantes (`↑ SALTA`, `↓ AGÁCHATE`, `← IZQUIERDA`), barra de progreso superior con avatar y contador de metros (`222M`, `465M`), música alegre y descansos cortos de baile.
   - Público: profesores en aulas, educación física y padres poniendo YouTube en la tele del salón.
   - Objetivo: volumen masivo de visualizaciones y descubrimiento de marca.
2. **Canal 2 — Action Fit TV (Cardio HIIT Cinemático para Adultos)**:
   - Títulos orientados a búsqueda real de fitness: *"Cardio HIIT 15 min en casa — Sobrevive a una persecución en la ciudad (sin material · quema 200 kcal)"*.
   - Público: adultos que entrenan en casa frente a la TV buscando alternativas divertidas al cardio tradicional.
   - Ventaja económica: el RPM/CPM publicitario de fitness adulto en YouTube es muy superior al contenido marcado como *Made for Kids* (que restringe anuncios personalizados) y abre puerta a patrocinios y suscripciones a la app interactiva.

### 4.2 Flujo de producción rápida de vídeos (1080p / 60fps)
1. Abrir el juego en PC en **Modo Vídeo / YouTube (Piloto Automático)** a pantalla completa 1920×1080.
2. Grabar la ventana con **OBS Studio** (60 fps, audio de escritorio activado para capturar música HIIT + efectos + voz guía).
3. Opcionalmente añadir voz en off grabada con micrófono real o clonada limpia sobre la pista de audio para dar aún más carisma al canal.
4. Subir episodios de **6–10 min** (Kids) y **12–20 min** (Adultos HIIT encadenando 3–4 misiones con descansos de 20–30 s).
5. **Embudo hacia la plataforma Moko**: al final de cada vídeo incluir una llamada a la acción clara: *"¿Quieres jugarlo de verdad con tu cámara y puntuación en tiempo real? Entra en Moko."*

### 4.3 Seguridad de Copyright y Monetización (Checklist obligatorio)
- **Personajes 100% propios o con licencia comercial clara**: evitar personajes con derechos de estudios (Minions, personajes de GTA, Disney, etc.) para no perder monetización ni recibir *strikes*.
- **Estética cómic / acción estilizada en adultos**: usar estilo *Toon + Ink*, chispas estilizadas, drones, láseres o efectos tipo cómic (sin sangre ni violencia realista) para mantener el 100% de compatibilidad con anunciantes en YouTube (icono verde).
- **Audio libre de derechos**: la música procedural Web Audio generada por el propio motor es 100% original y libre de reclamaciones de Content ID; si se añaden pistas MP3 externas, usar únicamente librerías con licencia comercial válida (Epidemic Sound, Artlist o pista propia).

---

## 5. Próximos pasos recomendados
1. **Validar en TV y PC** el prototipo `Action Fit: Misión Ciudad` (tanto con móvil como en Modo Vídeo).
2. **Sustituir los actores 3D** de `actionCityScene.ts` (villano en ventana, dron jefe, mini-drones y zapatillas) cuando estén listos los modelos `.glb` definitivos.
3. **Añadir grabador directo en navegador** (`MediaRecorder` del canvas + audio) o selector de duración de rutina (3 min / 8 min / 15 min) para exportar vídeos de YouTube con un solo clic.
4. **Incorporar nuevos mundos** reutilizando el mismo pipeline de texturas compartidas: *Wild West Speed Run* (Kids) y *Misión Tejados Nocturnos / Metro* (Action Fit Adultos).
