import { useState } from 'react';
import { Copy, Link2, QrCode, Send } from 'lucide-react';
import { QrCode as MatchQrCode } from '@/components/common/QrCode';
import { copyLink, whatsappUrl } from '@/utils/share';
import { notify } from '@/stores/uiStore';
import { Sheet } from '@/components/ui';
import './ShareSheet.css';

export function ShareSheet({ title, url, code, onClose, children }) {
  const [showQr, setShowQr] = useState(false);
  return (
    <Sheet title="Share" onClose={onClose}>
      <div className="stack">
        {code && (
          <div className="jp-share-code-box">
            <span>Match code</span>
            <strong className="mono">{code}</strong>
            <button
              type="button"
              className="jp-btn jp-btn-outline"
              onClick={async () => {
                await copyLink(code);
                notify('Code copied');
              }}
            >
              <Copy size={15} strokeWidth={2} /> Copy code
            </button>
          </div>
        )}

        <div className="jp-share-actions">
          <button
            type="button"
            className="jp-btn jp-btn-white"
            onClick={async () => {
              await copyLink(url);
              notify('Link copied');
            }}
          >
            <Link2 size={16} strokeWidth={2} /> Copy link
          </button>
          <a
            href={whatsappUrl(title + '\n' + url)}
            target="_blank"
            rel="noreferrer"
            className="jp-btn jp-btn-outline"
          >
            <Send size={16} strokeWidth={2} /> WhatsApp
          </a>
          <button
            type="button"
            className="jp-btn jp-btn-outline"
            onClick={() => setShowQr((v) => !v)}
          >
            <QrCode size={16} strokeWidth={2} /> {showQr ? 'Hide QR' : 'QR code'}
          </button>
        </div>

        {showQr && (
          <div className="jp-qr-wrap">
            <MatchQrCode value={url} size={172} />
            <small className="caption">Scan to join or watch live</small>
          </div>
        )}
        {children}
      </div>
    </Sheet>
  );
}
