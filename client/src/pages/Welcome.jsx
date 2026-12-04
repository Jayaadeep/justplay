import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CirclePlay,
  Heart,
  Link2,
  Signal,
  Trophy,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { Ball, Bat, Brand, Button, LiveBadge } from '../components/ui';
import { usePrefs } from '../store';
import './accounts.css';

const slides = [
  {
    title: 'Score any match, anywhere',
    subtitle: 'Keep the score, even when the ground has no signal.',
  },
  {
    title: 'Your match, live for everyone',
    subtitle: 'Share a link and bring your whole club to the game.',
  },
  { title: 'Show your best moments', subtitle: 'Give the sixes, wickets and catches a replay.' },
];

function Illustration({ step }) {
  return (
    <div className={'welcome-art welcome-art-' + step} aria-hidden="true">
      <div className="pitch-circle pitch-circle-a" />
      <div className="pitch-circle pitch-circle-b" />
      <div className="pitch-circle pitch-circle-c" />
      <span className="art-marker art-marker-a">
        <Ball />
      </span>
      <span className="art-marker art-marker-b">
        <Bat />
      </span>
      {step === 0 && (
        <>
          <div className="mock-phone">
            <div className="mock-status">
              <Brand markOnly />
              <Signal size={15} />
            </div>
            <div className="mock-score">
              <LiveBadge />
              <span>Falcons CC</span>
              <strong>84/3</strong>
              <small>9.2 / 12 overs</small>
              <span className="progress" style={{ '--progress': '77%' }}>
                <span />
              </span>
            </div>
            <div className="mock-runpad">
              {['0', '1', '2', '3', '4', '6'].map((run) => (
                <span key={run}>{run}</span>
              ))}
            </div>
          </div>
          <div className="art-label">
            <Trophy size={16} /> 12-over match
          </div>
        </>
      )}
      {step === 1 && (
        <div className="mock-share">
          <div className="mock-share-icon">
            <Link2 />
          </div>
          <strong>Falcons vs Tigers</strong>
          <LiveBadge />
          <small>justplay / match</small>
          <div className="mock-share-bottom">
            <Users size={17} /> Share live link <ArrowUpRight size={15} />
          </div>
        </div>
      )}
      {step === 2 && (
        <div className="mock-phone mock-video">
          <div className="mock-status">
            <span>For You</span>
            <CirclePlay size={18} />
          </div>
          <Bat size={94} />
          <div className="mock-share-bottom">
            <Heart size={19} /> 142 <CalendarDays size={17} />
          </div>
        </div>
      )}
    </div>
  );
}

export default function Welcome() {
  const [step, setStep] = useState(0);
  const navigate = useNavigate();
  const finish = usePrefs((state) => state.finishOnboarding);
  function leave(to) {
    finish();
    navigate(to, { replace: true });
  }
  return (
    <main className="welcome-stage" id="main-content">
      <div className="account-top">
        <Link to="/" onClick={finish}>
          <Brand />
        </Link>
        <Button variant="ghost" onClick={() => leave('/')}>
          Skip
        </Button>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.section
          key={step}
          className="welcome-content"
          initial={{ opacity: 0, x: 15 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -12 }}
          transition={{ duration: 0.22 }}
        >
          <Illustration step={step} />
          <div className="welcome-copy">
            <h1>{slides[step].title}</h1>
            <p>{slides[step].subtitle}</p>
          </div>
        </motion.section>
      </AnimatePresence>
      <footer className="welcome-footer">
        <div className="welcome-dots" role="group" aria-label="Onboarding progress">
          {slides.map((slide, index) => (
            <button
              type="button"
              key={slide.title}
              aria-label={'Go to slide ' + (index + 1)}
              aria-current={index === step ? 'step' : undefined}
              onClick={() => setStep(index)}
            >
              <i />
            </button>
          ))}
        </div>
        <Button
          className="button-block"
          onClick={() => (step === 2 ? leave('/register') : setStep(step + 1))}
        >
          {step === 2 ? 'Get Started' : 'Next'} <ArrowRight size={19} />
        </Button>
      </footer>
    </main>
  );
}
