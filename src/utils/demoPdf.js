import { jsPDF } from 'jspdf';

function drawSlideBg(doc, pageNum, totalPages) {
  // Fond Catppuccin Mocha
  doc.setFillColor(24, 24, 37);
  doc.rect(0, 0, 297, 210, 'F');

  // Bande supérieure décorative
  doc.setFillColor(30, 30, 46);
  doc.rect(0, 0, 297, 22, 'F');

  doc.setFillColor(137, 180, 250);
  doc.rect(0, 22, 297, 1.5, 'F');

  doc.setTextColor(137, 180, 250);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('GSlide Web • Présentation Interactive', 14, 14);

  doc.setTextColor(166, 173, 200);
  doc.setFont('helvetica', 'normal');
  doc.text(`Slide ${pageNum} / ${totalPages}`, 283, 14, { align: 'right' });
}

function drawCard(doc, x, y, w, h, title, body, accentRgb) {
  doc.setFillColor(30, 30, 46);
  doc.roundedRect(x, y, w, h, 4, 4, 'F');
  doc.setFillColor(...accentRgb);
  doc.rect(x, y + 4, 3, h - 8, 'F');

  doc.setTextColor(205, 214, 244);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(title, x + 10, y + 15);

  doc.setTextColor(186, 194, 222);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'normal');
  const lines = doc.splitTextToSize(body, w - 18);
  doc.text(lines, x + 10, y + 26);
}

/**
 * Génère une présentation PDF de démonstration de 5 slides directement dans le navigateur.
 */
export function createDemoPdfBytes() {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const total = 5;

  // Slide 1 : Page de titre
  drawSlideBg(doc, 1, total);
  doc.setTextColor(137, 180, 250);
  doc.setFontSize(34);
  doc.setFont('helvetica', 'bold');
  doc.text('GSlide — Contrôle Gestuel Pro', 148.5, 76, { align: 'center' });

  doc.setTextColor(205, 214, 244);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'normal');
  doc.text(
    'Pilotez vos présentations PDF par gestes via webcam en temps réel',
    148.5,
    94,
    { align: 'center' }
  );

  drawCard(
    doc,
    42,
    116,
    213,
    56,
    'Bienvenue dans la démo interactive',
    'Activez votre caméra dans le panneau de droite (ou utilisez les flèches du clavier) pour naviguer entre les slides, pointer au laser, dessiner sur le PDF et zoomer sans toucher la souris.',
    [166, 227, 161]
  );

  // Slide 2 : Pointeur Laser & Air Canvas
  doc.addPage();
  drawSlideBg(doc, 2, total);
  doc.setTextColor(205, 214, 244);
  doc.setFontSize(24);
  doc.setFont('helvetica', 'bold');
  doc.text('Axe 1 : Vision par Ordinateur & Annotations', 16, 44);

  drawCard(
    doc,
    16,
    58,
    126,
    120,
    'Pointeur Laser Virtuel',
    'Tendez uniquement l\'index (les autres doigts repliés).\n\nUn pointeur rouge lumineux suit avec précision la position de votre doigt grâce au filtre anti-tremblement OneEuro.',
    [243, 139, 168]
  );

  drawCard(
    doc,
    155,
    58,
    126,
    120,
    'Air Canvas (Dessin en direct)',
    'Pincez le pouce et l\'index pour dessiner directement sur le slide.\n\nVos annotations restent enregistrées page par page pendant toute la présentation. Vous pouvez les effacer à tout moment.',
    [166, 227, 161]
  );

  // Slide 3 : Navigation & Zoom
  doc.addPage();
  drawSlideBg(doc, 3, total);
  doc.setTextColor(205, 214, 244);
  doc.setFontSize(24);
  doc.setFont('helvetica', 'bold');
  doc.text('Navigation Fluide & Zoom Dynamique', 16, 44);

  drawCard(
    doc,
    16,
    58,
    84,
    120,
    'Centre -> Gauche',
    'Placez la main au centre puis déplacez-la vers la gauche de l\'image pour passer au slide suivant.',
    [137, 180, 250]
  );

  drawCard(
    doc,
    106.5,
    58,
    84,
    120,
    'Centre -> Droite',
    'Placez la main au centre puis déplacez-la vers la droite pour revenir au slide précédent.',
    [249, 226, 175]
  );

  drawCard(
    doc,
    197,
    58,
    84,
    120,
    'Pinch-to-Zoom',
    'Formez une pince ouverte (pouce + index, majeur replié) et écartez ou rapprochez les doigts pour zoomer de 100% à 250%.',
    [148, 226, 213]
  );

  // Slide 4 : Ergonomie & Filtrage
  doc.addPage();
  drawSlideBg(doc, 4, total);
  doc.setTextColor(205, 214, 244);
  doc.setFontSize(24);
  doc.setFont('helvetica', 'bold');
  doc.text('Architecture Web & Filtre OneEuro', 16, 44);

  drawCard(
    doc,
    16,
    58,
    265,
    55,
    '100% Côté Navigateur (Zéro Serveur)',
    'Vos documents PDF et votre flux webcam restent strictement privés sur votre appareil. MediaPipe Tasks Vision s\'exécute directement en WebAssembly / WebGL dans le navigateur.',
    [137, 180, 250]
  );

  drawCard(
    doc,
    16,
    123,
    265,
    55,
    'Algorithme OneEuro Filter',
    'Adapte dynamiquement sa fréquence de coupure selon la vitesse du mouvement : ultra-stable à l\'arrêt pour viser un chiffre précis, et sans latence lors des déplacements rapides.',
    [203, 166, 247]
  );

  // Slide 5 : Raccourcis & Conclusion
  doc.addPage();
  drawSlideBg(doc, 5, total);
  doc.setTextColor(205, 214, 244);
  doc.setFontSize(24);
  doc.setFont('helvetica', 'bold');
  doc.text('Raccourcis Clavier & Mode Présentateur', 16, 44);

  drawCard(
    doc,
    16,
    58,
    126,
    120,
    'Raccourcis Clavier',
    '• Flèche Droite / Espace : Slide suivant\n• Flèche Gauche : Slide précédent\n• Touche B : Mode Écran Noir (ou poing fermé)\n• Touche F / F11 : Plein écran\n• Échap : Quitter le plein écran',
    [249, 226, 175]
  );

  drawCard(
    doc,
    155,
    58,
    126,
    120,
    'Testez votre propre PDF !',
    'Cliquez sur « Accueil » en haut à gauche et glissez-déposez n\'importe quel fichier PDF.\n\nVos 5 derniers documents sont sauvegardés localement pour un accès en 1 clic.',
    [166, 227, 161]
  );

  return new Uint8Array(doc.output('arraybuffer'));
}
