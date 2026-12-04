import { useEffect, useState } from 'react';
import { Link, matchPath, parsePath, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { api, errorText, internalPath } from '@/api/apiClient';
import { Brand, Button, Field, IconButton } from '@/components/ui';
import { useAuth } from '@/stores/authStore';
import { usePrefs } from '@/stores/preferencesStore';
import './AuthPage.css';

export default function AuthPage({ mode }) {
  return <AuthForm key={mode} mode={mode} />;
}

function AuthForm({ mode }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const signup = mode === 'register';
  const forgot = mode === 'forgot';
  const reset = mode === 'reset';
  const verifyEmail = mode === 'verify';
  const signIn = useAuth((state) => state.signIn);
  const finish = usePrefs((state) => state.finishOnboarding);
  const [form, setForm] = useState({ name: '', identity: '', password: '' });
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(verifyEmail);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState({});
  const [done, setDone] = useState('');
  useEffect(() => {
    if (!verifyEmail) return;
    const token = params.get('token');
    if (!token) {
      setError('This verification link is invalid.');
      setBusy(false);
      return;
    }
    api('/auth/verify-email', { method: 'POST', body: { token } })
      .then(() => setDone('Your email address is verified for password recovery.'))
      .catch((err) => setError(errorText(err)))
      .finally(() => setBusy(false));
  }, [verifyEmail, params]);
  const input = (key) => ({
    value: form[key],
    error: issues[key],
    onChange: (event) => {
      const { value } = event.target;
      setForm((current) => ({ ...current, [key]: value }));
      setError('');
      setIssues((current) => ({ ...current, [key]: undefined }));
    },
  });
  const safeNext = internalPath(params.get('next'));
  const query = safeNext === '/' ? '' : '?next=' + encodeURIComponent(safeNext);
  const strength = !form.password
    ? 0
    : 1 +
      Number(form.password.length >= 8) +
      Number(/[A-Z]/.test(form.password) && /[0-9]/.test(form.password)) +
      Number(form.password.length >= 12 && /[^a-z0-9]/i.test(form.password));
  const title = verifyEmail
    ? 'Verify your email'
    : forgot
      ? 'Reset your password'
      : reset
        ? 'Choose a new password'
        : 'Let’s play';
  const detail = verifyEmail
    ? 'Confirming your email address…'
    : forgot
      ? 'We’ll send a reset link to your email.'
      : reset
        ? 'Use at least eight characters for your new password.'
        : signup
          ? 'Create your Just Play account.'
          : 'Welcome back to Just Play.';
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setIssues({});
    const trimmedIdentity = form.identity.trim();
    const trimmedName = form.name.trim();
    try {
      if (forgot) {
        const result = await api('/auth/forgot-password', {
          method: 'POST',
          body: { email: trimmedIdentity },
        });
        setDone(result.message);
      } else if (reset) {
        await api('/auth/reset-password', {
          method: 'POST',
          body: { token: params.get('token'), password: form.password },
        });
        setDone('Password updated. You can sign in with your new password.');
      } else {
        const user = await signIn(mode, {
          ...(signup ? { name: trimmedName } : {}),
          identity: trimmedIdentity,
          password: form.password,
        });
        finish();
        const goingToSetup = matchPath('/profile/setup', parsePath(safeNext).pathname);
        navigate(!user.profileComplete && !goingToSetup ? '/profile/setup' + query : safeNext, {
          replace: true,
        });
      }
    } catch (failure) {
      const validation = failure.response?.data?.error?.issues;
      if (validation)
        setIssues(
          Object.fromEntries(
            validation.map((item) => [
              item.path === 'email' || item.path === 'phone' ? 'identity' : item.path,
              item.message,
            ]),
          ),
        );
      if (
        !validation ||
        validation.some(
          (item) => !['email', 'phone', 'name', 'identity', 'password'].includes(item.path),
        )
      )
        setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="account-stage" id="main-content">
      <div className="account-top">
        <Link to="/" onClick={finish}>
          <Brand />
        </Link>
        {(forgot || reset) && (
          <Button variant="ghost" to="/login">
            <ArrowLeft size={18} /> Sign in
          </Button>
        )}
      </div>
      <div className="account-grid">
        <aside className="account-visual" aria-hidden="true">
          <div className="account-visual-word">
            JUST
            <br />
            PLAY<span>.</span>
          </div>
          <div className="account-field-mark" />
        </aside>
        <section className="account-card">
          <header className="stack-sm">
            <h1>{title}</h1>
            <p>{detail}</p>
          </header>
          {done ? (
            <div className="stack">
              <p className="form-notice">
                <LockKeyhole size={19} /> {done}
              </p>
              <Button to={verifyEmail ? '/settings' : '/login'} className="button-block">
                {verifyEmail ? 'Back to settings' : 'Back to sign in'}
              </Button>
            </div>
          ) : verifyEmail ? (
            <div className="stack">
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <Button to="/settings" variant="secondary" className="button-block">
                Back to settings
              </Button>
            </div>
          ) : (
            <form className="stack" onSubmit={submit}>
              {signup && (
                <Field label="Full name" autoComplete="name" required {...input('name')} />
              )}
              {!reset && (
                <Field
                  label={forgot ? 'Email address' : 'Email or phone'}
                  type={forgot ? 'email' : 'text'}
                  autoComplete={forgot ? 'email' : 'username'}
                  required
                  {...input('identity')}
                />
              )}
              {!forgot && (
                <Field
                  label="Password"
                  type={visible ? 'text' : 'password'}
                  autoComplete={signup || reset ? 'new-password' : 'current-password'}
                  required
                  end={
                    <IconButton
                      label={visible ? 'Hide password' : 'Show password'}
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? <EyeOff size={19} /> : <Eye size={19} />}
                    </IconButton>
                  }
                  {...input('password')}
                />
              )}
              {signup && (
                <div className="password-strength">
                  <div aria-hidden="true">
                    {[1, 2, 3, 4].map((value) => (
                      <i key={value} className={strength >= value ? 'filled' : ''} />
                    ))}
                  </div>
                  <small>
                    {strength
                      ? ['', 'Very weak', 'Fair', 'Good', 'Strong'][strength]
                      : 'At least 8 characters'}
                  </small>
                </div>
              )}
              {mode === 'login' && (
                <Link className="account-secondary-link" to="/forgot-password">
                  Forgot password?
                </Link>
              )}
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" busy={busy} className="button-block">
                {forgot
                  ? 'Send reset link'
                  : reset
                    ? 'Update password'
                    : signup
                      ? 'Create account'
                      : 'Sign in'}
                <ArrowRight size={18} />
              </Button>
            </form>
          )}
          {!forgot && !reset && !verifyEmail && (
            <>
              <div className="account-divider">or</div>
              <Button variant="ghost" to="/" className="button-block" onClick={finish}>
                Continue as guest
              </Button>
              <p className="account-switch">
                {signup ? 'Already have an account?' : 'New to Just Play?'}{' '}
                <Link to={(signup ? '/login' : '/register') + query}>
                  {signup ? 'Sign in' : 'Create an account'}
                </Link>
              </p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
