/**
 * Browser-side studio overlay injected into the page via Playwright.
 * Renders a crisp vector cursor, click ripples, smooth auto-zoom, and captions.
 */
export const STUDIO_OVERLAY_SCRIPT = `
(() => {
  if (window.__demoDirector) return;

  const style = document.createElement('style');
  style.textContent = \`
    /* Zoom scales <body>; the overlay lives on <html> outside it, so fixed captions and the cursor stay on screen. */
    body {
      transition: transform 650ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #dd-cursor {
      position: fixed;
      top: 0;
      left: 0;
      width: 26px;
      height: 26px;
      pointer-events: none;
      z-index: 2147483647;
      transform: translate(-100px, -100px);
      transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1);
      filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.45));
    }
    .dd-ripple {
      position: fixed;
      width: 18px;
      height: 18px;
      border-radius: 999px;
      border: 3px solid #38bdf8;
      pointer-events: none;
      z-index: 2147483646;
      transform: translate(-50%, -50%) scale(0.4);
      opacity: 0.95;
      animation: ddRipple 520ms ease-out forwards;
    }
    @keyframes ddRipple {
      to {
        transform: translate(-50%, -50%) scale(2.8);
        opacity: 0;
      }
    }
    #dd-caption {
      position: fixed;
      left: 50%;
      bottom: 28px;
      transform: translateX(-50%) translateY(16px);
      max-width: 82vw;
      padding: 12px 22px;
      border-radius: 14px;
      background: rgba(11, 15, 23, 0.88);
      backdrop-filter: blur(12px);
      border: 1px solid rgba(148, 163, 184, 0.25);
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      font-size: 17px;
      font-weight: 600;
      letter-spacing: -0.01em;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      pointer-events: none;
      z-index: 2147483645;
      opacity: 0;
      transition: opacity 260ms ease, transform 260ms ease;
    }
    #dd-caption.visible {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
    #dd-spotlight {
      position: fixed;
      pointer-events: none;
      z-index: 2147483644;
      border-radius: 10px;
      box-shadow: 0 0 0 9999px rgba(5, 8, 15, 0.55), 0 0 0 2px #38bdf8;
      transition: all 360ms cubic-bezier(0.22, 1, 0.36, 1);
      opacity: 0;
    }
    #dd-frame {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 2147483643;
      border: 6px solid rgba(56, 189, 248, 0.22);
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08), inset 0 0 42px rgba(0, 0, 0, 0.28);
      display: none;
    }
    #dd-frame.on { display: block; }
  \`;
  document.head.appendChild(style);

  const frame = document.createElement('div');
  frame.id = 'dd-frame';
  document.documentElement.appendChild(frame);

  const cursor = document.createElement('div');
  cursor.id = 'dd-cursor';
  cursor.innerHTML = \`
    <svg viewBox="0 0 28 28" width="26" height="26" fill="none">
      <path d="M4 3L22 13.5L13.5 15.8L9.5 24L4 3Z" fill="#ffffff" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/>
    </svg>
  \`;
  document.documentElement.appendChild(cursor);

  const caption = document.createElement('div');
  caption.id = 'dd-caption';
  document.documentElement.appendChild(caption);

  const spotlight = document.createElement('div');
  spotlight.id = 'dd-spotlight';
  document.documentElement.appendChild(spotlight);

  window.__demoDirector = {
    moveTo(x, y) {
      cursor.style.transform = \`translate(\${Math.round(x)}px, \${Math.round(y)}px)\`;
    },
    ripple(x, y) {
      const r = document.createElement('div');
      r.className = 'dd-ripple';
      r.style.left = x + 'px';
      r.style.top = y + 'px';
      document.documentElement.appendChild(r);
      setTimeout(() => r.remove(), 560);
    },
    setCaption(text) {
      if (!text) {
        caption.classList.remove('visible');
        return;
      }
      caption.textContent = text;
      caption.classList.add('visible');
    },
    zoomTo(x, y, scale = 1.35) {
      const body = document.body;
      clearTimeout(this._unzoom);
      if (scale <= 1.01) {
        body.style.transform = 'scale(1)';
        // drop the transform once the zoom-out has played, so the page's own fixed elements behave normally again
        this._unzoom = setTimeout(() => { body.style.transform = ''; }, 700);
        return;
      }
      // zoom around the clicked point (page coordinates), keeping it at least 10% in from the screen edges
      const cx = Math.max(window.innerWidth * 0.1, Math.min(window.innerWidth * 0.9, x)) + window.scrollX - body.offsetLeft;
      const cy = Math.max(window.innerHeight * 0.1, Math.min(window.innerHeight * 0.9, y)) + window.scrollY - body.offsetTop;
      body.style.transformOrigin = \`\${Math.round(cx)}px \${Math.round(cy)}px\`;
      body.style.transform = \`scale(\${scale})\`;
    },
    spotlightRect(rect) {
      if (!rect) {
        spotlight.style.opacity = '0';
        return;
      }
      const pad = 6;
      spotlight.style.left = (rect.x - pad) + 'px';
      spotlight.style.top = (rect.y - pad) + 'px';
      spotlight.style.width = (rect.width + pad * 2) + 'px';
      spotlight.style.height = (rect.height + pad * 2) + 'px';
      spotlight.style.opacity = '1';
    },
    setFrame(on) {
      frame.classList.toggle('on', Boolean(on));
    }
  };
})();
`;
