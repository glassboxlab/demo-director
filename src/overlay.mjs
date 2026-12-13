/**
 * Browser-side studio overlay, injected into every page the recorder opens.
 * Draws a vector cursor that glides along a gentle arc, click ripples, a smooth camera zoom,
 * a spotlight and captions. Everything lives on <html>, outside <body>, so zooming the page
 * (a transform on <body>) leaves the overlay crisp and on screen.
 *
 * It is a string so it can be passed to page.addInitScript and page.evaluate alike.
 */
export const ZOOM_MS = 650;

/**
 * Zoom origin (along one axis) that moves point p toward the middle of a viewport of the given size
 * when scaling by `scale`: p lands at o + scale * (p - o). The origin is clamped to [0, size], which keeps
 * the zoomed page covering the whole frame and keeps p on screen. Runs in the page too (see below).
 */
export function originFor(p, size, scale) {
  if (scale <= 1) return p;
  const o = (scale * p - size / 2) / (scale - 1);
  return Math.max(0, Math.min(size, o));
}

export const STUDIO_OVERLAY_SCRIPT = `
(() => {
  if (window.__demoDirector) return;
  const install = () => {
  if (window.__demoDirector) return;
  const ZOOM_MS = ${ZOOM_MS};
  const root = document.documentElement;
  const style = document.createElement('style');
  style.textContent = \`
    body.dd-zoomable {
      transition: transform \${ZOOM_MS}ms cubic-bezier(0.22, 1, 0.36, 1), transform-origin \${ZOOM_MS}ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #dd-cursor {
      position: fixed; top: 0; left: 0; width: 26px; height: 26px;
      pointer-events: none; z-index: 2147483647;
      transform: translate(-100px, -100px);
      filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.45));
      transition: opacity 200ms ease;
    }
    #dd-cursor svg { transform-origin: 4px 3px; transition: transform 120ms ease; }
    #dd-cursor.down svg { transform: scale(0.82); }
    .dd-ripple {
      position: fixed; width: 18px; height: 18px; border-radius: 999px;
      border: 3px solid #38bdf8; pointer-events: none; z-index: 2147483646;
      transform: translate(-50%, -50%) scale(0.4); opacity: 0.95;
      animation: ddRipple 520ms ease-out forwards;
    }
    @keyframes ddRipple { to { transform: translate(-50%, -50%) scale(2.8); opacity: 0; } }
    #dd-caption {
      position: fixed; left: 50%; bottom: max(24px, 4.5vh);
      transform: translateX(-50%) translateY(16px);
      box-sizing: border-box; width: max-content; max-width: 86vw;
      padding: 0.6em 1.15em; border-radius: 14px;
      background: rgba(11, 15, 23, 0.9);
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(148, 163, 184, 0.28);
      color: #f8fafc; text-align: center; line-height: 1.35;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, "Helvetica Neue", Arial, "Noto Sans", "PingFang SC", "Microsoft YaHei", sans-serif;
      font-size: clamp(16px, 3vmin, 30px); font-weight: 600; letter-spacing: -0.01em;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      pointer-events: none; z-index: 2147483645; opacity: 0;
      transition: opacity 260ms ease, transform 260ms ease;
    }
    @media (orientation: portrait) { #dd-caption { bottom: 14vh; } }
    #dd-caption.visible { opacity: 1; transform: translateX(-50%) translateY(0); }
    #dd-spotlight {
      position: fixed; pointer-events: none; z-index: 2147483644; border-radius: 10px;
      box-shadow: 0 0 0 9999px rgba(5, 8, 15, 0.55), 0 0 0 2px #38bdf8;
      transition: all 360ms cubic-bezier(0.22, 1, 0.36, 1); opacity: 0;
    }
    #dd-frame {
      position: fixed; inset: 0; pointer-events: none; z-index: 2147483643;
      border: 6px solid rgba(56, 189, 248, 0.22);
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08), inset 0 0 42px rgba(0, 0, 0, 0.28);
      display: none;
    }
    #dd-frame.on { display: block; }
  \`;
  (document.head || root).appendChild(style);

  const el = (id, html) => {
    const d = document.createElement('div');
    d.id = id;
    if (html) d.innerHTML = html;
    root.appendChild(d);
    return d;
  };
  const frame = el('dd-frame');
  const spotlight = el('dd-spotlight');
  const caption = el('dd-caption');
  const cursor = el('dd-cursor', '<svg viewBox="0 0 28 28" width="26" height="26" fill="none"><path d="M4 3L22 13.5L13.5 15.8L9.5 24L4 3Z" fill="#ffffff" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/></svg>');

  // The svg tip sits at (4, 3); offset so the tip, not the box corner, lands on the target.
  const TIP_X = 4, TIP_Y = 3;
  const state = { x: innerWidth * 0.5, y: innerHeight * 0.62, scale: 1, ox: 0, oy: 0, anim: 0 };
  const place = (x, y) => {
    state.x = x; state.y = y;
    cursor.style.transform = 'translate(' + (x - TIP_X).toFixed(1) + 'px, ' + (y - TIP_Y).toFixed(1) + 'px)';
  };
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  place(state.x, state.y);

  /** Animate the cursor from where it is to (x, y) along a slight arc. Returns the duration in ms. */
  function glide(x, y, ms, ease = easeInOut) {
    const x0 = state.x, y0 = state.y;
    const dx = x - x0, dy = y - y0;
    const dist = Math.hypot(dx, dy);
    if (ms === undefined || ms === null) ms = dist < 2 ? 0 : Math.round(Math.min(900, Math.max(320, 260 + dist * 0.45)));
    const id = ++state.anim;
    if (!ms) { place(x, y); return 0; }
    // control point: the midpoint pushed sideways by 12% of the distance, for a hand-drawn arc
    const bend = Math.min(80, dist * 0.12);
    const cx = x0 + dx / 2 + (dist ? (-dy / dist) * bend : 0);
    const cy = y0 + dy / 2 + (dist ? (dx / dist) * bend : 0);
    const t0 = performance.now();
    const tick = (now) => {
      if (id !== state.anim) return;
      const t = Math.min(1, Math.max(0, (now - t0) / ms));
      const e = ease(t), u = 1 - e;
      place(u * u * x0 + 2 * u * e * cx + e * e * x, u * u * y0 + 2 * u * e * cy + e * e * y);
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return ms;
  }

  ${originFor.toString()}

  window.__demoDirector = {
    /** Glide to (x, y). Returns how long the move takes, in ms. */
    moveTo(x, y, ms) { return glide(x, y, ms); },
    jumpTo(x, y) { state.anim++; place(x, y); },
    position() { return { x: state.x, y: state.y }; },
    press(down) { cursor.classList.toggle('down', Boolean(down)); },
    showCursor(on) { cursor.style.opacity = on ? '1' : '0'; },
    ripple(x, y) {
      const r = document.createElement('div');
      r.className = 'dd-ripple';
      r.style.left = x + 'px';
      r.style.top = y + 'px';
      root.appendChild(r);
      setTimeout(() => r.remove(), 560);
    },
    setCaption(text) {
      if (!text) { caption.classList.remove('visible'); return; }
      caption.textContent = text;
      caption.classList.add('visible');
    },
    /**
     * Zoom the camera toward the viewport point (x, y), or back out when scale <= 1.
     * The cursor rides along with the content under it. Returns where the point sits on screen
     * once the zoom settles, so the caller can aim there.
     */
    zoomTo(x, y, scale = 1.35) {
      const body = document.body;
      if (!body) return { x, y };
      clearTimeout(this._unzoom);
      if (scale <= 1.01) {
        if (state.scale > 1) {
          // where the content under the cursor ends up once unzoomed
          glide(state.ox + (state.x - state.ox) / state.scale, state.oy + (state.y - state.oy) / state.scale, ZOOM_MS, easeOut);
          body.style.transform = 'scale(1)';
          // drop the transform once the zoom-out has played, so the page's own fixed elements behave normally again
          this._unzoom = setTimeout(() => { body.style.transform = ''; body.classList.remove('dd-zoomable'); }, ZOOM_MS + 50);
        }
        state.scale = 1;
        return { x, y };
      }
      body.classList.add('dd-zoomable');
      // (x, y) is measured on the zoomed page; map it back to unzoomed viewport coordinates.
      const px = state.scale > 1 ? state.ox + (x - state.ox) / state.scale : x;
      const py = state.scale > 1 ? state.oy + (y - state.oy) / state.scale : y;
      // Pick the zoom origin that pans the point toward the center of the frame. A point p lands at
      // o + scale * (p - o); any origin inside the viewport keeps the zoomed page filling the frame,
      // so clamping the origin to the viewport never shows past the page edge and keeps p on screen.
      const ox = originFor(px, innerWidth, scale);
      const oy = originFor(py, innerHeight, scale);
      body.style.transformOrigin = (ox + scrollX - body.offsetLeft).toFixed(1) + 'px ' + (oy + scrollY - body.offsetTop).toFixed(1) + 'px';
      body.style.transform = 'scale(' + scale + ')';
      state.scale = scale; state.ox = ox; state.oy = oy;
      const tx = ox + (px - ox) * scale, ty = oy + (py - oy) * scale;
      if (Math.hypot(tx - state.x, ty - state.y) > 1) glide(tx, ty, ZOOM_MS, easeOut);
      return { x: tx, y: ty };
    },
    spotlightRect(rect) {
      if (!rect) { spotlight.style.opacity = '0'; return; }
      const pad = 6;
      spotlight.style.left = (rect.x - pad) + 'px';
      spotlight.style.top = (rect.y - pad) + 'px';
      spotlight.style.width = (rect.width + pad * 2) + 'px';
      spotlight.style.height = (rect.height + pad * 2) + 'px';
      spotlight.style.opacity = '1';
    },
    setFrame(on) { frame.classList.toggle('on', Boolean(on)); },
    /** Re-apply recorder state after a navigation, without animating. */
    restore(s) {
      if (s.cursor) this.jumpTo(s.cursor.x, s.cursor.y);
      this.showCursor(s.showCursor !== false);
      this.setFrame(s.frame);
      if (s.caption) {
        caption.style.transition = 'none';
        this.setCaption(s.caption);
        void caption.offsetWidth;
        caption.style.transition = '';
      }
    },
  };
  };
  if (document.readyState === 'loading' || !document.body) {
    document.addEventListener('DOMContentLoaded', install, { once: true });
  } else {
    install();
  }
})();
`;
