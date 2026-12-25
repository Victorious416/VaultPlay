import {
  ArrowDown,
  ArrowUp,
  Eye,
  MoreHorizontal,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  GAME_STATUSES,
  type GameStatus,
  type RatingSystem,
  type Sentiment,
} from '../../shared/types';
import { RatingSelector } from './RatingControl';

interface QuickMoveMenuProps {
  currentStatus: GameStatus;
  canMoveUp: boolean;
  canMoveDown: boolean;
  ratingSystem?: RatingSystem;
  sentiment: Sentiment;
  starRating?: number | null;
  scoreRating?: number | null;
  onToggleSentiment: (value: Exclude<Sentiment, null>) => void;
  onSetStarRating?: (stars: number | null) => void;
  onSetScoreRating?: (score: number | null) => void;
  platinumed?: boolean;
  onTogglePlatinum?: () => void;
  onPreview?: () => void;
  triggerClassName?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  anchorElRef?: React.RefObject<HTMLElement | null>;
  anchorPoint?: { x: number; y: number } | null;
  onMoveStatus: (status: GameStatus) => void;
  onMoveStep: (direction: 'up' | 'down') => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function QuickMoveMenu({
  currentStatus,
  canMoveUp,
  canMoveDown,
  ratingSystem = 'reactions',
  sentiment,
  starRating = null,
  scoreRating = null,
  onToggleSentiment,
  onSetStarRating,
  onSetScoreRating,
  platinumed = false,
  onTogglePlatinum,
  onPreview,
  triggerClassName,
  open: controlledOpen,
  onOpenChange,
  anchorElRef,
  anchorPoint,
  onMoveStatus,
  onMoveStep,
  onEdit,
  onDelete,
}: QuickMoveMenuProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setInternalOpen(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange]
  );

  useEffect(() => {
    if (!open) return;

    function updatePosition() {
      const menuWidth = 204;
      const estimatedHeight = 344;

      const btnRect = buttonRef.current?.getBoundingClientRect();
      const buttonVisible = Boolean(btnRect && (btnRect.width > 0 || btnRect.height > 0));

      let left: number;
      let top: number;

      if (buttonVisible && btnRect) {
        left = Math.min(
          window.innerWidth - menuWidth - 8,
          Math.max(8, btnRect.right - menuWidth)
        );
        const fitsBelow = btnRect.bottom + 4 + estimatedHeight <= window.innerHeight - 8;
        top = fitsBelow
          ? btnRect.bottom + 4
          : Math.max(8, btnRect.top - estimatedHeight - 4);
      } else {
        const rowRect = anchorElRef?.current?.getBoundingClientRect();
        const anchorX =
          anchorPoint?.x ?? (rowRect ? rowRect.right - menuWidth / 2 : window.innerWidth / 2);
        left = Math.min(
          window.innerWidth - menuWidth - 12,
          Math.max(12, anchorX - menuWidth / 2)
        );

        const bottomEdge = rowRect ? rowRect.bottom : anchorPoint?.y ?? 100;
        const topEdge = rowRect ? rowRect.top : anchorPoint?.y ?? 100;
        const fitsBelow = bottomEdge + 4 + estimatedHeight <= window.innerHeight - 16;
        top = fitsBelow ? bottomEdge + 4 : Math.max(12, topEdge - estimatedHeight - 4);
      }

      setMenuPos({ top, left });
    }

    updatePosition();

    function handlePointerOutside(e: PointerEvent) {
      const target = e.target as Node;
      if (buttonRef.current && buttonRef.current.contains(target)) {
        return;
      }
      if (menuRef.current && menuRef.current.contains(target)) {
        return;
      }
      setOpen(false);
    }

    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }

    function handleCloseOnScroll() {
      setOpen(false);
    }

    document.addEventListener('pointerdown', handlePointerOutside);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('scroll', handleCloseOnScroll, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('pointerdown', handlePointerOutside);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('scroll', handleCloseOnScroll, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, anchorElRef, anchorPoint, setOpen]);

  const otherStatuses = GAME_STATUSES.filter((s) => s.key !== currentStatus);

  return (
    <div
      className="relative shrink-0"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label="Quick actions"
        title="Move or edit game"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        className={
          triggerClassName ??
          'hidden sm:inline-flex h-5 w-5 items-center justify-center rounded-md text-slate-400 sm:opacity-70 sm:group-hover:opacity-100 focus-visible:opacity-100 hover:bg-white/[0.08] hover:text-[#00F0FF] transition-all'
        }
      >
        <MoreHorizontal className="w-3.5 h-3.5" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: menuPos.top, left: menuPos.left }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            className="fixed z-[70] w-[204px] rounded-xl border border-[#FF2E97]/25 bg-[#160F28] p-1.5 shadow-2xl ring-1 ring-black/60 backdrop-blur-xl"
          >
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Rating
            </div>
            <RatingSelector
              ratingSystem={ratingSystem}
              sentiment={sentiment}
              starRating={starRating}
              scoreRating={scoreRating}
              variant="menu"
              onToggleSentiment={onToggleSentiment}
              onSetStarRating={(stars) => onSetStarRating?.(stars)}
              onSetScoreRating={(score) => onSetScoreRating?.(score)}
              onSelectComplete={() => setOpen(false)}
            />

            {onPreview && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onPreview();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-white/[0.08] transition-colors"
              >
                <Eye className="w-3.5 h-3.5 text-[#00F0FF]" />
                <span>Preview Game</span>
              </button>
            )}

            {currentStatus === 'completed' && onTogglePlatinum && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onTogglePlatinum();
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-white/[0.08] transition-colors"
              >
                <span role="img" aria-hidden="true" className="text-[13px] leading-none">
                  🏆
                </span>
                <span>{platinumed ? 'Clear Platinum / 100%' : 'Mark Platinum / 100%'}</span>
              </button>
            )}

            <div className="my-1 border-t border-white/[0.08]" />
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Move to
            </div>
            {otherStatuses.map((status) => (
              <button
                key={status.key}
                type="button"
                role="menuitem"
                onClick={() => {
                  onMoveStatus(status.key);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-white/[0.08] transition-colors"
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: status.accent }}
                />
                <span className="truncate">{status.label}</span>
              </button>
            ))}

            <div className="my-1 border-t border-white/[0.08]" />
            <button
              type="button"
              role="menuitem"
              disabled={!canMoveUp}
              onClick={() => {
                if (!canMoveUp) return;
                onMoveStep('up');
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-white/[0.08] disabled:pointer-events-none disabled:opacity-35 transition-colors"
            >
              <ArrowUp className="w-3.5 h-3.5 text-[#00F0FF]" />
              <span>Move Up</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!canMoveDown}
              onClick={() => {
                if (!canMoveDown) return;
                onMoveStep('down');
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-white/[0.08] disabled:pointer-events-none disabled:opacity-35 transition-colors"
            >
              <ArrowDown className="w-3.5 h-3.5 text-[#FF9F43]" />
              <span>Move Down</span>
            </button>

            <div className="my-1 border-t border-white/[0.08]" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onEdit();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-white/[0.08] transition-colors"
            >
              <Pencil className="w-3.5 h-3.5 text-slate-400" />
              <span>Edit Details</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-rose-400 hover:bg-rose-500/15 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}
