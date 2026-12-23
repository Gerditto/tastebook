// Belépés és tárolás a saját webhelyen. Ugyanazt a felületet adja az app.js-nek, amelyet a Claude-ban futó változat használ.
{
  const { url, key } = window.TASTEBOOK, sb = window.supabase.createClient(url, key, { auth: { storageKey: 'tastebook-auth' } });
  const $ = id => document.getElementById(id), BUCKET = 'tastebook', urls = new Map();
  let user = null, started = false, recovering = false;
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  window.photoUrl = id => urls.get(id) || '';

  async function sign(ids) {
    ids = [...new Set(ids)].filter(i => i && !urls.has(i)); if (!ids.length) return;
    try { for (const r of ok(await sb.storage.from(BUCKET).createSignedUrls(ids.map(i => user.id + '/' + i), 86400))) if (r.signedUrl) urls.set(r.path.split('/').pop(), r.signedUrl); }
    catch (e) { console.warn('fotók', e); }
  }

  // --- Adatbázis: egy sor egy dokumentum, a tulajdonost az adatbázis tölti ki
  const cache = {}, subs = {};
  const table = () => sb.from('tastebook_docs');
  const emit = c => { const docs = [...cache[c]].map(([id, d]) => ({ id, exists: true, data: () => structuredClone(d) })); subs[c]?.({ docs, empty: !docs.length, size: docs.length, metadata: { fromCache: false } }); };
  async function load(c) {
    const m = new Map();
    for (let from = 0; ; from += 1000) { const rows = ok(await table().select('id,data').eq('col', c).order('id').range(from, from + 999)); rows.forEach(r => m.set(r.id, r.data)); if (rows.length < 1000) break; }
    await sign([...m.values()].map(d => d.photo)); cache[c] = m; emit(c);
  }
  const doc = path => { const [c, id] = path.split('/'); return {
    async get() { const r = ok(await table().select('data').eq('col', c).eq('id', id).maybeSingle()); return { id, exists: !!r, data: () => r?.data }; },
    async set(data) { ok(await table().upsert({ col: c, id, data }, { onConflict: 'owner,col,id' })); cache[c]?.set(id, structuredClone(data)); cache[c] && emit(c); },
    async update(data) { const all = ok(await sb.rpc('tastebook_merge', { p_col: c, p_id: id, p_patch: data })); if (!all) throw new Error('nincs ilyen dokumentum'); cache[c]?.set(id, all); cache[c] && emit(c); },
    async delete() { ok(await table().delete().eq('col', c).eq('id', id)); cache[c]?.delete(id); cache[c] && emit(c); } }; };
  const db = { doc, collection: c => ({ onSnapshot(next, fail) { subs[c] = next; load(c).catch(e => { console.error(e); fail?.(e); }); return () => delete subs[c]; } }) };
  let last = Date.now();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && started && Date.now() - last > 15000) { last = Date.now(); Object.keys(subs).forEach(c => load(c).catch(console.warn)); } });

  const assets = { async upload(b) { const id = crypto.randomUUID() + '.jpg'; ok(await sb.storage.from(BUCKET).upload(user.id + '/' + id, b, { contentType: 'image/jpeg', cacheControl: '31536000' })); await sign([id]); return { id }; } };
  const mcp = { async callTool(_, name, args) {
    const { data: { session } } = await sb.auth.getSession();
    const res = await fetch(url + '/functions/v1/tastebook-import', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session?.access_token, apikey: key }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
    const r = (await res.json()).result; if (!r || r.isError) throw { code: r ? 'tool_error' : 'server_not_connected' };
    return { payload: JSON.parse(r.content[0].text) };
  } };
  const downloads = { async save({ filename, data }) { const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return { status: 'saved' }; } };
  window.claude = { use: async n => ({ db, assets, mcp, downloads })[n] ?? null };

  // --- Belépés
  const msg = t => { $('loginmsg').textContent = t; $('loginmsg').hidden = !t; };
  const errText = e => /invalid login/i.test(e.message) ? 'Hibás email-cím vagy jelszó.' : /not confirmed/i.test(e.message) ? 'Előbb erősítsd meg az email-címedet a kapott levélben.' : /seconds/i.test(e.message) ? 'Az előző levél már úton van. Nézd meg a postafiókodat és a levélszemetet is. Új levelet egy perc múlva kérhetsz.' : /rate/i.test(e.message) ? 'Túl sok próbálkozás. Várj egy kicsit, és próbáld újra.' : /password/i.test(e.message) ? 'Ez a jelszó nem elég erős. Legalább 10 karakter legyen.' : 'Nem sikerült. Próbáld újra később.';
  const here = location.origin + location.pathname;
  const out = () => { document.body.classList.add('out'); $('login').hidden = false; };
  async function enter(u) {
    user = u;
    if (ok(await sb.rpc('tastebook_allowed')) !== true) { await sb.auth.signOut({ scope: 'local' }); out(); msg('Ennek az email-címnek nincs hozzáférése ehhez a receptkönyvhöz.'); return; }
    document.body.classList.remove('out'); $('login').hidden = true;
    if (!started) { started = true; const s = document.createElement('script'); s.src = 'app.js'; document.body.append(s); }
  }
  const run = fn => async e => { e?.preventDefault?.(); msg(''); $('loginbtn').disabled = true; try { await fn(); } catch (x) { console.error(x); msg(errText(x)); } finally { $('loginbtn').disabled = false; } };
  $('loginform').addEventListener('submit', e => { e.stopPropagation(); run(async () => {
    if (recovering) { ok(await sb.auth.updateUser({ password: $('password').value })); recovering = false; $('emailfld').hidden = false; const { user: u } = ok(await sb.auth.getUser()); return enter(u); }
    enter(ok(await sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value })).user);
  })(e); });
  $('signup').addEventListener('click', run(async () => {
    if (!$('loginform').reportValidity()) return;
    const d = ok(await sb.auth.signUp({ email: $('email').value.trim(), password: $('password').value, options: { emailRedirectTo: here } }));
    d.session ? await enter(d.user) : msg('Küldtem egy levelet a megerősítéshez. Kattints benne a linkre, aztán lépj be itt.');
  }));
  $('forgot').addEventListener('click', run(async () => { if (!$('email').reportValidity()) return; ok(await sb.auth.resetPasswordForEmail($('email').value.trim(), { redirectTo: here })); msg('Ha van ilyen fiók, elküldtem a levelet az új jelszóhoz.'); }));
  $('logout').addEventListener('click', async () => { await sb.auth.signOut({ scope: 'local' }); location.reload(); });
  sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') { recovering = true; out(); $('emailfld').hidden = true; $('email').required = false; $('password').value = ''; msg('Add meg az új jelszavadat, majd kattints a Belépés gombra.'); } });
  document.querySelector('#login .lart').innerHTML = Kitchen.table();
  out();
  sb.auth.getSession().then(({ data: { session } }) => { if (session && !recovering && !session.user.is_anonymous) enter(session.user).catch(e => { console.error(e); msg('Most nem érem el a receptkönyvet. Próbáld újra később.'); }); });
}
