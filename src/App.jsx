import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import HomeView from './components/HomeView';
import ViewerView from './components/ViewerView';
import { HandGestureEngine } from './utils/handGestureEngine';
import { createDemoPdfBytes } from './utils/demoPdf';
import {
  deleteRecentPdf,
  listRecentPdfs,
  saveRecentPdf
} from './utils/recentStorage';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const COOLDOWN_MS = 1400;

export default function App() {
  const [view, setView] = useState('home'); // 'home' | 'viewer'
  const [errorMessage, setErrorMessage] = useState('');
  const [recentFiles, setRecentFiles] = useState([]);

  // État PDF
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pdfTitle, setPdfTitle] = useState('');
  const [currentPage, setCurrentPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [thumbnails, setThumbnails] = useState([]);
  const [zoomLevel, setZoomLevel] = useState(1.0);
  const [isBlackScreen, setIsBlackScreen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipMode, setPipMode] = useState(false);

  // Annotations & Laser
  const [drawings, setDrawings] = useState({});
  const [drawColor, setDrawColor] = useState('#ff5555');
  const [laserNorm, setLaserNorm] = useState(null);

  // Caméra & Gestes
  const [gestureEnabled, setGestureEnabled] = useState(true);
  const [camStatus, setCamStatus] = useState({
    ready: false,
    label: '📷 Webcam inactive (cliquez pour activer)',
    color: '#f9e2af'
  });
  const [gestureStatus, setGestureStatus] = useState({
    text: 'Prêt : Placez la main au centre',
    color: '#a6e3a1'
  });
  const [cooldownPct, setCooldownPct] = useState(100);

  // Refs persistantes
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const engineRef = useRef(null);
  const isStartingCamRef = useRef(false);

  // Refs d'état pour la boucle temps réel
  const currentPageRef = useRef(0);
  const totalPagesRef = useRef(0);
  const zoomLevelRef = useRef(1.0);
  const drawColorRef = useRef('#ff5555');
  const gestureEnabledRef = useRef(true);
  const prevPositionRef = useRef(null);
  const lastActionTimeRef = useRef(performance.now());
  const prevDrawPtRef = useRef(null);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);
  useEffect(() => {
    totalPagesRef.current = totalPages;
  }, [totalPages]);
  useEffect(() => {
    zoomLevelRef.current = zoomLevel;
  }, [zoomLevel]);
  useEffect(() => {
    drawColorRef.current = drawColor;
  }, [drawColor]);
  useEffect(() => {
    gestureEnabledRef.current = gestureEnabled;
  }, [gestureEnabled]);

  // Charger les fichiers récents au démarrage
  useEffect(() => {
    listRecentPdfs().then(setRecentFiles);
  }, []);

  // Synchroniser l'état fullscreen du navigateur
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const nextPage = useCallback(() => {
    setCurrentPage((prev) => {
      if (prev < totalPagesRef.current - 1) {
        prevDrawPtRef.current = null;
        setIsBlackScreen(false);
        return prev + 1;
      }
      return prev;
    });
  }, []);

  const prevPage = useCallback(() => {
    setCurrentPage((prev) => {
      if (prev > 0) {
        prevDrawPtRef.current = null;
        setIsBlackScreen(false);
        return prev - 1;
      }
      return prev;
    });
  }, []);

  const gotoPage = useCallback((idx) => {
    if (idx >= 0 && idx < totalPagesRef.current) {
      prevDrawPtRef.current = null;
      setIsBlackScreen(false);
      setCurrentPage(idx);
    }
  }, []);

  const toggleBlackScreen = useCallback(() => {
    setIsBlackScreen((prev) => !prev);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignorer si bloqué par le navigateur
    }
  }, []);

  // Raccourcis clavier (alignés sur app_dashboard.py)
  useEffect(() => {
    if (view !== 'viewer') return;
    const onKeyDown = (e) => {
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        nextPage();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prevPage();
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        toggleBlackScreen();
      } else if (e.key === 'f' || e.key === 'F' || e.key === 'F11') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, nextPage, prevPage, toggleBlackScreen, toggleFullscreen]);

  // Démarrer la webcam + MediaPipe HandLandmarker
  const startCamera = useCallback(async () => {
    if (isStartingCamRef.current) return;

    const hasLiveStream = Boolean(
      streamRef.current &&
        streamRef.current.getVideoTracks().some((t) => t.readyState === 'live')
    );

    if (hasLiveStream && engineRef.current?.landmarker) {
      setCamStatus({
        ready: true,
        label: '✓ Caméra opérationnelle & IA prête (MediaPipe + OneEuro)',
        color: '#a6e3a1'
      });
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCamStatus({
        ready: false,
        label: 'Caméra non supportée par ce navigateur (HTTPS ou localhost requis)',
        color: '#f38ba8'
      });
      return;
    }

    isStartingCamRef.current = true;
    try {
      if (!hasLiveStream) {
        setCamStatus({
          ready: false,
          label: "📷 Demande d'accès à la webcam…",
          color: '#f9e2af'
        });

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: 'user'
          },
          audio: false
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      }

      // Afficher immédiatement le retour caméra pendant que MediaPipe s'initialise
      setCamStatus({
        ready: true,
        label: '🧠 Caméra active — chargement du modèle IA MediaPipe…',
        color: '#f9e2af'
      });
      setGestureStatus({
        text: 'Chargement du modèle IA…',
        color: '#f9e2af'
      });

      if (!engineRef.current) {
        engineRef.current = new HandGestureEngine();
      }
      await engineRef.current.init();

      setCamStatus({
        ready: true,
        label: '✓ Caméra opérationnelle & IA prête (MediaPipe + OneEuro)',
        color: '#a6e3a1'
      });
      setGestureStatus({
        text: 'Prêt : Placez la main au centre',
        color: '#a6e3a1'
      });
    } catch (err) {
      const msg = err?.name === 'NotAllowedError'
        ? 'Permission webcam refusée dans le navigateur'
        : err?.name === 'NotFoundError'
          ? 'Aucune webcam détectée'
          : err?.message || 'Erreur inconnue';

      const stillLive = Boolean(
        streamRef.current &&
          streamRef.current.getVideoTracks().some((t) => t.readyState === 'live')
      );

      if (!stillLive) {
        streamRef.current = null;
        setCamStatus({
          ready: false,
          label: `Caméra indisponible (${msg})`,
          color: '#f38ba8'
        });
      } else {
        // Caméra active mais échec de MediaPipe : garder la vidéo visible et afficher l'erreur IA
        setCamStatus({
          ready: true,
          label: `Caméra active • IA indisponible (${msg})`,
          color: '#f38ba8'
        });
        setGestureStatus({
          text: `Erreur IA : ${msg}`,
          color: '#f38ba8'
        });
      }
    } finally {
      isStartingCamRef.current = false;
    }
  }, []);

  // Nettoyage caméra à la fermeture
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (engineRef.current) {
        engineRef.current.dispose();
      }
    };
  }, []);

  const recordDrawSegment = useCallback((pt1, pt2) => {
    const pageIdx = currentPageRef.current;
    const color = drawColorRef.current;
    setDrawings((prev) => {
      const existing = prev[pageIdx] || [];
      return {
        ...prev,
        [pageIdx]: [
          ...existing,
          { x1: pt1[0], y1: pt1[1], x2: pt2[0], y2: pt2[1], color, width: 4 }
        ]
      };
    });
  }, []);

  // Boucle de traitement vidéo & gestes (~30 FPS)
  useEffect(() => {
    if (!camStatus.ready) return;

    let rafId = 0;
    let lastTick = 0;

    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastTick < 33) return;
      lastTick = now;

      const elapsed = now - lastActionTimeRef.current;
      const pct = Math.min(100, Math.round((elapsed / COOLDOWN_MS) * 100));
      setCooldownPct(pct);

      const engine = engineRef.current;
      const video = videoRef.current;
      if (!engine || !video) return;

      const output = engine.processFrame(
        video,
        previewCanvasRef.current,
        gestureEnabledRef.current
      );

      if (!output) return;

      const { gesture, extraData } = output;
      const normPt = extraData?.indexNorm;

      if (!gesture) {
        prevDrawPtRef.current = null;
        setLaserNorm(null);
        return;
      }

      if (gesture === 'BOTH_HANDS') {
        prevDrawPtRef.current = null;
        setLaserNorm(null);
        setGestureStatus({
          text: '🖐️🖐️ Deux mains détectées (Pause)',
          color: '#f9e2af'
        });
        return;
      }

      if (gesture === 'POINTER') {
        prevDrawPtRef.current = null;
        setGestureStatus({ text: '🔴 Pointeur Laser Actif', color: '#ff5555' });
        if (normPt) setLaserNorm(normPt);
        return;
      }

      if (gesture === 'DRAW') {
        setLaserNorm(null);
        setGestureStatus({ text: '✍️ Dessin en cours…', color: '#50fa7b' });
        if (normPt) {
          if (prevDrawPtRef.current) {
            recordDrawSegment(prevDrawPtRef.current, normPt);
          }
          prevDrawPtRef.current = normPt;
        }
        return;
      }

      if (gesture === 'PINCH') {
        prevDrawPtRef.current = null;
        setLaserNorm(null);
        const dist = extraData.pinchDist ?? 0.1;
        const targetZoom = Math.max(1.0, Math.min(2.5, 1.0 + (dist - 0.06) * 8.0));
        setGestureStatus({
          text: `🔍 Zoom : ${Math.round(targetZoom * 100)}%`,
          color: '#8be9fd'
        });
        if (Math.abs(zoomLevelRef.current - targetZoom) > 0.08) {
          setZoomLevel(targetZoom);
        }
        return;
      }

      // Autres gestes : couper le laser et le tracé
      prevDrawPtRef.current = null;
      setLaserNorm(null);

      if (gesture === 'CENTER') {
        prevPositionRef.current = 'CENTER';
        setGestureStatus({
          text: 'Position : CENTRE (Prêt)',
          color: '#89b4fa'
        });
      } else if (
        gesture === 'LEFT' &&
        prevPositionRef.current === 'CENTER' &&
        elapsed > COOLDOWN_MS
      ) {
        lastActionTimeRef.current = now;
        prevPositionRef.current = null;
        setGestureStatus({
          text: 'Geste : Gauche ➔ Suivant',
          color: '#a6e3a1'
        });
        nextPage();
      } else if (
        gesture === 'RIGHT' &&
        prevPositionRef.current === 'CENTER' &&
        elapsed > COOLDOWN_MS
      ) {
        lastActionTimeRef.current = now;
        prevPositionRef.current = null;
        setGestureStatus({
          text: 'Geste : Droite ➔ Précédent',
          color: '#a6e3a1'
        });
        prevPage();
      } else if (gesture === 'FIST' && elapsed > COOLDOWN_MS) {
        lastActionTimeRef.current = now;
        prevPositionRef.current = null;
        setGestureStatus({
          text: 'Poing Fermé : Écran Noir',
          color: '#f9e2af'
        });
        toggleBlackScreen();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [camStatus.ready, nextPage, prevPage, recordDrawSegment, toggleBlackScreen]);

  // Génération des miniatures pour le carrousel
  const buildThumbnails = async (doc) => {
    const urls = [];
    const offscreen = document.createElement('canvas');
    const ctx = offscreen.getContext('2d');

    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const thumbScale = Math.min(110 / vp1.height, 140 / vp1.width);
      const viewport = page.getViewport({ scale: thumbScale });

      offscreen.width = Math.max(1, Math.floor(viewport.width));
      offscreen.height = Math.max(1, Math.floor(viewport.height));
      await page.render({ canvasContext: ctx, viewport }).promise;
      urls.push(offscreen.toDataURL('image/jpeg', 0.82));
    }
    setThumbnails(urls);
  };

  const openPdfBytes = async (name, bytes, persistRecent = true) => {
    setErrorMessage('');
    try {
      const loadingTask = pdfjsLib.getDocument({ data: bytes.slice(0) });
      const doc = await loadingTask.promise;
      if (doc.numPages === 0) {
        setErrorMessage('Ce document PDF ne contient aucune page.');
        return;
      }

      if (pdfDoc) {
        try {
          await pdfDoc.destroy();
        } catch {
          // ignore
        }
      }

      setPdfDoc(doc);
      setPdfTitle(name);
      setTotalPages(doc.numPages);
      setCurrentPage(0);
      setZoomLevel(1.0);
      setDrawings({});
      setIsBlackScreen(false);
      setLaserNorm(null);
      setThumbnails([]);
      setView('viewer');

      if (persistRecent) {
        await saveRecentPdf(name, bytes);
        const updated = await listRecentPdfs();
        setRecentFiles(updated);
      }

      buildThumbnails(doc);
    } catch (err) {
      setErrorMessage(`Impossible d'ouvrir ce fichier PDF : ${err?.message || err}`);
    }
  };

  const handleSelectFile = async (file) => {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMessage('Format non supporté : veuillez choisir un fichier .pdf valide.');
      return;
    }
    const buffer = await file.arrayBuffer();
    await openPdfBytes(file.name, new Uint8Array(buffer), true);
  };

  const handleOpenRecent = async (item) => {
    if (!item?.data) return;
    await openPdfBytes(item.name, new Uint8Array(item.data), true);
  };

  const handleDeleteRecent = async (name) => {
    await deleteRecentPdf(name);
    const updated = await listRecentPdfs();
    setRecentFiles(updated);
  };

  const handleOpenDemo = async () => {
    const demoBytes = createDemoPdfBytes();
    await openPdfBytes('GSlide_Demo_Presentation.pdf', demoBytes, false);
  };

  return (
    <>
      <video
        ref={videoRef}
        playsInline
        muted
        style={{
          position: 'fixed',
          width: 2,
          height: 2,
          opacity: 0.001,
          pointerEvents: 'none',
          top: -10,
          left: -10
        }}
      />

      {view === 'home' ? (
        <HomeView
          recentFiles={recentFiles}
          onSelectFile={handleSelectFile}
          onOpenRecent={handleOpenRecent}
          onDeleteRecent={handleDeleteRecent}
          onOpenDemo={handleOpenDemo}
          camStatus={camStatus}
          onStartCamera={startCamera}
          errorMessage={errorMessage}
        />
      ) : (
        <ViewerView
          pdfDoc={pdfDoc}
          pdfTitle={pdfTitle}
          currentPage={currentPage}
          totalPages={totalPages}
          zoomLevel={zoomLevel}
          isBlackScreen={isBlackScreen}
          isFullscreen={isFullscreen}
          pipMode={pipMode}
          gestureEnabled={gestureEnabled}
          gestureStatus={gestureStatus}
          cooldownPct={cooldownPct}
          camStatus={camStatus}
          drawings={drawings}
          laserNorm={laserNorm}
          thumbnails={thumbnails}
          drawColor={drawColor}
          onChangeDrawColor={setDrawColor}
          onBackHome={() => {
            setPipMode(false);
            setView('home');
          }}
          onPrevPage={prevPage}
          onNextPage={nextPage}
          onGotoPage={gotoPage}
          onClearDrawings={() => {
            setDrawings((prev) => {
              const copy = { ...prev };
              delete copy[currentPage];
              return copy;
            });
          }}
          onResetZoom={() => setZoomLevel(1.0)}
          onTogglePip={() => setPipMode((p) => !p)}
          onToggleFullscreen={toggleFullscreen}
          onToggleBlackScreen={toggleBlackScreen}
          onToggleGestureEnabled={setGestureEnabled}
          onStartCamera={startCamera}
          onMouseDrawSegment={recordDrawSegment}
          onMouseLaserMove={setLaserNorm}
          onMouseLaserLeave={() => setLaserNorm(null)}
          previewCanvasRef={previewCanvasRef}
        />
      )}
    </>
  );
}
