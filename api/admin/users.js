// Superuser-only endpoint for managing rep accounts in-app. Creating or
// removing a rep isn't a plain table write — it's a Supabase Auth account —
// so this is the one place that happens, using the service-role key's Admin
// API access. Every request re-verifies the caller is a superuser server-side
// (never trust the UI hiding a button as the real access control).

const { requireRep, SUPABASE_URL, SERVICE_ROLE_KEY } = require('../../lib/supabaseAdmin');

async function listReps() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/reps?select=id,display_name,email,role,created_at&order=created_at.asc`, {
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
    },
  });
  if (!res.ok) throw new Error('Failed to list reps');
  return res.json();
}

async function countSuperusers() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/reps?role=eq.superuser&select=id`, {
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
    },
  });
  if (!res.ok) throw new Error('Failed to count superusers');
  const rows = await res.json();
  return rows.length;
}

async function inviteRep({ email, displayName, role }) {
  // Creates the Supabase Auth account and emails an invite link (Supabase's
  // built-in transactional email — no separate email provider needed).
  const inviteRes = await fetch(`${SUPABASE_URL}/auth/v1/invite`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email }),
  });
  if (!inviteRes.ok) {
    const text = await inviteRes.text();
    throw new Error(`Failed to invite user: ${inviteRes.status} ${text}`);
  }
  const invited = await inviteRes.json();

  const repRes = await fetch(`${SUPABASE_URL}/rest/v1/reps`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ id: invited.id, display_name: displayName, email, role }),
  });
  if (!repRes.ok) {
    const text = await repRes.text();
    throw new Error(`Invited the account but failed to save their rep profile: ${text}`);
  }
  return (await repRes.json())[0];
}

async function deleteRep(id) {
  const superuserCount = await countSuperusers();
  const reps = await listReps();
  const target = reps.find((r) => r.id === id);
  if (target && target.role === 'superuser' && superuserCount <= 1) {
    const err = new Error('Cannot delete the last remaining superuser');
    err.status = 400;
    throw err;
  }

  // Deleting the Auth user cascades to the `reps` row (ON DELETE CASCADE).
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${id}`, {
    method: 'DELETE',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to delete user: ${res.status} ${text}`);
  }
}

module.exports = async function handler(req, res) {
  let caller;
  try {
    caller = await requireRep(req, { superuserOnly: true });
  } catch (err) {
    res.status(err.status || 401).json({ error: err.message });
    return;
  }

  try {
    if (req.method === 'GET') {
      res.status(200).json(await listReps());
      return;
    }

    if (req.method === 'POST') {
      const { email, displayName, role } = req.body || {};
      if (!email || !displayName || !['rep', 'superuser'].includes(role)) {
        res.status(400).json({ error: 'email, displayName, and a valid role are required' });
        return;
      }
      const rep = await inviteRep({ email, displayName, role });
      res.status(200).json(rep);
      return;
    }

    if (req.method === 'DELETE') {
      const id = (req.query && req.query.id) || (req.body && req.body.id);
      if (!id) {
        res.status(400).json({ error: 'id is required' });
        return;
      }
      if (id === caller.userId) {
        res.status(400).json({ error: "You can't delete your own account" });
        return;
      }
      await deleteRep(id);
      res.status(200).json({ ok: true });
      return;
    }

    res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
};
