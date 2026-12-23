// Konyhai segédfüggvények: mennyiségek, időzítők, bevásárlólista, rajzok. Nem nyúlnak az oldalhoz.
const Kitchen = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const FR = { '½': .5, '¼': .25, '¾': .75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': .125 };
  const WORD = { 'fél': .5, 'negyed': .25, 'háromnegyed': .75, 'másfél': 1.5 };
  const NUM = '(?:\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+\\s?[½¼¾⅓⅔⅛]|[½¼¾⅓⅔⅛]|\\d+(?:[.,]\\d+)?)';
  const num = s => {
    s = s.trim();
    if (WORD[s.toLowerCase()]) return WORD[s.toLowerCase()];
    let n = 0;
    s = s.replace(/[½¼¾⅓⅔⅛]/, c => { n += FR[c]; return ''; }).trim();
    for (const p of s.split(/\s+/)) if (p) n += p.includes('/') ? p.split('/').reduce((a, b) => a / b) : +p.replace(',', '.');
    return n;
  };
  const UNITS = { g: 'g', gr: 'g', gramm: 'g', dkg: 'dkg', dekagramm: 'dkg', kilogramm: 'kg', milliliter: 'ml', centiliter: 'cl', deciliter: 'dl', dag: 'dkg', deka: 'dkg', kg: 'kg', kiló: 'kg', ml: 'ml', cl: 'cl', dl: 'dl', deci: 'dl', l: 'l', liter: 'l',
    ek: 'ek', evőkanál: 'ek', tk: 'tk', teáskanál: 'tk', kk: 'kk', kávéskanál: 'kk', mk: 'mk', mokkáskanál: 'mk', csésze: 'csésze', bögre: 'bögre', pohár: 'pohár',
    db: 'db', darab: 'db', gerezd: 'gerezd', fej: 'fej', szál: 'szál', csokor: 'csokor', csomag: 'csomag', cs: 'csomag', csipet: 'csipet', szelet: 'szelet',
    marék: 'marék', doboz: 'doboz', konzerv: 'konzerv', üveg: 'üveg', tasak: 'tasak', fürt: 'fürt', levél: 'levél' };
  const BASE = { g: ['g', 1], dkg: ['g', 10], kg: ['g', 1000], ml: ['ml', 1], cl: ['ml', 10], dl: ['ml', 100], l: ['ml', 1000] };
  const LEAD = new RegExp('^(?:(?:kb|ca|cca)\\.?\\s*|körülbelül\\s+)?(' + NUM + '|háromnegyed(?=\\s)|másfél(?=\\s)|fél(?=\\s)|negyed(?=\\s))(?:\\s*[-–]\\s*(' + NUM + '))?(?!\\s*%|-[a-záéíóöőúüű]|\\d)\\s*(.*)$', 'i');

  function parse(line) {
    line = String(line).trim();
    const m = LEAD.exec(line);
    if (!m) return { q: null, unit: '', name: line };
    let rest = m[3], unit = '';
    const u = /^([a-záéíóöőúüű]+)\.?(?=\s|$)/i.exec(rest);
    if (u && UNITS[u[1].toLowerCase()]) { unit = UNITS[u[1].toLowerCase()]; rest = rest.slice(u[0].length).trim(); }
    return { q: num(m[1]), q2: m[2] ? num(m[2]) : null, unit, name: rest };
  }
  function fmt(n, unit) {
    if (['g', 'ml'].includes(unit)) return n >= 10 ? String(Math.round(n)) : String(+n.toFixed(1)).replace('.', ',');
    if (unit === 'dkg' && n >= 10) return String(Math.round(n));
    const w = Math.floor(n + .04), f = n - w;
    for (const [c, v] of [['½', .5], ['¼', .25], ['¾', .75], ['⅓', 1 / 3], ['⅔', 2 / 3]]) if (Math.abs(f - v) < .03 && !BASE[unit]) return (w || '') + c;
    return String(+n.toFixed(n < 10 ? 2 : 1)).replace('.', ',');
  }
  const amount = (p, k = 1) => p.q == null ? '' : fmt(p.q * k, p.unit) + (p.q2 ? '–' + fmt(p.q2 * k, p.unit) : '') + (p.unit ? ' ' + p.unit : '');
  // a zárójeles mennyiség is követi az adagot: "2 ek (30 g) vaj"
  const label = (p, k = 1) => k === 1 ? p.name : p.name.replace(/\(([^()]*)\)/g, (all, t) => { const i = parse(t); return i.q == null || !i.unit ? all : '(' + amount(i, k) + (i.name ? ' ' + i.name : '') + ')'; });
  const isGroup = l => /:\s*$/.test(l) && parse(l).q == null;

  // Bevásárlás: azonos nevű és összeadható tételek egy sorba kerülnek
  function shopItem(line, k = 1) {
    const p = parse(line), b = BASE[p.unit];
    const name = p.name.replace(/\([^)]*\)/g, '').split(',')[0].trim() || p.name;
    const q = p.q == null ? null : (p.q2 || p.q) * k * (b ? b[1] : 1), unit = b ? b[0] : p.unit;
    return { name, q, unit, key: fold(name) + '|' + unit };
  }
  function shopAmount(i) {
    if (i.q == null) return '';
    if (i.unit === 'g') return i.q >= 1000 ? fmt(i.q / 1000, 'kg') + ' kg' : fmt(i.q, 'g') + ' g';
    if (i.unit === 'ml') return i.q >= 1000 ? fmt(i.q / 1000, 'l') + ' l' : i.q >= 100 ? fmt(i.q / 100, 'dl') + ' dl' : fmt(i.q, 'ml') + ' ml';
    return fmt(i.q, i.unit) + (i.unit ? ' ' + i.unit : '');
  }
  const DEPTS = [
    ['Fűszer és alapanyag', 'fuszerpaprika|orolt|szaritott|babérlev|baberlev|bors$|^so$|^bors|komeny|fahej|vanilia|sutopor|szodabikarbona|eleszto|cukor|liszt|olaj|ecet|mustar|mez$|dara|rizs|teszta|bab$|lencse|konzerv|paradicsompure|suritett|leveskocka|zsemlemorzsa|csokolade|kakao|dio|mandula|keményito|kemenyito|szoja'],
    ['Hús és hal', 'csirke|marha|sertes|kacsa|pulyka|hus|kolbasz|szalonna|sonka|bacon|hal$|lazac|tonhal|comb|mell|tarja|karaj|zsir'],
    ['Tejtermék és tojás', 'tej|tojas|vaj|sajt|turo|joghurt|kefir|mozzarella|parmezan|mascarpone'],
    ['Pékáru', 'kenyer|zsemle|kifli|bagett|tortilla|pita'],
    ['Zöldség és gyümölcs', 'hagyma|paprika|paradicsom|krumpli|burgonya|repa|zeller|uborka|salata|kaposzta|gomba|cukkini|padlizsan|tok|spenot|brokkoli|karfiol|alma|korte|citrom|lime|narancs|banan|malna|eper|afonya|meggy|szilva|barack|petrezselyem|bazsalikom|kapor|gyomber|avokado|retek|borso|kukorica']];
  const dept = name => { const f = fold(name); if (/zsemlemorzsa/.test(f)) return DEPTS[0][0]; return (DEPTS.find(d => new RegExp(d[1]).test(f)) || ['Egyéb'])[0]; };

  function timers(step) {
    const out = [], re = new RegExp('(' + NUM + '|háromnegyed|másfél|fél)(?:\\s*[-–]\\s*(' + NUM + '))?\\s*(másodperc|mp|percen|percig|perc|órán|óráig|óra|órá)', 'gi');
    for (const m of String(step).matchAll(re)) {
      const u = m[3].toLowerCase(), mul = u[0] === 'ó' ? 3600 : u[0] === 'p' ? 60 : 1, s = Math.round(num(m[1]) * mul);
      if (s > 0 && s <= 86400 && !out.some(o => o.s === s)) out.push({ s, label: s % 3600 === 0 ? s / 3600 + ' óra' : s >= 60 ? Math.round(s / 60) + ' perc' : s + ' mp' });
    }
    return out;
  }
  const words = s => fold(s).split(/[^a-z0-9]+/).filter(w => w.length > 1);
  const hasAt = (pantry, name) => {
    const w = words(name);
    if (/^(so|viz|bors)$/.test(w.join(' '))) return true;
    return pantry.some(p => { const t = words(p); return t.length && t.every(x => w.some(y => y === x || x.length > 2 && y.startsWith(x) || x.length > 3 && y.endsWith(x) && !y.startsWith('fok'))); });
  };

  // Bemásolt receptszöveg tagolása a szokásos címsorok alapján
  function parseText(text) {
    const L = String(text || '').split('\n').map(x => x.replace(/^[\s•▢☐*\-–]+/, '').trim()).filter(Boolean);
    const head = re => L.findIndex(l => l.length < 60 && re.test(fold(l)));
    const i = head(/^(a )?hozzavalok/), after = L.slice(i + 1).findIndex(l => l.length < 60 && /^(az? )?(elkeszites|elkeszitese|elkeszitesi|recept elkeszites|igy keszul|lepesek)/.test(fold(l)));
    if (i < 0 || after < 0) return null;
    const s = i + 1 + after, stop = L.slice(s + 1).findIndex(l => l.length < 60 && /^(megjegyzes|tipp|hozzaszolas|komment|kapcsolodo|cimkek|tovabbi recept|ajanlott|megosztas)/.test(fold(l)));
    const ings = L.slice(i + 1, s).filter(l => !/^\d+\s*(adag|fo|szemely)/.test(fold(l)));
    const steps = L.slice(s + 1, stop < 0 ? undefined : s + 1 + stop).map(l => l.replace(/^\d{1,2}\s*[.)]\s*/, '')).filter(l => l.length > 3);
    if (!ings.length || !steps.length) return null;
    const sv = /(\d+)\s*(?:adag|fő|személy)/i.exec(L.join(' '));
    return { title: i > 0 ? L[0].slice(0, 160) : '', servings: sv ? +sv[1] : 0, ings, steps };
  }

  // Felülnézeti tányér, a recept nevéből számolt színekkel, amíg nincs saját fotó
  const PAL = [['#9c1746', '#f3d9b8', '#d9572b', '#f7c948'], ['#c8451f', '#fff3dc', '#f1b434', '#7c9a3c'], ['#5b1f3a', '#f2e2cf', '#b93b52', '#f5bb3d'], ['#d98a1b', '#fff7e8', '#8f2d2a', '#f9dc8b'], ['#6b7a2a', '#fdf1d6', '#e3a02c', '#b5312f']];
  function dish(seed) {
    let h = 7; for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const p = PAL[h % PAL.length], r = () => (h = (h * 1664525 + 1013904223) >>> 0) / 4294967296;
    const bits = Array.from({ length: 13 }, (_, i) => { const a = i * 2.4, d = 12 + i * 5.2; return `<ellipse cx="${(200 + Math.cos(a) * d).toFixed(1)}" cy="${(150 + Math.sin(a) * d).toFixed(1)}" rx="${(7 + r() * 8).toFixed(1)}" ry="${(5 + r() * 5).toFixed(1)}" fill="${i % 3 ? p[3] : p[1]}" transform="rotate(${(r() * 180) | 0} ${(200 + Math.cos(a) * d).toFixed(1)} ${(150 + Math.sin(a) * d).toFixed(1)})"/>`; }).join('');
    return `<svg class="dish" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice"><path fill="${p[0]}" d="M0 0h400v300H0z"/><circle cx="212" cy="164" r="122" fill="#000" opacity=".22"/><circle cx="200" cy="150" r="122" fill="${p[1]}"/><circle cx="200" cy="150" r="97" fill="#000" opacity=".1"/><circle cx="200" cy="150" r="93" fill="${p[2]}"/><path d="M124 118a86 86 0 0 1 70-52" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".35"/>${bits}</svg>`;
  }
  const leaf = (x, y, a, s = 1) => `<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})"><path d="M0 0C10-22 38-24 52 0 38 20 10 20 0 0z" fill="#5f8a2e"/><path d="M0 0C14 4 38 4 52 0 38 20 10 20 0 0z" fill="#48701f"/></g>`;
  const tomato = (x, y, r) => `<circle cx="${x + 7}" cy="${y + 9}" r="${r}" fill="#000" opacity=".2"/><circle cx="${x}" cy="${y}" r="${r}" fill="#d63a22"/><path d="M${x - r} ${y}a${r} ${r} 0 0 0 ${2 * r} 0a${r} ${r * .75} 0 0 1 ${-2 * r} 0" fill="#ab2417"/><path d="M${x} ${y - r * .5}l${r * .18} ${r * .3} ${r * .38}-${r * .02}-${r * .28} ${r * .26} ${r * .14} ${r * .36}-${r * .42}-${r * .2}-${r * .42} ${r * .2} ${r * .14}-${r * .36}-${r * .28}-${r * .26} ${r * .38} ${r * .02}z" fill="#5f8a2e"/>`;
  const table = () => `<svg viewBox="0 0 640 420" preserveAspectRatio="xMidYMid slice"><path fill="#9c1746" d="M34 0h572q34 0 34 34v386H0V34Q0 0 34 0z"/><path d="M0 330L640 210V420H0z" fill="#821039"/>
<g transform="rotate(-14 510 300)"><rect x="412" y="222" width="230" height="170" rx="18" fill="#000" opacity=".22"/><rect x="402" y="210" width="230" height="170" rx="18" fill="#c98a4b"/><path d="M402 300h230v62a18 18 0 0 1-18 18H420a18 18 0 0 1-18-18z" fill="#b87638"/><circle cx="426" cy="234" r="9" fill="#9c1746"/><rect x="440" y="252" width="150" height="84" rx="42" fill="#8d4a1c"/><rect x="440" y="246" width="150" height="78" rx="39" fill="#e0a458"/><path d="M476 262l16 40M510 260l16 42M544 262l14 36" stroke="#f8dba4" stroke-width="8"/></g>
<circle cx="262" cy="234" r="162" fill="#000" opacity=".22"/><path d="M62 190h46v52H62a26 26 0 0 1 0-52zM386 190h46a26 26 0 0 1 0 52h-46z" fill="#2f3b52"/><circle cx="247" cy="216" r="160" fill="#3d4c68"/><path d="M87 216a160 160 0 0 0 320 0 160 150 0 0 1-320 0" fill="#2f3b52"/><circle cx="247" cy="216" r="140" fill="#263045"/><circle cx="247" cy="220" r="134" fill="#d4501f"/><path d="M118 196a134 134 0 0 1 90-104" stroke="#f3a15a" stroke-width="10" fill="none"/>
<path d="M190 180c30-34 84-22 88 8s-32 26-46 46-58 6-42-54z" fill="#fff4de"/><path d="M208 190c20-18 46-14 52 0" stroke="#e9d3a9" stroke-width="6" fill="none"/><g fill="#f5bb3d"><circle cx="308" cy="262" r="17"/><circle cx="176" cy="276" r="15"/><circle cx="322" cy="176" r="13"/><circle cx="246" cy="304" r="14"/></g><g fill="#8f2a14"><circle cx="286" cy="300" r="9"/><circle cx="154" cy="226" r="10"/><circle cx="344" cy="222" r="9"/><circle cx="238" cy="120" r="10"/></g>
${leaf(232, 206, -30)}${leaf(250, 214, 38, .8)}${leaf(296, 238, 12, .55)}${tomato(496, 96, 42)}${tomato(580, 142, 32)}${tomato(566, 56, 26)}${leaf(420, 66, -20, .9)}${leaf(34, 356, -28, 1.1)}${leaf(60, 380, 14, .9)}</svg>`;
  return { esc, fold, parse, amount, label, isGroup, shopItem, shopAmount, dept, depts: ['Zöldség és gyümölcs', 'Hús és hal', 'Tejtermék és tojás', 'Pékáru', 'Fűszer és alapanyag', 'Egyéb'], timers, hasAt, parseText, dish, table };
})();
if (typeof module !== 'undefined') module.exports = Kitchen;
