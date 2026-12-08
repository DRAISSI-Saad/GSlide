import os
import sys
import json
import time
import threading
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
import cv2
import pymupdf as fitz
from PIL import Image, ImageTk, ImageDraw

# Support Drag & Drop fluide
try:
    from tkinterdnd2 import TkinterDnD, DND_FILES
    DND_AVAILABLE = True
except ImportError:
    DND_AVAILABLE = False

from hand_detection import detect_hand

CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "recent_files.json")

class DashboardPDFApp:
    def __init__(self, root):
        self.root = root
        self.root.title("Dashboard Interactif - Contrôle Gestuel PDF Pro")
        self.root.geometry("1340x860")
        self.root.minsize(1050, 680)
        self.root.configure(bg="#181825")

        self.root.deiconify()
        self.root.lift()
        self.root.focus_force()

        # État PDF
        self.pdf_doc = None
        self.pdf_path = None
        self.current_page = 0
        self.total_pages = 0
        self.is_black_screen = False
        self.is_fullscreen = False
        self.zoom_level = 1.0  # Facteur de zoom Pinch

        # Miniatures en cache
        self.thumbnails = []

        # Annotations (Air Canvas) par page : {page_index: [(x1, y1, x2, y2, color)]}
        self.drawings = {}
        self.prev_draw_pt = None

        # Mode Picture-in-Picture (PiP)
        self.pip_mode = False  # False = Normal sidebar, True = Miniature flottante

        # Variables partagées multithread
        self.is_running = True
        self.gesture_enabled = True
        self.prev_position = None
        self.last_action_time = time.time()
        self.cooldown_delay = 1.4

        # Données de la caméra et de l'IA en temps réel
        self.cam_ready = False
        self.latest_frame_img = None
        self.latest_gesture_text = "Initialisation..."
        self.latest_gesture_color = "#a6adc8"
        self.latest_cooldown_pct = 100
        self.latest_extra_data = {}
        self.laser_coords = None  # (canvas_x, canvas_y)

        # Fichiers récents
        self.recent_files = self.load_recent_files()

        self.setup_styles()

        # Conteneur global
        self.container = tk.Frame(self.root, bg="#181825")
        self.container.pack(fill=tk.BOTH, expand=True)

        self.build_home_view()
        self.build_viewer_view()

        # Activer le Drag & Drop sur toute la fenêtre
        self.setup_drag_and_drop()

        # Vue d'accueil
        self.show_home_view()

        # Raccourcis clavier
        self.bind_shortcuts()

        # Thread de traitement vidéo et IA
        self.video_thread = threading.Thread(target=self.video_capture_loop, daemon=True)
        self.video_thread.start()

        # Boucle d'affichage à 30 FPS
        self.root.after(30, self.ui_refresh_loop)

        self.root.protocol("WM_DELETE_WINDOW", self.on_close)

    def setup_styles(self):
        style = ttk.Style()
        style.theme_use("clam")
        style.configure("TFrame", background="#181825")
        style.configure("Nav.TButton", background="#313244", foreground="#cdd6f4", font=("Segoe UI", 9, "bold"), padding=5)
        style.map("Nav.TButton", background=[("active", "#45475a")])
        style.configure("Action.TButton", background="#89b4fa", foreground="#11111b", font=("Segoe UI", 9, "bold"), padding=5)
        style.map("Action.TButton", background=[("active", "#b4befe")])
        style.configure("TCheckbutton", background="#1e1e2e", foreground="#cdd6f4", font=("Segoe UI", 9))

    # =========================================================================
    # GESTION DES FICHIERS RÉCENTS (CONFIG JSON)
    # =========================================================================
    def load_recent_files(self):
        if os.path.exists(CONFIG_PATH):
            try:
                with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                    files = json.load(f)
                    return [f for f in files if os.path.exists(f)][:5]
            except Exception:
                return []
        return []

    def save_recent_file(self, path):
        if path in self.recent_files:
            self.recent_files.remove(path)
        self.recent_files.insert(0, path)
        self.recent_files = self.recent_files[:5]
        try:
            with open(CONFIG_PATH, "w", encoding="utf-8") as f:
                json.dump(self.recent_files, f, ensure_ascii=False, indent=2)
        except Exception:
            pass
        self.update_recent_files_ui()

    # =========================================================================
    # SUPPORT DRAG & DROP (GLISSER-DÉPOSER)
    # =========================================================================
    def setup_drag_and_drop(self):
        if DND_AVAILABLE:
            try:
                self.root.drop_target_register(DND_FILES)
                self.root.dnd_bind("<<Drop>>", self.on_file_drop)
            except Exception as e:
                print("Drag & Drop init notice:", e)

    def on_file_drop(self, event):
        raw_data = event.data
        if not raw_data:
            return
        # Traitement des chemins avec accolades ou espaces
        if raw_data.startswith("{") and raw_data.endswith("}"):
            file_path = raw_data[1:-1]
        else:
            file_path = raw_data.split()[0].strip('"')

        if file_path.lower().endswith(".pdf") and os.path.exists(file_path):
            self.open_pdf(file_path)
        else:
            messagebox.showwarning("Format non supporté", "Veuillez glisser-déposer un fichier avec l'extension .pdf valide.")

    # =========================================================================
    # VUE 1 : ACCUEIL & TABLEAU DE BORD
    # =========================================================================
    def build_home_view(self):
        self.home_frame = tk.Frame(self.container, bg="#181825")

        banner = tk.Frame(self.home_frame, bg="#181825")
        banner.pack(fill=tk.X, padx=45, pady=(35, 10))

        tk.Label(
            banner,
            text="✨ Dashboard de Présentation Gestuelle & PDF",
            bg="#181825",
            fg="#cdd6f4",
            font=("Segoe UI", 23, "bold")
        ).pack(anchor="w")

        tk.Label(
            banner,
            text="Glissez un document PDF directement sur cette fenêtre ou parcourez votre ordinateur.",
            bg="#181825",
            fg="#a6adc8",
            font=("Segoe UI", 11)
        ).pack(anchor="w", pady=(4, 0))

        # Zone Drop / Parcourir principale
        self.drop_card = tk.Frame(self.home_frame, bg="#1e1e2e", bd=0, highlightbackground="#45475a", highlightthickness=2)
        self.drop_card.pack(fill=tk.X, padx=45, pady=15)

        card_in = tk.Frame(self.drop_card, bg="#1e1e2e", padx=30, pady=25)
        card_in.pack(fill=tk.BOTH)

        tk.Label(card_in, text="📥", bg="#1e1e2e", font=("Segoe UI", 42)).pack()

        tk.Label(
            card_in,
            text="Glissez-Déposez votre fichier PDF ici",
            bg="#1e1e2e",
            fg="#89b4fa",
            font=("Segoe UI", 16, "bold")
        ).pack(pady=(6, 3))

        tk.Label(
            card_in,
            text="ou cliquez ci-dessous pour choisir manuellement votre présentation ou dashboard :",
            bg="#1e1e2e",
            fg="#a6adc8",
            font=("Segoe UI", 10)
        ).pack(pady=(0, 15))

        btn_browse = tk.Button(
            card_in,
            text="🔍  Parcourir les fichiers de mon PC...",
            bg="#89b4fa",
            fg="#11111b",
            activebackground="#b4befe",
            activeforeground="#11111b",
            font=("Segoe UI", 11, "bold"),
            relief=tk.FLAT,
            padx=20,
            pady=10,
            cursor="hand2",
            command=self.browse_pdf
        )
        btn_browse.pack()

        # Section Deux Colonnes : Fichiers récents + Gestes disponibles
        mid_row = tk.Frame(self.home_frame, bg="#181825")
        mid_row.pack(fill=tk.BOTH, expand=True, padx=45, pady=(5, 15))

        # Colonne Gauche : Fichiers Récents
        self.recent_box = tk.Frame(mid_row, bg="#1e1e2e", highlightbackground="#313244", highlightthickness=1)
        self.recent_box.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=(0, 10))

        rec_header = tk.Frame(self.recent_box, bg="#1e1e2e", padx=18, pady=12)
        rec_header.pack(fill=tk.X)
        tk.Label(rec_header, text="🕒 Documents Récents (Accès en 1 clic)", bg="#1e1e2e", fg="#89b4fa", font=("Segoe UI", 11, "bold")).pack(anchor="w")

        self.recent_list_frame = tk.Frame(self.recent_box, bg="#1e1e2e", padx=18, pady=4)
        self.recent_list_frame.pack(fill=tk.BOTH, expand=True)
        self.update_recent_files_ui()

        # Colonne Droite : Gestes & Innovations
        gestures_box = tk.Frame(mid_row, bg="#1e1e2e", highlightbackground="#313244", highlightthickness=1)
        gestures_box.pack(side=tk.RIGHT, fill=tk.BOTH, expand=True, padx=(10, 0))

        g_in = tk.Frame(gestures_box, bg="#1e1e2e", padx=18, pady=12)
        g_in.pack(fill=tk.BOTH, expand=True)

        tk.Label(g_in, text="🖐️ Contrôles Gestuels Avancés", bg="#1e1e2e", fg="#a6e3a1", font=("Segoe UI", 11, "bold")).pack(anchor="w")

        features_text = (
            "• 🔴 Pointeur Laser Virtuel : Tendre l'index pour pointer\n"
            "• ✍️ Air Canvas (Dessin) : Pincer pouce + index pour annoter\n"
            "• 🔍 Zoom Dynamique : Écarter/rapprocher pouce et index\n"
            "• 📄 Suivant / Précédent : Déplacement Centre ➔ Gauche / Droite\n"
            "• 📺 Mode PiP : Caméra miniature flottante"
        )
        tk.Label(g_in, text=features_text, bg="#1e1e2e", fg="#cdd6f4", font=("Segoe UI", 10), justify=tk.LEFT).pack(anchor="w", pady=(8, 0))

        self.home_cam_status = tk.Label(g_in, text="📷 Connexion webcam...", bg="#1e1e2e", fg="#f9e2af", font=("Segoe UI", 9))
        self.home_cam_status.pack(anchor="w", pady=(12, 0))

    def update_recent_files_ui(self):
        for widget in self.recent_list_frame.winfo_children():
            widget.destroy()

        if not self.recent_files:
            tk.Label(self.recent_list_frame, text="Aucun fichier récent ouvert pour l'instant.", bg="#1e1e2e", fg="#6c7086", font=("Segoe UI", 10, "italic")).pack(anchor="w", pady=10)
            return

        for path in self.recent_files:
            row = tk.Frame(self.recent_list_frame, bg="#252538", padx=10, pady=8)
            row.pack(fill=tk.X, pady=4)

            name = os.path.basename(path)
            tk.Label(row, text=f"📄 {name}", bg="#252538", fg="#cdd6f4", font=("Segoe UI", 10, "bold")).pack(side=tk.LEFT)

            btn = tk.Button(
                row,
                text="Ouvrir",
                bg="#89b4fa",
                fg="#11111b",
                font=("Segoe UI", 8, "bold"),
                relief=tk.FLAT,
                padx=10,
                pady=2,
                cursor="hand2",
                command=lambda p=path: self.open_pdf(p)
            )
            btn.pack(side=tk.RIGHT)

    # =========================================================================
    # VUE 2 : VISIONNEUSE PDF AVEC ANNOTATIONS, LASER, ZOOM & MINIATURES
    # =========================================================================
    def build_viewer_view(self):
        self.viewer_frame = tk.Frame(self.container, bg="#181825")

        # Barre supérieure (Header)
        header = tk.Frame(self.viewer_frame, bg="#1e1e2e", height=52)
        header.pack(side=tk.TOP, fill=tk.X)

        btn_back = tk.Button(
            header,
            text="🏠  Accueil",
            bg="#313244",
            fg="#cdd6f4",
            activebackground="#45475a",
            activeforeground="#cdd6f4",
            font=("Segoe UI", 9, "bold"),
            relief=tk.FLAT,
            padx=12,
            pady=5,
            cursor="hand2",
            command=self.show_home_view
        )
        btn_back.pack(side=tk.LEFT, padx=10, pady=8)

        self.lbl_pdf_title = tk.Label(header, text="", bg="#1e1e2e", fg="#89b4fa", font=("Segoe UI", 10, "bold"))
        self.lbl_pdf_title.pack(side=tk.LEFT, padx=8)

        # Outils Dessin & Laser
        tools_frame = tk.Frame(header, bg="#1e1e2e")
        tools_frame.pack(side=tk.LEFT, padx=20)

        btn_clear_draw = ttk.Button(tools_frame, text="🧹 Effacer Dessins", style="Nav.TButton", command=self.clear_current_drawings)
        btn_clear_draw.pack(side=tk.LEFT, padx=4)

        btn_reset_zoom = ttk.Button(tools_frame, text="🔍 Reset Zoom", style="Nav.TButton", command=self.reset_zoom)
        btn_reset_zoom.pack(side=tk.LEFT, padx=4)

        self.btn_pip = ttk.Button(tools_frame, text="📺 Mode PiP (Flottant)", style="Nav.TButton", command=self.toggle_pip_mode)
        self.btn_pip.pack(side=tk.LEFT, padx=4)

        # Commandes de navigation
        nav = tk.Frame(header, bg="#1e1e2e")
        nav.pack(side=tk.RIGHT, padx=12, pady=8)

        ttk.Button(nav, text="◄ Précédent", style="Nav.TButton", command=self.prev_page).pack(side=tk.LEFT, padx=3)

        self.lbl_page_counter = tk.Label(nav, text="Page 1 / 1", bg="#1e1e2e", fg="#cdd6f4", font=("Segoe UI", 10, "bold"))
        self.lbl_page_counter.pack(side=tk.LEFT, padx=8)

        ttk.Button(nav, text="Suivant ►", style="Nav.TButton", command=self.next_page).pack(side=tk.LEFT, padx=3)
        ttk.Button(nav, text="⛶ Plein Écran", style="Nav.TButton", command=self.toggle_fullscreen).pack(side=tk.LEFT, padx=(8, 0))

        # Conteneur principal de la visionneuse
        self.viewer_body = tk.Frame(self.viewer_frame, bg="#181825")
        self.viewer_body.pack(fill=tk.BOTH, expand=True, padx=8, pady=(8, 4))

        # Zone Canvas interactive pour le PDF (supporte Laser et Dessin)
        self.pdf_canvas = tk.Canvas(self.viewer_body, bg="#11111b", highlightthickness=0)
        self.pdf_canvas.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)

        # Panneau Latéral Normal (Webcam & Gestes)
        self.side_panel = tk.Frame(self.viewer_body, bg="#1e1e2e", width=310)
        self.side_panel.pack(side=tk.RIGHT, fill=tk.Y, padx=(8, 0))
        self.side_panel.pack_propagate(False)

        tk.Label(self.side_panel, text="Caméra & Gestes en Direct", bg="#1e1e2e", fg="#89b4fa", font=("Segoe UI", 11, "bold")).pack(anchor="w", padx=12, pady=(12, 6))

        self.video_preview = tk.Label(self.side_panel, bg="#11111b", width=280, height=200)
        self.video_preview.pack(padx=12, pady=4)

        self.lbl_gesture = tk.Label(
            self.side_panel,
            text="Prêt : Placez la main au centre",
            bg="#313244",
            fg="#a6e3a1",
            font=("Segoe UI", 9, "bold"),
            pady=6
        )
        self.lbl_gesture.pack(fill=tk.X, padx=12, pady=6)

        self.bar_cooldown = ttk.Progressbar(self.side_panel, orient="horizontal", mode="determinate")
        self.bar_cooldown.pack(fill=tk.X, padx=12, pady=(0, 8))

        self.var_gesture = tk.BooleanVar(value=True)
        ttk.Checkbutton(self.side_panel, text="Activer la détection gestuelle", variable=self.var_gesture, style="TCheckbutton").pack(anchor="w", padx=12, pady=3)

        # Panneau d'état des modes
        self.lbl_mode_status = tk.Label(self.side_panel, text="Mode : Navigation Standard", bg="#252538", fg="#f9e2af", font=("Segoe UI", 9, "bold"), pady=4)
        self.lbl_mode_status.pack(fill=tk.X, padx=12, pady=8)

        guide_box = tk.LabelFrame(self.side_panel, text=" Raccourcis Gestuels ", bg="#1e1e2e", fg="#cdd6f4", font=("Segoe UI", 9, "bold"))
        guide_box.pack(fill=tk.X, padx=12, pady=10)
        txt = (
            "• Index Tendu : 🔴 Pointeur Laser\n"
            "• Pouce + Index Pincés : ✍️ Dessin\n"
            "• Distance Pouce/Index : 🔍 Zoom\n"
            "• Centre ➔ Gauche : Page Suivante\n"
            "• Centre ➔ Droite : Page Précédente\n"
            "• Touche 'B' : Écran Noir | F11 : Plein écran"
        )
        tk.Label(guide_box, text=txt, bg="#1e1e2e", fg="#bac2de", font=("Segoe UI", 8), justify=tk.LEFT).pack(anchor="w", padx=8, pady=8)

        # Fenêtre miniature flottante (PiP)
        self.pip_window = None

        # Carrousel / Ruban de miniatures des slides (Bas)
        self.thumb_bar = tk.Frame(self.viewer_frame, bg="#1e1e2e", height=90)
        self.thumb_bar.pack(side=tk.BOTTOM, fill=tk.X, padx=8, pady=(0, 6))

        # Canvas défilable horizontalement pour les miniatures
        self.thumb_canvas = tk.Canvas(self.thumb_bar, bg="#1e1e2e", height=82, highlightthickness=0)
        self.thumb_canvas.pack(side=tk.LEFT, fill=tk.X, expand=True)

        self.thumb_scroll = ttk.Scrollbar(self.thumb_bar, orient=tk.HORIZONTAL, command=self.thumb_canvas.xview)
        self.thumb_scroll.pack(side=tk.BOTTOM, fill=tk.X)
        self.thumb_canvas.configure(xscrollcommand=self.thumb_scroll.set)

        self.thumb_inner_frame = tk.Frame(self.thumb_canvas, bg="#1e1e2e")
        self.thumb_canvas.create_window((0, 0), window=self.thumb_inner_frame, anchor="nw")
        self.thumb_inner_frame.bind("<Configure>", lambda e: self.thumb_canvas.configure(scrollregion=self.thumb_canvas.bbox("all")))

    # =========================================================================
    # GESTION DES MODES ET NAVIGATION
    # =========================================================================
    def show_home_view(self):
        self.viewer_frame.pack_forget()
        self.home_frame.pack(fill=tk.BOTH, expand=True)

    def show_viewer_view(self):
        self.home_frame.pack_forget()
        self.viewer_frame.pack(fill=tk.BOTH, expand=True)
        self.generate_thumbnails()
        self.render_current_page()

    def browse_pdf(self):
        initial_dir = os.path.expanduser(r"~\Desktop")
        chosen = filedialog.askopenfilename(
            title="Sélectionner le PDF de votre Dashboard",
            initialdir=initial_dir,
            filetypes=[("Documents PDF (*.pdf)", "*.pdf"), ("Tous les fichiers", "*.*")]
        )
        if chosen:
            self.open_pdf(chosen)

    def open_pdf(self, path):
        try:
            doc = fitz.open(path)
            if len(doc) == 0:
                messagebox.showwarning("Fichier vide", "Ce document PDF ne contient aucune page.")
                return

            if self.pdf_doc:
                self.pdf_doc.close()

            self.pdf_doc = doc
            self.pdf_path = path
            self.total_pages = len(doc)
            self.current_page = 0
            self.zoom_level = 1.0
            self.drawings.clear()
            self.is_black_screen = False

            self.save_recent_file(path)
            filename = os.path.basename(path)
            self.lbl_pdf_title.config(text=f"📄 {filename}")
            self.show_viewer_view()

        except Exception as e:
            messagebox.showerror("Erreur", f"Impossible d'ouvrir ce fichier PDF :\n{e}")

    # =========================================================================
    # RENDU DU SLIDE AVEC ZOOM, ANNOTATIONS & LASER
    # =========================================================================
    def render_current_page(self):
        if not self.pdf_doc or self.total_pages == 0:
            return

        self.root.update_idletasks()
        cw = max(400, self.pdf_canvas.winfo_width())
        ch = max(300, self.pdf_canvas.winfo_height())

        self.pdf_canvas.delete("all")

        if self.is_black_screen:
            self.pdf_canvas.configure(bg="#000000")
            self.pdf_canvas.create_text(cw // 2, ch // 2, text="⬛ Écran Noir (Mode Présentateur)", fill="#6c7086", font=("Segoe UI", 18, "bold"))
            self.lbl_page_counter.config(text=f"Page {self.current_page + 1} / {self.total_pages} (Masqué)")
            return

        self.pdf_canvas.configure(bg="#11111b")

        page = self.pdf_doc[self.current_page]
        rect = page.rect
        pw, ph = rect.width, rect.height

        # Zoom proportionnel appliqué
        base_scale = min(cw / pw, ch / ph)
        scale = base_scale * self.zoom_level

        matrix = fitz.Matrix(scale * 1.5, scale * 1.5)
        pix = page.get_pixmap(matrix=matrix)
        img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)

        dw = int(pw * scale)
        dh = int(ph * scale)
        img_resized = img.resize((dw, dh), Image.Resampling.LANCZOS)

        # Dessiner les annotations Air Canvas persistées sur l'image de cette page
        if self.current_page in self.drawings:
            draw_overlay = ImageDraw.Draw(img_resized)
            for seg in self.drawings[self.current_page]:
                # Coordonnées normalisées vers la résolution d'affichage actuelle
                nx1, ny1, nx2, ny2, color = seg
                x1 = int(nx1 * dw)
                y1 = int(ny1 * dh)
                x2 = int(nx2 * dw)
                y2 = int(ny2 * dh)
                draw_overlay.line([(x1, y1), (x2, y2)], fill=color, width=4)

        self.current_photo = ImageTk.PhotoImage(img_resized)

        # Centrage sur le canvas
        self.slide_x = (cw - dw) // 2
        self.slide_y = (ch - dh) // 2
        self.slide_w = dw
        self.slide_h = dh

        self.pdf_canvas.create_image(self.slide_x, self.slide_y, anchor="nw", image=self.current_photo, tags="slide_image")

        # Mettre à jour l'indicateur de zoom
        zoom_str = f" ({int(self.zoom_level * 100)}%)" if self.zoom_level != 1.0 else ""
        self.lbl_page_counter.config(text=f"Page {self.current_page + 1} / {self.total_pages}{zoom_str}")

        # Mettre en surbrillance la miniature correspondante
        self.highlight_current_thumbnail()

    # =========================================================================
    # CARROUSEL DE MINIATURES (SLIDE THUMBNAILS)
    # =========================================================================
    def generate_thumbnails(self):
        for widget in self.thumb_inner_frame.winfo_children():
            widget.destroy()

        self.thumbnails.clear()
        if not self.pdf_doc:
            return

        for p_idx in range(len(self.pdf_doc)):
            page = self.pdf_doc[p_idx]
            pix = page.get_pixmap(matrix=fitz.Matrix(0.18, 0.18))
            img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
            img.thumbnail((75, 60))
            photo = ImageTk.PhotoImage(img)
            self.thumbnails.append(photo)

            t_box = tk.Frame(self.thumb_inner_frame, bg="#252538", bd=2, relief=tk.FLAT, cursor="hand2")
            t_box.pack(side=tk.LEFT, padx=5, pady=4)

            lbl_img = tk.Label(t_box, image=photo, bg="#252538")
            lbl_img.pack()

            lbl_num = tk.Label(t_box, text=f"{p_idx + 1}", bg="#252538", fg="#cdd6f4", font=("Segoe UI", 7, "bold"))
            lbl_num.pack()

            # Clic pour sauter directement à cette page
            t_box.bind("<Button-1>", lambda e, idx=p_idx: self.goto_page(idx))
            lbl_img.bind("<Button-1>", lambda e, idx=p_idx: self.goto_page(idx))
            lbl_num.bind("<Button-1>", lambda e, idx=p_idx: self.goto_page(idx))

        self.highlight_current_thumbnail()

    def highlight_current_thumbnail(self):
        children = self.thumb_inner_frame.winfo_children()
        for idx, child in enumerate(children):
            if idx == self.current_page:
                child.configure(bg="#89b4fa", highlightbackground="#89b4fa", highlightthickness=2)
            else:
                child.configure(bg="#252538", highlightbackground="#252538", highlightthickness=0)

    def goto_page(self, page_index):
        if self.pdf_doc and 0 <= page_index < self.total_pages:
            self.current_page = page_index
            self.is_black_screen = False
            self.render_current_page()

    def next_page(self):
        if self.pdf_doc and self.current_page < self.total_pages - 1:
            self.current_page += 1
            self.is_black_screen = False
            self.prev_draw_pt = None
            self.render_current_page()

    def prev_page(self):
        if self.pdf_doc and self.current_page > 0:
            self.current_page -= 1
            self.is_black_screen = False
            self.prev_draw_pt = None
            self.render_current_page()

    def toggle_black_screen(self):
        self.is_black_screen = not self.is_black_screen
        self.render_current_page()

    def toggle_fullscreen(self, event=None):
        self.is_fullscreen = not self.is_fullscreen
        self.root.attributes("-fullscreen", self.is_fullscreen)
        self.root.after(100, self.render_current_page)

    def reset_zoom(self):
        self.zoom_level = 1.0
        self.render_current_page()

    def clear_current_drawings(self):
        if self.current_page in self.drawings:
            del self.drawings[self.current_page]
            self.render_current_page()

    # =========================================================================
    # MODE PICTURE-IN-PICTURE (MINIATURE FLOTTANTE)
    # =========================================================================
    def toggle_pip_mode(self):
        self.pip_mode = not self.pip_mode
        if self.pip_mode:
            # Masquer la colonne latérale
            self.side_panel.pack_forget()
            self.btn_pip.config(text="📺 Sortir du mode PiP")

            # Créer la fenêtre flottante au premier plan
            self.pip_window = tk.Toplevel(self.root)
            self.pip_window.title("Webcam PiP")
            self.pip_window.geometry("260x200+50+50")
            self.pip_window.attributes("-topmost", True)
            self.pip_window.configure(bg="#11111b")
            self.pip_window.protocol("WM_DELETE_WINDOW", self.toggle_pip_mode)

            self.pip_label = tk.Label(self.pip_window, bg="#11111b")
            self.pip_label.pack(fill=tk.BOTH, expand=True)
        else:
            if self.pip_window:
                self.pip_window.destroy()
                self.pip_window = None
            self.side_panel.pack(side=tk.RIGHT, fill=tk.Y, padx=(8, 0))
            self.btn_pip.config(text="📺 Mode PiP (Flottant)")

        self.root.after(50, self.render_current_page)

    # =========================================================================
    # THREAD DE TRAITEMENT VIDÉO & IA (VISION AVANCÉE)
    # =========================================================================
    def video_capture_loop(self):
        cap = cv2.VideoCapture(0)
        if not cap.isOpened():
            self.latest_gesture_text = "Caméra indisponible"
            self.latest_gesture_color = "#f38ba8"
            return

        self.cam_ready = True
        last_zoom_eval = time.time()

        while self.is_running:
            ret, frame = cap.read()
            if not ret:
                time.sleep(0.03)
                continue

            frame = cv2.flip(frame, 1)
            h, w, _ = frame.shape

            cv2.line(frame, (w // 3, 0), (w // 3, h), (150, 150, 150), 1)
            cv2.line(frame, (2 * w // 3, 0), (2 * w // 3, h), (150, 150, 150), 1)

            now = time.time()
            elapsed = now - self.last_action_time

            if elapsed < self.cooldown_delay:
                self.latest_cooldown_pct = min(100, int((elapsed / self.cooldown_delay) * 100))
            else:
                self.latest_cooldown_pct = 100

            extra_data = {}
            if self.var_gesture.get():
                try:
                    gesture, _, extra_data = detect_hand(frame)
                    self.latest_extra_data = extra_data

                    if gesture:
                        self.handle_advanced_gesture(gesture, extra_data, now, elapsed)
                    else:
                        self.prev_draw_pt = None
                except Exception:
                    pass

            resized = cv2.resize(frame, (280, 200))
            rgb = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB)
            self.latest_frame_img = Image.fromarray(rgb)

            time.sleep(0.02)

        cap.release()

    def handle_advanced_gesture(self, gesture, extra_data, now, elapsed):
        norm_pt = extra_data.get('index_norm')

        # 1. Pointeur Laser Virtuel
        if gesture == "POINTER":
            self.latest_gesture_text = "🔴 Pointeur Laser Actif"
            self.latest_gesture_color = "#ff5555"
            self.prev_draw_pt = None
            if norm_pt:
                self.root.after(0, lambda: self.update_laser_position(norm_pt))
            return

        # 2. Dessin en direct (Air Canvas)
        if gesture == "DRAW":
            self.latest_gesture_text = "✍️ Dessin en cours..."
            self.latest_gesture_color = "#50fa7b"
            if norm_pt:
                self.root.after(0, lambda: self.record_drawing_point(norm_pt))
            return

        # 3. Zoom par pincement (Pinch-to-zoom)
        if gesture == "PINCH":
            dist = extra_data.get('pinch_dist', 0.1)
            # Normaliser la distance entre 0.05 et 0.20 pour moduler le zoom de 1.0 à 2.2
            target_zoom = max(1.0, min(2.5, 1.0 + (dist - 0.06) * 8.0))
            self.latest_gesture_text = f"🔍 Zoom : {int(target_zoom * 100)}%"
            self.latest_gesture_color = "#8be9fd"
            self.root.after(0, lambda: self.apply_pinch_zoom(target_zoom))
            return

        # Si ni laser ni dessin, réinitialiser le tracé
        self.prev_draw_pt = None
        self.root.after(0, self.remove_laser)

        # 4. Navigation par gestes
        if gesture == "CENTER":
            self.prev_position = "CENTER"
            self.latest_gesture_text = "Position : CENTRE (Prêt)"
            self.latest_gesture_color = "#89b4fa"

        elif gesture == "LEFT" and self.prev_position == "CENTER" and elapsed > self.cooldown_delay:
            self.latest_gesture_text = "Geste : Gauche ➔ Suivant"
            self.latest_gesture_color = "#a6e3a1"
            self.last_action_time = now
            self.prev_position = None
            self.root.after(0, self.next_page)

        elif gesture == "RIGHT" and self.prev_position == "CENTER" and elapsed > self.cooldown_delay:
            self.latest_gesture_text = "Geste : Droite ➔ Précédent"
            self.latest_gesture_color = "#a6e3a1"
            self.last_action_time = now
            self.prev_position = None
            self.root.after(0, self.prev_page)

        elif gesture == "FIST" and elapsed > self.cooldown_delay:
            self.latest_gesture_text = "Poing Fermé : Écran Noir"
            self.latest_gesture_color = "#f9e2af"
            self.last_action_time = now
            self.prev_position = None
            self.root.after(0, self.toggle_black_screen)

    # =========================================================================
    # GESTION INTERACTIVE DU LASER ET DU DESSIN SUR LE CANVAS
    # =========================================================================
    def update_laser_position(self, norm_pt):
        if not hasattr(self, 'slide_w') or self.slide_w <= 0:
            return
        nx, ny = norm_pt
        # Projeter les coordonnées de la main sur la surface exacte du slide
        canvas_x = self.slide_x + nx * self.slide_w
        canvas_y = self.slide_y + ny * self.slide_h

        self.pdf_canvas.delete("laser_dot")
        # Point laser avec aura brillante
        self.pdf_canvas.create_oval(canvas_x - 12, canvas_y - 12, canvas_x + 12, canvas_y + 12, fill="#ff5555", outline="#ffb86c", width=2, tags="laser_dot")
        self.pdf_canvas.create_oval(canvas_x - 5, canvas_y - 5, canvas_x + 5, canvas_y + 5, fill="#ffffff", outline="", tags="laser_dot")

    def remove_laser(self):
        if hasattr(self, 'pdf_canvas'):
            self.pdf_canvas.delete("laser_dot")

    def record_drawing_point(self, norm_pt):
        if not hasattr(self, 'slide_w') or self.slide_w <= 0:
            return

        nx, ny = norm_pt
        if self.prev_draw_pt:
            px, py = self.prev_draw_pt
            # Sauvegarder le segment normalisé pour la page actuelle
            if self.current_page not in self.drawings:
                self.drawings[self.current_page] = []
            self.drawings[self.current_page].append((px, py, nx, ny, "#ff5555"))

            # Affichage immédiat du trait sur le canvas
            cx1 = self.slide_x + px * self.slide_w
            cy1 = self.slide_y + py * self.slide_h
            cx2 = self.slide_x + nx * self.slide_w
            cy2 = self.slide_y + ny * self.slide_h
            self.pdf_canvas.create_line(cx1, cy1, cx2, cy2, fill="#ff5555", width=4, capstyle=tk.ROUND, tags="drawing_temp")

        self.prev_draw_pt = (nx, ny)

    def apply_pinch_zoom(self, zoom_val):
        if abs(self.zoom_level - zoom_val) > 0.08:
            self.zoom_level = zoom_val
            self.render_current_page()

    # =========================================================================
    # BOUCLE D'ACTUALISATION UI
    # =========================================================================
    def ui_refresh_loop(self):
        if not self.is_running:
            return

        if self.cam_ready and self.home_cam_status["text"].startswith("📷 Connexion"):
            self.home_cam_status.config(text="✓ Caméra opérationnelle & IA prête (MediaPipe + OneEuro)", fg="#a6e3a1")

        if hasattr(self, 'latest_frame_img') and self.latest_frame_img:
            imgtk = ImageTk.PhotoImage(image=self.latest_frame_img)
            if self.pip_mode and self.pip_window and hasattr(self, 'pip_label'):
                self.pip_label.imgtk = imgtk
                self.pip_label.configure(image=imgtk)
            elif hasattr(self, 'video_preview'):
                self.video_preview.imgtk = imgtk
                self.video_preview.configure(image=imgtk)

        self.lbl_gesture.config(text=self.latest_gesture_text, fg=self.latest_gesture_color)
        self.bar_cooldown["value"] = self.latest_cooldown_pct

        self.root.after(30, self.ui_refresh_loop)

    def bind_shortcuts(self):
        self.root.bind("<Right>", lambda e: self.next_page())
        self.root.bind("<space>", lambda e: self.next_page())
        self.root.bind("<Left>", lambda e: self.prev_page())
        self.root.bind("<F11>", self.toggle_fullscreen)
        self.root.bind("<b>", lambda e: self.toggle_black_screen())
        self.root.bind("<B>", lambda e: self.toggle_black_screen())
        self.root.bind("<Escape>", self.on_escape)
        self.root.bind("<Configure>", self.on_window_resize)

    def on_window_resize(self, event):
        if hasattr(self, 'pdf_canvas') and event.widget == self.pdf_canvas and self.pdf_doc:
            self.render_current_page()

    def on_escape(self, event):
        if self.is_fullscreen:
            self.toggle_fullscreen()
        else:
            self.on_close()

    def on_close(self):
        self.is_running = False
        if self.pip_window:
            try:
                self.pip_window.destroy()
            except Exception:
                pass
        if self.pdf_doc:
            try:
                self.pdf_doc.close()
            except Exception:
                pass
        self.root.destroy()

if __name__ == "__main__":
    if DND_AVAILABLE:
        root = TkinterDnD.Tk()
    else:
        root = tk.Tk()

    app = DashboardPDFApp(root)
    root.mainloop()
