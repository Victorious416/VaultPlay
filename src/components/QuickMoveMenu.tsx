import { ArrowDownToLine, ArrowUpToLine, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GAME_STATUSES, type GameStatus } from '../../shared/types';

interface QuickMoveMenuProps {
  currentStatus: GameStatus;
  canReorderBoundary: boolean;
  onMoveStatus: (status: GameStatus) => void;
  onMoveBoundary: (boundary: 'top' | 'bottom') => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function QuickMoveMenu({
  currentStatus,
  canReorderBoundary,
  onMoveStatus,
  onMoveBoundary,
  onEdit,
  onDelete,
}: QuickMoveMenuProps) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function updatePosition() {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      const menuWidth = 192;
      const estimatedHeight = canReorderBoundary ? 276 : 210;
      const left = Math.min(
        window.innerWidth - menuWidth - 8,
        Math.max(8, rect.right - menuWidth)
      );
      const fitsBelow = rect.bottom + 4 + estimatedHeight <= window.innerHeight - 8;
      const top = fitsBelow
        ? rect.bottom + 4
        : Math.max(8, rect.top - estimatedHeight - 4);
      setMenuPos({ top, left });
    }

    updatePosition();

    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        buttonRef.current &&
        !buttonRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    }

    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }

    function handleCloseOnScroll() {
      setOpen(false);
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('scroll', handleCloseOnScroll, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('scroll', handleCloseOnScroll, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, canReorderBoundary]);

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
          setOpen((prev) => !prev);
        }}
        className="inline-flex h-5 w-5 items-center justify-center rounded-md text-slate-400 hover:bg-white/[0.08] hover:text-[#00F0FF] transition-colors"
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
            className="fixed z-[70] w-48 rounded-xl border border-[#FF2E97]/25 bg-[#160F28] p-1.5 shadow-2xl ring-1 ring-black/60 backdrop-blur-xl"
          >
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

            {canReorderBoundary && (
              <>
                <div className="my-1 border-t border-white/[0.08]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onMoveBoundary('top');
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-white/[0.08] transition-colors"
                >
                  <ArrowUpToLine className="w-3.5 h-3.5 text-[#00F0FF]" />
                  <span>Move to Top</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onMoveBoundary('bottom');
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-white/[0.08] transition-colors"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5 text-[#FF9F43]" />
                  <span>Move to Bottom</span>
                </button>
              </>
            )}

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
