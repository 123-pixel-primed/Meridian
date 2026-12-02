// AI Discovery: the client's ChatGPT business profile status and the profile copy Meridian writes for it.
// GET  ?client=id[&rewrite=1]   status and copy (copy is written in the background when new, when Business details change, or on request)
// POST ?client=id {status}      staff set the profile status: none, claimed, verified, admin (Pixel Primed added as an admin)
import { getStore } from '@netlify/blobs';
import { readSession, canSee, unauthorised } from '../lib/session.mjs';
import { internalKey } from '../lib/internal.mjs';

const STATES = ['none', 'claimed', 'verified', 'admin'];
function profileState(rec) {
  const p = rec.aiProfile || {};
  if (p.status) return p;
  const a = (rec.answers || {}).chatgpt_profile;
  return { status: a === 'Claimed' ? 'claimed' : 'none', from: 'answers' };
}

export default async (req) => {
  const sess = readSession(req);
  const url = new URL(req.url), cid = String(url.searchParams.get('client') || '').replace(/[^a-z0-9-]/g, '');
  if (!sess || !cid || !canSee(sess, cid)) return unauthorised();
  const clients = getStore({ name: 'clients', consistency: 'strong' }), store = getStore({ name: 'discovery', consistency: 'strong' });
  const rec = await clients.get(cid, { type: 'json' });
  if (!rec) return Response.json({ error: 'Not found' }, { status: 404 });

  if (req.method === 'POST') {
    let b = {}; try { b = await req.json(); } catch (e) {}
    if (!sess.admin) return Response.json({ error: 'Our team updates this' }, { status: 403 });
    // A month of Business Hub insights, entered by our team: mentions, website clicks and discovery topics.
    if (b.insights) {
      const i = b.insights, month = String(i.month || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) return Response.json({ error: 'Choose the month' }, { status: 400 });
      const row = { month, mentions: i.mentions === '' || i.mentions == null ? null : Math.max(0, parseInt(i.mentions, 10) || 0), clicks: i.clicks === '' || i.clicks == null ? null : Math.max(0, parseInt(i.clicks, 10) || 0),
        topics: String(i.topics || '').split(/\n|,/).map(t => t.trim()).filter(Boolean).slice(0, 30).map(t => t.slice(0, 120)), at: new Date().toISOString() };
      rec.aiInsights = (rec.aiInsights || []).filter(r => r.month !== month).concat(row).sort((a, c) => a.month.localeCompare(c.month)).slice(-24);
      await clients.setJSON(cid, rec);
      return Response.json({ ok: true, insights: rec.aiInsights });
    }
    if (STATES.indexOf(b.status) < 0) return Response.json({ error: 'Unknown status' }, { status: 400 });
    rec.aiProfile = { status: b.status, at: new Date().toISOString() };
    await clients.setJSON(cid, rec);
    return Response.json({ ok: true, profile: rec.aiProfile });
  }

  let C = await store.get(cid, { type: 'json' });
  const stale = C && C.copy && rec.updatedAt && rec.updatedAt > C.at;
  const running = C && C.status === 'writing' && Date.now() - new Date(C.startedAt || 0).getTime() < 10 * 60000;
  if (process.env.ANTHROPIC_API_KEY && !running && !url.searchParams.get('nocopy') && (!C || stale || (url.searchParams.get('rewrite')) || (C.status === 'failed' && url.searchParams.get('retry')))) {
    C = Object.assign({}, C || {}, { status: 'writing', startedAt: new Date().toISOString() });
    await store.setJSON(cid, C);
    await fetch(url.origin + '/.netlify/functions/discovery-background', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: internalKey(), client: cid }) }).catch(() => {});
  }
  return Response.json({ profile: profileState(rec), insights: rec.aiInsights || [], copy: (C && C.copy) || null, status: (C && C.status) || 'none', at: C && C.at, error: sess.admin && C && C.error || undefined, admin: !!sess.admin },
    { headers: { 'Cache-Control': 'no-store' } });
};
