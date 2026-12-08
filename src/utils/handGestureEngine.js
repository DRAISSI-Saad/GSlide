import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { OneEuroFilter } from './oneEuroFilter';

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],        // Pouce
  [0, 5], [5, 6], [6, 7], [7, 8],        // Index
  [5, 9], [9, 10], [10, 11], [11, 12],   // Majeur
  [9, 13], [13, 14], [14, 15], [15, 16], // Annulaire
  [13, 17], [17, 18], [18, 19], [19, 20],// Auriculaire
  [0, 17]                                // Paume
];

function isFist(landmarks) {
  const fingerTips = [8, 12, 16, 20];
  const fingerBases = [5, 9, 13, 17];
  let closed = 0;
  for (let i = 0; i < 4; i++) {
    if (landmarks[fingerTips[i]].y > landmarks[fingerBases[i]].y) {
      closed += 1;
    }
  }
  return closed === 4;
}

function isIndexPointing(landmarks) {
  const indexOpen = landmarks[8].y < landmarks[6].y;
  const middleClosed = landmarks[12].y > landmarks[10].y;
  const ringClosed = landmarks[16].y > landmarks[14].y;
  const pinkyClosed = landmarks[20].y > landmarks[18].y;
  return indexOpen && middleClosed && ringClosed && pinkyClosed;
}

function getPinchInfo(landmarks) {
  const p4 = landmarks[4];
  const p8 = landmarks[8];
  const dist = Math.hypot(p4.x - p8.x, p4.y - p8.y);
  return {
    isPinch: dist < 0.06,
    dist
  };
}

export class HandGestureEngine {
  constructor() {
    this.landmarker = null;
    this.pointerFilterX = new OneEuroFilter(0.8, 0.02);
    this.pointerFilterY = new OneEuroFilter(0.8, 0.02);
    this.pinchFilter = new OneEuroFilter(1.2, 0.01);
    this.lastVideoTime = -1;
  }

  async init() {
    if (this.landmarker) return this.landmarker;

    const attempts = [
      { wasm: '/wasm', model: '/hand_landmarker.task', delegate: 'GPU' },
      { wasm: '/wasm', model: '/hand_landmarker.task', delegate: 'CPU' },
      {
        wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm',
        model: '/hand_landmarker.task',
        delegate: 'CPU'
      },
      {
        wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm',
        model:
          'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
        delegate: 'CPU'
      }
    ];

    let lastErr = null;
    for (const attempt of attempts) {
      try {
        const vision = await FilesetResolver.forVisionTasks(attempt.wasm);
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: attempt.model,
            delegate: attempt.delegate
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.6,
          minTrackingConfidence: 0.6
        });
        return this.landmarker;
      } catch (err) {
        lastErr = err;
      }
    }

    throw lastErr || new Error('Impossible de charger le modèle MediaPipe HandLandmarker.');
  }

  resetFilters() {
    this.pointerFilterX.reset();
    this.pointerFilterY.reset();
    this.pinchFilter.reset();
  }

  /**
   * Traite la frame vidéo courante, dessine le retour miroir + squelette sur previewCanvas,
   * et retourne { gesture, wristX, extraData }.
   */
  processFrame(videoEl, previewCanvas, gestureEnabled = true) {
    const emptyResult = {
      gesture: null,
      wristX: null,
      extraData: {
        indexNorm: null,
        isPinching: false,
        pinchDist: null,
        isDrawing: false
      }
    };

    if (
      !videoEl ||
      videoEl.readyState < 2 ||
      !videoEl.videoWidth ||
      !videoEl.videoHeight
    ) {
      return emptyResult;
    }

    const ctx = previewCanvas ? previewCanvas.getContext('2d') : null;
    const width = previewCanvas ? previewCanvas.width : videoEl.videoWidth;
    const height = previewCanvas ? previewCanvas.height : videoEl.videoHeight;

    // 1. Dessiner le flux webcam en miroir (comme cv2.flip(frame, 1))
    if (ctx) {
      ctx.save();
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(videoEl, 0, 0, width, height);
      ctx.restore();

      // Lignes de zones Gauche / Centre / Droite
      ctx.strokeStyle = 'rgba(205, 214, 244, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(width / 3, 0);
      ctx.lineTo(width / 3, height);
      ctx.moveTo((2 * width) / 3, 0);
      ctx.lineTo((2 * width) / 3, height);
      ctx.stroke();

      ctx.fillStyle = 'rgba(205, 214, 244, 0.6)';
      ctx.font = 'bold 10px Inter, system-ui, sans-serif';
      ctx.fillText('SUIVANT', 8, height - 8);
      ctx.fillText('CENTRE', width / 3 + 10, height - 8);
      ctx.fillText('PRÉC.', (2 * width) / 3 + 10, height - 8);
    }

    if (!gestureEnabled || !this.landmarker) {
      return emptyResult;
    }

    const nowMs = performance.now();
    if (videoEl.currentTime === this.lastVideoTime) {
      return null; // Frame identique, ne rien écraser
    }
    this.lastVideoTime = videoEl.currentTime;

    let result;
    try {
      result = this.landmarker.detectForVideo(videoEl, nowMs);
    } catch {
      return emptyResult;
    }

    if (!result?.landmarks || result.landmarks.length === 0) {
      this.resetFilters();
      return emptyResult;
    }

    // Miroir X pour correspondre à la vue miroir affichée à l'écran
    const mirroredHands = result.landmarks.map((hand) =>
      hand.map((lm) => ({ x: 1 - lm.x, y: lm.y, z: lm.z }))
    );

    if (ctx) {
      for (const landmarks of mirroredHands) {
        this._drawLandmarks(ctx, landmarks, width, height);
      }
    }

    if (mirroredHands.length >= 2) {
      return {
        gesture: 'BOTH_HANDS',
        wristX: null,
        extraData: emptyResult.extraData
      };
    }

    const landmarks = mirroredHands[0];
    const nowSec = nowMs / 1000;

    const rawIx = landmarks[8].x;
    const rawIy = landmarks[8].y;
    const smoothIx = Math.max(0, Math.min(1, this.pointerFilterX.filter(rawIx, nowSec)));
    const smoothIy = Math.max(0, Math.min(1, this.pointerFilterY.filter(rawIy, nowSec)));

    const { isPinch, dist: rawDist } = getPinchInfo(landmarks);
    const smoothDist = this.pinchFilter.filter(rawDist, nowSec);

    const extraData = {
      indexNorm: [smoothIx, smoothIy],
      isPinching: isPinch,
      pinchDist: smoothDist,
      isDrawing: false
    };

    // 1. Poing fermé -> Écran noir
    if (isFist(landmarks)) {
      return {
        gesture: 'FIST',
        wristX: Math.round(landmarks[0].x * width),
        extraData
      };
    }

    // 2. Pincement actif -> Air Canvas (Dessin)
    if (isPinch) {
      extraData.isDrawing = true;
      return {
        gesture: 'DRAW',
        wristX: Math.round(smoothIx * width),
        extraData
      };
    }

    // 3. Index tendu -> Pointeur Laser Virtuel
    if (isIndexPointing(landmarks)) {
      return {
        gesture: 'POINTER',
        wristX: Math.round(smoothIx * width),
        extraData
      };
    }

    // 4. Pince ouverte -> Zoom Pinch
    const middleClosed = landmarks[12].y > landmarks[10].y;
    if (middleClosed && !isPinch && smoothDist < 0.22) {
      return {
        gesture: 'PINCH',
        wristX: Math.round(smoothIx * width),
        extraData
      };
    }

    // 5. Navigation Gauche / Centre / Droite
    const wristX = landmarks[0].x;
    if (wristX < 1 / 3) {
      return { gesture: 'LEFT', wristX: Math.round(wristX * width), extraData };
    }
    if (wristX > 2 / 3) {
      return { gesture: 'RIGHT', wristX: Math.round(wristX * width), extraData };
    }
    return { gesture: 'CENTER', wristX: Math.round(wristX * width), extraData };
  }

  _drawLandmarks(ctx, landmarks, width, height) {
    ctx.strokeStyle = '#a6e3a1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [p1, p2] of HAND_CONNECTIONS) {
      ctx.moveTo(landmarks[p1].x * width, landmarks[p1].y * height);
      ctx.lineTo(landmarks[p2].x * width, landmarks[p2].y * height);
    }
    ctx.stroke();

    ctx.fillStyle = '#f38ba8';
    for (const lm of landmarks) {
      ctx.beginPath();
      ctx.arc(lm.x * width, lm.y * height, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bout de l'index mis en évidence
    const indexTip = landmarks[8];
    ctx.fillStyle = '#f9e2af';
    ctx.beginPath();
    ctx.arc(indexTip.x * width, indexTip.y * height, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  dispose() {
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
  }
}
