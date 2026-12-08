import os
import math
import time
import cv2
import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(CURRENT_DIR, "hand_landmarker.task")

if not os.path.exists(MODEL_PATH):
    raise FileNotFoundError(f"Modèle introuvable: {MODEL_PATH}")

base_options = python.BaseOptions(model_asset_path=MODEL_PATH)
options = vision.HandLandmarkerOptions(
    base_options=base_options,
    num_hands=2,
    min_hand_detection_confidence=0.6,
    min_tracking_confidence=0.6
)
detector = vision.HandLandmarker.create_from_options(options)

HAND_CONNECTIONS = [
    (0, 1), (1, 2), (2, 3), (3, 4),        # Pouce
    (0, 5), (5, 6), (6, 7), (7, 8),        # Index
    (5, 9), (9, 10), (10, 11), (11, 12),   # Majeur
    (9, 13), (13, 14), (14, 15), (15, 16), # Annulaire
    (13, 17), (17, 18), (18, 19), (19, 20),# Auriculaire
    (0, 17)                                # Paume
]

class OneEuroFilter:
    """Filtre anti-tremblement 1€ pour lisser les positions x,y en temps réel sans latence perçue."""
    def __init__(self, min_cutoff=1.0, beta=0.007, d_cutoff=1.0):
        self.min_cutoff = float(min_cutoff)
        self.beta = float(beta)
        self.d_cutoff = float(d_cutoff)
        self.x_prev = None
        self.dx_prev = 0.0
        self.t_prev = None

    def _smoothing_factor(self, t_e, cutoff):
        r = 2 * math.pi * cutoff * t_e
        return r / (r + 1)

    def filter(self, x, timestamp=None):
        if timestamp is None:
            timestamp = time.time()
        if self.t_prev is None:
            self.t_prev = timestamp
            self.x_prev = x
            self.dx_prev = 0.0
            return x

        t_e = max(timestamp - self.t_prev, 1e-5)
        self.t_prev = timestamp

        # Variation
        dx = (x - self.x_prev) / t_e
        edx = self.dx_prev + self._smoothing_factor(t_e, self.d_cutoff) * (dx - self.dx_prev)
        self.dx_prev = edx

        # Seuil dynamique
        cutoff = self.min_cutoff + self.beta * abs(edx)
        alpha = self._smoothing_factor(t_e, cutoff)
        x_filtered = self.x_prev + alpha * (x - self.x_prev)
        self.x_prev = x_filtered
        return x_filtered

# Filtres pour lisser les coordonnées du pointeur (Index tip)
pointer_filter_x = OneEuroFilter(min_cutoff=0.8, beta=0.02)
pointer_filter_y = OneEuroFilter(min_cutoff=0.8, beta=0.02)
# Filtre pour le zoom (distance pinch)
pinch_filter = OneEuroFilter(min_cutoff=1.2, beta=0.01)

def is_fist(landmarks):
    """Retourne True si tous les 4 doigts (index, majeur, annulaire, auriculaire) sont repliés."""
    finger_tips = [8, 12, 16, 20]
    finger_bases = [5, 9, 13, 17]
    closed = 0
    for tip, base in zip(finger_tips, finger_bases):
        if landmarks[tip].y > landmarks[base].y:
            closed += 1
    return closed == 4

def is_index_pointing(landmarks):
    """
    Retourne True si l'index est tendu et les autres doigts (majeur, annulaire, auriculaire) sont repliés.
    """
    index_open = landmarks[8].y < landmarks[6].y
    middle_closed = landmarks[12].y > landmarks[10].y
    ring_closed = landmarks[16].y > landmarks[14].y
    pinky_closed = landmarks[20].y > landmarks[18].y
    return index_open and middle_closed and ring_closed and pinky_closed

def is_pinching(landmarks):
    """
    Calcule la distance entre le bout du pouce (repère 4) et de l'index (repère 8).
    Retourne (is_pinch, distance_normalisée).
    """
    p4 = landmarks[4]
    p8 = landmarks[8]
    dist = math.hypot(p4.x - p8.x, p4.y - p8.y)
    # Pinch si distance très faible (< 0.05)
    return (dist < 0.06), dist

def draw_landmarks_on_image(frame, landmarks, mode_text=""):
    h, w, _ = frame.shape
    coords = [(int(lm.x * w), int(lm.y * h)) for lm in landmarks]

    for p1, p2 in HAND_CONNECTIONS:
        cv2.line(frame, coords[p1], coords[p2], (0, 255, 0), 2)
    for x, y in coords:
        cv2.circle(frame, (x, y), 4, (0, 0, 255), -1)

    # Point spécifique sur l'index (repère 8)
    ix, iy = coords[8]
    cv2.circle(frame, (ix, iy), 8, (0, 255, 255), -1)

def detect_hand(frame):
    """
    Analyse le frame et extrait :
    - gesture : "LEFT", "RIGHT", "CENTER", "FIST", "BOTH_HANDS", "POINTER", "DRAW", "PINCH", ou None
    - x : position X du poignet
    - extra_data : dict avec:
        - 'index_norm_pos': (x, y) lissé de l'index dans [0, 1]
        - 'is_pinching': bool
        - 'pinch_dist': float (lissé)
        - 'is_drawing': bool (index + pouce pincés pour dessiner, ou geste dédié)
    """
    height, width, _ = frame.shape
    rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)

    result = detector.detect(mp_image)
    extra_data = {
        'index_pos': None,
        'index_norm': None,
        'is_pinching': False,
        'pinch_dist': None,
        'is_drawing': False
    }

    if result.hand_landmarks:
        for landmarks in result.hand_landmarks:
            draw_landmarks_on_image(frame, landmarks)

        if len(result.hand_landmarks) >= 2:
            return "BOTH_HANDS", None, extra_data

        landmarks = result.hand_landmarks[0]
        now = time.time()

        # Coordonnées brutes du bout de l'index
        raw_ix = landmarks[8].x
        raw_iy = landmarks[8].y

        # Application du filtre OneEuro anti-tremblement
        smooth_ix = pointer_filter_x.filter(raw_ix, now)
        smooth_iy = pointer_filter_y.filter(raw_iy, now)
        extra_data['index_norm'] = (smooth_ix, smooth_iy)
        extra_data['index_pos'] = (int(smooth_ix * width), int(smooth_iy * height))

        # Vérification du pincement (Pouce - Index)
        pinch_detected, raw_dist = is_pinching(landmarks)
        smooth_dist = pinch_filter.filter(raw_dist, now)
        extra_data['is_pinching'] = pinch_detected
        extra_data['pinch_dist'] = smooth_dist

        # 1. Pincement actif (Air Canvas / Dessin quand index+pouce se touchent)
        if pinch_detected:
            extra_data['is_drawing'] = True
            return "DRAW", int(smooth_ix * width), extra_data

        # 2. Pointeur Laser (Index pointé, autres doigts fermés)
        if is_index_pointing(landmarks):
            return "POINTER", int(smooth_ix * width), extra_data

        # 3. Zoom Pinch si pouce et index forment une pince ouverte
        middle_closed = landmarks[12].y > landmarks[10].y
        if middle_closed and not pinch_detected and smooth_dist < 0.22:
            return "PINCH", int(smooth_ix * width), extra_data

        # 4. Déplacement gauche / centre / droite pour navigation
        x = int(landmarks[0].x * width)
        if x < width / 3:
            return "LEFT", x, extra_data
        elif x > width * 2 / 3:
            return "RIGHT", x, extra_data
        else:
            return "CENTER", x, extra_data

    return None, None, extra_data
