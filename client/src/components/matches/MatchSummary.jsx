import { useState } from 'react';
import { Download, Instagram, Send, Share2, Trophy } from 'lucide-react';
import { displayName } from '@just-play/cricket';
import { resultText } from '@/components/matches/MatchCard';
import { Brand, Button, Chip, Sheet } from '@/components/ui';
import { copyLink, whatsappUrl } from '@/utils/share';
import { notify, notifyError } from '@/stores/uiStore';
import './MatchSummary.css';

function topPerformers(game) {
  const batting = game.innings
    .filter((item) => !item.isSuperOver)
    .flatMap((item) => Object.values(item.batting))
    .filter((row) => row.balls || row.runs);
  const bowling = game.innings
    .filter((item) => !item.isSuperOver)
    .flatMap((item) => Object.values(item.bowling));
  return [
    batting.sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0],
    bowling.sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0],
  ];
}

function createCard(result, match, figures) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.fillStyle = '#141914';
  ctx.beginPath();
  ctx.roundRect(48, 48, 984, 984, 36);
  ctx.fill();
  ctx.strokeStyle = '#2d4935';
  ctx.stroke();
  ctx.fillStyle = '#22c55e';
  ctx.beginPath();
  ctx.arc(133, 134, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#09130c';
  ctx.beginPath();
  ctx.arc(123, 124, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(140, 134);
  ctx.rotate(0.5);
  ctx.fillRect(-6, -10, 11, 28);
  ctx.fillRect(-2, -23, 4, 12);
  ctx.restore();
  ctx.fillStyle = '#fff';
  ctx.font = '800 44px sans-serif';
  ctx.fillText('Just Play', 186, 150);
  ctx.fillStyle = '#71e79a';
  ctx.font = '700 26px sans-serif';
  ctx.fillText('MATCH RESULT', 100, 279);
  ctx.fillStyle = '#fff';
  ctx.font = '800 65px sans-serif';
  let current = '';
  let y = 362;
  for (const word of result.split(' ')) {
    if (current && ctx.measureText(current + ' ' + word).width > 865) {
      ctx.fillText(current, 100, y, 865);
      y += 73;
      current = word;
    } else current = (current + ' ' + word).trim();
  }
  ctx.fillText(current, 100, y, 865);
  y += 68;
  ctx.fillStyle = '#bcc9bf';
  ctx.font = '500 30px sans-serif';
  ctx.fillText(match.venue, 100, y, 880);
  for (const [label, name, detail] of figures) {
    y += 105;
    ctx.fillStyle = '#303e33';
    ctx.fillRect(100, y - 35, 870, 2);
    ctx.fillStyle = '#78e69d';
    ctx.font = '700 23px sans-serif';
    ctx.fillText(label.toUpperCase(), 100, y + 2, 645);
    ctx.fillStyle = '#fff';
    ctx.font = '700 33px sans-serif';
    ctx.fillText(name, 100, y + 40, 635);
    ctx.textAlign = 'right';
    ctx.fillText(detail, 965, y + 40, 200);
    ctx.textAlign = 'left';
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (image) => (image ? resolve(image) : reject(new Error('Couldn’t make the share image.'))),
      'image/png',
    ),
  );
}

export default function MatchSummary({ match, game, url }) {
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const result = resultText({ ...match, result: game.result });
  const [top, best] = topPerformers(game);
  const figures = [
    game.playerOfMatch && ['Player of the match', displayName(game, game.playerOfMatch), ''],
    top && ['Top scorer', displayName(game, top.playerId), top.runs + ' runs'],
    best && ['Best bowling', displayName(game, best.playerId), best.wickets + '/' + best.runs],
  ].filter(Boolean);
  async function image(action) {
    setBusy(true);
    try {
      const blob = await createCard(result, match, figures);
      const file = new File([blob], 'just-play-match-result.png', { type: 'image/png' });
      if (action === 'share' && navigator.canShare?.({ files: [file] }))
        await navigator.share({ files: [file], title: result, text: url });
      else {
        const src = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = src;
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(src), 1200);
        if (action === 'share') notify('Image downloaded. Add it to your Instagram Story.');
      }
    } catch (error) {
      if (error.name !== 'AbortError') notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="card panel match-summary">
      <div className="spread">
        <Chip selected>
          <Trophy size={14} /> Match result
        </Chip>
        <Brand markOnly />
      </div>
      <h2>{result}</h2>
      {game.result.reason && <p className="muted">{game.result.reason}</p>}
      {figures.length > 0 && (
        <dl>
          {figures.map(([label, name, detail]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {name}
                {detail && <small>{detail}</small>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <Button variant="secondary" onClick={() => setShare(true)}>
        <Share2 size={19} /> Share result
      </Button>
      {share && (
        <Sheet title="Share match result" onClose={() => setShare(false)}>
          <div className="stack">
            <a
              className="button button-primary"
              href={whatsappUrl(result + '\n' + url)}
              target="_blank"
              rel="noreferrer"
            >
              <Send size={18} /> Share to WhatsApp
            </a>
            <Button variant="secondary" busy={busy} onClick={() => image('share')}>
              <Instagram size={18} /> Share to Instagram
            </Button>
            <Button variant="secondary" busy={busy} onClick={() => image('download')}>
              <Download size={18} /> Download image
            </Button>
            <Button variant="ghost" onClick={() => copyLink(url).catch(notifyError)}>
              Copy match link
            </Button>
          </div>
        </Sheet>
      )}
    </article>
  );
}
