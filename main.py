import cv2
import time

from hand_detection import detect_hand
from slide_control import PowerPointController
from utils import draw_text

ppt_path = r"C:\Users\saadd\Downloads\Presentation1_py.pptx"
ppt = PowerPointController(ppt_path)

cap = cv2.VideoCapture(0)

last_action = time.time()
delay = 1.5
prev_position = None

while True:
    ret, frame = cap.read()
    if not ret:
        break

    # --- AJOUT: Feedback Visuel (Zones) ---
    height, width, _ = frame.shape
    cv2.line(frame, (width // 3, 0), (width // 3, height), (200, 200, 200), 1)
    cv2.line(frame, (2 * width // 3, 0), (2 * width // 3, height), (200, 200, 200), 1)
    cv2.putText(frame, "LEFT", (10, height - 20), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (200, 200, 200), 2)
    cv2.putText(frame, "CENTER", (width // 3 + 10, height - 20), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (200, 200, 200), 2)
    cv2.putText(frame, "RIGHT", (2 * width // 3 + 10, height - 20), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (200, 200, 200), 2)
    # --------------------------------------

    gesture, x = detect_hand(frame)
    current_time = time.time()

    # --- AJOUT: Indicateur de délai (Cooldown) ---
    elapsed = current_time - last_action
    if elapsed < delay:
        ratio = elapsed / delay
        cv2.rectangle(frame, (10, 10), (int(10 + 200 * ratio), 30), (0, 0, 255), -1) # Rouge = patientez
        cv2.rectangle(frame, (10, 10), (210, 30), (255, 255, 255), 2)
    else:
        cv2.rectangle(frame, (10, 10), (210, 30), (0, 255, 0), -1) # Vert = prêt
        cv2.putText(frame, "PRET", (80, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 2)
    # ---------------------------------------------

    if gesture == "CENTER":
        prev_position = "CENTER"

    elif gesture == "LEFT" and prev_position == "CENTER" and current_time - last_action > delay:
        ppt.next_slide()
        draw_text(frame, "Centre → Gauche : Next Slide")
        last_action = current_time
        prev_position = None

    elif gesture == "RIGHT" and prev_position == "CENTER" and current_time - last_action > delay:
        ppt.previous_slide()
        draw_text(frame, "Centre → Droite : Previous Slide")
        last_action = current_time
        prev_position = None

    elif gesture == "FIST" and current_time - last_action > delay:
        ppt.toggle_black_screen()
        draw_text(frame, "Poing fermé : Écran Noir")
        last_action = current_time
        prev_position = None

    elif gesture == "BOTH_HANDS" and current_time - last_action > delay:
        draw_text(frame, "Deux mains détectées : Fin")
        ppt.close()
        break

    if gesture:
        draw_text(frame, f"Position: {gesture}")

    cv2.imshow("Gesture Slide Control", frame)

    if cv2.waitKey(1) & 0xFF == 27:  # ESC pour quitter
        break

cap.release()
cv2.destroyAllWindows()