import { useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { api } from '@/api/apiClient';
import { notifyError } from '@/stores/uiStore';
import { Avatar, Button, IconButton } from '@/components/ui';

export default function ImagePicker({
  value,
  name,
  onChange,
  label = 'Upload photo',
  disabled = false,
  onUploadingChange,
}) {
  const ref = useRef();
  const [busy, setBusy] = useState(false);
  async function upload(file) {
    if (!file || disabled || busy) return;
    setBusy(true);
    onUploadingChange?.(true);
    try {
      const url = URL.createObjectURL(file);
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const scale = Math.min(1, 640 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.88));
        if (!blob) throw new Error('Choose a JPEG, PNG, or WebP image.');
        const body = new FormData();
        body.append('image', blob, 'image.webp');
        const data = await api('/media/image', { method: 'POST', body });
        onChange(data.url);
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
      onUploadingChange?.(false);
    }
  }
  return (
    <div className="inline wrap">
      <Avatar person={{ name, avatarUrl: value }} size={60} />
      <input
        ref={ref}
        hidden
        type="file"
        disabled={disabled || busy}
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          upload(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <Button
        variant="secondary"
        busy={busy}
        disabled={disabled}
        onClick={() => ref.current.click()}
      >
        <Camera size={18} /> {label}
      </Button>
      {value && (
        <IconButton label="Remove image" disabled={disabled || busy} onClick={() => onChange('')}>
          <X />
        </IconButton>
      )}
    </div>
  );
}
