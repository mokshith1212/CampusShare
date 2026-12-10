import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function Modal({ open, onClose, title, subtitle, children }: ModalProps) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      setRendered(true);
      setClosing(false);
    } else if (rendered) {
      setClosing(true);
      const timer = setTimeout(() => {
        setRendered(false);
        setClosing(false);
        previousFocusRef.current?.focus?.();
      }, 140);
      return () => clearTimeout(timer);
    }
  }, [open, rendered]);

  useEffect(() => {
    if (!rendered || closing) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sheetRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [rendered, closing, onClose]);

  if (!rendered) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={`modal-backdrop ${closing ? 'is-closing' : ''}`}
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="modal-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-sheet__head">
          <div>
            <h2 id={titleId} className="modal-sheet__title">
              {title}
            </h2>
            {subtitle && <p className="modal-sheet__sub">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="modal-sheet__close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-sheet__body">{children}</div>
      </div>
    </div>
  );
}
