# 🖐️ Gesture Slide & Dashboard Controller Pro

Application intelligente de présentation et de pilotage de documents **PDF & Tableaux de bord** par reconnaissance gestuelle via webcam en temps réel (propulsée par **MediaPipe Tasks**, **Filtre OneEuro**, **OpenCV**, **TkinterDnD2** et **PyMuPDF**).

---

## 🚀 1. Lancement de l'Application

### 🌐 Version Web (Déployable sur Vercel)

```powershell
cd C:\Users\saadd\Desktop\gesture_slide_project
npm install
npm run dev
```

Pour générer le build de production (`dist/`) compatible Vercel :

```powershell
npm run build
```

### 🖥️ Version Desktop Python (Windows)

Ouvrez un terminal PowerShell et lancez :

```powershell
cd C:\Users\saadd\Desktop\gesture_slide_project
python app_dashboard.py
```

---

## 🌟 2. Fonctionnalités Implémentées (Axes 1 & 2)

### 🖐️ Axe 1 : Vision par Ordinateur & Gestes Avancés

| Fonctionnalité | Geste associé | Description |
| :--- | :--- | :--- |
| **🔴 Pointeur Laser Virtuel** | **Index tendu** (autres doigts fermés) | Projette un point laser rouge lumineux sur le slide pour désigner des données clés sans souris. |
| **✍️ Air Canvas (Dessin en direct)** | **Pincement Pouce + Index** | Dessine et annote à main levée en temps réel directement sur le slide (conservé page par page). Bouton *« 🧹 Effacer Dessins »* disponible. |
| **🔍 Zoom par pincement (Pinch-to-zoom)** | **Pince ouverte (Pouce & Index)** | Écarter ou rapprocher les doigts ajuste dynamiquement le zoom de 100% à 250%. Bouton *« 🔍 Reset Zoom »* pour réinitialiser. |
| **📈 Filtrage Anti-tremblement (One Euro Filter)** | *Automatique* | Algorithme 1€ Filter éliminant les micro-saccades et bruits de webcam pour une trajectoire fluide du pointeur et du tracé. |
| **📄 Navigation Gauche / Droite** | **Centre ➔ Gauche ou Droite** | Change de slide (Suivant / Précédent) avec barre de progression de délai (cooldown). |
| **⬛ Mode Écran Noir** | **Poing fermé** | Masque l'affichage pour attirer l'attention sur l'orateur. |

---

### 🎨 Axe 2 : Expérience Utilisateur & Ergonomie (UI/UX)

| Fonctionnalité | Utilisation |
| :--- | :--- |
| **📥 Glisser-Déposer Direct (Drag & Drop)** | Glissez n'importe quel fichier `.pdf` depuis l'Explorateur Windows directement sur la fenêtre de l'application pour l'ouvrir instantanément. |
| **🕒 Historique des Fichiers Récents** | Les 5 derniers dashboards ouverts sont sauvegardés dans `recent_files.json` et accessibles en 1 clic dès l'écran d'accueil. |
| **📺 Mode Picture-in-Picture (PiP)** | Bouton *« 📺 Mode PiP (Flottant) »* : détache la webcam dans une mini-fenêtre flottante toujours au premier plan, libérant 100% de la largeur pour la présentation. |
| **🎞️ Carrousel de Miniatures (Thumbnail Ribbon)** | Bande inférieure défilable affichant les aperçus de toutes les pages. Cliquez sur une vignette pour sauter directement à cette page. |

---

## ⌨️ 3. Raccourcis Clavier Disponibles

- `←` / `→` ou `Espace` : Naviguer entre les pages
- `F11` : Basculer en mode Plein Écran
- `B` : Activer / Désactiver le mode Écran Noir
- `Échap` : Quitter le plein écran ou fermer l'application
