import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

type FitMode = 'single-line' | 'multi-line';

interface FitTextProps extends React.HTMLAttributes<HTMLDivElement> {
  min?: number;           // min font size in px
  max?: number;           // max font size in px
  lineHeight?: number;    // unitless line-height multiplier
  mode?: FitMode;         // single-line shrinks to one line; multi-line shrinks to fit height
  maxLines?: number;      // optional hard cap on number of lines (multi-line only)
  deps?: React.DependencyList; // optional dependencies to trigger re-measure
  children: React.ReactNode;
}

export function FitText({
  min = 10,
  max = 24,
  lineHeight = 1.3,
  mode = 'multi-line',
  maxLines,
  deps = [],
  style,
  className,
  children,
  ...rest
}: FitTextProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Visible content node
  const contentRef = useRef<HTMLDivElement | null>(null);
  // Hidden measurement node that renders full children markup for accurate sizing
  const measureRef = useRef<HTMLDivElement | null>(null);
  const [fontSize, setFontSize] = useState(max);

  // Ensure memoized children do not trigger layout thrash more than needed
  const memoChildren = useMemo(() => children, [children]);

  // Binary search to find the largest font-size that fits
  const measureAndFit = () => {
    const container = containerRef.current;
    const measurer = measureRef.current;
    if (!container || !measurer) return;

    // Guard: container size must be available
    // Use content box size (exclude padding) for comparisons
    const cs = getComputedStyle(container);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const cW = Math.max(0, container.clientWidth - padX);
    const cH = Math.max(0, container.clientHeight - padY);
    if (cW === 0 || cH === 0) return;

    let lo = min;
    let hi = max;
    const EPS = 0.5; // small tolerance to avoid oscillation on fractional pixels

    // Prepare measurer: it already renders children; just ensure wrapping and line-height are set
    measurer.style.whiteSpace = mode === 'single-line' ? 'nowrap' : 'normal';
    measurer.style.lineHeight = String(lineHeight);

    const fits = (size: number) => {
      // Set size on measurer only; visible content updates after best size is found
      measurer.style.fontSize = `${size}px`;
      // Force a reflow by reading scroll dims
      const sW = measurer.scrollWidth;
      const sH = measurer.scrollHeight;
      // In multi-line mode, either fit to container height or respect maxLines if provided
      if (mode === 'multi-line') {
        if (typeof maxLines === 'number' && isFinite(maxLines) && maxLines > 0) {
          const linePx = size * lineHeight;
          // Compute number of lines, guard small rounding mismatches
          const lines = Math.ceil((sH + EPS) / linePx);
          return lines <= maxLines && sW <= cW + EPS;
        }
        return sH <= cH + EPS && sW <= cW + EPS;
      } else {
        // single-line must fit horizontally and vertically
        return sW <= cW + EPS && sH <= cH + EPS;
      }
    };

    // Quick check: if min doesn't fit, search below min (down to 6px) to avoid overflow
    if (!fits(min)) {
      let lo2 = 6; // hard lower bound for extreme cases
      let hi2 = min;
      if (!fits(lo2)) {
        // Apply immediately to visible content to avoid any frame mismatch
        if (contentRef.current) contentRef.current.style.fontSize = `${lo2}px`;
        setFontSize(lo2);
        return;
      }
      while (hi2 - lo2 > 0.25) {
        const mid2 = (lo2 + hi2) / 2;
        if (fits(mid2)) lo2 = mid2; else hi2 = mid2;
      }
      const final = Math.floor(lo2);
      if (contentRef.current) contentRef.current.style.fontSize = `${final}px`;
      setFontSize(final);
      return;
    }

    // If max fits, just use it
    if (fits(max)) {
      if (contentRef.current) contentRef.current.style.fontSize = `${max}px`;
      setFontSize(max);
      return;
    }

    // Binary search for best fit
    while (hi - lo > 0.25) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid; else hi = mid;
    }
    const final = Math.max(min, Math.min(max, Math.floor(lo)));
    if (contentRef.current) contentRef.current.style.fontSize = `${final}px`;
    setFontSize(final);
  };

  // Measure after layout, synchronously before paint to avoid flicker
  useLayoutEffect(() => {
    measureAndFit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoChildren, min, max, lineHeight, mode, maxLines, ...(deps || [])]);

  // Recompute on container resize
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => {
      measureAndFit();
    });
    ro.observe(container);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [min, max, lineHeight, mode, maxLines]);

  // Recompute when fonts finish loading (prevents late expansion/flicker)
  useEffect(() => {
    // Some environments may not support document.fonts
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (fonts && typeof fonts.addEventListener === 'function') {
      const onDone = () => measureAndFit();
      try {
        fonts.addEventListener('loadingdone', onDone);
      } catch {}
      try {
        if (typeof fonts.ready?.then === 'function') {
          fonts.ready.then(() => measureAndFit());
        }
      } catch {}
      return () => {
        try { fonts.removeEventListener('loadingdone', onDone); } catch {}
      };
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recompute when images inside measurer load (e.g., emoji images)
  useEffect(() => {
    const measurer = measureRef.current;
    if (!measurer) return;
    const imgs = Array.from(measurer.querySelectorAll('img')) as HTMLImageElement[];
    const cbs: Array<() => void> = [];
    imgs.forEach((img) => {
      if (!img.complete) {
        const cb = () => measureAndFit();
        img.addEventListener('load', cb, { once: true });
        cbs.push(() => img.removeEventListener('load', cb));
      }
    });
    return () => { cbs.forEach((fn) => fn()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoChildren]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        ...style,
        // Ensure we have a sizing context
        position: style?.position || 'relative',
        // Hide any transient oversize before measurement to avoid flicker
        overflow: 'hidden',
        // Consumers should set explicit height/width via className/style
      }}
      {...rest}
    >
      {/* Hidden measurer renders full children for accurate sizing */}
      <div
        ref={measureRef}
        aria-hidden
        style={{
          position: 'absolute',
          visibility: 'hidden',
          pointerEvents: 'none',
          width: '100%',
          height: 'auto',
          left: 0,
          top: 0,
          whiteSpace: mode === 'single-line' ? 'nowrap' : 'normal',
          lineHeight,
        }}
      >
        {memoChildren}
      </div>
      <div
        ref={contentRef}
        style={{
          fontSize,
          lineHeight,
          width: '100%',
          height: 'auto',
          whiteSpace: mode === 'single-line' ? 'nowrap' : 'normal',
        }}
        data-fit-fontsize={fontSize}
      >
        {memoChildren}
      </div>
    </div>
  );
}

export default FitText;
