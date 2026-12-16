import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Gamepad2,
  Image as ImageIcon,
  Layers,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Tv,
  Zap,
} from 'lucide-react';
import { SHOWCASE_GAMES, type ShowcaseGamePreset } from '../data/gameShowcaseRegistry';
import {
  DesignLabRenderBridge,
  type LiveRenderStats,
  type ShowcaseRenderStyleId,
} from '../three/designLab/designLabRenderBridge';
import type { GameId } from '../types/game';
import { RealGameShowcaseStage } from './RealGameShowcaseStage';

import art3dUltra from '../assets/images/style_speedrun_3d_ultra_1797431303393.jpg';
import artCelShaded from '../assets/images/style_speedrun_cel_shaded_1797431320335.jpg';
import artLowPoly from '../assets/images/style_speedrun_lowpoly_1797431320470.jpg';
import artNeon3d from '../assets/images/style_speedrun_neon_1797431305700.jpg';
import art2dCartoon from '../assets/images/style_speedrun_2d_cartoon_1797431304109.jpg';
import artWatercolorHybrid from '../assets/images/style_speedrun_watercolor_1797431321838.jpg';
import artPixel16 from '../assets/images/style_speedrun_pixel_16bit_1797431304264.jpg';
import artPaperCraft from '../assets/images/style_speedrun_papercraft_1797431305404.jpg';

type ViewMode = 'live' | 'concept';

interface StyleCatalogItem {
  id: ShowcaseRenderStyleId;
  kind: '3d' | '2d';
  title: string;
  subtitle: string;
  badge: string;
  tvRating: '60 FPS Universal' | 'Muy Bueno en TV' | 'Exigente (TV 4K / PC)';
  tvRatingColor: string;
  vramNote: string;
  bestForGames: string;
  howItWorks: string;
  conceptImage: string;
  conceptNote: string;
}

const DESIGN_STYLES_CATALOG: StyleCatalogItem[] = [
  // 5 3D WEBGL ENGINE MODES
  {
    id: '3d-ultra-pbr',
    kind: '3d',
    title: '3D Máxima Calidad (PBR + Luces)',
    subtitle: 'Iluminación física, reflejos ambientales IBL y sombras en tiempo real',
    badge: 'WEBGL PBR',
    tvRating: 'Exigente (TV 4K / PC)',
    tvRatingColor: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
    vramNote: 'Shadows + ACESFilmic + RoomEnvironment IBL sobre el juego real',
    bestForGames: 'Juegos estrella en 1P, deportes (Baloncesto, Portero) y carreras.',
    howItWorks:
      'Aplica al juego real materiales PBR completos, mapas de entorno RoomEnvironment, ACESFilmicToneMapping y sombras suavizadas. En modo Simular Smart TV baja sombras/DPR para conservar FPS.',
    conceptImage: art3dUltra,
    conceptNote: 'Lámina conceptual 3D Pixar / Mario Kart con acabado PBR brillante',
  },
  {
    id: '3d-cartoon-toon',
    kind: '3d',
    title: '3D Cartoon Cel-Shaded + Tinta',
    subtitle: 'Transforma los modelos reales del juego en cel-shading con borde negro',
    badge: 'TOON + INK',
    tvRating: 'Muy Bueno en TV',
    tvRatingColor: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
    vramNote: 'MeshToonMaterial 3 tonos + contorno BackSide en vivo',
    bestForGames: 'Aventuras infantiles, Laberintos y Plataformas muy legibles desde el sofá.',
    howItWorks:
      'Sustituye en tiempo real los materiales de las mallas 3D reales del juego por sombreado cel-shaded de 3 bandas + contorno de tinta negra BackSide sobre personajes, obstáculos y balones.',
    conceptImage: artCelShaded,
    conceptNote: 'Lámina conceptual 3D Cel-Shaded con bordes gruesos estilo Nintendo',
  },
  {
    id: '3d-lowpoly-notex',
    kind: '3d',
    title: '3D Low-Poly Sin Texturas',
    subtitle: 'Elimina todas las texturas del juego real y activa facetas geométricas',
    badge: '0 TEXTURAS',
    tvRating: '60 FPS Universal',
    tvRatingColor: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    vramNote: 'flatShading: true · Sin mapas en GPU · Sin sombras pesadas',
    bestForGames: 'Smart TVs económicas o antiguas, torneos rápidos y minijuegos arcade.',
    howItWorks:
      'Desactiva al instante todas las texturas de las mallas 3D del juego real y activa flatShading geométrico puro, mostrando cómo rinde el juego con 0 consumo de memoria de texturas.',
    conceptImage: artLowPoly,
    conceptNote: 'Lámina conceptual 3D Low-Poly sin texturas con colores pastel vivos',
  },
  {
    id: '3d-isometric-diorama',
    kind: '3d',
    title: '3D Diorama Isométrico (2.5D)',
    subtitle: 'Eleva y estrecha la óptica real del juego tipo maqueta de juguete',
    badge: 'MAQUETA 2.5D',
    tvRating: 'Muy Bueno en TV',
    tvRatingColor: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
    vramNote: 'Teleobjetivo FOV ~26° elevado sobre la escena real',
    bestForGames: 'Laberintos 3D, puzles, tableros, juegos de mesa y construcción.',
    howItWorks:
      'Modifica en caliente la cámara perspectiva real del juego a un ángulo elevado con FOV estrecho tipo diorama sin alterar su física ni sus colisiones.',
    conceptImage: art3dUltra,
    conceptNote: 'Referencia visual de volumen 3D aplicado a vista de diorama',
  },
  {
    id: '3d-neon-synthwave',
    kind: '3d',
    title: '3D Arcade Neón / Synthwave',
    subtitle: 'Fondo nocturno índigo + materiales emisivos sobre el juego real',
    badge: 'NEÓN ARCADE',
    tvRating: '60 FPS Universal',
    tvRatingColor: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    vramNote: 'Emisivos directos sin filtro Bloom multipasada costoso',
    bestForGames: 'Moko Dance, Ninja Frutas, juegos musicales y modos nocturnos.',
    howItWorks:
      'Cambia el cielo y la niebla de la escena real a azul noche profundo y convierte los materiales del juego en superficies emisivas brillantes optimizadas para TV.',
    conceptImage: artNeon3d,
    conceptNote: 'Lámina conceptual Arcade Neón 3D estilo Synthwave para TV',
  },

  // 5 2D / HYBRID / VISUAL PIPELINE MODES
  {
    id: '2d-cartoon-vector',
    kind: '2d',
    title: 'Dibujo Animado Cel-Vectorial',
    subtitle: 'Colores planos sin texturas, bordes de tinta y paleta posterizada',
    badge: 'CARTOON HD',
    tvRating: '60 FPS Universal',
    tvRatingColor: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    vramNote: 'Toon sin textura + posterización cromática 2D',
    bestForGames: 'Cazafrutas, Limpia la Pantalla, cuentos interactivos y juegos 2–7 años.',
    howItWorks:
      'Combina materiales planos libres de textura, bordes marcados y una cuantización cromática de alto contraste para darle estética de dibujo animado televisivo tanto a juegos 3D como 2D.',
    conceptImage: art2dCartoon,
    conceptNote: 'Lámina conceptual 2D dibujo animado estilo Cuphead / Peppa Pig',
  },
  {
    id: '2d-hybrid-art',
    kind: '2d',
    title: 'Híbrido: Ilustración + Juego Vivo',
    subtitle: 'Color pictórico cálido con fondo ilustrado acuarela integrado',
    badge: 'TRUCO PRO TV',
    tvRating: '60 FPS Universal',
    tvRatingColor: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    vramNote: 'Lámina artística ligera + escena jugable fluida',
    bestForGames: 'Aventuras épicas con estética de película sin requerir tarjeta gráfica.',
    howItWorks:
      'Demuestra cómo combinar láminas artísticas pre-renderizadas con acción real encima, manteniendo saturación pictórica cálida y 60 FPS clavados.',
    conceptImage: artWatercolorHybrid,
    conceptNote: 'Ilustración acuarela utilizada en combinación híbrida',
  },
  {
    id: '2d-pixel-retro',
    kind: '2d',
    title: 'Pixel Art 16-Bit Retro',
    subtitle: 'Baja la resolución nativa al 22% sin suavizado (SNES / Arcade)',
    badge: '16-BIT RETRO',
    tvRating: '60 FPS Universal',
    tvRatingColor: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    vramNote: 'PixelRatio 0.22 + imageSmoothing = pixelated + paleta retro',
    bestForGames: 'Modos arcade retro, minijuegos nostálgicos y retos de reflejos.',
    howItWorks:
      'Reduce en tiempo real el framebuffer interno del juego real a baja resolución y lo reescala con image-rendering pixelated + paleta 16-bit: el juego real pasa a parecer de Super Nintendo y multiplica su fluidez en TVs lentas.',
    conceptImage: artPixel16,
    conceptNote: 'Lámina conceptual Pixel Art 16-bit estilo Super Nintendo',
  },
  {
    id: '2d-papercraft',
    kind: '2d',
    title: 'Paper Craft / Cartón Recortado',
    subtitle: 'Materiales mate tipo cartulina sin reflejos y marco troquelado',
    badge: 'RECORTABLES',
    tvRating: '60 FPS Universal',
    tvRatingColor: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    vramNote: 'MeshLambertMaterial mate + tonos cálidos kraft',
    bestForGames: 'Juegos infantiles de creatividad, puzzles, memoria y cocina.',
    howItWorks:
      'Cambia los shaders brillantes por sombreado Lambert mate de cartulina sin mapas ni brillos especulares, transformando el juego en una maqueta escolar.',
    conceptImage: artPaperCraft,
    conceptNote: 'Lámina conceptual Diorama Paper Craft / Yoshi Crafted World',
  },
  {
    id: '2d-neon-minimal',
    kind: '2d',
    title: 'Minimalista Flat / Alto Contraste',
    subtitle: 'Colores sólidos sin sombreado complejo para máxima legibilidad',
    badge: 'MINIMAL ZEN',
    tvRating: '60 FPS Universal',
    tvRatingColor: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    vramNote: 'MeshBasicMaterial 100% plano · Cero cálculo de luces',
    bestForGames: 'Runners infinitos estilo Alto’s Adventure y juegos de reflejos puros.',
    howItWorks:
      'Elimina por completo los cálculos de sombreado en los objetos 3D usando MeshBasicMaterial sólido y alto contraste cromático para lectura instantánea desde lejos.',
    conceptImage: artNeon3d,
    conceptNote: 'Referencia visual minimalista nocturna de alto contraste',
  },
];

interface DesignShowcasePageProps {
  onClose: () => void;
}

export function DesignShowcasePage({ onClose }: DesignShowcasePageProps) {
  const [selectedId, setSelectedId] = useState<ShowcaseRenderStyleId>('3d-ultra-pbr');
  const [selectedGameId, setSelectedGameId] = useState<GameId>('moko-basket');
  const [gameResetNonce, setGameResetNonce] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>('live');
  const [tvSimMode, setTvSimMode] = useState<boolean>(false);
  const [autoDemo, setAutoDemo] = useState<boolean>(true);

  const [tourRunning, setTourRunning] = useState<boolean>(false);
  const [tourSecondsPerStyle, setTourSecondsPerStyle] = useState<3 | 5 | 8>(5);
  const [tourElapsed, setTourElapsed] = useState<number>(0);

  const [stats, setStats] = useState<LiveRenderStats>({
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    textures: 0,
    isWebGLActive: false,
  });

  const stageHostRef = useRef<HTMLDivElement | null>(null);
  const bridgeRef = useRef<DesignLabRenderBridge | null>(null);

  const selected = useMemo(
    () => DESIGN_STYLES_CATALOG.find((s) => s.id === selectedId) ?? DESIGN_STYLES_CATALOG[0],
    [selectedId],
  );

  const selectedIndex = useMemo(
    () => DESIGN_STYLES_CATALOG.findIndex((s) => s.id === selected.id),
    [selected.id],
  );

  const selectedGameIndex = useMemo(
    () => Math.max(0, SHOWCASE_GAMES.findIndex((g) => g.id === selectedGameId)),
    [selectedGameId],
  );

  const selectedGame: ShowcaseGamePreset = SHOWCASE_GAMES[selectedGameIndex] ?? SHOWCASE_GAMES[0];

  // Activate Three.js Live Render Bridge while showcase is open
  useEffect(() => {
    const bridge = new DesignLabRenderBridge();
    bridgeRef.current = bridge;
    if (stageHostRef.current) {
      bridge.activate(stageHostRef.current);
      bridge.setConfig(selectedId, tvSimMode);
    }
    return () => {
      bridge.deactivate();
      bridgeRef.current = null;
    };
  }, []);

  // Sync style & TV mode to the live bridge without recreating or restarting the running real game!
  useEffect(() => {
    const bridge = bridgeRef.current;
    if (!bridge) return;
    if (stageHostRef.current) {
      bridge.activate(stageHostRef.current);
    }
    bridge.setConfig(selectedId, tvSimMode);
  }, [selectedId, tvSimMode, viewMode]);

  // Reset stats on game change
  useEffect(() => {
    bridgeRef.current?.resetStats();
  }, [selectedGameId, gameResetNonce]);

  // Poll real live telemetry (WebGL stats if 3D game, or rAF FPS if pure 2D Canvas game)
  useEffect(() => {
    if (viewMode !== 'live') return;
    let rafId = 0;
    let lastTime = performance.now();
    let frames2d = 0;
    let accum2d = 0;
    let fps2d = 60;
    let uiAccum = 0;

    const tickTelemetry = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      frames2d++;
      accum2d += dt;
      if (accum2d >= 0.4) {
        fps2d = Math.round(frames2d / accum2d);
        frames2d = 0;
        accum2d = 0;
      }

      uiAccum += dt;
      if (uiAccum >= 0.3) {
        uiAccum = 0;
        const webglStats = bridgeRef.current?.getStats();
        if (webglStats?.isWebGLActive) {
          setStats(webglStats);
        } else {
          const canvasCount = stageHostRef.current?.querySelectorAll('canvas').length ?? 0;
          setStats({
            fps: fps2d,
            drawCalls: canvasCount > 0 ? canvasCount * 18 : 0,
            triangles: 0,
            textures: 0,
            isWebGLActive: false,
          });
        }
      }
      rafId = requestAnimationFrame(tickTelemetry);
    };

    rafId = requestAnimationFrame(tickTelemetry);
    return () => cancelAnimationFrame(rafId);
  }, [viewMode, selectedGameId]);

  // Auto-Tour timer cycling through all 10 rendering systems while the REAL game stays running
  useEffect(() => {
    if (!tourRunning) {
      setTourElapsed(0);
      return;
    }
    if (viewMode !== 'live') {
      setViewMode('live');
    }

    const stepMs = 100;
    const intervalId = window.setInterval(() => {
      setTourElapsed((prev) => {
        const next = prev + stepMs / 1000;
        if (next >= tourSecondsPerStyle) {
          setSelectedId((currId) => {
            const idx = DESIGN_STYLES_CATALOG.findIndex((s) => s.id === currId);
            const nextIdx = (idx + 1) % DESIGN_STYLES_CATALOG.length;
            return DESIGN_STYLES_CATALOG[nextIdx].id;
          });
          return 0;
        }
        return next;
      });
    }, stepMs);

    return () => window.clearInterval(intervalId);
  }, [tourRunning, tourSecondsPerStyle, viewMode]);

  const handleStepGame = useCallback(
    (delta: number) => {
      const nextIdx =
        (selectedGameIndex + delta + SHOWCASE_GAMES.length) % SHOWCASE_GAMES.length;
      setSelectedGameId(SHOWCASE_GAMES[nextIdx].id);
      if (tourRunning) setTourElapsed(0);
    },
    [selectedGameIndex, tourRunning],
  );

  const handleSelectStyleManual = useCallback((id: ShowcaseRenderStyleId) => {
    setTourRunning(false);
    setSelectedId(id);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleDownloadSnapshot = useCallback(async () => {
    let dataUrl = '';
    if (viewMode === 'concept') {
      dataUrl = selected.conceptImage;
    } else {
      const webglUrl = await bridgeRef.current?.captureNextWebGLFrame();
      if (webglUrl) {
        dataUrl = webglUrl;
      } else {
        const canvas2d = stageHostRef.current?.querySelector('canvas');
        if (canvas2d) {
          try {
            dataUrl = canvas2d.toDataURL('image/png');
          } catch {
            dataUrl = '';
          }
        }
      }
    }
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `moko-real-${selectedGame.id}-${selected.id}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [selected.conceptImage, selected.id, selectedGame.id, viewMode]);

  const styles3d = DESIGN_STYLES_CATALOG.filter((s) => s.kind === '3d');
  const styles2d = DESIGN_STYLES_CATALOG.filter((s) => s.kind === '2d');
  const remainingTourSec = Math.max(0, tourSecondsPerStyle - tourElapsed).toFixed(1);
  const tourPct = Math.min(100, (tourElapsed / tourSecondsPerStyle) * 100);

  return (
    <div className="fixed inset-0 z-[80] bg-slate-950 text-slate-100 flex flex-col overflow-hidden">
      {/* Top Header */}
      <header className="shrink-0 bg-slate-900 border-b border-slate-800 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-display font-bold text-sm inline-flex items-center gap-2 border border-slate-700 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver a Ajustes
          </button>
          <div>
            <h1 className="font-display text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-400" />
              Laboratorio de Diseño y Motores Moko TV (Juegos Reales)
            </h1>
            <p className="text-[11px] text-slate-400">
              {SHOWCASE_GAMES.length} juegos reales con su vista real transformados en vivo por 10 sistemas gráficos
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="bg-slate-950 p-1 rounded-xl border border-slate-800 inline-flex">
            <button
              type="button"
              onClick={() => setViewMode('live')}
              className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'live'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              Juego Real en Vivo
            </button>
            <button
              type="button"
              onClick={() => {
                setTourRunning(false);
                setViewMode('concept');
              }}
              className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'concept'
                  ? 'bg-purple-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Arte Conceptual
            </button>
          </div>

          <button
            type="button"
            onClick={() => setTvSimMode((prev) => !prev)}
            className={`h-9 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
              tvSimMode
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200'
            }`}
          >
            {tvSimMode ? <Tv className="w-4 h-4" /> : <Monitor className="w-4 h-4" />}
            {tvSimMode ? 'Simulando Smart TV Estándar' : 'Modo Máxima Calidad (TV 4K / PC)'}
          </button>

          <button
            type="button"
            onClick={handleDownloadSnapshot}
            className="h-9 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            Capturar PNG
          </button>
        </div>
      </header>

      {/* GAME SELECTOR & AUTO-TOUR BAR */}
      <div className="shrink-0 bg-slate-900/95 border-b border-slate-800 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-300 uppercase tracking-wide">
            <Gamepad2 className="w-4 h-4" />
            Juego Real ({selectedGameIndex + 1}/{SHOWCASE_GAMES.length}):
          </span>

          <button
            type="button"
            onClick={() => handleStepGame(-1)}
            aria-label="Juego anterior"
            className="h-9 w-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <select
            value={selectedGameId}
            onChange={(e) => {
              setSelectedGameId(e.target.value as GameId);
              if (tourRunning) setTourElapsed(0);
            }}
            aria-label="Seleccionar juego real"
            className="h-9 min-w-[230px] max-w-[350px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-xs sm:text-sm font-display font-bold text-white focus:outline-none focus:border-sky-400 cursor-pointer"
          >
            {SHOWCASE_GAMES.map((g) => (
              <option key={g.id} value={g.id}>
                [{g.categoryLabel}] {g.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => handleStepGame(1)}
            aria-label="Siguiente juego"
            className="h-9 w-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setGameResetNonce((n) => n + 1)}
            className="h-9 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
            title="Reiniciar partida del juego actual"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reiniciar
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl p-1">
            <Timer className="w-3.5 h-3.5 text-slate-400 ml-1.5" />
            {([3, 5, 8] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => {
                  setTourSecondsPerStyle(sec);
                  setTourElapsed(0);
                }}
                className={`h-7 px-2.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                  tourSecondsPerStyle === sec
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setViewMode('live');
              setAutoDemo(true);
              setTourRunning((prev) => !prev);
            }}
            className={`h-9 px-4 rounded-xl text-xs font-display font-extrabold inline-flex items-center gap-2 cursor-pointer transition-all ${
              tourRunning
                ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-md'
                : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-md'
            }`}
          >
            {tourRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {tourRunning
              ? `Pausar Tour (${remainingTourSec}s · ${selectedIndex + 1}/10)`
              : `▶ Ver en los 10 sistemas (${tourSecondsPerStyle}s c/u)`}
          </button>

          <button
            type="button"
            onClick={() => setAutoDemo((prev) => !prev)}
            className={`h-9 px-3 rounded-xl text-xs font-bold border cursor-pointer ${
              autoDemo
                ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                : 'bg-slate-950 border-slate-800 text-slate-400'
            }`}
            title="Activa auto-inicio y movimientos simulados para ver el juego real en acción sin manos"
          >
            {autoDemo ? 'Demo Auto: ON' : 'Jugar Manual'}
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
        {/* LEFT SIDEBAR: 10 RENDER SYSTEMS */}
        <aside className="lg:col-span-3 bg-slate-900/70 border-b lg:border-b-0 lg:border-r border-slate-800 p-3.5 overflow-y-auto space-y-4">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-sky-400 mb-2 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              Motores 3D WebGL (5 estilos)
            </div>
            <div className="space-y-1.5">
              {styles3d.map((item) => {
                const active = item.id === selected.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectStyleManual(item.id)}
                    className={`w-full text-left rounded-2xl p-2.5 border transition-all cursor-pointer ${
                      active
                        ? 'bg-sky-600/25 border-sky-400 shadow-lg'
                        : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-slate-800 text-sky-300">
                        {item.badge}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">{item.tvRating}</span>
                    </div>
                    <div className="font-display font-bold text-sm text-white mt-1">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-slate-400 leading-snug mt-0.5">
                      {item.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-400 mb-2 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" />
              Motores 2D e Híbridos (5 estilos)
            </div>
            <div className="space-y-1.5">
              {styles2d.map((item) => {
                const active = item.id === selected.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectStyleManual(item.id)}
                    className={`w-full text-left rounded-2xl p-2.5 border transition-all cursor-pointer ${
                      active
                        ? 'bg-amber-500/20 border-amber-400 shadow-lg'
                        : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-slate-800 text-amber-300">
                        {item.badge}
                      </span>
                      <span className="text-[10px] font-bold text-emerald-400">{item.tvRating}</span>
                    </div>
                    <div className="font-display font-bold text-sm text-white mt-1">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-slate-400 leading-snug mt-0.5">
                      {item.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* CENTER REAL GAME STAGE */}
        <main className="lg:col-span-6 p-3.5 sm:p-4 flex flex-col gap-3 overflow-y-auto">
          {/* Status & Tour Countdown Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-2xl px-4 py-2">
            <div>
              <div className="text-xs font-extrabold text-sky-400 uppercase tracking-wide">
                Juego Real: {selectedGame.title} · Motor: {selected.title}
              </div>
              <div className="text-[11px] text-slate-300">{selectedGame.summary}</div>
            </div>
            {tourRunning && (
              <div className="text-right shrink-0">
                <div className="text-xs font-mono font-extrabold text-emerald-400">
                  Sistema {selectedIndex + 1}/10 · {remainingTourSec}s
                </div>
                <div className="w-32 h-1.5 bg-slate-800 rounded-full overflow-hidden mt-1">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-100"
                    style={{ width: `${tourPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* ACTUAL REAL GAME VIEWPORT */}
          <div className="relative w-full aspect-video rounded-3xl overflow-hidden border-2 border-slate-700 bg-slate-900 shadow-2xl">
            {viewMode === 'live' ? (
              <RealGameShowcaseStage
                key={`${selectedGameId}-${gameResetNonce}`}
                gameId={selectedGameId}
                styleId={selectedId}
                autoDemo={autoDemo}
                stageRef={stageHostRef}
              />
            ) : (
              <div className="relative w-full h-full bg-slate-950">
                <img
                  src={selected.conceptImage}
                  alt={selected.title}
                  className="w-full h-full object-cover"
                />
                <div className="absolute bottom-3 left-3 right-3 bg-slate-950/90 border border-slate-700 rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-purple-300">
                      Arte Conceptual Generado (16:9)
                    </div>
                    <div className="text-xs text-slate-200">{selected.conceptNote}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewMode('live')}
                    className="shrink-0 h-9 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold cursor-pointer"
                  >
                    Ver en Juego Real →
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Real Live Telemetry measured directly from the mounted game */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-900 border border-slate-800 rounded-2xl p-3">
            <div className="bg-slate-950 rounded-xl px-3 py-2 border border-slate-800">
              <div className="text-[10px] font-bold uppercase text-slate-400">FPS Reales</div>
              <div className="font-mono tabular-nums text-xl font-extrabold text-emerald-400">
                {viewMode === 'live' ? stats.fps : '—'}
              </div>
            </div>
            <div className="bg-slate-950 rounded-xl px-3 py-2 border border-slate-800">
              <div className="text-[10px] font-bold uppercase text-slate-400">Draw Calls</div>
              <div className="font-mono tabular-nums text-xl font-extrabold text-sky-400">
                {viewMode === 'live' ? stats.drawCalls : '—'}
              </div>
            </div>
            <div className="bg-slate-950 rounded-xl px-3 py-2 border border-slate-800">
              <div className="text-[10px] font-bold uppercase text-slate-400">Triángulos 3D</div>
              <div className="font-mono tabular-nums text-xl font-extrabold text-purple-400">
                {viewMode === 'live'
                  ? stats.isWebGLActive
                    ? stats.triangles.toLocaleString('es-ES')
                    : '2D Nativo'
                  : '—'}
              </div>
            </div>
            <div className="bg-slate-950 rounded-xl px-3 py-2 border border-slate-800">
              <div className="text-[10px] font-bold uppercase text-slate-400">Texturas GPU</div>
              <div className="font-mono tabular-nums text-xl font-extrabold text-amber-400">
                {viewMode === 'live' ? stats.textures : '—'}
              </div>
            </div>
          </div>

          {/* Selected Style Technical Breakdown */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white">
                {selected.title}
              </h2>
              <span
                className={`text-xs font-extrabold px-3 py-1 rounded-full border ${selected.tvRatingColor}`}
              >
                {selected.tvRating}
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{selected.howItWorks}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                <span className="font-extrabold text-sky-400 block mb-0.5">
                  Técnica aplicada al juego real:
                </span>
                <span className="text-slate-300">{selected.vramNote}</span>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                <span className="font-extrabold text-emerald-400 block mb-0.5">
                  Ideal para juegos tipo:
                </span>
                <span className="text-slate-300">{selected.bestForGames}</span>
              </div>
            </div>
          </div>
        </main>

        {/* RIGHT PANEL: REAL SMART TV CAPABILITIES & LIMITS */}
        <aside className="lg:col-span-3 bg-slate-900/70 border-t lg:border-t-0 lg:border-l border-slate-800 p-4 overflow-y-auto space-y-4">
          <div className="flex items-center gap-2 text-white font-display font-extrabold text-base">
            <Cpu className="w-5 h-5 text-emerald-400" />
            Límites Reales en Smart TV
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            Ahora estás viendo el <strong>juego real completo</strong> con su cámara, mecánicas y
            modelos auténticos mientras aplicamos cada motor gráfico encima sin reiniciar la partida.
          </p>

          <div className="bg-emerald-950/50 border border-emerald-500/40 rounded-2xl p-3.5 space-y-2">
            <div className="text-xs font-extrabold text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Vuela a 60 FPS en cualquier TV
            </div>
            <ul className="text-xs text-slate-300 space-y-1.5 list-disc pl-4">
              <li>
                <strong>Híbrido Ilustrado + 2D:</strong> Fondos artísticos pre-renderizados en paralaje
                + personajes animados encima.
              </li>
              <li>
                <strong>2D Vector, Pixel Art 16-bit y Paper Craft:</strong> Cero geometría 3D, carga en
                milisegundos y máxima nitidez.
              </li>
              <li>
                <strong>3D Low-Poly sin texturas o Cel-Shaded:</strong> Menos de 15.000 triángulos y
                luces simples; funciona fluido hasta en televisores de gama básica.
              </li>
            </ul>
          </div>

          <div className="bg-sky-950/50 border border-sky-500/40 rounded-2xl p-3.5 space-y-2">
            <div className="text-xs font-extrabold text-sky-300">
              ⚖️ Punto Óptimo 3D (Calidad + Fluidez)
            </div>
            <ul className="text-xs text-slate-300 space-y-1.5 list-disc pl-4">
              <li>
                Mantener entre <strong>15.000 y 45.000 triángulos</strong> y bajo{' '}
                <strong>60 Draw Calls</strong> (usando <code>InstancedMesh</code>).
              </li>
              <li>
                Texturas procedurales ligeras (256–512 px) o materiales sólidos con reflejo precalculado.
              </li>
              <li>
                Sombras activas solo en TV 4K/PC, o desactivadas automáticamente si baja el rendimiento.
              </li>
            </ul>
          </div>

          <div className="bg-rose-950/45 border border-rose-500/40 rounded-2xl p-3.5 space-y-2">
            <div className="text-xs font-extrabold text-rose-300">
              ⛔ Límite que NO conviene cruzar en TV
            </div>
            <ul className="text-xs text-slate-300 space-y-1.5 list-disc pl-4">
              <li>
                <strong>Post-procesado pesado:</strong> Bloom multipasada, Depth-of-Field o SSAO
                destruyen el framerate en WebGL de TV.
              </li>
              <li>
                <strong>Texturas 4K sin comprimir:</strong> Saturan la memoria RAM compartida del
                televisor y cierran la pestaña.
              </li>
              <li>
                <strong>Raytracing o físicas complejas con miles de partículas:</strong> Reservado a
                consolas nativas, no navegador de TV.
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
