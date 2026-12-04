const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

process.env.DB_USER = 'test-user';
process.env.DB_PASSWORD = 'test-password';
process.env.DB_SERVER = '127.0.0.1';
process.env.DB_NAME = 'TrabahoPurokDB';
process.env.JWT_SECRET = 'test-only-secret-that-is-long-enough-for-jwt-signing';

const app = require('../server');

test('server mounts role routes, validates auth input, and serves the static app', async t => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const statusResponse = await fetch(`${baseUrl}/api/status`);
  assert.equal(statusResponse.status, 200);
  assert.equal((await statusResponse.json()).message, 'Trabaho-Purok API is running.');

  const workerResponse = await fetch(`${baseUrl}/api/worker/skills`);
  assert.equal(workerResponse.status, 401);

  const staffUsersResponse = await fetch(`${baseUrl}/api/staff/users`);
  assert.equal(staffUsersResponse.status, 401);

  const staffTeamResponse = await fetch(`${baseUrl}/api/staff/team`);
  assert.equal(staffTeamResponse.status, 401);

  const createStaffResponse = await fetch(`${baseUrl}/api/staff/team`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      firstName: 'Test',
      lastName: 'Staff',
      email: 'staff@example.com',
      password: 'a-secure-test-password'
    })
  });
  assert.equal(createStaffResponse.status, 401);

  const complaintOptionsResponse = await fetch(`${baseUrl}/api/complaint-options`);
  assert.equal(complaintOptionsResponse.status, 401);

  const readAllResponse = await fetch(`${baseUrl}/api/notifications/read-all`, { method: 'PATCH' });
  assert.equal(readAllResponse.status, 401);

  const deactivateResponse = await fetch(`${baseUrl}/api/account/deactivate`, { method: 'POST' });
  assert.equal(deactivateResponse.status, 401);

  const invalidJobsFilter = await fetch(`${baseUrl}/api/jobs?urgency=Invalid`);
  assert.equal(invalidJobsFilter.status, 400);

  const loginResponse = await fetch(`${baseUrl}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(loginResponse.status, 400);

  const landingResponse = await fetch(`${baseUrl}/`);
  assert.equal(landingResponse.status, 200);
  const landingPage = await landingResponse.text();
  assert.match(landingPage, /What is Trabaho-Purok\?/i);
  assert.match(landingPage, /auth\.html\?mode=register/);
  assert.match(landingPage, /auth\.html\?mode=login/);

  const stylesheetResponse = await fetch(`${baseUrl}/landing.css`);
  assert.equal(stylesheetResponse.status, 200);

  const authResponse = await fetch(`${baseUrl}/auth.html?mode=register`);
  assert.equal(authResponse.status, 200);
  assert.match(await authResponse.text(), /showLoginFromRegister/);

  const authStylesResponse = await fetch(`${baseUrl}/auth.css`);
  assert.equal(authStylesResponse.status, 200);

  const dashboardResponse = await fetch(`${baseUrl}/dashboard.html`);
  assert.equal(dashboardResponse.status, 200);
  const dashboardPage = await dashboardResponse.text();
  assert.match(dashboardPage, /sidebarRole/);
  assert.match(dashboardPage, /mainContent/);
  assert.match(dashboardPage, /modalBackdrop/);
  assert.match(dashboardPage, /bellButton/);
  assert.match(dashboardPage, /sidebarVerifyBadge/);

  const dashboardStylesResponse = await fetch(`${baseUrl}/app.css`);
  assert.equal(dashboardStylesResponse.status, 200);
});
