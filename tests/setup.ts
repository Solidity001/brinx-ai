import "@testing-library/jest-dom/vitest";

/* Polyfill window.localStorage when Node 26 experimental localStorage overrides JSDOM */
if (typeof window !== "undefined" && typeof window.localStorage?.getItem !== "function") {
  const mem = new Map<string, string>();
  const storageStub: Storage = {
    get length() {
      return mem.size;
    },
    clear() {
      mem.clear();
    },
    getItem(key: string) {
      return mem.has(key) ? mem.get(key)! : null;
    },
    key(index: number) {
      return Array.from(mem.keys())[index] ?? null;
    },
    removeItem(key: string) {
      mem.delete(key);
    },
    setItem(key: string, value: string) {
      mem.set(key, String(value));
    },
  };
  Object.defineProperty(window, "localStorage", {
    value: storageStub,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: storageStub,
    writable: true,
    configurable: true,
  });
}

/* Polyfill ResizeObserver for TradingView Lightweight Charts & responsive panels in JSDOM */
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

/* Polyfill window.matchMedia for reduced-motion and responsive hooks */
if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

/* Stub HTMLCanvasElement.getContext in JSDOM so Canvas hero & Lightweight Charts do not throw */
if (typeof HTMLCanvasElement !== "undefined") {
  HTMLCanvasElement.prototype.getContext = (() => {
    const gradientStub = { addColorStop: () => {} };
    return {
      fillStyle: "#000000",
      strokeStyle: "#000000",
      lineWidth: 1,
      font: "12px sans-serif",
      textAlign: "left",
      textBaseline: "alphabetic",
      globalAlpha: 1,
      fillRect: () => {},
      strokeRect: () => {},
      clearRect: () => {},
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      putImageData: () => {},
      createImageData: () => [],
      setTransform: () => {},
      resetTransform: () => {},
      drawImage: () => {},
      save: () => {},
      fillText: () => {},
      strokeText: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arcTo: () => {},
      roundRect: () => {},
      bezierCurveTo: () => {},
      quadraticCurveTo: () => {},
      closePath: () => {},
      stroke: () => {},
      setLineDash: () => {},
      getLineDash: () => [],
      translate: () => {},
      scale: () => {},
      rotate: () => {},
      arc: () => {},
      ellipse: () => {},
      fill: () => {},
      measureText: () => ({
        width: 24,
        actualBoundingBoxAscent: 8,
        actualBoundingBoxDescent: 2,
      }),
      transform: () => {},
      rect: () => {},
      clip: () => {},
      isPointInPath: () => false,
      createLinearGradient: () => gradientStub,
      createRadialGradient: () => gradientStub,
      canvas: { width: 800, height: 400 },
    };
  }) as unknown as typeof HTMLCanvasElement.prototype.getContext;
}
