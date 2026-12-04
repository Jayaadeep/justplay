import { useEffect } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import { useUI } from '@/stores/uiStore';
import { Button, IconButton } from '@/components/ui/Button';
import './Toasts.css';

export function ToastRegion() {
  const toast = useUI((state) => state.toast);
  const dismiss = useUI((state) => state.hideToast);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => dismiss(toast.id), toast.timeout ?? 3000);
    return () => clearTimeout(timer);
  }, [dismiss, toast]);
  return (
    <div className="toast-region" role="status">
      {toast && (
        <div key={toast.id} className={'toast ' + (toast.kind === 'error' ? 'toast-error' : '')}>
          {toast.kind === 'error' ? <AlertCircle size={20} /> : <Check size={20} />}
          <span>{toast.message}</span>
          {toast.action && (
            <Button
              variant="ghost"
              onClick={() => {
                dismiss(toast.id);
                toast.action.run();
              }}
            >
              {toast.action.label}
            </Button>
          )}
          <IconButton label="Dismiss message" onClick={() => dismiss(toast.id)}>
            <X size={17} />
          </IconButton>
        </div>
      )}
    </div>
  );
}
