import './Confetti.css';

const confettiPieces = Array.from({ length: 14 }, (_, index) => ({
  id: 'confetti-' + index,
  angle: index * 25.7 + 'deg',
  distance: 44 + (index % 4) * 24 + 'px',
  delay: (index % 5) * 16 + 'ms',
}));

export function Confetti({ className = '' }) {
  return (
    <div className={'confetti ' + className} aria-hidden="true">
      {confettiPieces.map((piece) => (
        <i
          key={piece.id}
          style={{
            '--angle': piece.angle,
            '--distance': piece.distance,
            '--delay': piece.delay,
          }}
        />
      ))}
    </div>
  );
}
