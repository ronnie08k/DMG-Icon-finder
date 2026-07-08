// Rep-only endpoint used by admin.html's "add practice directly" form to
// preview a pin location before saving. Requires a valid rep/superuser
// session (checked server-side, not just hidden in the UI) but performs no
// database write of its own — it only ever returns a coordinate guess.

const { geocode } = require('../lib/geocode');
const { requireRep } = require('../lib/supabaseAdmin');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    await requireRep(req);
  } catch (err) {
    res.status(err.status || 401).json({ error: err.message });
    return;
  }

  const { street, postcode } = req.body || {};
  if (!postcode) {
    res.status(400).json({ error: 'Postcode is required' });
    return;
  }

  const result = await geocode({ street, postcode });
  res.status(200).json(result);
};
