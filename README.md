# Tastebook

Magyar nyelvű digitális receptkönyv: importálás linkről, saját változatok, főzési napló, heti menü, bevásárlólista és főzési mód.

- Statikus webhely, build lépés nélkül (GitHub Pages). Belépési pont: `index.html`.
- `web.js`: belépés és tárolás (Supabase), `app.js`: felület, `kitchen.js`: mennyiségek, időzítők és szövegfeldolgozás.
- `supabase/tastebook.sql`: tábla, fotótár és hozzáférési szabályok.
- `supabase/functions/tastebook-import`: a receptoldalakat letöltő függvény.

A `config.js` kulcsa publikálható; az adatokhoz csak a `tastebook_members` táblában szereplő, megerősített email-címmel lehet hozzáférni.
