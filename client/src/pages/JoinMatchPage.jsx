import { useNavigate, useParams } from 'react-router-dom';
import { JoinMatchSheet } from '@/components/matches/JoinMatchSheet';

export default function JoinMatchPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();

  return (
    <div className="page page-narrow">
      <JoinMatchSheet
        code={code}
        onClose={() => navigate('/', { replace: true })}
        onJoined={() => navigate('/', { replace: true })}
      />
    </div>
  );
}
