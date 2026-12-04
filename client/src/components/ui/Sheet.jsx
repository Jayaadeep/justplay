import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { IconButton } from '@/components/ui/Button';
import './Sheet.css';

export function Sheet({ title, children, onClose, className = '', footer }) {
  const ref = useRef(null);
  const close = useRef(onClose);
  const dragStartY = useRef(null);
  const [dragOffset, setDragOffset] = useState(0);
  const labelId = useId();
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={labelId}
      className="sheet-dialog"
      onCancel={(event) => {
        event.preventDefault();
        close.current();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close.current();
      }}
    >
      <div
        className={'sheet ' + className}
        style={dragOffset > 0 ? { transform: `translateY(${dragOffset}px)` } : undefined}
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className="sheet-handle-zone"
          onPointerDown={(event) => {
            dragStartY.current = event.clientY;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (dragStartY.current === null) return;
            const dy = event.clientY - dragStartY.current;
            setDragOffset(dy > 0 ? Math.min(180, dy * 0.65) : 0);
          }}
          onPointerUp={(event) => {
            if (dragStartY.current === null) return;
            const dy = event.clientY - dragStartY.current;
            dragStartY.current = null;
            setDragOffset(0);
            if (dy > 65) close.current();
          }}
          onPointerCancel={() => {
            dragStartY.current = null;
            setDragOffset(0);
          }}
        >
          <span className="sheet-handle" />
        </div>
        <header className="sheet-header">
          <h2 id={labelId}>{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={20} />
          </IconButton>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </div>
    </dialog>
  );
}
