import React, { useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";
import { ChevronLeft, ChevronRight, MessageSquare, Pencil } from "lucide-react";
import { triggerHapticFeedback, renderClueText, initials } from "@/lib/utils";
import { ScrollArea } from "./ui/scroll-area";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { cn } from "@/lib/utils";
import type { PresenceUser, InkType, Puzzle, Dir } from "@/lib/types";
import { WordPane } from "./WordPane";
import FitText from "./FitText";

interface ChatMessage {
  from: string;
  name: string;
  text: string;
  at: number;
}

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
  // Chat-related props
  chat: ChatMessage[];
  roster: PresenceUser[];
  isMobileChatOpen: boolean;
  setIsMobileChatOpen: (open: boolean) => void;
  onSendChat: (text: string) => void;
  chatEndMobileRef: React.RefObject<HTMLDivElement | null>;
  selfId: string;
  name: string;
  nameBook: Record<string, string>;
  currentInkMode: InkType;
  setCurrentInkMode: (mode: InkType) => void;
  puzzle?: Puzzle;
  move?: (r: number, c: number, dir: Dir) => void;
  // Word Pane
  showWordPane?: boolean;
  sel?: { r: number; c: number };
  dir?: Dir;
  letters?: Record<string, string>;
  rebusEntries?: Record<string, string>;
  checkLive?: boolean;
  shouldColorByPlayer?: boolean;
  cellOwners?: Record<string, string>;
  cellInks?: Record<string, InkType>;
  color?: string;
  onSelectCell?: (r: number, c: number) => void;
  // Follow/attach controls (optional)
  attachedToUserId?: string | null;
  onToggleAttach?: (userId: string) => void;
}

function ChatInput({ onSend, inputRef }: { onSend: (text: string) => void; inputRef?: React.RefObject<HTMLInputElement | null> }) {
  const [text, setText] = useState("");
  return (
    <div className="flex gap-2">
      <input
        type="text"
        ref={inputRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text.trim()) {
            onSend(text.trim());
            setText("");
          }
        }}
        placeholder="Type a message..."
        className="flex-1 px-3 py-2 text-sm border rounded-md bg-background"
      />
      <Button
        onClick={() => {
          if (text.trim()) {
            onSend(text.trim());
            setText("");
          }
        }}
        size="sm"
      >
        Send
      </Button>
    </div>
  );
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
  toggleDir,
  chat,
  roster,
  isMobileChatOpen,
  setIsMobileChatOpen,
  onSendChat,
  chatEndMobileRef,
  selfId,
  name,
  nameBook,
  currentInkMode,
  setCurrentInkMode,
  puzzle,
  move,
  showWordPane,
  sel,
  dir,
  letters,
  rebusEntries,
  checkLive,
  shouldColorByPlayer,
  cellOwners,
  cellInks,
  color,
  onSelectCell,
  attachedToUserId,
  onToggleAttach
}: MobileKeyboardProps) {
  const keys = [
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    ["Z", "X", "C", "V", "B", "N", "M"]
  ];

  const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null);
  const swipeDetectedRef = useRef(false);
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);

  // Focus chat input whenever the chat pane opens
  useEffect(() => {
    if (isMobileChatOpen) {
      // Delay slightly to ensure the input is mounted and visible
      const id = setTimeout(() => chatInputRef.current?.focus(), 120);
      return () => clearTimeout(id);
    }
  }, [isMobileChatOpen]);

  // Reusable function to handle key press interactions
  const createKeyPressHandlers = (keyValue: string, onAction: () => void, hapticStrength: 'light' | 'medium' | 'heavy' = 'light') => {
    return {
      onTouchStart: (e: React.TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setPressedKey(keyValue);
        triggerHapticFeedback(hapticStrength);
      },
      onTouchEnd: (e: React.TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setPressedKey(null);
        // If a swipe was detected at the keyboard level, do not type the key
        if (!swipeDetectedRef.current) {
          onAction();
        }
        // Reset swipe flag after handling
        swipeDetectedRef.current = false;
      },
      onMouseDown: (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setPressedKey(keyValue);
        triggerHapticFeedback(hapticStrength);
      },
      onMouseUp: () => {
        setPressedKey(null);
      },
      onMouseLeave: () => {
        setPressedKey(null);
      },
      style: {
        transform: pressedKey === keyValue ? 'translateY(-32px) scale(1.2)' : 'translateY(0) scale(1)',
        transition: 'transform 0.05s ease-out'
      }
    };
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    // Do not stop propagation; we want keys to still receive the event
    const touch = e.touches && e.touches.length > 0 ? e.touches[0] : null;
    if (touch) {
      setTouchStart({ x: touch.clientX, y: touch.clientY });
    } else {
      setTouchStart(null);
    }
    swipeDetectedRef.current = false;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    // Do not stop propagation; we want keys to still receive the event
    if (!touchStart) { swipeDetectedRef.current = false; return; }

    const touch = e.changedTouches && e.changedTouches.length > 0 ? e.changedTouches[0] : null;
    if (!touch) { swipeDetectedRef.current = false; setTouchStart(null); return; }

    const deltaX = touch.clientX - touchStart.x;
    const deltaY = touch.clientY - touchStart.y;

    // Check for horizontal swipes
    if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 50) {
      swipeDetectedRef.current = true;
      if (deltaX > 0 && onSwipeRight) {
        onSwipeRight();
      } else if (deltaX < 0 && onSwipeLeft) {
        onSwipeLeft();
      }
    }
    // Check for vertical swipes
    else if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 50) {
      swipeDetectedRef.current = true;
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
    <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-background border-t" data-keyboard-container>
      {/* Chat section - shows above everything when open */}
      {isMobileChatOpen && (
        <div className="bg-background px-3 py-3">
          {/* Chat messages */}
          <ScrollArea className="rounded-md border bg-card p-3 max-h-64 mb-3 overflow-auto">
            <div className="space-y-3">
              {chat.map((m, i) => (
                <div key={`${m.from}-${m.at}-${i}`} className="flex items-start gap-2">
                  <Avatar className="h-6 w-6"><AvatarFallback>{initials(nameBook[m.from] || m.name)}</AvatarFallback></Avatar>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-muted-foreground">{(nameBook[m.from] || m.name)} · {new Date(m.at).toLocaleTimeString()}</div>
                    <div className="text-sm break-words">{m.text}</div>
                  </div>
                </div>
              ))}
              <div ref={chatEndMobileRef} />
            </div>
          </ScrollArea>

          {/* Chat input */}
          <ChatInput onSend={onSendChat} inputRef={chatInputRef} />
        </div>
      )}

      {/* Players row with chat toggle button and pencil button */}
      <div className={cn("bg-background px-4 py-2", isMobileChatOpen && "border-t")}> 
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {/* Chat toggle button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const newChatOpen = !isMobileChatOpen;
                setIsMobileChatOpen(newChatOpen);

                // When opening chat, scroll to keep the keyboard area visible
                // When closing, scroll to bottom to show the keyboard
                if (newChatOpen) {
                  // Scroll to show the expanded chat above the keyboard
                  setTimeout(() => {
                    const keyboardElement = document.querySelector('[data-keyboard-container]');
                    if (keyboardElement) {
                      keyboardElement.scrollIntoView({ behavior: 'smooth', block: 'end' });
                    }
                  }, 100);
                  // Also focus the chat input after it appears
                  setTimeout(() => {
                    chatInputRef.current?.focus();
                  }, 140);
                } else {
                  // Scroll the mobile grid scroller to bottom when closing
                  setTimeout(() => {
                    const scroller = document.querySelector('[data-mobile-grid-scroll]') as HTMLElement | null;
                    if (scroller) {
                      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
                    }
                  }, 100);
                }
              }}
              className={cn(
                "h-12 w-12 p-0 flex-shrink-0 transition-all",
                isMobileChatOpen
                  ? "invert"
                  : "bg-white hover:bg-accent"
              )}
            >
              <MessageSquare className="h-5 w-5" />
            </Button>

            {/* Player names */}
            <div className="flex flex-wrap gap-1">
              {roster.map((u, index) => (
                <span
                  key={`${u.id}-${index}`}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs text-white font-medium shadow-sm",
                    u.id !== selfId && "cursor-pointer",
                    attachedToUserId === u.id && u.id !== selfId && "ring-2 ring-white/80"
                  )}
                  style={{ backgroundColor: u.color }}
                  title={u.id !== selfId ? (attachedToUserId === u.id ? "Detach from this cursor" : "Attach to this cursor") : undefined}
                  onClick={() => { if (u.id !== selfId) onToggleAttach?.(u.id); }}
                >
                  <Avatar className="h-3 w-3">
                    <AvatarFallback className="text-white text-xs" style={{ backgroundColor: u.color, fontSize: '8px' }}>
                      {initials(u.id === selfId ? name : (nameBook[u.id] || u.name))}
                    </AvatarFallback>
                  </Avatar>
                  <span className="select-none">
                    {u.id === selfId ? name : u.name}{u.id === selfId ? " (you)" : ""}
                    {attachedToUserId === u.id && u.id !== selfId ? " • following" : ""}
                  </span>
                </span>
              ))}
              {roster.length === 0 && <p className="text-xs text-muted-foreground">Nobody here but you—share the link!</p>}
            </div>
          </div>

          {/* Pencil toggle button on the right */}
          <div className="flex items-center gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentInkMode(currentInkMode === 'pencil' ? 'normal' : 'pencil')}
              className={cn(
                "h-12 w-12 p-0 flex-shrink-0 transition-all",
                currentInkMode === 'pencil'
                  ? "invert"
                  : "bg-white hover:bg-accent"
              )}
            >
              <Pencil className="h-5 w-5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Word pane between chat and clue panel (if enabled) */}
      {showWordPane && puzzle && sel && dir && letters && rebusEntries && (
        <div className="bg-background border-t px-4 pt-2 pb-0">
          <WordPane
            puzzle={puzzle}
            sel={sel}
            dir={dir}
            letters={letters}
            rebusEntries={rebusEntries}
            checkLive={!!checkLive}
            roster={roster}
            selfId={selfId}
            color={color || "#000"}
            cellOwners={cellOwners}
            shouldColorByPlayer={shouldColorByPlayer}
            cellInks={cellInks}
            onSelect={onSelectCell}
          />
        </div>
      )}

      {/* Clue panel above keyboard */}
      {clue && (
        <div className={cn(
          "bg-background border-t px-4",
          showWordPane ? "pt-0 pb-1" : "py-1"
        )}>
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

            {/* Clue content - shrink-to-fit with wrapping; vertically centered, left-aligned */}
            <div className="flex-1 min-w-0">
              <FitText
                className="h-14 w-full select-none py-1 flex items-center"
                min={12}
                max={18}
                lineHeight={1.3}
                mode="multi-line"
                deps={[clue.text]}
                onClick={toggleDir}
              >
                <div className="clue-text text-foreground cursor-pointer hover:opacity-80 transition-opacity break-words text-left" style={{ lineHeight: 1.3 }}>
                  {renderClueText(clue.text, puzzle, move)}
                </div>
              </FitText>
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
        onTouchStartCapture={handleTouchStart}
        onTouchEndCapture={handleTouchEnd}
        onTouchMove={(e) => { e.stopPropagation(); }}
      >
        <div className="w-full mx-auto px-2">
          {keys.map((row, rowIndex) => (
            <div key={rowIndex} className={`flex items-stretch justify-center gap-1 ${rowIndex === keys.length - 1 ? '' : 'mb-2.5'}`}>
              {rowIndex === 2 && (
                <Button
                  variant="outline"
                  className="w-12 h-14 text-sm font-medium min-w-0 flex-shrink-0 select-none p-0 m-0"
                  {...createKeyPressHandlers('...', () => onRebus?.())}
                >
                  <span className="text-2xl select-none">...</span>
                </Button>
              )}
              {row.map((key) => (
                <Button
                  key={key}
                  variant="outline"
                  className="flex-1 h-14 text-xl font-medium min-w-0 select-none p-0 m-0"
                  {...createKeyPressHandlers(key, () => onKeyInput(key))}
                >
                  {key}
                </Button>
              ))}
              {rowIndex === 2 && (
                <Button
                  variant="outline"
                  className="w-12 h-14 text-xl font-medium flex-shrink-0 select-none p-0 m-0"
                  {...createKeyPressHandlers('⌫', onBackspace, 'medium')}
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
