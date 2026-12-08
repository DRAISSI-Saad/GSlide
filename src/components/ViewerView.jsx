import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Home,
  Maximize2,
  Minimize2,
  Moon,
  MousePointer,
  PenTool,
  PictureInPicture2,
  RotateCcw,
  X
} from 'lucide-react';

const DRAW_COLORS = ['#ff5555', '#50fa7b', '#89b4fa', '#f9e2af'];

export default function ViewerView({
  pdfDoc,
  pdfTitle,
  currentPage,
  totalPages,
  zoomLevel,
  isBlackScreen,
  isFullscreen,
  pipMode,
  gestureEnabled,
  gestureStatus,
  cooldownPct,
  camStatus,
  cameras = [],
  selectedCameraId = '',
  onSelectCamera,
  drawings,
  laserNorm,
  thumbnails,
  drawColor,
  onChangeDrawColor,
  onBackHome,
  onPrevPage,
  onNextPage,
  onGotoPage,
  onClearDrawings,
  onResetZoom,
  onTogglePip,
  onToggleFullscreen,
  onToggleBlackScreen,
  onToggleGestureEnabled,
  onStartCamera,
  onMouseDrawSegment,
  onMouseLaserMove,
  onMouseLaserLeave,
  previewCanvasRef
}) {
  const stageRef = useRef(null);
  const pdfCanvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const thumbRefs = useRef([]);
  const mouseDrawingRef = useRef(false);
  const lastMouseNormRef = useRef(null);

  const [mouseTool, setMouseTool] = useState('none'); // 'none' | 'laser' | 'draw'
  const [slideSize, setSlideSize] = useState({ width: 800, height: 500 });
  const [pipPos, setPipPos] = useState(() => ({
    x: typeof window !== 'undefined' ? Math.max(16, window.innerWidth - 284) : 24,
    y: typeof window !== 'undefined' ? Math.max(120, window.innerHeight - 365) : 120
  }));
  const pipDragRef = useRef(null);

  // Rendre la page PDF courante à la taille du conteneur * zoomLevel
  useEffect(() => {
    let cancelled = false;
    let renderTask = null;

    async function renderPage() {
      if (!pdfDoc || !stageRef.current || !pdfCanvasRef.current) return;

      const stage = stageRef.current;
      const cw = Math.max(320, stage.clientWidth - 24);
      const ch = Math.max(240, stage.clientHeight - 24);

      const page = await pdfDoc.getPage(currentPage + 1);
      if (cancelled) return;

      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = Math.min(cw / baseViewport.width, ch / baseViewport.height);
      const displayScale = Math.max(0.2, fitScale * zoomLevel);
      const displayViewport = page.getViewport({ scale: displayScale });

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const renderViewport = page.getViewport({ scale: displayScale * dpr });

      const canvas = pdfCanvasRef.current;
      canvas.width = Math.floor(renderViewport.width);
      canvas.height = Math.floor(renderViewport.height);
      canvas.style.width = `${Math.floor(displayViewport.width)}px`;
      canvas.style.height = `${Math.floor(displayViewport.height)}px`;

      setSlideSize({
        width: Math.floor(displayViewport.width),
        height: Math.floor(displayViewport.height)
      });

      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      renderTask = page.render({
        canvasContext: ctx,
        viewport: renderViewport
      });

      try {
        await renderTask.promise;
      } catch {
        // Ignorer l'annulation lors d'un changement rapide de page/zoom
      }
    }

    renderPage();

    const handleResize = () => renderPage();
    window.addEventListener('resize', handleResize);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', handleResize);
      if (renderTask && typeof renderTask.cancel === 'function') {
        renderTask.cancel();
      }
    };
  }, [pdfDoc, currentPage, zoomLevel, pipMode, isFullscreen]);

  // Dessiner les annotations Air Canvas + Pointeur Laser sur l'overlay
  useEffect(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = slideSize.width;
    const h = slideSize.height;
    overlay.width = Math.floor(w * dpr);
    overlay.height = Math.floor(h * dpr);

    const ctx = overlay.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const segments = drawings[currentPage] || [];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const seg of segments) {
      ctx.strokeStyle = seg.color || '#ff5555';
      ctx.lineWidth = seg.width || 4;
      ctx.beginPath();
      ctx.moveTo(seg.x1 * w, seg.y1 * h);
      ctx.lineTo(seg.x2 * w, seg.y2 * h);
      ctx.stroke();
    }

    if (laserNorm) {
      const lx = laserNorm[0] * w;
      const ly = laserNorm[1] * h;

      const grad = ctx.createRadialGradient(lx, ly, 2, lx, ly, 20);
      grad.addColorStop(0, 'rgba(255, 85, 85, 0.95)');
      grad.addColorStop(0.5, 'rgba(255, 85, 85, 0.35)');
      grad.addColorStop(1, 'rgba(255, 85, 85, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(lx, ly, 20, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ff5555';
      ctx.strokeStyle = '#ffb86c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(lx, ly, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(lx, ly, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [slideSize, drawings, currentPage, laserNorm]);

  // Faire défiler la miniature active dans le ruban
  useEffect(() => {
    const el = thumbRefs.current[currentPage];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [currentPage]);

  // Drag du panneau PiP
  useEffect(() => {
    const onPointerMove = (e) => {
      if (!pipDragRef.current) return;
      const { offsetX, offsetY } = pipDragRef.current;
      setPipPos({
        x: Math.max(8, Math.min(window.innerWidth - 270, e.clientX - offsetX)),
        y: Math.max(8, Math.min(window.innerHeight - 240, e.clientY - offsetY))
      });
    };
    const onPointerUp = () => {
      pipDragRef.current = null;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const getOverlayNorm = (e) => {
    const rect = overlayCanvasRef.current.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    ];
  };

  const handleOverlayPointerDown = (e) => {
    if (mouseTool !== 'draw') return;
    mouseDrawingRef.current = true;
    lastMouseNormRef.current = getOverlayNorm(e);
  };

  const handleOverlayPointerMove = (e) => {
    if (mouseTool === 'laser') {
      onMouseLaserMove(getOverlayNorm(e));
      return;
    }
    if (mouseTool === 'draw' && mouseDrawingRef.current) {
      const nextPt = getOverlayNorm(e);
      if (lastMouseNormRef.current) {
        onMouseDrawSegment(lastMouseNormRef.current, nextPt);
      }
      lastMouseNormRef.current = nextPt;
    }
  };

  const handleOverlayPointerUp = () => {
    mouseDrawingRef.current = false;
    lastMouseNormRef.current = null;
  };

  const zoomText = zoomLevel !== 1.0 ? ` (${Math.round(zoomLevel * 100)}%)` : '';

  return (
    <div className="viewer-container">
      {/* Header Toolbar */}
      <header className="viewer-header">
        <div className="header-group">
          <button type="button" className="btn-tool" onClick={onBackHome}>
            <Home size={15} />
            Accueil
          </button>
          <span className="doc-title" title={pdfTitle}>
            📄 {pdfTitle}
          </span>
        </div>

        <div className="header-group">
          <button
            type="button"
            className={`btn-tool ${mouseTool === 'laser' ? 'active' : ''}`}
            title="Tester le pointeur laser à la souris"
            onClick={() => setMouseTool((t) => (t === 'laser' ? 'none' : 'laser'))}
          >
            <MousePointer size={14} />
            Laser
          </button>

          <button
            type="button"
            className={`btn-tool ${mouseTool === 'draw' ? 'active' : ''}`}
            title="Dessiner à la souris sur le slide"
            onClick={() => setMouseTool((t) => (t === 'draw' ? 'none' : 'draw'))}
          >
            <PenTool size={14} />
            Dessiner
          </button>

          <div className="color-dots" title="Couleur du tracé Air Canvas">
            {DRAW_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`color-dot ${drawColor === c ? 'selected' : ''}`}
                style={{ backgroundColor: c }}
                onClick={() => onChangeDrawColor(c)}
                aria-label={`Couleur ${c}`}
              />
            ))}
          </div>

          <button type="button" className="btn-tool" onClick={onClearDrawings}>
            <Eraser size={14} />
            Effacer Dessins
          </button>

          <button type="button" className="btn-tool" onClick={onResetZoom}>
            <RotateCcw size={14} />
            Reset Zoom
          </button>

          <button
            type="button"
            className={`btn-tool ${isBlackScreen ? 'active' : ''}`}
            onClick={onToggleBlackScreen}
            title="Mode Écran Noir (Touche B)"
          >
            <Moon size={14} />
            Écran Noir
          </button>

          <button
            type="button"
            className={`btn-tool ${pipMode ? 'active' : ''}`}
            onClick={onTogglePip}
          >
            <PictureInPicture2 size={14} />
            {pipMode ? 'Sortir PiP' : 'Mode PiP'}
          </button>
        </div>

        <div className="header-group">
          <button
            type="button"
            className="btn-tool"
            onClick={onPrevPage}
            disabled={currentPage === 0}
          >
            <ChevronLeft size={15} />
            Précédent
          </button>

          <span className="page-counter">
            Page {currentPage + 1} / {totalPages}
            {zoomText}
          </span>

          <button
            type="button"
            className="btn-tool"
            onClick={onNextPage}
            disabled={currentPage >= totalPages - 1}
          >
            Suivant
            <ChevronRight size={15} />
          </button>

          <button type="button" className="btn-tool" onClick={onToggleFullscreen}>
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            {isFullscreen ? 'Quitter' : 'Plein Écran'}
          </button>
        </div>
      </header>

      {/* Main Body */}
      <div className="viewer-body">
        <main className="slide-stage" ref={stageRef}>
          {isBlackScreen && (
            <div className="black-screen-overlay" onClick={onToggleBlackScreen}>
              <Moon size={36} />
              <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>
                Écran Noir (Mode Présentateur)
              </div>
              <div style={{ fontSize: '0.85rem' }}>
                Appuyez sur B, fermez le poing ou cliquez pour réafficher le slide
              </div>
            </div>
          )}

          <div
            className="slide-canvas-wrap"
            style={{ width: slideSize.width, height: slideSize.height }}
          >
            <canvas ref={pdfCanvasRef} />
            <canvas
              ref={overlayCanvasRef}
              className="slide-overlay-canvas"
              style={{
                cursor:
                  mouseTool === 'draw'
                    ? 'crosshair'
                    : mouseTool === 'laser'
                      ? 'none'
                      : 'default'
              }}
              onPointerDown={handleOverlayPointerDown}
              onPointerMove={handleOverlayPointerMove}
              onPointerUp={handleOverlayPointerUp}
              onPointerLeave={() => {
                handleOverlayPointerUp();
                if (mouseTool === 'laser') onMouseLaserLeave();
              }}
            />
          </div>
        </main>

        {/* Side Panel (Hidden when PiP mode is active) */}
        {!pipMode && (
          <aside className="side-panel">
            <h3 className="side-panel-title">
              <span>Caméra &amp; Gestes</span>
              {!camStatus.ready && (
                <button type="button" className="btn-mini" onClick={onStartCamera}>
                  Activer
                </button>
              )}
            </h3>

            {cameras.length > 1 && (
              <select
                className="cam-select"
                value={selectedCameraId}
                onChange={(e) => onSelectCamera(e.target.value)}
                aria-label="Sélectionner la caméra"
              >
                {cameras.map((cam, i) => (
                  <option key={cam.deviceId || i} value={cam.deviceId}>
                    {cam.label || `Caméra ${i + 1}`}
                  </option>
                ))}
              </select>
            )}

            <div className="cam-box">
              <canvas ref={previewCanvasRef} width={320} height={240} className="cam-canvas" />
              {!camStatus.ready && (
                <div className="cam-placeholder">
                  <Camera size={28} color="#89b4fa" />
                  <span>{camStatus.label}</span>
                  <button type="button" className="btn-mini" onClick={onStartCamera}>
                    Autoriser la Webcam
                  </button>
                </div>
              )}
            </div>

            <div className="gesture-badge" style={{ color: gestureStatus.color }}>
              {gestureStatus.text}
            </div>

            <div className="cooldown-track" title="Délai de refroidissement entre deux slides">
              <div className="cooldown-fill" style={{ width: `${cooldownPct}%` }} />
            </div>

            <label className="toggle-row">
              <input
                type="checkbox"
                checked={gestureEnabled}
                onChange={(e) => onToggleGestureEnabled(e.target.checked)}
              />
              <span>Activer la détection gestuelle</span>
            </label>

            <div className="guide-box">
              <strong>Raccourcis Gestuels &amp; Clavier</strong>
              • Index tendu : 🔴 Pointeur Laser
              <br />
              • Pouce + Index pincés : ✍️ Dessin
              <br />
              • Pince ouverte : 🔍 Zoom (100%–250%)
              <br />
              • Centre ➔ Gauche : Slide Suivant
              <br />
              • Centre ➔ Droite : Slide Précédent
              <br />
              • Poing fermé / Touche B : Écran Noir
              <br />
              • Flèches / Espace / F11 : Navigation
            </div>
          </aside>
        )}
      </div>

      {/* Floating PiP Window */}
      {pipMode && (
        <div className="pip-floating" style={{ left: pipPos.x, top: pipPos.y }}>
          <div
            className="pip-header"
            onPointerDown={(e) => {
              pipDragRef.current = {
                offsetX: e.clientX - pipPos.x,
                offsetY: e.clientY - pipPos.y
              };
            }}
          >
            <span>📺 Webcam PiP</span>
            <button
              type="button"
              className="pip-close"
              onClick={onTogglePip}
              aria-label="Fermer le mode PiP"
            >
              <X size={14} />
            </button>
          </div>
          <div className="cam-box" style={{ borderRadius: 0, border: 'none' }}>
            <canvas ref={previewCanvasRef} width={320} height={240} className="cam-canvas" />
            {!camStatus.ready && (
              <div className="cam-placeholder">
                <button type="button" className="btn-mini" onClick={onStartCamera}>
                  Activer Webcam
                </button>
              </div>
            )}
          </div>
          <div className="pip-footer" style={{ color: gestureStatus.color }}>
            {gestureStatus.text}
          </div>
        </div>
      )}

      {/* Thumbnail Ribbon */}
      <footer className="thumb-bar">
        {thumbnails.map((thumbUrl, idx) => (
          <button
            key={idx}
            ref={(el) => {
              thumbRefs.current[idx] = el;
            }}
            type="button"
            className={`thumb-item ${idx === currentPage ? 'active' : ''}`}
            onClick={() => onGotoPage(idx)}
          >
            <img src={thumbUrl} alt={`Page ${idx + 1}`} />
            <span>{idx + 1}</span>
          </button>
        ))}
      </footer>
    </div>
  );
}
