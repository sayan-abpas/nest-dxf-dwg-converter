/**
 * Pan / zoom viewer for the SVG previews. All viewports share one view box,
 * so the source and the converted drawing always show the same spot.
 */
const Viewer = (() => {
  const views = new Set();
  let home = null;
  let box = null;

  const render = () => {
    for (const svg of views) {
      svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
    }
  };

  const fit = () => {
    if (!home) return;
    box = { ...home };
    render();
  };

  /** Zoom by a factor keeping the point (fx, fy), 0..1, in place. */
  const zoom = (factor, fx = 0.5, fy = 0.5) => {
    if (!box) return;
    const width = Math.min(home.w * 4, Math.max(home.w / 2000, box.w * factor));
    const applied = width / box.w;
    box = {
      x: box.x + box.w * fx * (1 - applied),
      y: box.y + box.h * fy * (1 - applied),
      w: box.w * applied,
      h: box.h * applied,
    };
    render();
  };

  /** Drawing units per screen pixel (the drawing is letter-boxed). */
  const unitsPerPixel = (rect) =>
    Math.max(box.w / rect.width, box.h / rect.height);

  const attach = (container) => {
    let drag = null;

    container.addEventListener(
      'wheel',
      (event) => {
        if (!box) return;
        event.preventDefault();
        const rect = container.getBoundingClientRect();
        const unit = unitsPerPixel(rect);
        const fx =
          (event.clientX - rect.left - (rect.width - box.w / unit) / 2) /
          (box.w / unit);
        const fy =
          (event.clientY - rect.top - (rect.height - box.h / unit) / 2) /
          (box.h / unit);
        zoom(event.deltaY > 0 ? 1.2 : 1 / 1.2, fx, fy);
      },
      { passive: false },
    );
    container.addEventListener('pointerdown', (event) => {
      drag = { x: event.clientX, y: event.clientY };
      container.setPointerCapture(event.pointerId);
    });
    container.addEventListener('pointermove', (event) => {
      if (!drag || !box) return;
      const unit = unitsPerPixel(container.getBoundingClientRect());
      box.x -= (event.clientX - drag.x) * unit;
      box.y -= (event.clientY - drag.y) * unit;
      drag = { x: event.clientX, y: event.clientY };
      render();
    });
    for (const name of ['pointerup', 'pointercancel']) {
      container.addEventListener(name, () => (drag = null));
    }
  };

  const show = (container, markup) => {
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
    const svg = document.importNode(doc.documentElement, true);
    const [x, y, w, h] = svg.getAttribute('viewBox').split(' ').map(Number);
    for (const old of container.querySelectorAll('svg')) views.delete(old);
    container.replaceChildren(svg);
    views.add(svg);
    if (!home) {
      home = { x, y, w, h };
      box = { ...home };
    }
    render();
  };

  const clear = (container) => {
    for (const old of container.querySelectorAll('svg')) views.delete(old);
    container.replaceChildren();
    if (!views.size) home = box = null;
  };

  return { attach, show, clear, zoom, fit };
})();
