// Reads a client's strategy and style guide into a writing brief and fills their Campaigns calendar from any dated plan.
import { internalKey } from '../lib/internal.mjs';
import { guideBrief } from '../lib/guide.mjs';

export default async (req) => {
  let b = {}; try { b = await req.json(); } catch (e) {}
  if (b.key !== internalKey()) return new Response('no', { status: 401 });
  try { await guideBrief(String(b.client || '').replace(/[^a-z0-9-]/g, '')); } catch (e) {}
};
