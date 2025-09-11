import React, { useState } from "react";
import { Button } from "./ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { triggerHapticFeedback, renderClueText } from "@/lib/utils";

interface MobileKeyboardProps {
  onKeyInput: (key: string) => void;
  onBackspace: () => void;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  onSwipeUp?: () => void;
  onSwipeDown?: () => void;
  clue?: { label: string; text: string } | null;
  onPrevClue?: () => void;
  onNextClue?: () => void;
  onRebus?: () => void;
  toggleDir?: () => void;
}

export function MobileKeyboard({ 
  onKeyInput, 
  onBackspace, 
  onSwipeLeft, 
  onSwipeRight, 
  onSwipeUp, 
  onSwipeDown, 
  clue, 
  onPrevClue, 
  onNextClue, 
  onRebus, 
  toggleDir 
}: MobileKeyboardProps) {
  const keys = [
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    ["Z", "X", "C", "V", "B", "N", "M"]
  ];

  const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null);
  const [pressedKey, setPressedKey] = useState<string | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    const touch = e.touches[0];
    setTouchStart({ x: touch.clientX, y: touch.clientY });
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (!touchStart) return;

    const touch = e.changedTouches[0];
    const deltaX = touch.clientX - touchStart.x;
    const deltaY = touch.clientY - touchStart.y;

    // Check for horizontal swipes
    if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 50) {
      if (deltaX > 0 && onSwipeRight) {
        onSwipeRight();
      } else if (deltaX < 0 && onSwipeLeft) {
        onSwipeLeft();
      }
    }
    // Check for vertical swipes
    else if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 50) {
      if (deltaY < 0 && onSwipeUp) {
        // Swipe up (negative deltaY)
        onSwipeUp();
      } else if (deltaY > 0 && onSwipeDown) {
        // Swipe down (positive deltaY)
        onSwipeDown();
      }
    }

    setTouchStart(null);
  };

  return (
    <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40">
      {/* Clue panel above keyboard */}
      {clue && (
        <div className="bg-background border-t border-b px-4 py-3">
          <div className="flex items-center gap-3">
            {/* Previous clue button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onPrevClue?.();
              }}
              className="h-12 w-12 p-0 flex-shrink-0 select-none"
            >
              <ChevronLeft className="h-12 w-12 font-bold" />
            </Button>

            {/* Clue content */}
            <div className="flex-1 min-w-0">
              <div
                className="clue-text text-foreground leading-tight cursor-pointer hover:opacity-80 transition-opacity break-words select-none"
                style={{
                  fontSize: 'clamp(0.875rem, 4vw, 1.125rem)', // Responsive sizing: 14px to 18px (smaller to fit more text)
                  lineHeight: '1.3',
                  userSelect: 'none'
                }}
                onClick={toggleDir}
              >
                {renderClueText(clue.text)}
              </div>
            </div>

            {/* Next clue button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onNextClue?.();
              }}
              className="h-12 w-12 p-0 flex-shrink-0 select-none"
            >
              <ChevronRight className="h-12 w-12 font-bold" />
            </Button>
          </div>
        </div>
      )}

      {/* Keyboard */}
      <div
        className="bg-background border-t p-2"
        style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))', touchAction: 'none' }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchMove={(e) => { e.stopPropagation(); }}
      >
        <div className="w-full mx-auto px-2">
          {keys.map((row, rowIndex) => (
            <div key={rowIndex} className={`flex items-stretch justify-center gap-1 ${rowIndex === keys.length - 1 ? '' : 'mb-2.5'}`}>
              {rowIndex === 2 && (
                <Button
                  variant="outline"
                  className="w-12 h-14 text-sm font-medium min-w-0 flex-shrink-0 select-none p-0 m-0"
                  onTouchStart={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey('...');
                    triggerHapticFeedback('light');
                  }}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey(null);
                    onRebus?.();
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey('...');
                    triggerHapticFeedback('light');
                  }}
                  onMouseUp={() => {
                    setPressedKey(null);
                  }}
                  onMouseLeave={() => {
                    setPressedKey(null);
                  }}
                  style={{
                    transform: pressedKey === '...' ? 'translateY(-32px) scale(1.2)' : 'translateY(0) scale(1)',
                    transition: 'transform 0.05s ease-out'
                  }}
                >
                  <span className="text-2xl select-none">...</span>
                </Button>
              )}
              {row.map((key) => (
                <Button
                  key={key}
                  variant="outline"
                  className="flex-1 h-14 text-xl font-medium min-w-0 select-none p-0 m-0"
                  onTouchStart={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey(key);
                    triggerHapticFeedback('light');
                  }}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey(null);
                    onKeyInput(key);
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey(key);
                    triggerHapticFeedback('light');
                  }}
                  onMouseUp={() => {
                    setPressedKey(null);
                  }}
                  onMouseLeave={() => {
                    setPressedKey(null);
                  }}
                  style={{
                    transform: pressedKey === key ? 'translateY(-32px) scale(1.2)' : 'translateY(0) scale(1)',
                    transition: 'transform 0.05s ease-out'
                  }}
                >
                  {key}
                </Button>
              ))}
              {rowIndex === 2 && (
                <Button
                  variant="outline"
                  className="w-12 h-14 text-xl font-medium flex-shrink-0 select-none p-0 m-0"
                  onTouchStart={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey('⌫');
                    triggerHapticFeedback('medium');
                  }}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey(null);
                    onBackspace();
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey('⌫');
                    triggerHapticFeedback('medium');
                  }}
                  onMouseUp={() => {
                    setPressedKey(null);
                  }}
                  onMouseLeave={() => {
                    setPressedKey(null);
                  }}
                  style={{
                    transform: pressedKey === '⌫' ? 'translateY(-32px) scale(1.2)' : 'translateY(0) scale(1)',
                    transition: 'transform 0.05s ease-out'
                  }}
                >
                  ⌫
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}