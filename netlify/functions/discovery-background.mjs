// Writes the client's ChatGPT business profile copy from their Business details, Blueprint and visibility check.
import { getStore } from '@netlify/blobs';
import { internalKey } from '../lib/internal.mjs';

const RULES = 'Plain, factual English. Never use em dashes, italics or exclamation marks. Never put a comma before the word "and". No hype, no superlatives, no invented facts, prices, awards, reviews or credentials. Use only what the business has told us.';

export default async (req) => {
  let b = {}; try { b = await req.json(); } catch (e) {}
  if (b.key !== internalKey()) return new Response('no', { status: 401 });
  const cid = String(b.client || '').replace(/[^a-z0-9-]/g, '');
  const store = getStore({ name: 'discovery', consistency: 'strong' });
  const prev = (await store.get(cid, { type: 'json' })) || {};
  try {
    const rec = await getStore({ name: 'clients', consistency: 'strong' }).get(cid, { type: 'json' });
    const vis = await getStore({ name: 'visibility', consistency: 'strong' }).get(cid, { type: 'json' });
    const A = (rec && rec.answers) || {}, P = (rec && rec.profile) || {};
    const about = { name: A.business_name, type: A.business_type, website: A.website, city: A.city, country: A.country, address: A.address, phone: A.phone, hours: A.hours,
      description: A.different || A.description, offers: P.offers || A.services, signature: P.heroOffer, audience: P.audience, booking: A.booking_url,
      guestQuestions: vis && vis.questions, notRecommendedFor: vis && vis.runs && vis.runs[0] ? vis.runs[0].results.filter(r => !r.named).map(r => r.q) : undefined };
    const ask = 'Business: ' + JSON.stringify(about).slice(0, 12000) +
      '\n\nWrite the copy for this business\'s ChatGPT business profile, so AI assistants describe and recommend it accurately. Reply with JSON only: {' +
      '"short": "one-sentence description under 25 words, what it is, who it is for and where", ' +
      '"long": "a factual description of 80 to 140 words: what they offer, who it suits, what makes it different, where they are", ' +
      '"services": [{"name": "", "description": "one line"}] (every service or experience they offer), ' +
      '"faqs": [{"q": "a question a guest would ask an AI assistant", "a": "a direct answer of 40 to 60 words using only their details"}] (8, including the guest questions given where they apply), ' +
      '"keywords": ["the phrases guests use for what they offer, including the area"] (up to 12), ' +
      '"missing": ["details the profile would be stronger with that we do not have, such as opening hours or prices"]}. ' + RULES;
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
      headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY || '', 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: 5000, system: 'You write business listings that AI assistants can read and quote. ' + RULES, messages: [{ role: 'user', content: ask }] }) });
    const j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || 'AI request failed');
    const out = JSON.parse(((j.content || []).map(c => c.text || '').join('').match(/\{[\s\S]*\}/) || ['{}'])[0]);
    const fix = s => String(s || '').replace(/—|–/g, ',').replace(/!/g, '.').replace(/,\s+and\b/g, ' and').replace(/[*_]/g, '').trim();
    const deep = v => Array.isArray(v) ? v.map(deep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : fix(v);
    const copy = deep(out);
    if (!copy.short || !copy.long) throw new Error('The profile came back incomplete');
    await store.setJSON(cid, { status: 'ready', copy, at: new Date().toISOString(), error: null });
  } catch (e) {
    await store.setJSON(cid, Object.assign({}, prev, { status: prev.copy ? 'ready' : 'failed', error: String(e.message || e).slice(0, 200) }));
  }
};
