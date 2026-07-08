// Small shared helper for the serverless functions to talk to Supabase's
// REST and Auth HTTP APIs directly with plain fetch() — no @supabase/supabase-js
// dependency needed server-side, so this repo still has no package.json/build
// step. Every call here uses the service-role key and therefore bypasses RLS;
// each caller is responsible for its own authorization checks before using it.

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

function assertConfigured() {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY environment variables are not set');
  }
}

// Verifies a caller's access token (the JWT their browser session holds after
// logging in) and returns their Supabase Auth user id, or null if invalid.
async function getUserIdFromToken(accessToken) {
  if (!accessToken) return null;
  assertConfigured();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) return null;
  const user = await res.json();
  return user && user.id ? user.id : null;
}

// Looks up a rep's role by their user id. Returns null if they're not an
// invited rep at all.
async function getRepRole(userId) {
  assertConfigured();
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/reps?id=eq.${encodeURIComponent(userId)}&select=role`,
    {
      headers: {
        apikey: SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      },
    }
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return rows[0] ? rows[0].role : null;
}

// Authorizes a request: reads the Authorization: Bearer <token> header,
// resolves it to a rep, and checks their role is allowed. Returns the rep's
// user id on success, or throws an Error with a `status` property on failure
// so callers can respond with the right HTTP code.
async function requireRep(req, { superuserOnly = false } = {}) {
  const authHeader = req.headers['authorization'] || req.headers['Authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  const userId = await getUserIdFromToken(token);
  if (!userId) {
    const err = new Error('Not authenticated');
    err.status = 401;
    throw err;
  }

  const role = await getRepRole(userId);
  if (!role) {
    const err = new Error('Not an invited rep');
    err.status = 403;
    throw err;
  }
  if (superuserOnly && role !== 'superuser') {
    const err = new Error('Superuser access required');
    err.status = 403;
    throw err;
  }

  return { userId, role };
}

async function insertPractice(row) {
  assertConfigured();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/practices`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(row),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to insert practice: ${res.status} ${text}`);
  }
  const rows = await res.json();
  return rows[0];
}

module.exports = {
  SUPABASE_URL,
  SERVICE_ROLE_KEY,
  getUserIdFromToken,
  getRepRole,
  requireRep,
  insertPractice,
};
