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
  const contentRef = useRef<HTMLDivElement | null>(null);
  // Hidden measurement node to size with a safety buffer (" something")
  const measureRef = useRef<HTMLDivElement | null>(null);
  const [fontSize, setFontSize] = useState(max);

  // Ensure memoized children do not trigger layout thrash more than needed
  const memoChildren = useMemo(() => children, [children]);

  // Binary search to find the largest font-size that fits
  const measureAndFit = () => {
    const container = containerRef.current;
    const content = contentRef.current;
    const measurer = measureRef.current;
    if (!container || !content || !measurer) return;

    // Guard: container size must be available
    const cW = container.clientWidth;
    const cH = container.clientHeight;
    if (cW === 0 || cH === 0) return;

    let lo = min;
    let hi = max;

    // Prepare measurer with the buffered text
    const baseText = content.innerText || content.textContent || '';
    const bufferedText = baseText ? baseText + ' something' : ' something';
    measurer.textContent = bufferedText;
    // Apply white-space depending on mode for measurement
    measurer.style.whiteSpace = mode === 'single-line' ? 'nowrap' : 'normal';
    measurer.style.lineHeight = String(lineHeight);

    const fits = (size: number) => {
      // Set size on measurer only; visible content stays original children
      measurer.style.fontSize = `${size}px`;
      // Force a reflow by reading scroll dims
      const sW = measurer.scrollWidth;
      const sH = measurer.scrollHeight;
      // In multi-line mode, either fit to container height or respect maxLines if provided
      if (mode === 'multi-line') {
        if (typeof maxLines === 'number' && isFinite(maxLines) && maxLines > 0) {
          const linePx = size * lineHeight;
          // Compute number of lines, guard small rounding mismatches
          const lines = Math.ceil((sH + 0.5) / linePx);
          return lines <= maxLines && sW <= cW;
        }
        return sH <= cH && sW <= cW;
      } else {
        // single-line must fit horizontally and vertically
        return sW <= cW && sH <= cH;
      }
    };

    // Quick check: if min doesn't fit, search below min (down to 6px) to avoid overflow
    if (!fits(min)) {
      let lo2 = 6; // hard lower bound for extreme cases
      let hi2 = min;
      if (!fits(lo2)) {
        setFontSize(lo2);
        return;
      }
      while (hi2 - lo2 > 0.25) {
        const mid2 = (lo2 + hi2) / 2;
        if (fits(mid2)) lo2 = mid2; else hi2 = mid2;
      }
      setFontSize(Math.floor(lo2));
      return;
    }

    // If max fits, just use it
    if (fits(max)) {
      setFontSize(max);
      return;
    }

    // Binary search for best fit
    while (hi - lo > 0.25) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid; else hi = mid;
    }
    setFontSize(Math.max(min, Math.min(max, Math.floor(lo))));
  };

  // Measure after layout
  useLayoutEffect(() => {
    // Try on next frame to ensure DOM is painted
    const id = requestAnimationFrame(measureAndFit);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoChildren, min, max, lineHeight, mode, maxLines, ...(deps || [])]);

  // Recompute on container resize
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => {
      // Coalesce via rAF to avoid rapid reflows
      requestAnimationFrame(measureAndFit);
    });
    ro.observe(container);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [min, max, lineHeight, mode, maxLines]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        ...style,
        // Ensure we have a sizing context
        position: style?.position || 'relative',
        // Use visible to avoid clipping underline/descenders due to font metrics
        overflow: 'visible',
        // Consumers should set explicit height/width via className/style
      }}
      {...rest}
    >
      {/* Hidden measurer used only for sizing with a safety buffer */}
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
        }}
      />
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
