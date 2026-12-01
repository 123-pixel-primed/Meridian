// Reads a client's strategy and style guide into a writing brief and fills their Campaigns calendar from any dated plan.
import { internalKey } from '../lib/internal.mjs';
import { guideBrief } from '../lib/guide.mjs';

export default async (req) => {
  let b = {}; try { b = await req.json(); } catch (e) {}
  if (b.key !== internalKey()) return new Response('no', { status: 401 });
  const cid = String(b.client || '').replace(/[^a-z0-9-]/g, '');
  try { const t = await guideBrief(cid); console.log('guide read', cid, 'brief chars', (t || '').length); } catch (e) { console.log('guide failed', cid, String(e.message || e)); }
};
