/**
 * Filtre anti-tremblement OneEuro (1€ Filter) pour lisser les coordonnées
 * temps réel du pointeur laser, du tracé Air Canvas et du pinch-to-zoom.
 */
export class OneEuroFilter {
  constructor(minCutoff = 1.0, beta = 0.007, dCutoff = 1.0) {
    this.minCutoff = Number(minCutoff);
    this.beta = Number(beta);
    this.dCutoff = Number(dCutoff);
    this.xPrev = null;
    this.dxPrev = 0.0;
    this.tPrev = null;
  }

  _smoothingFactor(te, cutoff) {
    const r = 2 * Math.PI * cutoff * te;
    return r / (r + 1);
  }

  filter(x, timestampSeconds = performance.now() / 1000) {
    if (this.tPrev === null || this.xPrev === null) {
      this.tPrev = timestampSeconds;
      this.xPrev = x;
      this.dxPrev = 0.0;
      return x;
    }

    const te = Math.max(timestampSeconds - this.tPrev, 1e-5);
    this.tPrev = timestampSeconds;

    const dx = (x - this.xPrev) / te;
    const edx =
      this.dxPrev + this._smoothingFactor(te, this.dCutoff) * (dx - this.dxPrev);
    this.dxPrev = edx;

    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const alpha = this._smoothingFactor(te, cutoff);
    const xFiltered = this.xPrev + alpha * (x - this.xPrev);
    this.xPrev = xFiltered;
    return xFiltered;
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = 0.0;
    this.tPrev = null;
  }
}
