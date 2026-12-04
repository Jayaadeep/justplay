import { NavLink } from 'react-router-dom';
import { House, PlayCircle, Plus, Trophy, UserRound } from 'lucide-react';
import { useUI } from '@/stores/uiStore';
import './BottomTabBar.css';

const mobileNavigation = [
  ['/', 'Home', House],
  ['/matches', 'Matches', Trophy],
  ['/score', 'Score', Plus],
  ['/moments', 'Moments', PlayCircle],
  ['/profile', 'Profile', UserRound],
];

export function BottomTabBar() {
  const upload = useUI((state) => state.upload);
  return (
    <nav className="bottom-bar" aria-label="Main navigation">
      <div className="bottom-bar-inner">
        {mobileNavigation.map(([to, title, Icon]) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={'nav-item ' + (title === 'Score' ? 'nav-score' : '')}
          >
            <span className="nav-symbol">
              <Icon size={title === 'Score' ? 26 : 20} strokeWidth={2} />
              {title === 'Profile' && upload && (
                <span className="upload-ring" style={{ '--progress': upload.progress + '%' }} />
              )}
            </span>
            <span>{title}</span>
            <i />
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
