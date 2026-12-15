import { useState, useEffect, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MailCheck,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { Brand } from './Access';
import {
  Connection,
  PendingAccess,
  UnconfirmedEmail,
  previewUsers,
  type Role,
  type EmailAction,
} from './connection';
import { type Data, AlertBox } from './shared';
import { officialSite } from './Pages';

const labels = { admin: 'Administrator', employee: 'Employee' };
type Mode = EmailAction | 'password' | 'reset';

function PasswordField({ kind, sample }: { kind: 'current' | 'new' | 'confirm'; sample?: string }) {
  const [visible, setVisible] = useState(false);
  const id = kind === 'confirm' ? 'confirm' : 'password';
  const label = { current: 'Password', new: 'New password', confirm: 'Confirm password' }[kind];
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <div className="login-input">
        <KeyRound size={18} />
        <input
          id={id}
          name={id}
          type={visible ? 'text' : 'password'}
          autoComplete={kind === 'current' ? 'current-password' : 'new-password'}
          required
          minLength={kind === 'current' ? undefined : 8}
          defaultValue={sample || ''}
          placeholder={
            kind === 'new'
              ? 'At least 8 characters'
              : kind === 'confirm'
                ? 'Repeat your password'
                : 'Enter your password'
          }
        />
        <button
          className="icon-btn"
          type="button"
          onClick={() => setVisible(!visible)}
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </>
  );
}

function Inbox({
  action,
  email,
  busy,
  error,
  verify,
  resend,
}: {
  action: EmailAction;
  email: string;
  busy: boolean;
  error: string;
  verify: (code: string) => void;
  resend: () => void;
}) {
  const [seconds, setSeconds] = useState(60);
  useEffect(() => {
    if (!seconds) return;
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);
  return (
    <div className="inbox">
      <MailCheck size={38} />
      <h2>Check your email</h2>
      <p role="status">
        {action === 'signup'
          ? 'Look for a verification email at '
          : 'If you have an account, check for a ' +
            (action === 'recovery' ? 'password reset' : 'sign-in') +
            ' email at '}
        <strong>{email}</strong>.
      </p>
      <p>Enter the code here if your email includes one. Otherwise, open the link in this browser.</p>
      <form
        className="verify-code"
        onSubmit={(event) => {
          event.preventDefault();
          const input = event.currentTarget.elements.namedItem('code') as HTMLInputElement;
          verify(input.value);
          input.value = '';
        }}
      >
        <label htmlFor="code">Email verification code</label>
        <div className="code-row">
          <input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Enter code"
            maxLength={19}
            required
            disabled={busy}
          />
          <button className="btn primary" disabled={busy} type="submit">
            Verify code
          </button>
        </div>
        <AlertBox message={error} />
      </form>
      {action === 'signup' && location.hostname.endsWith('--preview.chatgpt.site') && (
        <p>
          If the link asks for a ChatGPT login, return here and try signing in with your employee
          password.
        </p>
      )}
      <button
        className="link"
        type="button"
        disabled={busy || seconds > 0}
        onClick={() => {
          setSeconds(60);
          resend();
        }}
      >
        {seconds ? 'Resend email in ' + seconds + 's' : 'Resend email'}
      </button>
    </div>
  );
}

export default function Login({
  connection,
  onLogin,
  notice,
}: {
  connection: Connection;
  onLogin: (data: Data) => void;
  notice: string | PendingAccess;
}) {
  const firstMode = (role: Role) => (role === 'admin' && !connection.demo ? 'signin' : 'password');
  const [role, setRole] = useState<Role>(connection.initialRole);
  const [mode, setMode] = useState<Mode>(connection.recovering ? 'reset' : firstMode(role));
  const [sent, setSent] = useState<EmailAction>();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(typeof notice === 'string' ? notice : '');
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [info, setInfo] = useState(notice instanceof PendingAccess ? notice.message : '');
  const sample = connection.demo ? previewUsers[role] : null;
  const signingIn = mode === 'signin' || mode === 'password';
  const newPassword = mode === 'signup' || mode === 'reset';

  function show(next: Mode) {
    setMode(next);
    setSent(undefined);
    setUnconfirmed(false);
    setInfo('');
    setError('');
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setInfo('');
    setUnconfirmed(false);
    try {
      await action();
    } catch (e) {
      if (e instanceof PendingAccess) {
        show('password');
        setInfo(e.message);
      } else {
        setUnconfirmed(e instanceof UnconfirmedEmail);
        setError(e instanceof Error ? e.message : 'Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function send(action: EmailAction) {
    await connection.sendLink(action, role, email.trim());
    setSent(action);
  }

  async function verify(action: EmailAction, code: string) {
    const data = await connection.verifyCode(action, role, email.trim(), code);
    if (data) onLogin(data);
    else show('reset');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') || '');
    const address = String(form.get('email') || '').trim();
    setEmail(address);
    void run(async () => {
      if (newPassword && password !== form.get('confirm'))
        throw new Error('The passwords do not match. Please try again.');
      if (mode === 'password') {
        onLogin(await connection.login(role, address, password));
      } else if (mode === 'signup') {
        await connection.register(address, password);
        setSent('signup');
      } else if (mode === 'reset') {
        await connection.resetPassword(password);
        show('password');
        setInfo('Password saved. Sign in with your new password.');
      } else {
        await connection.sendLink(mode, role, address);
        setSent(mode);
      }
    });
  }

  const title = {
    signin: 'Welcome back',
    password: 'Welcome back',
    signup: 'Employee registration',
    recovery: 'Forgot password?',
    reset: 'Set your password',
  }[mode];
  const description = {
    signin: 'Sign in by email. No password needed.',
    password: 'Choose your role to sign in.',
    signup: 'Verify your work email, then ask your administrator to link it to your employee record.',
    recovery: 'Verify your account email to set a new password.',
    reset: 'Choose a new password for your ' + labels[role].toLowerCase() + ' account.',
  }[mode];
  const button = {
    signin: 'Send sign-in email',
    password: 'Sign in as ' + labels[role].toLowerCase(),
    signup: 'Register and verify email',
    recovery: 'Send reset email',
    reset: 'Save password',
  }[mode];

  return (
    <div className="login-page">
      <section className="login-photo" aria-label="Agricultural drone flying over a field">
        <div className="photo-caption">
          <div className="eyebrow">Operations portal</div>
          <h1>Krishi Abhi Drones LLP</h1>
          <p>Attendance, inventory and field teams in one place.</p>
        </div>
      </section>
      <section className="signin-side">
        <div className="signin">
          <Brand />
          {sent ? (
            <Inbox
              action={sent}
              email={email}
              busy={busy}
              error={error}
              verify={(code) => run(() => verify(sent, code))}
              resend={() => run(() => send(sent))}
            />
          ) : (
            <>
              <h2>{title}</h2>
              <p>{description}</p>
              {signingIn && (
                <div className="role-tabs" role="group" aria-label="Sign in as">
                  {(['admin', 'employee'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      disabled={busy}
                      aria-pressed={role === r}
                      onClick={() => {
                        if (role === r) return;
                        setRole(r);
                        setEmail('');
                        show(firstMode(r));
                      }}
                    >
                      {r === 'admin' ? <ShieldCheck size={18} /> : <UserRound size={18} />}
                      {labels[r]}
                    </button>
                  ))}
                </div>
              )}
              {info && (
                <div className="auth-info" role="status">
                  <CheckCircle2 size={18} />
                  {info}
                </div>
              )}
              <form key={role + mode} onSubmit={submit}>
                {mode !== 'reset' && (
                  <>
                    <label htmlFor="email">Email address</label>
                    <div className="login-input">
                      <AtSign size={18} />
                      <input
                        id="email"
                        type="email"
                        name="email"
                        autoComplete="username"
                        required
                        placeholder="you@company.com"
                        defaultValue={sample?.email || email}
                        onChange={(event) => {
                          setEmail(event.target.value);
                          setUnconfirmed(false);
                        }}
                      />
                    </div>
                  </>
                )}
                {mode === 'password' && <PasswordField kind="current" sample={sample?.password} />}
                {newPassword && (
                  <>
                    <PasswordField kind="new" />
                    <PasswordField kind="confirm" />
                  </>
                )}
                <AlertBox message={error} />
                {unconfirmed && (
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => run(() => send('signup'))}
                  >
                    Resend verification email
                  </button>
                )}
                <button type="submit" className="btn primary login-button" disabled={busy}>
                  {mode === 'signin' || mode === 'recovery' ? <Mail size={19} /> : null}
                  {busy ? 'Please wait…' : button}
                  {mode !== 'signin' && mode !== 'recovery' && <ArrowRight size={18} />}
                </button>
              </form>
            </>
          )}
          {sample ? (
            <small className="demo-note">
              <span />
              Demo account · Use sample data only
            </small>
          ) : signingIn && !sent ? (
            <>
              <div className="auth-options">
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => show(mode === 'signin' ? 'password' : 'signin')}
                >
                  {mode === 'signin' ? (
                    <>
                      <KeyRound size={16} />
                      Use password
                    </>
                  ) : (
                    <>
                      <Mail size={16} />
                      Sign in by email
                    </>
                  )}
                </button>
                <button className="link" disabled={busy} onClick={() => show('recovery')}>
                  Forgot password?
                </button>
              </div>
              {role === 'employee' && (
                <div className="register-option">
                  New employee?
                  <button className="link" disabled={busy} onClick={() => show('signup')}>
                    Register
                  </button>
                </div>
              )}
            </>
          ) : (
            <button
              className="link auth-back"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (connection.recovering) await connection.logout();
                  show(sent === 'signup' ? 'password' : firstMode(role));
                })
              }
            >
              <ArrowLeft size={16} /> {sent === 'signup' ? 'Sign in with password' : 'Back to sign in'}
            </button>
          )}
        </div>
        <a className="company-link" href={officialSite} target="_blank" rel="noreferrer">
          krishiabhidrones.in <ArrowUpRight size={14} />
        </a>
      </section>
    </div>
  );
}
