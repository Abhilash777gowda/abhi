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
const linkError =
  'This link expired or could not be verified. Request a new link and open it in the same browser.';

function checkAuth(error: AuthError | null) {
  if (!error) return;
  if (error.code === 'email_not_confirmed')
    throw new UnconfirmedEmail('Verify your email before signing in.');
  if (error.status === 429)
    throw new Error('Too many requests. Wait a few minutes before trying again.');
  if (error.code === 'signup_disabled')
    throw new Error('Registration is disabled. Contact your administrator.');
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

  async state(command?: string, payload?: object): Promise<Data> {
    if (!this.client) return command ? api('demo/apply', { command, payload }) : api('demo/state');
    const { data, error } = command
      ? await this.client.rpc('kad_apply', { command, payload })
      : await this.client.rpc('kad_state');
    if (error) {
      if (['42501', 'PGRST301', 'PGRST303'].includes(error.code)) throw new Denied(error.message);
      if (error.code === 'PGRST202')
        throw new Error('Ask your administrator to install the Supabase database migration.');
      throw new Error(error.message);
    }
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
      // Only the SDK's successful recovery exchange can start password setup.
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
      return null;
    }
    if (recovery) {
      this.initialRole = recovery === 'employee' ? 'employee' : 'admin';
      this.recovering = true;
      return null;
    }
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
      // Give the same response for an unknown address as for an existing account.
      if (error?.code !== 'otp_disabled' && error?.code !== 'user_not_found') checkAuth(error);
    }
    window.localStorage.setItem(emailRole, role);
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

  async login(role: Role, email: string, password: string) {
    if (!this.client) return api('demo/login', { role, email, password }) as Promise<Data>;
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    checkAuth(error);
    return this.workspace(role);
  }

  private async workspace(role?: Role) {
    try {
      const state = await this.state();
      if (role && state.access !== role)
        throw new Error('Select the sign-in option assigned to your account.');
      return state;
    } catch (error) {
      // A failed refresh on a weak connection should not end a previously valid session.
      if (!role && !(error instanceof Denied)) throw error;
      await this.logout();
      if (error instanceof Denied && error.message.includes('not linked'))
        throw new PendingAccess(
          role === 'employee'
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
