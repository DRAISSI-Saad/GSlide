import React, { useRef, useState } from 'react';
import {
  Camera,
  FileText,
  FolderOpen,
  Hand,
  Sparkles,
  Trash2,
  UploadCloud,
  Play
} from 'lucide-react';

function formatBytes(bytes) {
  if (!bytes) return '0 Ko';
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} Ko`;
  return `${(kb / 1024).toFixed(1)} Mo`;
}

export default function HomeView({
  recentFiles,
  onSelectFile,
  onOpenRecent,
  onDeleteRecent,
  onOpenDemo,
  camStatus,
  cameras = [],
  selectedCameraId = '',
  onSelectCamera,
  onStartCamera,
  errorMessage
}) {
  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onSelectFile(file);
    }
  };

  return (
    <div
      className="home-container"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      <header className="home-header">
        <div>
          <h1 className="home-title">
            <Sparkles size={28} color="#89b4fa" />
            GSlide — Présentation Gestuelle &amp; PDF Pro
          </h1>
          <p className="home-subtitle">
            Glissez un document PDF sur cette fenêtre, importez un fichier ou lancez la démo
            interactive directement dans votre navigateur.
          </p>
        </div>
        <div className="badge-web">
          <Hand size={15} />
          MediaPipe + Filtre OneEuro (100% Local)
        </div>
      </header>

      {errorMessage && (
        <div
          style={{
            background: 'rgba(243, 139, 168, 0.14)',
            border: '1px solid #f38ba8',
            color: '#f38ba8',
            padding: '10px 14px',
            borderRadius: '10px',
            fontSize: '0.9rem'
          }}
        >
          {errorMessage}
        </div>
      )}

      <section className={`drop-card ${isDragging ? 'dragging' : ''}`}>
        <div className="drop-icon">
          <UploadCloud size={30} />
        </div>
        <h2>Glissez-Déposez votre fichier PDF ici</h2>
        <p>
          Vos documents restent entièrement privés sur votre appareil (aucun envoi vers un serveur).
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onSelectFile(file);
            e.target.value = '';
          }}
        />

        <div className="drop-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={() => fileInputRef.current?.click()}
          >
            <FolderOpen size={18} />
            Parcourir mes fichiers PDF…
          </button>

          <button type="button" className="btn-secondary" onClick={onOpenDemo}>
            <Play size={16} />
            Essayer la Présentation Démo
          </button>
        </div>
      </section>

      <div className="home-grid">
        <section className="panel-card">
          <h3 style={{ color: '#89b4fa' }}>
            <FileText size={18} />
            Documents Récents (Accès en 1 clic)
          </h3>

          {recentFiles.length === 0 ? (
            <p style={{ color: '#6c7086', fontStyle: 'italic', fontSize: '0.9rem', margin: 0 }}>
              Aucun document récent sauvegardé pour l&apos;instant.
            </p>
          ) : (
            <div className="recent-list">
              {recentFiles.map((item) => (
                <div className="recent-item" key={item.name}>
                  <div className="recent-meta">
                    <FileText size={18} color="#89b4fa" />
                    <div style={{ minWidth: 0 }}>
                      <div className="recent-name" title={item.name}>
                        {item.name}
                      </div>
                      <div className="recent-size">{formatBytes(item.size)}</div>
                    </div>
                  </div>
                  <div className="recent-actions">
                    <button
                      type="button"
                      className="btn-mini"
                      onClick={() => onOpenRecent(item)}
                    >
                      Ouvrir
                    </button>
                    <button
                      type="button"
                      className="btn-icon-danger"
                      title="Retirer des récents"
                      onClick={() => onDeleteRecent(item.name)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel-card">
          <h3 style={{ color: '#a6e3a1' }}>
            <Hand size={18} />
            Contrôles Gestuels Avancés
          </h3>

          <ul className="gesture-list">
            <li>
              <span className="gesture-tag">Index tendu</span>
              <span>Pointeur Laser Virtuel haute précision</span>
            </li>
            <li>
              <span className="gesture-tag">Pouce + Index</span>
              <span>Air Canvas : dessiner et annoter par page</span>
            </li>
            <li>
              <span className="gesture-tag">Pince ouverte</span>
              <span>Pinch-to-Zoom dynamique (100% à 250%)</span>
            </li>
            <li>
              <span className="gesture-tag">Centre ➔ Bord</span>
              <span>Gauche : Suivant • Droite : Précédent</span>
            </li>
            <li>
              <span className="gesture-tag">Poing fermé</span>
              <span>Basculer le mode Écran Noir présentateur</span>
            </li>
          </ul>

          <div className="cam-status-bar">
            <span style={{ color: camStatus.color }}>{camStatus.label}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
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
              {!camStatus.ready && (
                <button type="button" className="btn-mini" onClick={onStartCamera}>
                  <Camera size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                  Activer Caméra
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
