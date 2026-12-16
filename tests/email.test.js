import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Connection, PendingAccess, UnconfirmedEmail } from '../src/connection.ts';

// Run the installed Supabase client against a simulated Auth service. No mail leaves the test.
const origin = 'https://portal.invalid';
const email = 'team@example.invalid';
function storage() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
}
async function setup(t, access = 'admin') {
  globalThis.window = { localStorage: storage(), sessionStorage: storage() };
  globalThis.location = new URL(origin);
  globalThis.history = {
    replaceState: (_, __, path) => {
      globalThis.location = new URL(path, origin);
    },
  };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.location;
    delete globalThis.history;
  });
  const user = { id: 'test-account', email };
  const requests = [];
  const session = {
    user,
    token_type: 'bearer',
    access_token: 'test-access',
    refresh_token: 'test-refresh',
    expires_in: 3600,
  };
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    if (input === '/api/config')
      return Response.json({ url: 'https://project.invalid', key: 'sb_publishable_example' });
    const url = new URL(input);
    const path = url.pathname.split('/').at(-1);
    const body = options.body && JSON.parse(options.body);
    requests.push({ path, body, redirect: url.searchParams.get('redirect_to') });
    switch (path) {
      case 'signup':
        if (access === 'signup-error')
          return Response.json(
            { error_code: 'unexpected_failure', msg: 'Database error saving new user' },
            { status: 500 },
          );
        return Response.json(user);
      case 'verify':
        if (access === 'expired')
          return Response.json({ error_code: 'otp_expired', msg: 'Expired' }, { status: 403 });
        return Response.json(session);
      case 'resend':
      case 'recover':
      case 'logout':
        return Response.json({});
      case 'otp':
        if (access === 'disabled')
          return Response.json({ error_code: 'otp_disabled', msg: 'Disabled' }, { status: 422 });
        return Response.json({});
      case 'token':
        if (url.searchParams.get('grant_type') === 'password' && access === 'unconfirmed')
          return Response.json(
            { code: 'email_not_confirmed', message: 'Email not confirmed' },
            {
              status: 400,
              headers: { 'X-Supabase-Api-Version': '2024-01-01' },
            },
          );
        return Response.json(session);
      case 'user':
        return Response.json(user);
      case 'kad_apply':
      case 'kad_state':
        if (access === 'dual') return Response.json({ access: body.portal });
        if (access === 'legacy') {
          if (body.portal)
            return Response.json({ code: 'PGRST202', message: 'Missing signature' }, { status: 404 });
          return Response.json({ access: 'employee' });
        }
        if (access) return Response.json({ access });
        return Response.json(
          { code: '42501', message: 'This login is not linked to an active team account.' },
          { status: 403 },
        );
      default:
        throw Error('Unexpected endpoint ' + path);
    }
  });
  const client = await Connection.connect();
  await client.restore();
  const openLink = async () => {
    window.sessionStorage = storage();
    globalThis.location = new URL('/?code=example', origin);
    return Connection.connect();
  };
  return {
    client,
    requests,
    openLink,
    unlink() {
      access = null;
    },
  };
}

test('Email sign-in never signs up users and checks the account returned by PostgreSQL', async (t) => {
  const { client, requests, openLink } = await setup(t);
  await client.sendLink('signin', 'admin', email);
  assert.equal(requests[0].path, 'otp');
  assert.equal(requests[0].body.create_user, false);
  assert.equal(requests[0].redirect, origin + '/');
  const tab = await openLink();
  assert.equal((await tab.restore()).access, 'admin');
  assert.equal(location.search, '');
  const challenge = createHash('sha256').update(requests[1].body.code_verifier).digest('base64url');
  assert.equal(challenge, requests[0].body.code_challenge);
  await tab.logout();
});

test('A password reset opens only the password form, survives reload and signs out after saving', async (t) => {
  const { client, requests, openLink } = await setup(t);
  await assert.rejects(client.resetPassword('example1'), /reset link/);
  await client.sendLink('recovery', 'admin', email);
  assert.equal(requests[0].redirect, origin + '/');
  const tab = await openLink();
  assert.equal(await tab.restore(), null);
  assert.equal(tab.recovering, true);
  const reloaded = await Connection.connect();
  assert.equal(await reloaded.restore(), null);
  await reloaded.resetPassword('example2');
  assert.equal(reloaded.recovering, false);
  assert.equal(await reloaded.restore(), null);
  assert.deepEqual(
    requests.map((r) => r.path),
    ['recover', 'token', 'user', 'logout'],
  );
  assert.equal(requests[2].body.password, 'example2');
});

test('Registration and resend use verification email and grant no access to an unlinked employee', async (t) => {
  const { client, requests, openLink } = await setup(t, null);
  await client.register(email, 'example1');
  assert.equal(requests[0].path, 'signup');
  assert.equal(requests[0].redirect, origin + '/');
  assert.deepEqual(requests[0].body.data, {});
  await client.sendLink('signup', 'employee', email);
  assert.equal(requests[1].path, 'resend');
  assert.equal(requests[1].body.type, 'signup');
  const tab = await openLink();
  await assert.rejects(tab.restore(), PendingAccess);
  assert.equal(tab.initialRole, 'employee');
  assert.equal(requests.at(-1).path, 'logout');
  assert.equal(await tab.restore(), null);
});

test('Unconfirmed accounts are prompted to verify', async (t) => {
  const { client } = await setup(t, 'unconfirmed');
  await assert.rejects(client.login('employee', email, 'example1'), UnconfirmedEmail);
});

test('A failed database insert directs the employee to an administrator before verification', async (t) => {
  const { client, requests } = await setup(t, 'signup-error');
  await assert.rejects(client.register(email, 'example1'), /administrator.*database/i);
  assert.deepEqual(
    requests.map((r) => r.path),
    ['signup'],
  );
  assert.equal(await client.restore(), null);
});

test('An employee unlinked during a reload gets employee instructions and a cleared session', async (t) => {
  const { client, unlink } = await setup(t, 'employee');
  await client.login('employee', email, 'first-password');
  unlink();
  const tab = await Connection.connect();
  await assert.rejects(tab.restore(), (e) => e instanceof PendingAccess && /employee record/.test(e.message));
  assert.equal(tab.initialRole, 'employee');
  assert.equal(await tab.restore(), null);
});

test('An employee cannot sign into the administrator portal via email', async (t) => {
  const { client, requests, openLink } = await setup(t, 'employee');
  await client.sendLink('signin', 'admin', email);
  const tab = await openLink();
  await assert.rejects(tab.restore(), /assigned to your account/);
  assert.equal(requests.at(-1).path, 'logout');
});

test('Expired links and callbacks from a different browser cannot start recovery', async (t) => {
  const { client, requests, openLink } = await setup(t);
  const tab = await openLink();
  await assert.rejects(tab.restore(), /same browser/);
  globalThis.location = new URL('/#error=access_denied&error_code=otp_expired', origin);
  await assert.rejects(client.restore(), /expired/);
  assert.equal(location.hash, '');
  assert.equal(client.recovering, false);
  assert.equal(requests.length, 0);
});

test('Email codes work in the original tab without an email redirect', async (t) => {
  const { client, requests } = await setup(t);
  await client.sendLink('signin', 'admin', email);
  const account = await client.verifyCode('signin', 'admin', email, '0123 4567');
  assert.equal(account.access, 'admin');
  assert.deepEqual(
    requests.map((r) => r.path),
    ['otp', 'verify', 'kad_state'],
  );
  assert.equal(requests[1].body.type, 'email');
  assert.equal(requests[1].body.email, email);
  assert.equal(requests[1].body.token, '01234567');
  assert.equal(requests[1].redirect, null);
  assert.equal(client.recovering, false);
  await client.logout();
});

test('An employee still needs administrator approval after entering a signup code', async (t) => {
  const { client, requests } = await setup(t, null);
  await client.register(email, 'example1');
  await assert.rejects(client.verifyCode('signup', 'employee', email, '012345'), PendingAccess);
  assert.equal(requests[1].body.type, 'email');
  assert.equal(requests.at(-1).path, 'logout');
  assert.equal(await client.restore(), null);
});

test('A recovery code opens password setup only, even after reload', async (t) => {
  const { client, requests } = await setup(t);
  await client.sendLink('recovery', 'admin', email);
  assert.equal(await client.verifyCode('recovery', 'admin', email, '012345'), null);
  assert.equal(requests[1].body.type, 'recovery');
  assert.equal(client.recovering, true);
  const next = await Connection.connect();
  assert.equal(await next.restore(), null);
  await next.resetPassword('example2');
  assert.deepEqual(
    requests.map((r) => r.path),
    ['recover', 'verify', 'user', 'logout'],
  );
});

test('Invalid and expired codes never start password setup', async (t) => {
  const { client, requests } = await setup(t, 'expired');
  await assert.rejects(client.verifyCode('recovery', 'admin', email, 'abc'), /numeric code/);
  assert.equal(requests.length, 0);
  await assert.rejects(client.verifyCode('recovery', 'admin', email, '012345'), /expired/);
  assert.equal(client.recovering, false);
  assert.equal(await client.restore(), null);
});

test('The sign-in form reports a rejected email request', async (t) => {
  const { client } = await setup(t, 'disabled');
  await assert.rejects(client.sendLink('signin', 'admin', email), /Unable to send/);
});

test('The selected portal survives reload and applies to reads and writes until sign-out', async (t) => {
  const { client, requests } = await setup(t, 'dual');
  assert.equal((await client.login('employee', email, 'example1')).access, 'employee');
  const tab = await Connection.connect();
  assert.equal((await tab.restore()).access, 'employee');
  await tab.state('punch', { action: 'in' });
  assert.equal(requests.at(-1).body.portal, 'employee');
  await tab.logout();
  assert.equal((await tab.login('admin', email, 'example1')).access, 'admin');
  assert.equal((await tab.state()).access, 'admin');
  await tab.logout();
});

test('Single-role projects can still sign in while waiting for the new SQL', async (t) => {
  const { client } = await setup(t, 'legacy');
  assert.equal((await client.login('employee', email, 'example1')).access, 'employee');
  await client.logout();
  await assert.rejects(client.login('admin', email, 'example1'), /assigned to your account/);
});

for (const role of ['admin', 'employee']) {
  test('A signed-in ' + role + ' can change their own assigned password', async (t) => {
    const { client, requests } = await setup(t, role);
    assert.equal((await client.login(role, email, 'first-password')).access, role);
    await assert.rejects(client.changePassword('first-password', 'first-password'), /different/);
    await client.changePassword('first-password', 'replacement-password');
    assert.deepEqual(
      requests.map((r) => r.path),
      ['token', 'kad_state', 'user'],
    );
    assert.equal(requests[2].body.current_password, 'first-password');
    assert.equal(requests[2].body.password, 'replacement-password');
    assert.equal(requests[2].body.email, undefined);
    assert.equal((await client.restore()).access, role);
    await client.logout();
  });
}
