import type { SupabaseClient, AuthError } from '@supabase/supabase-js';
import type { Data } from './shared';

export type Role = 'admin' | 'employee';
export type EmailAction = 'signin' | 'signup' | 'recovery';
export const previewUsers = {
  admin: { email: 'admin@demo.invalid', password: 'AdminDemo24' },
  employee: { email: 'pilot@demo.invalid', password: 'PilotDemo24' },
};
export class Denied extends Error {}
export class UnconfirmedEmail extends Error {}
export class PendingAccess extends Error {}

// Email links usually open a new tab. Share the PKCE verifier between tabs
// while keeping the authenticated session in its own tab.
function authStorage({ localStorage, sessionStorage }: Window) {
  const storageFor = (key: string) => (key.endsWith('-code-verifier') ? localStorage : sessionStorage);
  return {
    getItem: (key: string) => storageFor(key).getItem(key),
    setItem: (key: string, value: string) => storageFor(key).setItem(key, value),
    removeItem: (key: string) => storageFor(key).removeItem(key),
  };
}
const emailRole = 'kad:email-role';
const recoveryRole = 'kad:recovery-role';
const activeRole = 'kad:active-role';
const linkError =
  'This link expired or could not be verified. If you registered, try signing in with your password. Otherwise request a new email and open it in the same browser.';

function checkAuth(error: AuthError | null) {
  if (!error) return;
  if (error.code === 'email_not_confirmed')
    throw new UnconfirmedEmail('Verify your email before signing in.');
  if (error.code === 'otp_expired')
    throw new Error(
      'This code is incorrect, expired or already used. Check the latest email or request a new one.',
    );
  if (error.code === 'email_address_not_authorized')
    throw new Error(
      'Supabase cannot send to this address. Ask the project owner to configure custom SMTP for staff email.',
    );
  if (error.code === 'over_email_send_rate_limit')
    throw new Error(
      'The email sending limit has been reached. Wait before requesting another email or contact your administrator.',
    );
  if (error.code === 'otp_disabled' || error.code === 'user_not_found')
    throw new Error(
      'Unable to send a sign-in email. Use your registered address. New employees can choose Employee → Register.',
    );
  if (error.code === 'email_exists' || error.code === 'user_already_exists')
    throw new Error('Try signing in with your password or use Forgot password to recover your account.');
  if (error.status === 429)
    throw new Error('Too many requests. Wait a few minutes before trying again.');
  if (error.code === 'signup_disabled')
    throw new Error('Registration is disabled. Contact your administrator.');
  if (/database error (saving|creating) new user/i.test(error.message))
    throw new Error(
      'Registration failed. Ask your administrator to check the Supabase database logs before you try again.',
    );
  throw new Error(error.message);
}

async function api(path: string, body?: object) {
  const r = await fetch(
    '/api/' + path,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  );
  const value = await r.json();
  if (r.status === 401 || r.status === 403) throw new Denied(value.error);
  if (!r.ok) throw new Error(value.error || 'Please try again.');
  return value;
}

export class Connection {
  private client?: SupabaseClient;
  initialRole: Role = 'admin';
  recovering = false;
  private constructor(client?: SupabaseClient) {
    this.client = client;
  }
  static async connect() {
    const config = await api('config');
    if (config.demo) return new Connection();
    const { createClient } = await import('@supabase/supabase-js');
    return new Connection(
      createClient(config.url, config.key, {
        auth: { flowType: 'pkce', detectSessionInUrl: false, storage: authStorage(window) },
      }),
    );
  }
  get demo() {
    return !this.client;
  }

  async state(command?: string, payload?: object, selected?: Role): Promise<Data> {
    if (!this.client) return command ? api('demo/apply', { command, payload }) : api('demo/state');
    const portal = selected ?? window.sessionStorage.getItem(activeRole);
    const name = command ? 'kad_apply' : 'kad_state';
    const args = command ? { command, payload } : {};
    let result = await this.client.rpc(name, portal ? { ...args, portal } : args);
    // Projects still on migration 001 only have single-role functions. PostgREST
    // returns PGRST202 before running any command if the signature is missing.
    if (portal && result.error?.code === 'PGRST202') result = await this.client.rpc(name, args);
    const { data, error } = result;
    if (error) {
      if (['42501', 'PGRST301', 'PGRST303'].includes(error.code)) throw new Denied(error.message);
      if (error.code === 'PGRST202')
        throw new Error('Ask your administrator to install the Supabase database migration.');
      throw new Error(error.message);
    }
    if (portal && data.access !== portal)
      throw new Denied('Select the sign-in option assigned to your account.');
    return data;
  }

  async restore() {
    if (!this.client) return api('demo/session') as Promise<Data | null>;
    const auth = this.client.auth;
    const query = new URLSearchParams(location.search);
    const hash = new URLSearchParams(location.hash.slice(1));
    const code = query.get('code');
    const failed = query.has('error') || hash.has('error') || hash.has('access_token');
    if (code || failed) {
      history.replaceState(null, '', location.pathname);
      this.initialRole = window.localStorage.getItem(emailRole) === 'employee' ? 'employee' : 'admin';
      if (!code || failed) throw new Error(linkError);
      // Only start password setup for a successful recovery exchange.
      let recovery = false;
      const {
        data: { subscription },
      } = auth.onAuthStateChange((event) => {
        if (event === 'PASSWORD_RECOVERY') recovery = true;
      });
      try {
        const { error } = await auth.exchangeCodeForSession(code);
        if (error) throw new Error(linkError);
      } finally {
        subscription.unsubscribe();
      }
      if (recovery) window.sessionStorage.setItem(recoveryRole, this.initialRole);
      else window.sessionStorage.removeItem(recoveryRole);
      window.localStorage.removeItem(emailRole);
    }
    const session = (await auth.getSession()).data.session;
    const recovery = window.sessionStorage.getItem(recoveryRole);
    if (!session) {
      window.sessionStorage.removeItem(recoveryRole);
      window.sessionStorage.removeItem(activeRole);
      return null;
    }
    if (recovery) {
      this.initialRole = recovery === 'employee' ? 'employee' : 'admin';
      this.recovering = true;
      return null;
    }
    // Keep the selected portal for the sign-in form if membership changed during reload.
    if (!code)
      this.initialRole = window.sessionStorage.getItem(activeRole) === 'employee' ? 'employee' : 'admin';
    return this.workspace(code ? this.initialRole : undefined);
  }

  async sendLink(action: EmailAction, role: Role, email: string) {
    const auth = this.client!.auth;
    const emailRedirectTo = location.origin + '/';
    if (action === 'recovery') {
      checkAuth((await auth.resetPasswordForEmail(email, { redirectTo: emailRedirectTo })).error);
    } else if (action === 'signup') {
      checkAuth((await auth.resend({ type: 'signup', email, options: { emailRedirectTo } })).error);
    } else {
      const { error } = await auth.signInWithOtp({
        email,
        options: { emailRedirectTo, shouldCreateUser: false },
      });
      checkAuth(error);
    }
    window.localStorage.setItem(emailRole, role);
  }

  async verifyCode(action: EmailAction, role: Role, email: string, code: string) {
    const token = code.replace(/\s/g, '');
    if (!/^\d{6,10}$/.test(token)) throw new Error('Enter the numeric code from your email.');
    // Supabase verifies the code directly in this tab. No browser redirect or app server
    // is involved, even if the user reads the message on another device.
    const { data, error } = await this.client!.auth.verifyOtp({
      email,
      token,
      type: action === 'recovery' ? 'recovery' : 'email',
    });
    checkAuth(error);
    if (!data.session) throw new Error('Verification did not complete. Please request a new email.');
    window.localStorage.removeItem(emailRole);
    if (action === 'recovery') {
      window.sessionStorage.setItem(recoveryRole, role);
      this.recovering = true;
      return null;
    }
    window.sessionStorage.removeItem(recoveryRole);
    return this.workspace(role);
  }

  async register(email: string, password: string) {
    const { data, error } = await this.client!.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: location.origin + '/' },
    });
    checkAuth(error);
    if (data.session) {
      await this.logout();
      throw new PendingAccess('Account created. Ask your administrator to link your email under Team.');
    }
    window.localStorage.setItem(emailRole, 'employee');
  }

  async resetPassword(password: string) {
    if (!this.recovering) throw new Error('Request a new password reset link.');
    checkAuth((await this.client!.auth.updateUser({ password })).error);
    await this.logout();
  }

  async changePassword(currentPassword: string, password: string) {
    if (!this.client || this.recovering) throw new Error('Sign in to change your password.');
    if (currentPassword === password) throw new Error('Choose a different password.');
    const { error } = await this.client.auth.updateUser({ current_password: currentPassword, password });
    checkAuth(error);
  }

  async login(role: Role, email: string, password: string) {
    if (!this.client) return api('demo/login', { role, email, password }) as Promise<Data>;
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    checkAuth(error);
    return this.workspace(role);
  }

  private async workspace(role?: Role) {
    try {
      const state = await this.state(undefined, undefined, role);
      window.sessionStorage.setItem(activeRole, state.access);
      return state;
    } catch (error) {
      // A failed refresh on a weak connection should not end a previously valid session.
      if (!role && !(error instanceof Denied)) throw error;
      await this.logout();
      if (error instanceof Denied && error.message.includes('not linked'))
        throw new PendingAccess(
          (role ?? this.initialRole) === 'employee'
            ? 'Your email is verified. Ask your administrator to link this address to your employee record under Team, then sign in.'
            : 'Your email is verified. Ask the project owner to link your administrator account before signing in.',
        );
      throw error;
    }
  }

  async logout() {
    if (this.client) {
      const { error } = await this.client.auth.signOut({ scope: 'local' });
      if (error) throw new Error('Sign-out failed. Check your connection and try again.');
      window.sessionStorage.removeItem(recoveryRole);
      window.sessionStorage.removeItem(activeRole);
      this.recovering = false;
    } else {
      try {
        await api('demo/logout', {});
      } catch (e) {
        if (!(e instanceof Denied)) throw e;
      }
    }
  }

  subscribe(refresh: () => void, signOut: () => void, online: (ok: boolean) => void) {
    const client = this.client;
    if (!client) {
      const feed = new EventSource('/api/demo/changes');
      feed.onmessage = () => {
        online(true);
        refresh();
      };
      feed.addEventListener('signed-out', () => {
        feed.close();
        signOut();
      });
      feed.onerror = () => {
        online(false);
        refresh();
      };
      return () => feed.close();
    }
    const channel = client
      .channel('operations-changes')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'kad_changes' }, refresh)
      .subscribe((status) => {
        online(status === 'SUBSCRIBED');
        if (status === 'SUBSCRIBED') refresh();
      });
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') signOut();
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') queueMicrotask(refresh);
    });
    return () => {
      subscription.unsubscribe();
      void client.removeChannel(channel);
    };
  }
}
