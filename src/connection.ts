import type { SupabaseClient } from '@supabase/supabase-js';
import type { Data } from './shared';

export type Role = 'admin' | 'employee';
export const previewUsers = {
  admin: { email: 'admin@demo.invalid', password: 'AdminDemo24' },
  employee: { email: 'pilot@demo.invalid', password: 'PilotDemo24' },
};
export class Denied extends Error {}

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
  private constructor(private client?: SupabaseClient) {}
  static async connect() {
    const config = await api('config');
    if (config.demo) return new Connection();
    const { createClient } = await import('@supabase/supabase-js');
    return new Connection(
      createClient(config.url, config.key, {
        auth: { detectSessionInUrl: false, storage: window.sessionStorage },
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
    if (!(await this.client.auth.getSession()).data.session) return null;
    try {
      return await this.state();
    } catch (e) {
      if (e instanceof Denied) {
        await this.logout();
        return null;
      }
      throw e;
    }
  }

  async login(role: Role, email: string, password: string) {
    if (!this.client) return api('demo/login', { role, email, password }) as Promise<Data>;
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    try {
      const state = await this.state();
      if (state.access !== role) throw new Error('Select the sign-in option assigned to your account.');
      return state;
    } catch (error) {
      await this.logout();
      throw error;
    }
  }

  async logout() {
    if (this.client) {
      const { error } = await this.client.auth.signOut({ scope: 'local' });
      if (error) throw new Error('Sign-out failed. Check your connection and try again.');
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
