// The writing brief built from a client's own style guide and content strategy.
// Rebuilt whenever either file changes, then used by everything Meridian writes for them.
import { getStore } from '@netlify/blobs';
import { extractText } from './textfile.mjs';

const FIELDS = [['content_strategy', 'Content strategy'], ['style_guide', 'Brand style guide']];

// Reads a public web page as text. Only https links to public sites; pages behind a password or sign-in cannot be read.
export async function readLink(link) {
  try {
    const u = new URL(link);
    if (u.protocol !== 'https:' || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i.test(u.hostname) || /^[\d.]+$/.test(u.hostname)) return { reason: 'Use a link that starts with https://' };
    if (/(^|\.)claude\.ai$/i.test(u.hostname)) return { reason: 'Claude pages need a sign-in, so Meridian cannot open them. Download it as a file and upload it instead.' };
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch(u.toString(), { signal: ctl.signal, headers: { 'User-Agent': 'Meridian strategy reader' } }); clearTimeout(t);
    if (r.status === 401 || r.status === 403) return { reason: 'This page needs a password, so Meridian cannot open it. Upload the saved file instead.' };
    if (!r.ok) return { reason: 'This page could not be opened (' + r.status + '). Check the link.' };
    const type = r.headers.get('content-type') || '';
    if (!/text\/(html|plain)/.test(type)) return { reason: 'This link is not a web page. Upload the file instead.' };
    const html = (await r.text()).slice(0, 3000000);
    if (/type=["']password["']/i.test(html) && html.length < 60000) return { reason: 'This page asks for a password, so Meridian cannot read it. Upload the saved file instead.' };
    const text = extractText(Buffer.from(html), /html/.test(type) ? 'text/html' : 'text/plain');
    if (!text || text.length < 200) return { reason: 'There is too little text on this page to read. If it builds its content with code, upload the saved file instead.' };
    return { text };
  } catch (e) { return { reason: 'This page could not be reached. Check the link.' }; }
}

export async function guideBrief(cid) {
  const clients = getStore({ name: 'clients', consistency: 'strong' });
  const rec = await clients.get(cid, { type: 'json' });
  if (!rec) return null;
  const have = FIELDS.filter(([f]) => (rec.files || []).indexOf(f) >= 0);
  const A = rec.answers || {};
  const links = [['content_strategy_url', 'Content strategy'], ['style_guide_url', 'Brand style guide']].filter(([k]) => /^https:\/\//i.test(String(A[k] || '').trim()));
  if (!have.length && !links.length) return null;
  if (rec.guideBrief && rec.guideBrief.v === 2 && (rec.guideBrief.campaigns || rec.guideBrief.r4) && (!rec.guideAt || rec.guideBrief.at >= rec.guideAt)) return rec.guideBrief.text || null;
  if (!process.env.ANTHROPIC_API_KEY) return null;

  const files = getStore({ name: 'client-files', consistency: 'strong' });
  const content = [], used = [], unread = [];
  for (const [f, label] of have) {
    const r = await files.getWithMetadata(cid + '/' + f, { type: 'arrayBuffer' });
    if (!r) continue;
    const type = (r.metadata && r.metadata.type) || '';
    const text = extractText(r.data, type);
    if (text) { content.push({ type: 'text', text: label + ':\n' + text.slice(0, 60000) }); used.push(label); }
    else if (type === 'application/pdf') { content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: Buffer.from(r.data).toString('base64') }, title: label }); used.push(label); }
    else if (/^image\/(png|jpeg|webp)$/.test(type)) { content.push({ type: 'image', source: { type: 'base64', media_type: type, data: Buffer.from(r.data).toString('base64') } }); used.push(label); }
    else unread.push(label);
  }
  // Strategies and style guides shared as web page links.
  for (const [k, label] of links) {
    const text = (await readLink(String(A[k]).trim())).text;
    console.log('guide link', cid, label, text ? text.length + ' chars' : 'unreadable');
    if (text) { content.push({ type: 'text', text: label + ' (from ' + String(A[k]).trim().slice(0, 200) + '):\n' + text.slice(0, 60000) }); used.push(label); }
    else unread.push(label + ' link');
  }
  if (!content.length) {
    const fresh = await clients.get(cid, { type: 'json' }) || rec;
    fresh.guideBrief = { v: 2, r4: true, at: new Date().toISOString(), text: '', from: [], unread };
    await clients.setJSON(cid, fresh);
    return null;
  }
  const who = (rec.answers || {}).business_name || 'a wellness business', today = new Date().toISOString().slice(0, 10);
  const ask = async (prompt, max) => {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: max, messages: [{ role: 'user', content: content.concat([{ type: 'text', text: prompt }]) }] })
    });
    const j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || 'Could not read the strategy');
    return (j.content || []).map(c => c.text || '').join('').trim();
  };
  try {
    // Two separate reads: the writing brief, then the dated campaigns. Kept apart so a long calendar never cuts the brief short.
    const [text, raw] = await Promise.all([
      ask('These are documents from ' + who + '. Turn them into a writing brief that a copywriter will follow every week. Cover, where the documents say so: who the content is for, the content pillars or themes, the posting rhythm and formats (single photo, carousel, reel), tone and words to use or avoid, calls to action, hashtags, visual direction and anything the brand must never do. Keep their own wording for names, pillars and phrases. Leave out anything the documents do not say. Plain text, under 900 words, no preamble.', 2500),
      ask('These are documents from ' + who + '. Today is ' + today + '. List every campaign, launch, event, promotion or content theme in their calendar, timeline or plan that has a timing. Use the dates given; where only a month or week is given, use its first and last day; where no year is given, use the next time that date comes round. Where the plan counts in weeks, months or phases (Week 1, Month 2, Phase 1) without dates, start Week 1 or Month 1 on the start date the plan gives, or on the next Monday after today if it gives none, and work out the dates from there; say so in notes. Leave out anything with no timing at all. Reply with JSON only: {"campaigns": [{"name": "", "start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "offer": "", "channels": "", "notes": "one line"}]}', 8000)
    ]);
    let out = {}; try { out = JSON.parse((raw.match(/\{[\s\S]*\}/) || ['{}'])[0]); } catch (e) {
      // A cut-off list still gives up the campaigns that came through whole.
      out = { campaigns: (raw.match(/\{[^{}]*"name"[^{}]*\}/g) || []).map(x => { try { return JSON.parse(x); } catch (e2) { return null; } }).filter(Boolean) };
    }
    console.log('guide campaigns raw', cid, raw.length, raw.slice(0, 300).replace(/\s+/g, ' '));
    const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
    const found = (out.campaigns || []).filter(c => c && c.name && ok(c.start)).slice(0, 150).map(c => ({ id: Math.random().toString(36).slice(2, 10), source: 'strategy',
      name: String(c.name).slice(0, 120), start: c.start, end: ok(c.end) && c.end >= c.start ? c.end : c.start, offer: String(c.offer || '').slice(0, 300), channels: String(c.channels || '').slice(0, 120), notes: String(c.notes || '').slice(0, 600) }));
    // Campaigns found in their plan go on their Campaigns calendar, replacing any found in an earlier version of it.
    const cstore = getStore({ name: 'campaigns', consistency: 'strong' });
    const list = (await cstore.get(cid, { type: 'json' })) || { campaigns: [] };
    list.campaigns = (list.campaigns || []).filter(c => c.source !== 'strategy').concat(found).sort((a, b) => a.start.localeCompare(b.start));
    await cstore.setJSON(cid, list);
    const fresh = await clients.get(cid, { type: 'json' }) || rec;
    fresh.guideBrief = { v: 2, r4: true, at: new Date().toISOString(), text, from: used, unread, campaigns: found.length };
    delete fresh.guideReading;
    await clients.setJSON(cid, fresh);
    return text;
  } catch (e) {
    const fresh = await clients.get(cid, { type: 'json' }) || rec;
    fresh.guideBrief = Object.assign({}, fresh.guideBrief || {}, { error: String(e.message || e).slice(0, 200), errorAt: new Date().toISOString() });
    delete fresh.guideReading;
    await clients.setJSON(cid, fresh);
    throw e;
  }
}

// Whether a client's strategy or style guide needs reading (new, changed, or read by an older version of the reader).
export function guideDue(rec) {
  const A = rec.answers || {}, gb = rec.guideBrief;
  const set = !!((rec.files || []).find(f => f === 'style_guide' || f === 'content_strategy') || /^https:/i.test(A.content_strategy_url || '') || /^https:/i.test(A.style_guide_url || ''));
  if (!set) return false;
  const reading = rec.guideReading && Date.now() - new Date(rec.guideReading).getTime() < 10 * 60000;
  const failedRecently = gb && gb.errorAt && Date.now() - new Date(gb.errorAt).getTime() < 30 * 60000 && (!rec.guideAt || gb.errorAt > rec.guideAt);
  return !reading && !failedRecently && (!gb || gb.v !== 2 || !gb.at || (rec.guideAt && gb.at < rec.guideAt) || (!gb.campaigns && !gb.r4));
}
// What the dashboard shows about it.
export function guideStatus(rec) {
  const gb = rec.guideBrief || {};
  if (rec.guideReading && Date.now() - new Date(rec.guideReading).getTime() < 10 * 60000) return { state: 'reading' };
  if (gb.error && (!gb.at || gb.errorAt > gb.at)) return { state: 'failed', error: gb.error };
  if (gb.v === 2) return { state: 'ready', at: gb.at, from: gb.from || [], unread: gb.unread || [], campaigns: gb.campaigns || 0 };
  return { state: 'none' };
}
// Starts reading it in the background.
export async function startGuide(origin, cid, key) {
  const clients = getStore({ name: 'clients', consistency: 'strong' });
  const rec = await clients.get(cid, { type: 'json' });
  if (!rec || !guideDue(rec) || !process.env.ANTHROPIC_API_KEY) return rec;
  rec.guideReading = new Date().toISOString();
  await clients.setJSON(cid, rec);
  await fetch(origin + '/.netlify/functions/guide-background', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, client: cid }) }).catch(() => {});
  return rec;
}

// Campaigns starting or running in the coming weeks, for the writers to plan around.
export async function upcomingCampaigns(cid, days = 28) {
  const list = (await getStore({ name: 'campaigns', consistency: 'strong' }).get(cid, { type: 'json' })) || { campaigns: [] };
  const now = new Date(), until = new Date(now.getTime() + days * 86400000), today = now.toISOString().slice(0, 10);
  return (list.campaigns || []).filter(c => (c.end || c.start) >= today && c.start <= until.toISOString().slice(0, 10))
    .map(c => ({ name: c.name, start: c.start, end: c.end || c.start, offer: c.offer || undefined, channels: c.channels || undefined, notes: c.notes || undefined }));
}
