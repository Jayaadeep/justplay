import { useNavigate, useParams } from 'react-router-dom';
import { JoinPreviewSheet } from '../components/home/MatchModals';

export default function JoinPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();

  return (
    <div className="page page-narrow">
      <JoinPreviewSheet
        code={code}
        onClose={() => navigate('/', { replace: true })}
        onJoined={() => navigate('/', { replace: true })}
      />
    </div>
  );
}
