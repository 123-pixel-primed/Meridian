/* Client dashboard: loads the Meridian Sandbox through /.netlify/functions/sandbox-data
   and lays it over the dashboard data model. Areas not yet connected keep the sample
   content and are labelled as sample in the banner. */
(function () {
  var D = window.MERIDIAN_DATA;
  var DAY = 86400000, now = Date.now();
  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  function startOfWeek(t) { var d = new Date(t); var k = (d.getDay() + 6) % 7; d.setHours(0, 0, 0, 0); return d.getTime() - k * DAY; }
  function hm(t) { var d = new Date(t); return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function short(t) { return new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }); }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-AU'); }
  function channel(type) {
    var t = String(type).toUpperCase();
    if (t.indexOf('WHATSAPP') >= 0) return 'WhatsApp';
    if (t.indexOf('SMS') >= 0) return 'SMS';
    if (t.indexOf('EMAIL') >= 0) return 'Email';
    if (t.indexOf('IG') >= 0 || t.indexOf('INSTAGRAM') >= 0) return 'Instagram';
    if (t.indexOf('FB') >= 0 || t.indexOf('FACEBOOK') >= 0) return 'Facebook';
    if (t.indexOf('LIVE_CHAT') >= 0 || t.indexOf('WEBCHAT') >= 0) return 'Website chat';
    return 'Message';
  }
  function when(t) {
    if (!t) return '';
    if (now - t < DAY && new Date(t).getDate() === new Date().getDate()) return hm(t);
    if (now - t < 2 * DAY) return 'Yesterday';
    return short(t);
  }

  function apply(S) {
    D.live = true; // connected client view: approvals are saved for real
    var cal = { services: { id: 'services', name: 'Treatment', type: 'service', seats: 1 } }; S.calendars.forEach(function (c) { cal[c.id] = c; });
    var isClass = function (e) { var c = cal[e.calendarId]; return c && /class/i.test(c.type); };
    var ok = S.events.filter(function (e) { return !/cancel|invalid|noshow/i.test(e.status) && e.start; });
    var past30 = ok.filter(function (e) { return e.start <= now && e.start > now - 30 * DAY; });

    // Venue
    if (S.location) { D.venue.name = S.location.name; D.venue.place = S.location.city || 'Sandbox'; }

    // Bookings this week by day
    var w0 = startOfWeek(now), tr = [0, 0, 0, 0, 0, 0, 0], ba = [0, 0, 0, 0, 0, 0, 0];
    ok.forEach(function (e) { var i = Math.floor((e.start - w0) / DAY); if (i >= 0 && i < 7) (isClass(e) ? ba : tr)[i]++; });
    D.bookings.days = DAYS; D.bookings.treatments = tr; D.bookings.bathhouse = ba;

    // Next bookings
    var next = ok.filter(function (e) { return e.end >= now; }).sort(function (a, b) { return a.start - b.start; }).slice(0, 4);
    D.bookings.todayTitle = 'Coming up';
    D.bookings.today = next.map(function (e) { return { time: hm(e.start), what: e.title, who: short(e.start) + ', ' + (cal[e.calendarId] ? cal[e.calendarId].name : '') }; });

    // Seats in upcoming class sessions
    var sess = {};
    ok.filter(function (e) { return isClass(e) && e.start >= now; }).forEach(function (e) {
      var k = e.calendarId + '|' + e.start;
      if (!sess[k]) sess[k] = { l: (cal[e.calendarId] ? cal[e.calendarId].name.replace(' Mineral Bathing', '') : 'Session') + ', ' + short(e.start) + ' ' + hm(e.start), booked: 0, seats: cal[e.calendarId] ? cal[e.calendarId].seats : 1, t: e.start };
      sess[k].booked++;
    });
    D.bookings.sessions = Object.keys(sess).map(function (k) { return sess[k]; }).sort(function (a, b) { return a.t - b.t; }).slice(0, 6);

    // Weekly bookings, last 8 weeks
    var labels = [], vals = [];
    for (var i = 7; i >= 0; i--) {
      var ws = w0 - i * 7 * DAY;
      labels.push(short(ws));
      vals.push(ok.filter(function (e) { return e.start >= ws && e.start < ws + 7 * DAY; }).length);
    }
    D.weeklyBookings = { labels: labels, values: vals, target: null };

    // Rebooking: guests with two or more bookings
    var per = {}; ok.forEach(function (e) { if (e.contactId) per[e.contactId] = (per[e.contactId] || 0) + 1; });
    var guests = Object.keys(per).length, repeat = Object.keys(per).filter(function (k) { return per[k] > 1; }).length;
    var rebook = guests ? Math.round(repeat / guests * 100) : 0;

    // Revenue from payments in the last 30 days
    var paid = S.transactions.filter(function (t) { return t.date && t.date > now - 30 * DAY && !/fail|refund/i.test(t.status); });
    var revenue = paid.reduce(function (s, t) { return s + t.amount; }, 0);
    var bySrc = {}; paid.forEach(function (t) { bySrc[t.source] = (bySrc[t.source] || 0) + t.amount; });
    D.revenueBySource = Object.keys(bySrc).map(function (k) { return { l: k, v: bySrc[k] }; }).sort(function (a, b) { return b.v - a.v; });
    // Booking source tracking: revenue by the channel that first brought each guest.
    D.asOf = S.fetchedAt || new Date().toISOString();
    if (S.attribution && S.attribution.channels.length) {
      D.attribution = S.attribution;
      var byCh = S.attribution.channels.filter(function (c) { return c.revenue > 0; });
      if (byCh.length) D.revenueBySource = byCh.map(function (c) { return { l: c.l, v: c.revenue }; });
    }
    var testOnly = paid.length && paid.every(function (t) { return !t.live; });

    // New guests
    var newC = S.contacts.filter(function (c) { return c.added && c.added > now - 30 * DAY; });
    D.newGuests.recent = S.contacts.slice().sort(function (a, b) { return (b.added || 0) - (a.added || 0); }).slice(0, 4).map(function (c) {
      return { name: c.name, src: c.source || 'Booking', first: c.added ? 'Added ' + short(c.added) : '', val: '' };
    });

    // Goals: live actuals against the sandbox targets
    D.goals.revenue.actual = revenue;
    D.goals.newGuests.actual = newC.length;
    D.goals.rebookRate.actual = rebook;

    // Headline stats that are live
    D.stats = D.stats.map(function (s) {
      if (s.l === 'Bookings') return { n: String(past30.length), l: 'Bookings, last 30 days', d: 'Live', live: true };
      if (s.l === 'Guests who rebook') return { n: rebook + '%', l: 'Guests who rebook', d: repeat + ' of ' + guests + ' guests', live: true };
      return s;
    });

    // Inbox
    D.inbox = S.conversations.map(function (c) {
      return { name: c.name, channel: channel(c.type), time: when(c.date), status: c.unread > 0 || c.inbound ? 'Needs a reply' : 'Answered', text: c.text || '(no text)', draft: '', live: true, contactId: c.contactId, msgType: c.msgType };
    });

    if (S.web) {
      var W = S.web, n = W.now, b = W.before;
      var ch = function (a, c) { if (!c) return 'First month connected'; var d = Math.round(100 * (a - c) / c); return (d >= 0 ? '+' : '') + d + '% on last month'; };
      var secs = Math.round(n[2]);
      D.webVisitsLive = true;
      D.webVisits = {
        stats: [
          { n: Math.round(n[0]).toLocaleString('en-AU'), l: 'Visits', d: ch(n[0], b[0]) },
          { n: Math.round(n[1]).toLocaleString('en-AU'), l: 'People', d: ch(n[1], b[1]) },
          { n: Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0'), l: 'Average time on site', d: 'Last 30 days' },
          { n: Math.round(n[3] * 100) + '%', l: 'Visits where people engaged', d: 'Read, scrolled or clicked' }
        ],
        pages: W.pages.length ? W.pages : [{ l: 'No visits yet', v: 0 }],
        sources: W.sources.length ? W.sources : [{ l: 'No visits yet', v: 0 }],
        mobile: W.mobile,
        local: W.topCity ? W.topCity.share : 0,
        localLabel: W.topCity ? 'From ' + W.topCity.name : 'Top city',
        localSub: 'Your biggest single city'
      };
    }
    if (S.search && S.search.connected) D.searchTerms = S.search;
    if (S.social && S.social.accounts && S.social.accounts.length && S.social.stats) {
      var st = S.social.stats, bd = st.breakdowns || {}, tot = st.totals || {};
      var eng = (bd.engagement && bd.engagement.instagram) || {};
      var pct = function (c, v) { if (v === 0) return 'None this week'; var n = Number(c); return isFinite(n) && c !== undefined ? (n >= 0 ? '+' : '') + Math.round(n) + '% on the week before' : 'Last 7 days'; };
      D.socialLive = {
        accounts: S.social.accounts.map(function (a) { return a.platform.charAt(0).toUpperCase() + a.platform.slice(1) + ' @' + a.name; }),
        stats: [
          { n: tot.posts || 0, l: 'Posts', d: pct(bd.posts && bd.posts.totalChange, tot.posts || 0) },
          { n: (bd.reach && bd.reach.total) || 0, l: 'People reached', d: pct(bd.reach && bd.reach.totalChange, (bd.reach && bd.reach.total) || 0) },
          { n: tot.impressions || 0, l: 'Times seen', d: pct(bd.impressions && bd.impressions.totalChange, tot.impressions || 0) },
          { n: (tot.likes || 0) + (tot.comments || 0), l: 'Likes and comments', d: pct(eng.change) }
        ],
        likes: (st.postPerformance && st.postPerformance.likes) || [],
        days: st.dayRange || []
      };
    }
    D.liveNote = 'Live from ' + D.venue.name + ': bookings, guests, messages and payments' + (testOnly ? ' (test payments)' : '') + (S.web ? ', plus website visits' + (S.search && S.search.connected ? ', Google searches' : '') + (S.social && S.social.stats ? ', Instagram' : '') + ' and the website score' : '') + '. Panels that need another connection say so until it is made.';
    if (S.errors && S.errors.length) D.liveNote += ' Some data could not be read: ' + S.errors.join('; ') + '.';
  }

  // Latest Website score check, saved as a file by the monthly audit.
  function loadScore() {
    return fetch('website-score.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (W) {
      if (!W) return;
      D.website = { score: W.score, delta: W.delta, parts: W.parts, fixes: W.fixes, history: W.history, live: true, checked: W.checked };
      D.stats.forEach(function (s) { if (/Website score/.test(s.l)) { s.n = String(W.score); s.d = W.delta; } if (/Google rating/.test(s.l)) { s.d = 'Sample until Google reviews connect'; } });
    }).catch(function () {});
  }

  // Turn live figures into plain recommendations at the top of the Website page's fixes.
  function deriveInsights() {
    var G = D.searchTerms; if (!G || !G.now || !G.terms) return;
    var root = String(G.site || '').replace(/^sc-domain:|^https?:\/\/(www\.)?/g, '').split('.')[0].toLowerCase();
    var squash = function (t) { return t.toLowerCase().replace(/[^a-z0-9]/g, ''); };
    var brand = G.terms.filter(function (t) { return root && squash(t.term).indexOf(root) >= 0; }).reduce(function (a, t) { return a + t.clicks; }, 0);
    var total = G.now.clicks || 0, share = total ? Math.round(100 * brand / total) : 0;
    var add = [];
    if (total && share >= 60) add.push({ t: 'Win searches from people who do not know your name yet', i: share + '% of Google clicks come from people searching your name. Short answer sections and service details help you appear for the services you offer' });
    var p0 = G.before && G.before.position, p1 = G.now.position;
    if (p0 && p1 && p1 - p0 >= 1.5) add.push({ t: 'Lift your average Google position back up', i: 'It moved from ' + (Math.round(p0 * 10) / 10) + ' to ' + (Math.round(p1 * 10) / 10) + ' over the last 4 weeks. Refreshing your top pages usually helps' });
    if (add.length && D.website && D.website.fixes) D.website.fixes = add.concat(D.website.fixes).slice(0, 6);
    D.searchInsight = total ? (share >= 60 ? 'Most of your Google clicks (' + share + '%) come from people who already know your name. Growth will come from appearing for the services you offer.' : 'Most Google clicks come from searches for your services, not just your name.') : null;
  }


  // The channel plan, worked out from the client's own goals. Paid channels and an ad budget are Scale only.
  function buildPlan(g, plan) {
    var avg = g.avgVisit || 150, target = g.revenue || 0, now = g.current || (D.goals.revenue.actual || 0);
    var visits = Math.max(0, Math.ceil(Math.max(0, target - now) / avg));
    var newG = g.newGuests || Math.max(1, Math.round(visits * 0.4));
    var ret = Math.max(0, visits - newG);
    var A = {}; ((D.attribution && D.attribution.channels) || []).forEach(function (c) { A[c.l] = c; });
    var got = function (l) { return A[l] ? A[l].guests || 0 : 0; };
    var share = function (n, p) { return Math.max(1, Math.round(n * p)); };
    var ch = [
      { l: 'Returning guest journeys', budget: 0, expected: Math.max(1, ret), actual: A['Returning guests'] ? A['Returning guests'].bookings : 0 },
      { l: 'Instagram', budget: 0, expected: share(newG, plan === 'scale' ? 0.2 : 0.35), actual: got('Instagram and Facebook') },
      { l: 'Meridian outreach', budget: 0, expected: share(newG, plan === 'scale' ? 0.15 : 0.3), actual: got('Meridian outreach') },
      { l: 'Google search', budget: 0, expected: share(newG, plan === 'scale' ? 0.1 : 0.2), actual: got('Google search') },
      { l: 'Partner referrals', budget: 0, expected: share(newG, plan === 'scale' ? 0.05 : 0.15), actual: got('Partner referrals') }
    ];
    if (plan === 'scale') {
      var budget = parseInt(String(g.adBudget || '').replace(/[^0-9]/g, ''), 10) || 0;
      ch.push({ l: 'Google ads', budget: Math.round(budget * 0.5), expected: share(newG, 0.25), actual: got('Google ads') });
      ch.push({ l: 'Paid social', budget: budget - Math.round(budget * 0.5), expected: share(newG, 0.25), actual: got('Paid social') });
    }
    D.plan.channels = ch; D.plan.visitsNeeded = visits; D.plan.avg = avg; D.plan.fromGoals = true;
  }

  // A client who has finished onboarding: their answers set the brand, plan, goals, voice and imagery.
  function loadClient() {
    var id = new URLSearchParams(location.search).get('client');
    if (!id) return;
    var api = '/.netlify/functions/onboard?id=' + encodeURIComponent(id);
    return fetch(api, { cache: 'no-store' }).then(function (r) { if (r.status === 401) { location.replace('/login/'); return null; } return r.ok ? r.json() : null; }).then(function (C) {
      if (!C || !C.profile) { D.liveNote = (D.liveNote ? D.liveNote + ' ' : '') + 'That client profile could not be found.'; return; }
      var P = C.profile, f = C.files || [];
      D.client = { id: C.id, files: f };
      D.answers = C.answers || {};
      D.clientProfile = P;
      var badge = document.querySelector('.sample'); if (badge && D.live) badge.remove();
      D.connect = C.connect || null;
      var Aw = D.answers, onOff = function (k, has) { return Aw['channel_' + k] ? Aw['channel_' + k] === 'on' : has; };
      D.outreach.channels = [
        { k: 'email', l: 'Email', d: 'To people who match your best guests', on: onOff('email', true) },
        { k: 'instagram', l: 'Instagram engagement', d: Aw.instagram ? 'Follows, likes and comments from ' + Aw.instagram + '. Messages only once they write to you' : 'Needs your Instagram account', on: onOff('instagram', !!Aw.instagram), needs: 'instagram', ask: 'Your Instagram handle or profile link' },
        { k: 'linkedin', l: 'LinkedIn', d: Aw.linkedin ? 'From ' + Aw.linkedin : 'Needs your LinkedIn profile', on: onOff('linkedin', !!Aw.linkedin), needs: 'linkedin', ask: 'Your LinkedIn profile link' }
      ];
      D.venue.name = P.venue.name; D.venue.place = P.venue.place;
      if (P.venue.owner) D.venue.owner = P.venue.owner;
      if (P.venue.website) D.venue.website = P.venue.website;
      if (f.indexOf('brand_image_1') >= 0) D.venue.headerImage = api + '&file=brand_image_1';
      if (f.indexOf('logo') >= 0) D.venue.logo = api + '&file=logo';
      D.tier = P.plan;
      var g = P.goals || {};
      if (g.revenue) { D.goals.revenue.target = g.revenue; if (D.plan) D.plan.goal = 'Reach ' + '$' + Number(g.revenue).toLocaleString('en-AU') + ' a month in revenue'; }
      buildPlan(g, P.plan);
      if (g.newGuests) D.goals.newGuests.target = g.newGuests;
      if (g.rebookRate) D.goals.rebookRate.target = g.rebookRate;
      if (P.outreach) {
        D.outreach.email = P.outreach.email; D.outreach.instagram = P.outreach.instagram; D.outreach.linkedin = P.outreach.linkedin;
      }
      D.brandProfile = { voice: P.voice, imagery: P.imagery, photos: f.filter(function (x) { return /^brand_image_/.test(x); }).map(function (x) { return api + '&file=' + x; }) };
      if (P.brand && P.brand.usePrimary && P.brand.primary) {
        window.MERIDIAN_TEAL = P.brand.primary;
        document.documentElement.style.setProperty('--teal', P.brand.primary);
      }
      document.title = 'Meridian · ' + P.venue.name;
    }).catch(function () {});
  }

  // The Growth Blueprint, written by Claude from the client's answers, website, speed test and account.
  function loadBlueprint() {
    var id = new URLSearchParams(location.search).get('client'); if (!id) return;
    var api = '/.netlify/functions/blueprint?client=' + encodeURIComponent(id);
    var start = function () { D.blueprintStatus = 'writing'; return fetch(api, { method: 'POST', credentials: 'same-origin' }).catch(function () {}); };
    return fetch(api, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (B) {
      if (!B) return;
      if (B.status === 'none' || (B.status === 'failed' && !B.current)) return start();
      if (B.status === 'writing' && !B.current) { D.blueprintStatus = 'writing'; return; }
      if (!B.current) return;
      var cur = B.current, base = B.baseline || cur, bmap = {};
      (base.sections || []).forEach(function (x) { bmap[x.l] = x.score; });
      D.audit = {
        joined: new Date(base.date).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' }),
        baseline: base.score, now: cur.score, updated: cur.date,
        sections: (cur.sections || []).map(function (x) { return { l: x.l, base: bmap[x.l] != null ? bmap[x.l] : x.score, now: x.score, why: x.why }; }),
        next: (cur.opportunities || []).map(function (o) { return { t: o.t, i: o.i + (o.area ? ' (' + o.area + ')' : '') }; })
      };
      D.blueprint = cur; D.blueprintStatus = B.status;
      if (cur.telling && cur.telling.length && D.insights) D.insights.telling = cur.telling;
      // Growth and Scale get a fresh Blueprint every month.
      if ((D.tier === 'growth' || D.tier === 'scale') && B.status !== 'writing' && Date.now() - new Date(cur.date).getTime() > 30 * 86400000) start();
    }).catch(function () {});
  }

  // This week's posts, written in the client's voice, and where they will be published.
  function loadPosts() {
    var id = new URLSearchParams(location.search).get('client'); if (!id || !D.client) return;
    return fetch('/.netlify/functions/social?client=' + encodeURIComponent(id), { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (P) { if (P) D.livePosts = P; }).catch(function () {});
  }

  // The client's own guest journeys, written in their voice for their kind of business.
  function loadJourneys() {
    var id = new URLSearchParams(location.search).get('client'); if (!id || !D.client) return;
    // Clients on Klaviyo keep their journeys there, so none are written in GHL for them.
    if ((D.answers || {}).email_platform === 'Klaviyo') return;
    return fetch('/.netlify/functions/journeys?client=' + encodeURIComponent(id), { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (J) { if (J) D.liveJourneys = J; }).catch(function () {});
  }

  function boot() { var s = document.createElement('script'); s.src = 'app.js'; document.body.appendChild(s); }

  // Everyone signs in first. Pixel Primed staff see the sandbox; a client sees only their own dashboard.
  function toLogin() { location.replace('/login/'); }
  fetch('/.netlify/functions/auth?me=1', { credentials: 'same-origin', cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (me) {
      if (!me || !me.email) { toLogin(); return; }
      D.me = me;
      var qs = new URLSearchParams(location.search);
      // Any real client's dashboard, whether the client or our team is looking, shows only their own data: no sample figures.
      if (qs.get('client') || !me.admin) document.body.classList.add('real-client');
      if (!me.admin) {
        document.body.classList.add('client-view');
        // A client always lands on their own dashboard.
        if (qs.get('client') !== me.cid) { qs.set('client', me.cid); history.replaceState(null, '', '?' + qs.toString() + location.hash); }
        // Their own account: bookings, guests, messages and payments.
        return fetch('/.netlify/functions/sandbox-data?client=' + encodeURIComponent(me.cid), { credentials: 'same-origin' })
          .then(function (r) { return r.json(); })
          .then(function (S) {
            if (S && S.connected) apply(S);
            else D.liveNote = 'Your accounts are being connected. Panels show sample figures until they are.';
          })
          .catch(function () { D.liveNote = 'Your accounts are being connected. Panels show sample figures until they are.'; })
          .then(deriveInsights).then(loadClient).then(loadBlueprint).then(loadPosts).then(loadJourneys).then(boot);
      }
      // Staff viewing a client see that client's own account; otherwise the sandbox.
      var dataUrl = '/.netlify/functions/sandbox-data' + (qs.get('client') ? '?client=' + encodeURIComponent(qs.get('client')) : '');
      return fetch(dataUrl, { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (S) {
          if (S && S.connected) apply(S);
          else D.liveNote = (S && S.reason ? S.reason + ' ' : '') + 'Showing sample content for now.';
        })
        .catch(function () { D.liveNote = 'The sandbox could not be reached. Showing sample content for now.'; })
        .then(loadScore)
        .then(deriveInsights)
        .then(loadClient)
        .then(loadBlueprint)
        .then(loadPosts)
        .then(loadJourneys)
        .then(boot);
    })
    .catch(toLogin);
})();
