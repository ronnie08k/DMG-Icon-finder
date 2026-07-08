// Public endpoint — no login required. This is the ONLY way an anonymous
// visitor's practice registration reaches the database: it uses the
// service-role key (never exposed to the browser) to insert a single
// `pending` row. There is deliberately no public insert policy in Supabase
// itself (see supabase/schema.sql) — this function is the single, auditable
// write path for that case.

const { geocode } = require('../lib/geocode');
const { insertPractice } = require('../lib/supabaseAdmin');

const VALID_PRACTICE_TYPES = ['Dental Practice', 'Dental Clinic', 'Hospital or University Clinic', 'Other'];
const REQUIRED_FIELDS = ['practiceType', 'name', 'street', 'postcode', 'city', 'phone', 'email', 'consent'];

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = req.body || {};

  // Honeypot: a hidden field real users never see or fill in. Any value here
  // means a bot filled in every field it could find — silently pretend
  // success so the bot doesn't learn to avoid the field, but do nothing.
  if (body.website2) {
    res.status(200).json({ ok: true });
    return;
  }

  for (const field of REQUIRED_FIELDS) {
    if (!body[field]) {
      res.status(400).json({ error: `Missing required field: ${field}` });
      return;
    }
  }
  if (!VALID_PRACTICE_TYPES.includes(body.practiceType)) {
    res.status(400).json({ error: 'Invalid practice type' });
    return;
  }
  if (body.consent !== true) {
    res.status(400).json({ error: 'Consent is required' });
    return;
  }

  const proximal = body.treatmentProximal ? 'proximal' : null;
  const smooth = body.treatmentSmooth ? 'smooth surface' : null;
  const interests = [proximal, smooth].filter(Boolean).join(', ');
  if (!interests) {
    res.status(400).json({ error: 'Select at least one treatment type' });
    return;
  }

  let geo;
  try {
    geo = await geocode({ street: body.street, postcode: body.postcode });
  } catch (err) {
    geo = { lat: null, lng: null, approx: true, confidence: 'failed' };
  }

  try {
    const row = await insertPractice({
      practice_type: body.practiceType,
      name: body.name,
      street: body.street,
      city: body.city,
      postcode: body.postcode,
      phone: body.phone,
      fax: body.fax || null,
      email: body.email,
      website: body.website || null,
      interests,
      lat: geo.lat,
      lng: geo.lng,
      approx: geo.approx,
      status: 'pending',
      source: 'public_submission',
      geocode_confidence: geo.confidence,
      consent_given: true,
      consent_at: new Date().toISOString(),
    });
    res.status(200).json({ ok: true, id: row.id });
  } catch (err) {
    res.status(500).json({ error: 'Could not save your registration. Please try again shortly.' });
  }
};
