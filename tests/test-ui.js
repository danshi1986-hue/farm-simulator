/* UI-Smoke-Test für Chantis Farm – 2D-Feldansicht & Traktoren.
   Lädt index.html in jsdom, ersetzt den Canvas-2D-Kontext durch einen
   mitschreibenden Ersatz und prüft:
   - eigene Felder bekommen eine 2D-Leinwand, kaufbare nicht
   - wachsendes/erntereifes Feld zeigt Pflanzen in den passenden Farben
   - bei laufender Pflug-Aktion wird ein Traktor gezeichnet (Räder + Körper)
   - die abgefahrene Bahn-Breite wächst mit dem Aktions-Fortschritt (Serpentine)
   - beim Ernten fährt der goldene Mähdrescher
   Ausführen: node tests/test-ui.js */
'use strict';
const fs = require('fs');
const path = require('path');

let JSDOM = null;
const kandidaten = ['jsdom',
  '/home/hatch/workspace/mise-app/node_modules/jsdom',
  '/home/hatch/workspace/podcast-app/node_modules/jsdom'];
for (const k of kandidaten) {
  try { JSDOM = require(k).JSDOM; if (JSDOM) break; } catch (e) { /* nächster Kandidat */ }
}
if (!JSDOM) { console.log('FEHLER: jsdom nicht gefunden'); process.exit(1); }

const L = require('../logik.js');

let checks = 0, fehler = 0;
function ok(bedingung, name) {
  checks++;
  if (!bedingung) { fehler++; console.log('FEHLER: ' + name); }
}

/* ---------- Spielstand vorbereiten: Feld 1 pflügt schon, Feld 3 ist erntereif ---------- */
const jetzt0 = Date.now();
const spiel = L.neuesSpiel(jetzt0);
spiel.felder[0].aktion = { typ: 'pfluegen', start: jetzt0 - 5000, ende: jetzt0 + 25000 };
spiel.felder[2].zustand = 'erntereif';
spiel.felder[2].fortschrittMs = spiel.felder[2].gesamtMs;
spiel.felder[2].befall = true; // Welle 1: Feld 3 hat zusätzlich Blattlaus-Befall
const spielstandJson = L.exportieren(spiel);

/* ---------- HTML laden (Script-Tags entfernen, Skripte gezielt einspielen) ---------- */
const basis = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(basis, 'index.html'), 'utf8');
html = html.replace(/<script[^>]*><\/script>/g, '');
const logikCode = fs.readFileSync(path.join(basis, 'logik.js'), 'utf8');
const appCode = fs.readFileSync(path.join(basis, 'app.js'), 'utf8');

const dom = new JSDOM(html, {
  url: 'https://farm.local/',
  runScripts: 'dangerously',
  pretendToBeVisual: true // aktiviert requestAnimationFrame
});
const { window } = dom;
const { document } = window;

/* ---------- Canvas-Kontext mitschreiben (jsdom hat kein echtes Canvas) ---------- */
const kontexte = new Map(); // canvas -> { calls: [...], fillStyles: Set }
function ersatzKontext(canvas) {
  if (kontexte.has(canvas)) return kontexte.get(canvas).ctx;
  const eintrag = { calls: [], fillStyles: new Set(), ctx: null };
  const ctx = {
    canvas: canvas, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1,
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    beginPath() {}, closePath() {}, clip() {},
    moveTo() {}, lineTo() {}, arcTo() {}, arc() {}, ellipse() {},
    roundRect(x, y, b, h) { eintrag.calls.push(['roundRect', x, y, b, h]); },
    rect(x, y, b, h) { eintrag.calls.push(['rect', x, y, b, h]); },
    clearRect() { eintrag.calls.push(['clearRect']); },
    fillRect(x, y, b, h) { eintrag.calls.push(['fillRect', String(this.fillStyle), x, y, b, h]); eintrag.fillStyles.add(String(this.fillStyle)); },
    strokeRect() { eintrag.calls.push(['strokeRect']); },
    fill() { eintrag.calls.push(['fill', String(this.fillStyle)]); eintrag.fillStyles.add(String(this.fillStyle)); },
    stroke() { eintrag.calls.push(['stroke', String(this.strokeStyle)]); }
  };
  eintrag.ctx = ctx;
  kontexte.set(canvas, eintrag);
  return ctx;
}
window.HTMLCanvasElement.prototype.getContext = function () { return ersatzKontext(this); };

window.localStorage.setItem('chantis-farm-v1', spielstandJson);
window.eval(logikCode);
window.eval(appCode);

function leinwand(feldId) { return document.querySelector('[data-leinwand="' + feldId + '"]'); }
function eintrag(feldId) { return kontexte.get(leinwand(feldId)); }
function warten(ms) { return new Promise(r => setTimeout(r, ms)); }

(async function () {
  await warten(60);

  /* --- 2D-Leinwände vorhanden --- */
  const leinwaende = document.querySelectorAll('canvas.feld-leinwand');
  ok(leinwaende.length === 3, 'Genau 3 eigene Felder haben eine 2D-Leinwand (waren: ' + leinwaende.length + ')');
  ok(!!leinwand(1) && !!leinwand(2) && !!leinwand(3), 'Leinwände für Feld 1–3 vorhanden');
  ok(!leinwand(4), 'Kaufbares Feld 4 hat keine Leinwand');

  /* --- v8: 3D-Rückfall – die Testumgebung lädt kein Three.js/WebGL,
         also muss die 3D-Bühne versteckt bleiben und die 2D-Ansicht gelten --- */
  ok(typeof window.Farm3D === 'undefined' && typeof window.THREE === 'undefined',
    'Ohne Three.js bleibt der 2D-Rückfall aktiv (kein Farm3D/THREE geladen)');
  const wrap3d = document.getElementById('szene3dWrap');
  ok(!!wrap3d && wrap3d.classList.contains('versteckt'), '3D-Bühne bleibt ohne WebGL versteckt');
  ok(!!document.getElementById('szene3dLeinwand'), '3D-Leinwand-Element ist vorhanden (für Geräte mit WebGL)');

  /* --- Feld 2 (gepflügt, keine Aktion): Furchen, aber KEIN Traktor --- */
  const e2 = eintrag(2);
  ok(e2 && e2.fillStyles.has('#63452c'), 'Feld 2 zeigt dunkle Furchen');
  ok(e2 && !e2.fillStyles.has('#263238'), 'Feld 2 ohne Aktion: kein Traktor');

  /* --- Feld 3 (erntereif): goldene Pflanzen --- */
  const e3 = eintrag(3);
  ok(e3 && e3.fillStyles.has('#d9a92c'), 'Feld 3 (erntereifer Weizen) wird golden gezeichnet');
  ok(e3 && e3.fillStyles.has('rgba(26,18,8,0.85)'), 'Feld 3 mit Befall: dunkle Blattlaus-Punkte auf der Parzelle');
  ok(!!document.getElementById('markttagBanner'), 'Markttag-Banner-Element ist vorhanden');

  /* --- Runde 2: Badges, Tagesgeschenk, Nächste-Sache --- */
  const feldBadge = document.querySelector('.navi-knopf[data-ansicht="felder"] .navi-badge');
  ok(!!feldBadge && feldBadge.textContent === '1', 'Nav-Badge an „Felder“ zeigt 1 erntereifes Feld');
  ok(!!document.getElementById('alleErntenKnopf'), '„Alle ernten“-Knopf ist vorhanden');
  ok(!!document.getElementById('allePfluegenKnopf'), '„Alles pflügen“-Knopf ist vorhanden (v11)');
  ok(!!document.getElementById('alleSaeenKnopf'), '„Alles säen“-Knopf ist vorhanden (v11)');
  ok(document.getElementById('allePfluegenKnopf').disabled,
    '„Alles pflügen“ deaktiviert: Feld 1 pflügt schon, kein freies braches Feld da');
  ok(!document.getElementById('alleSaeenKnopf').disabled,
    '„Alles säen“ aktiv: Feld 2 ist gepflügt und frei');
  ok(!!document.getElementById('naechsteZeile'), '„Als Nächstes fertig“-Zeile ist vorhanden');
  const gBanner = document.getElementById('geschenkBanner');
  ok(gBanner && !gBanner.classList.contains('versteckt'), 'Tagesgeschenk-Banner ist am ersten Tag sichtbar');
  const geldTextVorher = document.getElementById('geldAnzeige').textContent;
  document.getElementById('geschenkAbholenKnopf').click();
  await warten(60);
  ok(document.getElementById('geldAnzeige').textContent !== geldTextVorher, 'Tagesgeschenk abgeholt: Geldstand steigt');
  ok(gBanner.classList.contains('versteckt'), 'Tagesgeschenk-Banner verschwindet nach dem Abholen');

  /* --- Feld 1 (Pflügen läuft): Traktor sichtbar --- */
  const e1 = eintrag(1);
  ok(e1 && e1.fillStyles.has('#263238'), 'Feld 1: Traktor-Räder gezeichnet (dunkel)');
  ok(e1 && e1.fillStyles.has('#558b2f'), 'Feld 1: Traktor-Körper gezeichnet (grün)');

  /* --- Serpentine: Bahn-Deckung wächst mit dem Fortschritt --- */
  function maxBahnBreite(e) {
    let max = 0;
    e.calls.forEach(c => { if (c[0] === 'rect') max = Math.max(max, c[3]); });
    return max;
  }
  const breiteA = maxBahnBreite(e1);
  e1.calls.length = 0; // nur neue Rahmen betrachten
  await warten(600);
  const breiteB = maxBahnBreite(e1);
  ok(breiteA > 100, 'Pflügen: erste Bahn schon teils abgefahren (Breite ' + Math.round(breiteA) + ' px)');
  ok(breiteB > breiteA, 'Serpentine fährt weiter: Bahn-Breite wächst (' + Math.round(breiteA) + ' → ' + Math.round(breiteB) + ' px)');

  /* --- Sä-Auswahl auf Feld 2 (gepflügt): alle 10 Pflanzen --- */
  leinwand(2).click();
  const saatKnoepfe = document.querySelectorAll('#blattInhalt [data-saat]');
  ok(saatKnoepfe.length === 10, 'Sä-Auswahl zeigt alle 10 Pflanzen (waren: ' + saatKnoepfe.length + ')');

  /* --- Ernten starten: Mähdrescher (gold) fährt auf Feld 3 --- */
  leinwand(3).click(); // Tippen auf die 2D-Parzelle öffnet das Aktionsmenü
  const blattSichtbar = !document.getElementById('blattRuecken').classList.contains('versteckt');
  ok(blattSichtbar, 'Tippen auf die Parzelle öffnet das Aktionsmenü');
  const behandelKnopf = document.querySelector('#blattInhalt [data-aktion="behandeln"]');
  ok(!!behandelKnopf, 'Bei Befall zeigt das Feld-Menü den „Behandeln“-Knopf');
  behandelKnopf.click(); // 10 € – danach ist der Ertrag wieder voll
  await warten(150);
  const ernteKnopf = document.querySelector('#blattInhalt [data-aktion="ernten"]');
  ok(!!ernteKnopf, 'Ernten-Knopf im Menü vorhanden');
  ernteKnopf.click();
  await warten(300);
  const e3b = eintrag(3); // nach dem Neu-Rendern frisch holen (neues Canvas-Element)
  ok(e3b && e3b.fillStyles.has('#e3b341'), 'Beim Ernten fährt der goldene Mähdrescher');
  ok(e3b && e3b.fillStyles.has('#263238'), 'Mähdrescher hat Räder');

  /* --- Markt-Ansicht: Wochen-Hinweis + alle 10 Waren --- */
  document.querySelector('.navi-knopf[data-ansicht="markt"]').click();
  const marktInfo = document.getElementById('marktInfo');
  ok(marktInfo && marktInfo.textContent.includes('Pflanze der Woche'), 'Markt zeigt den „⭐ Pflanze der Woche“-Hinweis');
  ok(marktInfo && marktInfo.textContent.includes('Markttag'), 'Markt kennzeichnet den Markttag');
  ok(document.querySelectorAll('#marktListe [data-preis]').length === 18, 'Markt listet alle 18 Waren – 10 Pflanzen + Honig + Eier + Mehl + Öl + Äpfel + Brot + Marmelade + Trauben (waren: ' + document.querySelectorAll('#marktListe [data-preis]').length + ')');
  ok(!!document.querySelector('#marktListe [data-preis="honig"]'), 'Markt hat einen Honig-Eintrag');
  ok(!!document.querySelector('#marktListe [data-preis="eier"]'), 'Markt hat einen Eier-Eintrag');
  ok(!!document.querySelector('#marktListe [data-preis="mehl"]'), 'Markt hat einen Mehl-Eintrag (Welle 3)');
  ok(!!document.querySelector('#marktListe [data-preis="oel"]'), 'Markt hat einen Öl-Eintrag (Welle 3)');
  ok(!!document.querySelector('#marktListe [data-preis="aepfel"]'), 'Markt hat einen Äpfel-Eintrag (Welle 3)');
  ok(!!document.querySelector('#marktListe [data-preis="brot"]'), 'Markt hat einen Brot-Eintrag (Runde 2)');
  ok(!!document.querySelector('#marktListe [data-preis="marmelade"]'), 'Markt hat einen Marmelade-Eintrag (Runde 2)');
  ok(!!document.querySelector('#marktListe [data-preis="trauben"]'), 'Markt hat einen Trauben-Eintrag (Runde 2)');
  ok(!!document.getElementById('marktSortierung'), 'Markt hat die Sortier-Auswahl (Paket 6)');
  ok(!!document.getElementById('marktNurBestand'), 'Markt hat den Filter „Nur mit Bestand“');

  /* --- Welle 2: Wetter-Vorschau in der Kopfzeile --- */
  const wetterText = document.getElementById('wetterAnzeige').textContent;
  ok(wetterText.includes('Als Nächstes:'), 'Kopfzeile zeigt die Wetter-Vorschau („Als Nächstes: …“)');

  /* --- Welle 2: Aufträge-Ansicht mit 2 Aufträgen --- */
  const auftragNav = document.querySelector('.navi-knopf[data-ansicht="auftraege"]');
  ok(!!auftragNav, 'Navigation hat den neuen Punkt „Aufträge“');
  auftragNav.click();
  ok(document.getElementById('ansicht-auftraege').classList.contains('aktiv'), 'Aufträge-Ansicht wird aktiv');
  const liefernKnoepfe = document.querySelectorAll('#auftragListe [data-liefern]');
  ok(liefernKnoepfe.length === 2, 'Auftragsbrett zeigt 2 aktive Aufträge (waren: ' + liefernKnoepfe.length + ')');
  ok(document.querySelectorAll('#zielListe .karte').length === 3, 'Wochen-Ziele: 3 Ziele in der Aufträge-Ansicht (Runde 2)');
  ok(document.querySelectorAll('#auftragListe [data-ablehnen]').length === 2, 'Jeder Auftrag hat einen „Ablehnen“-Knopf');
  ok(document.getElementById('auftragListe').textContent.includes('Bonus'), 'Auftragskarte weist den 50 %-Bonus aus');

  /* --- Welle 2: Upgrades mit Bienenstock & Hühnerstall (Level 1 → gesperrt) --- */
  document.querySelector('.navi-knopf[data-ansicht="upgrades"]').click();
  const upgradeText = document.getElementById('upgradeListe').textContent;
  ok(upgradeText.includes('Bienenstock'), 'Upgrades zeigen den Bienenstock');
  ok(upgradeText.includes('Hühnerstall'), 'Upgrades zeigen den Hühnerstall');
  ok(upgradeText.includes('Erntehelfer'), 'Upgrades zeigen den Erntehelfer (Runde 2)');
  ok(upgradeText.includes('Kompost-Tonne'), 'Upgrades zeigen die Kompost-Tonne (Runde 2)');
  ok(!!document.getElementById('tiereSammelnKnopf'), 'Upgrades haben den „Honig & Eier einsammeln“-Knopf');
  const bienenKnopf = document.querySelector('[data-tier-kaufen="bienen"]');
  const huehnerKnopf = document.querySelector('[data-tier-kaufen="huehner"]');
  ok(!!bienenKnopf && bienenKnopf.disabled, 'Bienenstock-Kauf auf Level 1 gesperrt (erst ab Level 4)');
  ok(!!huehnerKnopf && huehnerKnopf.disabled, 'Hühnerstall-Kauf auf Level 1 gesperrt (erst ab Level 5)');

  /* --- Welle 3: Verarbeitungs-Ansicht mit Mühle & Ölpresse --- */
  const verarbeitungNav = document.querySelector('.navi-knopf[data-ansicht="verarbeitung"]');
  ok(!!verarbeitungNav, 'Navigation hat den neuen Punkt „Verarbeitung“');
  verarbeitungNav.click();
  ok(document.getElementById('ansicht-verarbeitung').classList.contains('aktiv'), 'Verarbeitungs-Ansicht wird aktiv');
  const verarbeitungText = document.getElementById('verarbeitungListe').textContent;
  ok(verarbeitungText.includes('Mühle'), 'Verarbeitung zeigt die Mühle');
  ok(verarbeitungText.includes('Ölpresse'), 'Verarbeitung zeigt die Ölpresse');
  ok(verarbeitungText.includes('Bäckerei'), 'Verarbeitung zeigt die Bäckerei (Runde 2)');
  ok(verarbeitungText.includes('Marmeladen-Kocher'), 'Verarbeitung zeigt den Marmeladen-Kocher (Runde 2)');
  const baeckereiKnopf = document.querySelector('[data-gebaeude-kaufen="baeckerei"]');
  const kocherKnopf = document.querySelector('[data-gebaeude-kaufen="kocher"]');
  ok(!!baeckereiKnopf && baeckereiKnopf.disabled, 'Bäckerei-Kauf auf Level 1 gesperrt (erst ab Level 7)');
  ok(!!kocherKnopf && kocherKnopf.disabled, 'Marmeladen-Kocher-Kauf auf Level 1 gesperrt (erst ab Level 6)');
  ok(!!document.getElementById('verarbeitungAllesKnopf'), 'Verarbeitung hat den „Alles abholen“-Knopf');
  ok(verarbeitungText.includes('Weizen') && verarbeitungText.includes('Mehl'), 'Mühlen-Rezept wird angezeigt (Weizen → Mehl)');
  ok(verarbeitungText.includes('Sonnenblumen') && verarbeitungText.includes('Öl'), 'Ölpresse-Rezept wird angezeigt (Sonnenblumen → Öl)');
  const muehleKnopf = document.querySelector('[data-gebaeude-kaufen="muehle"]');
  const presseKnopf = document.querySelector('[data-gebaeude-kaufen="presse"]');
  ok(!!muehleKnopf && muehleKnopf.disabled, 'Mühlen-Kauf auf Level 1 gesperrt (erst ab Level 5)');
  ok(!!presseKnopf && presseKnopf.disabled, 'Ölpresse-Kauf auf Level 1 gesperrt (erst ab Level 6)');

  /* --- v9: Maschinen-Ansicht mit 5 Stufen, Leiste und Vergleich --- */
  document.querySelector('.navi-knopf[data-ansicht="maschinen"]').click();
  ok(document.getElementById('ansicht-maschinen').classList.contains('aktiv'), 'Maschinen-Ansicht wird aktiv');
  const maschinenText = document.getElementById('maschinenListe').textContent;
  ok(document.querySelectorAll('#maschinenListe .karte').length === 3, 'Maschinen-Ansicht zeigt 3 Maschinen-Karten');
  ok(document.querySelectorAll('#maschinenListe .stufen-leiste').length === 3, 'Jede Maschine hat eine Stufen-Leiste');
  ok(maschinenText.includes('Stufe 1 / 5'), 'Stufen-Anzeige zeigt „Stufe 1 / 5“ (v9)');
  ok(maschinenText.includes('Nächste Stufe 2'), 'Vorschau auf die nächste Stufe ist da');
  ok(maschinenText.includes('→'), 'Vergleich „alt → neu“ wird angezeigt');
  ok(maschinenText.includes('Listenpreis'), 'Anrechnungs-Hinweis (50 %) wird angezeigt');
  const traktorKnopf = document.querySelector('#maschinenListe [data-maschine="traktor"]');
  ok(!!traktorKnopf && traktorKnopf.disabled, 'Traktor-Stufe 2 auf Level 1 gesperrt (erst ab Level 2)');

  /* --- Welle 3: Statistik mit Schatz-Zähler & Erfolgen (Runde 3: 16 mit Riesenjäger) --- */
  document.querySelector('.navi-knopf[data-ansicht="statistik"]').click();
  ok(document.getElementById('statistikKarte').textContent.includes('Gefundene Schätze'), 'Statistik zeigt den Schatz-Zähler');
  ok(document.querySelectorAll('#erfolgeListe .erfolg').length === 21, 'Erfolgsliste hat jetzt 21 Erfolge (v14: + 5 Geheim-Erfolge) (waren: ' + document.querySelectorAll('#erfolgeListe .erfolg').length + ')');
  ok(document.querySelectorAll('#albumListe .album-chip').length === 18, 'Sammel-Album zeigt alle 18 Waren (Runde 2)');
  ok(!!document.getElementById('tonSchalter'), 'Einstellungen haben den Ton-Schalter (Runde 2)');
  ok(!!document.getElementById('vibrationSchalter'), 'Einstellungen haben den Vibrations-Schalter (Runde 2)');

  /* --- Welle 3: Zweiter Spielstand – Apfelbaum & Gewächshaus in der 2D-Ansicht --- */
  const spiel2 = L.neuesSpiel(jetzt0);
  spiel2.geldCent = 10000000;
  L.baumPflanzen(spiel2, 1, jetzt0 - 60 * 60 * 1000); // Baum vor 1 Std. gepflanzt → ausgewachsen, Äpfel reifen beim Laden
  spiel2.felder[1].zustand = 'wachsend'; // Feld 2: wachsender Weizen unter Glas
  spiel2.felder[1].pflanze = 'weizen';
  spiel2.felder[1].gesamtMs = L.PFLANZEN.weizen.wachstumMs;
  spiel2.felder[1].fortschrittMs = 30000;
  spiel2.felder[1].gewaechshaus = true;
  spiel2.felder[2].zustand = 'brach'; // Feld 3: frei (für die Kauf-Knöpfe im Menü)
  spiel2.felder[2].pflanze = null;
  spiel2.felder[2].gesamtMs = 0;
  const dom2 = new JSDOM(html, { url: 'https://farm.local/', runScripts: 'dangerously', pretendToBeVisual: true });
  const window2 = dom2.window;
  const document2 = window2.document;
  window2.HTMLCanvasElement.prototype.getContext = function () { return ersatzKontext(this); };
  window2.localStorage.setItem('chantis-farm-v1', L.exportieren(spiel2));
  window2.eval(logikCode);
  window2.eval(appCode);
  await warten(80);
  const lw2 = id => document2.querySelector('[data-leinwand="' + id + '"]');
  const eintrag2 = id => kontexte.get(lw2(id));
  const eb = eintrag2(1);
  ok(eb && eb.fillStyles.has('#6d4c33'), 'Apfelbaum: Stamm wird gezeichnet (braun)');
  ok(eb && eb.fillStyles.has('#4e7d32'), 'Apfelbaum: grüne Krone wird gezeichnet');
  ok(eb && eb.fillStyles.has('#d23c2a'), 'Apfelbaum: rote Äpfel in der Krone (erntereif)');
  const karte1Text = lw2(1).closest('.feld').textContent;
  ok(karte1Text.includes('Äpfel reif'), 'Baum-Karte meldet reife Äpfel');
  lw2(1).click();
  ok(!!document2.querySelector('#blattInhalt [data-aktion="aepfel-ernten"]'), 'Baum-Menü hat den „Äpfel ernten“-Knopf');
  ok(document2.getElementById('blattInhalt').textContent.includes('dauerhaft'), 'Baum-Menü weist auf die Dauerhaftigkeit hin');
  const eg = eintrag2(2);
  ok(eg && eg.fillStyles.has('rgba(179,229,252,0.20)'), 'Gewächshaus: Glasdach-Tönung wird über dem Feld gezeichnet');
  lw2(3).click();
  ok(!!document2.querySelector('#blattInhalt [data-aktion="baum"]'), 'Braches Feld: Menü bietet „Apfelbaum pflanzen“ an');
  ok(!!document2.querySelector('#blattInhalt [data-aktion="reben"]'), 'Braches Feld: Menü bietet „Weinreben pflanzen“ an (Runde 2)');
  ok(!!document2.querySelector('#blattInhalt [data-aktion="gewaechshaus"]'), 'Braches Feld: Menü bietet „Gewächshaus bauen“ an');
  window2.close();

  /* --- Runde 2: Dritter Spielstand – Weinreben in der 2D-Ansicht --- */
  const spiel3 = L.neuesSpiel(jetzt0);
  spiel3.geldCent = 10000000;
  L.rebenPflanzen(spiel3, 1, jetzt0 - 70 * 60 * 1000); // vor 70 Min. gepflanzt: ausgewachsen, Trauben reifen beim Laden
  const dom3 = new JSDOM(html, { url: 'https://farm.local/', runScripts: 'dangerously', pretendToBeVisual: true });
  const window3 = dom3.window;
  const document3 = window3.document;
  window3.HTMLCanvasElement.prototype.getContext = function () { return ersatzKontext(this); };
  window3.localStorage.setItem('chantis-farm-v1', L.exportieren(spiel3));
  window3.eval(logikCode);
  window3.eval(appCode);
  await warten(80);
  const lw3 = id => document3.querySelector('[data-leinwand="' + id + '"]');
  const eintrag3 = id => kontexte.get(lw3(id));
  const ereben = eintrag3(1);
  ok(ereben && ereben.fillStyles.has('#7b1fa2'), 'Weinreben: lila Trauben werden gezeichnet (erntereif)');
  ok(ereben && ereben.fillStyles.has('#5d4037'), 'Weinreben: Pfähle werden gezeichnet');
  ok(lw3(1).closest('.feld').textContent.includes('Trauben reif'), 'Reben-Karte meldet reife Trauben');
  lw3(1).click();
  ok(!!document3.querySelector('#blattInhalt [data-aktion="trauben-ernten"]'), 'Reben-Menü hat den „Trauben ernten“-Knopf');
  window3.close();

  /* --- v9: Vierter Spielstand – Maschinen auf Stufe 5 (Max-Anzeige + Präzisions-Saat) --- */
  const spiel4 = L.neuesSpiel(jetzt0);
  spiel4.geldCent = 100000000;
  spiel4.xp = L.xpSchwelle(9);
  spiel4.maschinen = { traktor: 5, saemaschine: 5, maehdrescher: 5 };
  const dom4 = new JSDOM(html, { url: 'https://farm.local/', runScripts: 'dangerously', pretendToBeVisual: true });
  const window4 = dom4.window;
  const document4 = window4.document;
  window4.HTMLCanvasElement.prototype.getContext = function () { return ersatzKontext(this); };
  window4.localStorage.setItem('chantis-farm-v1', L.exportieren(spiel4));
  window4.eval(logikCode);
  window4.eval(appCode);
  await warten(80);
  document4.querySelector('.navi-knopf[data-ansicht="maschinen"]').click();
  const maxText = document4.getElementById('maschinenListe').textContent;
  ok(maxText.includes('Stufe 5 / 5'), 'Max-Stand: Anzeige „Stufe 5 / 5“');
  ok(maxText.includes('Maximale Stufe erreicht'), 'Max-Stand: „Maximale Stufe erreicht“ wird gezeigt');
  ok(document4.querySelectorAll('#maschinenListe [data-maschine]').length === 0, 'Max-Stand: keine Upgrade-Knöpfe mehr');
  ok(maxText.includes('Präzisions-Saat'), 'Sämaschine Stufe 5 weist die Präzisions-Saat aus');
  ok(maxText.includes('Präzisions-Ernte'), 'Mähdrescher Stufe 5 weist die Präzisions-Ernte aus');
  // Sä-Menü auf dem gepflügten Feld 2: reduzierter Saat-Preis durch Präzisions-Saat
  document4.querySelector('[data-leinwand="2"]').click();
  const saatText = document4.getElementById('blattInhalt').textContent;
  ok(saatText.includes('−25 % Präzisions-Saat'), 'Sä-Menü zeigt den Präzisions-Saat-Rabatt');
  ok(saatText.includes('7,50'), 'Sä-Menü zeigt den reduzierten Weizen-Preis (7,50 €)');
  window4.close();

  /* --- Runde 3 (v10): Fünfter Spielstand – Glückstag, Qualität, Kalle, Helfer, Skins, Pass, Rekorde --- */
  const spiel5 = L.neuesSpiel(jetzt0);
  spiel5.geldCent = 10000000;
  spiel5.xp = L.xpSchwelle(6); // Level 6: Lisa-Karte sichtbar
  spiel5.lagerSilber.weizen = 4; // Qualitäts-Bestände für die Markt-Ansicht
  spiel5.lagerGold.weizen = 2;
  L.passInfo(spiel5, jetzt0); // Monats-Leiter anlegen …
  spiel5.hofpass.punkte = 20; // … und Stufe 1 erreichbar machen (Abhol-Knopf)
  const dom5 = new JSDOM(html, { url: 'https://farm.local/', runScripts: 'dangerously', pretendToBeVisual: true });
  const window5 = dom5.window;
  const document5 = window5.document;
  window5.HTMLCanvasElement.prototype.getContext = function () { return ersatzKontext(this); };
  window5.localStorage.setItem('chantis-farm-v1', L.exportieren(spiel5));
  window5.eval(logikCode);
  window5.eval(appCode);
  await warten(80);
  // Kopfzeile: Hof-Titel + Glückstag (Pakete 12 + 1)
  ok(document5.getElementById('hofTitel').textContent.includes('Kleinbauer'),
    'Kopfzeile zeigt den Hof-Titel (Neuling = Kleinbauer)');
  const glueckText = document5.getElementById('glueckAnzeige').textContent;
  ok(glueckText.includes('Funde') && glueckText.includes('Blattläuse'),
    'Kopfzeile zeigt den Glückstag mit Fund-/Schädlings-Chancen');
  // Felder-Ansicht: Ernte-Rennen-Karte (Paket 10)
  ok(document5.getElementById('hofExtras').textContent.includes('Ernte-Rennen'),
    'Felder-Ansicht hat die Ernte-Rennen-Karte');
  ok(!!document5.querySelector('#hofExtras [data-rennen-starten]'),
    'Rennen-Karte hat einen Start-Knopf (1× pro Tag)');
  // Markt: Qualitäts-Knöpfe + Kalle-Karte (Pakete 2 + 9)
  document5.querySelector('.navi-knopf[data-ansicht="markt"]').click();
  ok(!!document5.querySelector('#marktListe [data-verkauf-qualitaet="silber"][data-ware="weizen"]'),
    'Markt: eigener Silber-Verkaufs-Knopf für Weizen');
  ok(!!document5.querySelector('#marktListe [data-verkauf-qualitaet="gold"][data-ware="weizen"]'),
    'Markt: eigener Gold-Verkaufs-Knopf für Weizen');
  ok(document5.getElementById('marktListe').textContent.includes('Silber') &&
     document5.getElementById('marktListe').textContent.includes('Gold'),
    'Markt zeigt Silber-/Gold-Bestände als Chips');
  ok(document5.getElementById('kalleKarte').textContent.includes('Kalle'),
    'Markt hat die Händler-Kalle-Karte (Besuchstag oder Hinweis)');
  // Upgrades: Lisa-, Bello- und Deko-Karten (Pakete 8, 5, 7)
  document5.querySelector('.navi-knopf[data-ansicht="upgrades"]').click();
  ok(!!document5.querySelector('#upgradeListe [data-lisa]'), 'Upgrades: Lisa-Karte mit Anheuer-Knopf (ab Level 6)');
  ok(!!document5.querySelector('#upgradeListe [data-bello-kaufen]'), 'Upgrades: Bello-Karte mit Adoptions-Knopf');
  ok(document5.querySelectorAll('#upgradeListe [data-deko-kaufen]').length === 6,
    'Upgrades: Deko-Laden mit allen 6 Deko-Stücken');
  ok(document5.getElementById('upgradeListe').textContent.includes('kein Spielvorteil'),
    'Deko ist ehrlich als „Nur Deko – kein Spielvorteil" beschriftet');
  // Maschinen: Skin-Laden (Paket 7)
  document5.querySelector('.navi-knopf[data-ansicht="maschinen"]').click();
  ok(document5.querySelectorAll('#skinShop [data-skin-kaufen]').length >= 4,
    'Maschinen: Skin-Laden mit kaufbaren Lackierungen');
  ok(document5.getElementById('skinShop').textContent.includes('Stufe-5-Sonderlackierung'),
    'Skin-Laden vermerkt den Stufe-5-Sonderlack-Vorrang');
  ok(document5.getElementById('skinShop').textContent.includes('nur Hof-Pass Stufe 10'),
    'Gold-Lackierung ist als Hof-Pass-Stufe-10-Belohnung markiert');
  // Statistik: Hof-Pass + Rekord-Tafel (Pakete 11 + 12)
  document5.querySelector('.navi-knopf[data-ansicht="statistik"]').click();
  ok(document5.getElementById('ansicht-statistik').textContent.includes('Hof-Pass'),
    'Statistik zeigt den Hof-Pass');
  ok(document5.getElementById('passKarte').textContent.includes('Stufe 1') &&
     document5.getElementById('passKarte').textContent.includes('Stufe 10'),
    'Hof-Pass zeigt die 10-Stufen-Leiter');
  ok(document5.querySelectorAll('#passKarte [data-pass-stufe]').length >= 1,
    'Hof-Pass hat Abhol-Knöpfe an erreichten Stufen');
  ok(document5.getElementById('rekordKarte').textContent.includes('Größte Einzel-Ernte'),
    'Statistik zeigt die Rekord-Tafel');
  ok(document5.getElementById('ansicht-statistik').textContent.includes('Version 10'),
    'Rekord-Tafel vermerkt ehrlich: zählt erst ab Version 10');
  window5.close();

  /* --- v11: Sechster Spielstand – „Alles pflügen“ & „Alles säen“ mit Warteschlangen --- */
  const spiel6 = L.neuesSpiel(jetzt0);
  spiel6.geldCent = 10000000;
  L.feldKaufen(spiel6); // Feld 4 brach
  // Feld 1 pflügt schon (Traktor Stufe 1 belegt) → Feld 4 muss warten
  spiel6.felder[0].aktion = { typ: 'pfluegen', start: jetzt0 - 5000, ende: jetzt0 + 25000 };
  const dom6 = new JSDOM(html, { url: 'https://farm.local/', runScripts: 'dangerously', pretendToBeVisual: true });
  const window6 = dom6.window;
  const document6 = window6.document;
  window6.HTMLCanvasElement.prototype.getContext = function () { return ersatzKontext(this); };
  window6.localStorage.setItem('chantis-farm-v1', L.exportieren(spiel6));
  window6.eval(logikCode);
  window6.eval(appCode);
  await warten(80);
  const karte6 = id => document6.querySelector('[data-feld="' + id + '"]');
  ok(!document6.getElementById('allePfluegenKnopf').disabled, 'v11: „Alles pflügen“ aktiv (Feld 4 ist brach)');
  ok(!document6.getElementById('alleSaeenKnopf').disabled, 'v11: „Alles säen“ aktiv (Feld 2 ist gepflügt)');
  document6.getElementById('allePfluegenKnopf').click();
  await warten(60);
  ok(karte6(4).textContent.includes('Wartet aufs Pflügen'),
    'v11: Feld 4 zeigt „⏳ Wartet aufs Pflügen“ (Traktor ist belegt)');
  // Feld-Menü des wartenden Felds: Warteschlangen-Hinweis + Entfernen-Knopf
  karte6(4).click();
  await warten(60);
  ok(document6.getElementById('blattInhalt').textContent.includes('Warteschlange'),
    'v11: Feld-Menü erklärt die Warteschlange');
  const entfernenKnopf = document6.querySelector('#blattInhalt [data-aktion="warteschlange-entfernen"]');
  ok(!!entfernenKnopf, 'v11: Feld-Menü hat den Knopf „Aus Warteschlange nehmen“');
  entfernenKnopf.click();
  await warten(60);
  ok(!karte6(4).textContent.includes('Wartet aufs Pflügen'),
    'v11: Nach dem Entfernen ist die ⏳-Zeile weg');
  // „Alles säen“: Pflanzen-Auswahl → Bestätigung mit Zahlen → Start
  document6.getElementById('alleSaeenKnopf').click();
  await warten(60);
  ok(document6.querySelectorAll('#blattInhalt [data-alles-saat]').length === 10,
    'v11: „Alles säen“ öffnet die Pflanzen-Auswahl mit allen 10 Pflanzen');
  document6.querySelector('#blattInhalt [data-alles-saat="weizen"]').click();
  await warten(60);
  const bestaetigung = document6.getElementById('blattInhalt').textContent;
  ok(bestaetigung.includes('Felder, die besät werden') && bestaetigung.includes('1 von 1'),
    'v11: Bestätigung zeigt die Felder-Anzahl (1 von 1)');
  ok(bestaetigung.includes('Gesamtkosten') && bestaetigung.includes('10,00'),
    'v11: Bestätigung zeigt Gesamtkosten (10,00 € für 1 Feld Weizen)');
  const startKnopf = document6.querySelector('#blattInhalt [data-alles-saat-start]');
  ok(!!startKnopf, 'v11: Bestätigung hat den „Säen starten“-Knopf');
  startKnopf.click();
  await warten(80);
  ok(document6.getElementById('blattRuecken').classList.contains('versteckt'),
    'v11: Nach dem Start schließt sich das Blatt');
  ok(karte6(2).textContent.includes('Säen'),
    'v11: Feld 2 zeigt nach dem Start die laufende Sä-Aktion');
  window6.close();

  /* ================= v12: Marktreife (Onboarding, Einstellungen,
     Backups, Teilen, Install-Hinweis, Ladebildschirm) ================= */
  function baueDomV12(befuellen) {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const dom = new JSDOM(html, { url: 'https://farm.test/', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    const store = new Map();
    Object.defineProperty(w, 'localStorage', {
      value: {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: k => { store.delete(k); }
      }
    });
    befuellen(store);
    w.confirm = () => true;
    const dreiFehlt = html.includes("typeof THREE === 'undefined'");
    w.eval(fs.readFileSync(path.join(__dirname, '..', 'logik.js'), 'utf8'));
    if (!dreiFehlt) w.eval(fs.readFileSync(path.join(__dirname, '..', 'three.min.js'), 'utf8'));
    w.eval(fs.readFileSync(path.join(__dirname, '..', 'szene3d.js'), 'utf8'));
    w.eval(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'));
    return { window: w, document: w.document, store };
  }
  const gespeicherterStand = store => JSON.parse(store.get('chantis-farm-v1'));

  // --- Szenario 7: frischer Spielstand → Willkommen, Banner, Einstellungen ---
  {
    const seed = L.neuesSpiel(jetzt0);
    const d7 = baueDomV12(store => store.set('chantis-farm-v1', L.exportieren(seed)));
    const w7 = d7.window, doc7 = d7.document;
    await warten(750); // Ladebildschirm blendet nach 550 ms aus und wird entfernt
    ok(!doc7.getElementById('ladebildschirm'), 'v12: Ladebildschirm ist nach dem Start verschwunden');
    ok(!doc7.getElementById('willkommenRuecken').classList.contains('versteckt'),
      'v12: Willkommens-Karte erscheint beim allerersten Start');
    ok(!doc7.getElementById('installHinweis').classList.contains('versteckt'),
      'v12: Installations-Hinweis erscheint im Browser-Modus');
    doc7.getElementById('installOkKnopf').click();
    ok(doc7.getElementById('installHinweis').classList.contains('versteckt') &&
       d7.store.get('chantis-farm-install-weg') === '1',
      'v12: Installations-Hinweis lässt sich wegklicken und merkt sich das');
    doc7.getElementById('willkommenLosKnopf').click();
    ok(doc7.getElementById('willkommenRuecken').classList.contains('versteckt'),
      'v12: Willkommens-Karte schließt sich über „Los geht’s“');
    ok(gespeicherterStand(d7.store).einfuehrung.willkommenGezeigt === true,
      'v12: Willkommen als gezeigt gespeichert');
    const banner7 = doc7.getElementById('einfuehrungBanner');
    ok(!banner7.classList.contains('versteckt') && banner7.textContent.includes('Schritt 1 von 4'),
      'v12: Einführungs-Banner zeigt „Schritt 1 von 4“ über den Feldern');
    doc7.getElementById('einfuehrungSkipKnopf').click();
    ok(doc7.getElementById('einfuehrungBanner').classList.contains('versteckt') &&
       gespeicherterStand(d7.store).einfuehrung.aktiv === false,
      'v12: Einführung lässt sich über das Banner überspringen');

    // Einstellungen in der Statistik: Grafik-Modus + Animationen + Backups + Teilen
    doc7.querySelector('[data-ansicht="statistik"]').click();
    const grafik7 = doc7.getElementById('grafikAuswahl');
    grafik7.value = '2d';
    grafik7.dispatchEvent(new w7.Event('change', { bubbles: true }));
    ok(gespeicherterStand(d7.store).einstellungen.grafik === '2d',
      'v12: Grafik-Modus „2D“ wird gespeichert');
    ok(doc7.getElementById('szene3dWrap').classList.contains('versteckt'),
      'v12: Bei Grafik „2D“ bleibt die 3D-Ansicht aus');
    doc7.getElementById('animSchalter').click();
    ok(doc7.body.classList.contains('anim-reduziert') &&
       gespeicherterStand(d7.store).einstellungen.animationenReduziert === true,
      'v12: „Animationen reduzieren“ wirkt sofort und wird gespeichert');
    ok(doc7.getElementById('backupListe').textContent.includes('Wiederherstellen'),
      'v12: Sicherungen-Liste zeigt mindestens eine Sicherung mit Wiederherstellen-Knopf');
    ok(d7.store.has('chantis-farm-backups-v1'), 'v12: Auto-Backup-Schlüssel wurde angelegt');
    doc7.getElementById('teilenKnopf').click();
    const teilenFeld7 = doc7.getElementById('teilenFeld');
    ok(!teilenFeld7.classList.contains('versteckt') && teilenFeld7.value.includes('Chantis Farm'),
      'v12: Hof teilen füllt ohne Share-API das Textfeld (Fallback)');
    w7.close();
  }

  // --- Szenario 8: Haupt-Spielstand kaputt → jüngstes Backup wird geladen ---
  {
    const gut = L.neuesSpiel(jetzt0);
    gut.geldCent = 1234500;
    const backupJson = JSON.stringify([{ zeit: jetzt0 + 60000, daten: L.exportieren(gut) }]);
    const d8 = baueDomV12(store => {
      store.set('chantis-farm-v1', 'kaputt{{{kein-json');
      store.set('chantis-farm-backups-v1', backupJson);
    });
    const doc8 = d8.document;
    await warten(120);
    ok(doc8.getElementById('geldAnzeige').textContent.includes('12.345'),
      'v12: Kaputter Haupt-Stand → Geld aus der Sicherung wird geladen (12.345 €)');
    const feier8 = doc8.getElementById('feierKarte');
    ok(!feier8.classList.contains('versteckt') && feier8.textContent.includes('wiederhergestellt'),
      'v12: Wiederherstellungs-Meldung wird als Feier-Karte gezeigt');
    ok(JSON.parse(d8.store.get('chantis-farm-v1')).geldCent === 1234500,
      'v12: Wiederhergestellter Stand wird als neuer Haupt-Stand gespeichert');
    d8.window.close();
  }

  // --- Szenario 9 (v13): Auto-Nachsaat-Auswahl – Einstellungen pflegen,
  //     Maschinen-Ansicht zeigt dieselbe Auswahl an ---
  {
    const seed = L.neuesSpiel(jetzt0);
    seed.xp = L.xpSchwelle(5);        // Level 5: Kürbis ist wählbar
    seed.geldCent = 10000000;
    seed.maschinen.saemaschine = 3;   // Auto-Nachsaat aktiv
    const d9 = baueDomV12(store => store.set('chantis-farm-v1', L.exportieren(seed)));
    const doc9 = d9.document;
    await warten(120);
    const los9 = doc9.getElementById('willkommenLosKnopf');
    if (los9 && !doc9.getElementById('willkommenRuecken').classList.contains('versteckt')) los9.click();

    // Maschinen-Ansicht: Standard-Anzeige „Gleiche Pflanze“ + Einstellungs-Hinweis
    doc9.querySelector('[data-ansicht="maschinen"]').click();
    ok(doc9.getElementById('maschinenListe').textContent.includes('Auto-Nachsaat:'),
      'v13: Sämaschinen-Karte zeigt die Auto-Nachsaat-Auswahl an');
    ok(doc9.getElementById('maschinenListe').textContent.includes('Gleiche Pflanze'),
      'v13: Standard-Anzeige an der Sämaschine: „Gleiche Pflanze“');
    ok(doc9.getElementById('maschinenListe').textContent.includes('Einstellungen (Statistik-Ansicht)'),
      'v13: Sämaschinen-Karte verweist auf die Einstellungen');

    // Einstellungen: Bereich + Umschalter vorhanden, Liste im Standard-Modus zu
    doc9.querySelector('[data-ansicht="statistik"]').click();
    const nsEl = doc9.getElementById('autoNachsaatEinstellung');
    ok(!!nsEl && nsEl.textContent.includes('Auto-Nachsaat'),
      'v13: Einstellungen haben den Bereich „Auto-Nachsaat“');
    ok(!!nsEl.querySelector('[data-nachsaat-modus="gleiche"]') && !!nsEl.querySelector('[data-nachsaat-modus="fest"]'),
      'v13: Umschalter „Gleiche Pflanze“ / „Feste Pflanze“ ist da');
    ok(nsEl.querySelectorAll('[data-nachsaat-pflanze]').length === 0,
      'v13: Im Modus „gleiche“ ist die Pflanzen-Liste eingeklappt');

    // „Feste Pflanze“ antippen → Liste klappt auf (10 Pflanzen), Kürbis wählbar
    nsEl.querySelector('[data-nachsaat-modus="fest"]').click();
    await warten(30);
    const pflanzenKnoepfe = doc9.querySelectorAll('#autoNachsaatEinstellung [data-nachsaat-pflanze]');
    ok(pflanzenKnoepfe.length === 10, 'v13: Pflanzen-Auswahl zeigt alle 10 Pflanzen (waren: ' + pflanzenKnoepfe.length + ')');
    const kuerbisKnopf = doc9.querySelector('#autoNachsaatEinstellung [data-nachsaat-pflanze="kuerbis"]');
    ok(!!kuerbisKnopf && !kuerbisKnopf.disabled, 'v13: Kürbis ist auf Level 5 wählbar');
    kuerbisKnopf.click();
    await warten(30);
    const gespeichert9 = JSON.parse(d9.store.get('chantis-farm-v1'));
    ok(gespeichert9.einstellungen.autoNachsaat.modus === 'fest' &&
       gespeichert9.einstellungen.autoNachsaat.pflanze === 'kuerbis',
      'v13: Auswahl „fest: Kürbis“ wird gespeichert');
    ok(doc9.getElementById('autoNachsaatEinstellung').textContent.includes('Kürbis'),
      'v13: Einstellungen zeigen die gewählte Wunsch-Pflanze');

    // Maschinen-Ansicht stimmt mit der Einstellung überein
    doc9.querySelector('[data-ansicht="maschinen"]').click();
    ok(doc9.getElementById('maschinenListe').textContent.includes('Auto-Nachsaat:') &&
       doc9.getElementById('maschinenListe').textContent.includes('Kürbis'),
      'v13: Sämaschinen-Karte zeigt „Auto-Nachsaat: Kürbis“ – Anzeige = Einstellung');

    // Zurück auf „gleiche“ wird ebenfalls gespeichert
    doc9.querySelector('[data-ansicht="statistik"]').click();
    doc9.querySelector('#autoNachsaatEinstellung [data-nachsaat-modus="gleiche"]').click();
    await warten(30);
    const gespeichert9b = JSON.parse(d9.store.get('chantis-farm-v1'));
    ok(gespeichert9b.einstellungen.autoNachsaat.modus === 'gleiche',
      'v13: Zurück auf „gleiche“ wird gespeichert');
    d9.window.close();
  }

  // --- Szenario 10 (v13): gesperrte Pflanze ist sichtbar, aber nicht wählbar ---
  {
    const seed = L.neuesSpiel(jetzt0); // Level 1
    seed.maschinen.saemaschine = 3;
    const d10 = baueDomV12(store => store.set('chantis-farm-v1', L.exportieren(seed)));
    const doc10 = d10.document;
    await warten(120);
    const los10 = doc10.getElementById('willkommenLosKnopf');
    if (los10 && !doc10.getElementById('willkommenRuecken').classList.contains('versteckt')) los10.click();
    doc10.querySelector('[data-ansicht="statistik"]').click();
    doc10.querySelector('#autoNachsaatEinstellung [data-nachsaat-modus="fest"]').click();
    await warten(30);
    const kuerbis10 = doc10.querySelector('#autoNachsaatEinstellung [data-nachsaat-pflanze="kuerbis"]');
    ok(!!kuerbis10 && kuerbis10.disabled, 'v13: Kürbis ist auf Level 1 gesperrt (nicht wählbar)');
    ok(!!kuerbis10 && kuerbis10.textContent.includes('ab Level 5'),
      'v13: Gesperrte Pflanze ist als „ab Level 5“ markiert');
    const weizen10 = doc10.querySelector('#autoNachsaatEinstellung [data-nachsaat-pflanze="weizen"]');
    ok(!!weizen10 && !weizen10.disabled, 'v13: Weizen ist auf Level 1 wählbar');
    d10.window.close();
  }

  // --- Szenario 11 (v14): Ziel-Leiste, Startkarte, Theme, neue Bereiche ---
  {
    const seed = L.neuesSpiel(jetzt0);
    seed.xp = 100000; // Level 14
    seed.geldCent = 5000000;
    seed.maschinen.saemaschine = 3;
    seed.lager.weizen = 25;
    const d11 = baueDomV12(store => store.set('chantis-farm-v1', L.exportieren(seed)));
    const doc11 = d11.document;
    await warten(150);
    const los11 = doc11.getElementById('willkommenLosKnopf');
    if (los11 && !doc11.getElementById('willkommenRuecken').classList.contains('versteckt')) los11.click();
    // Ziel-Leiste (Paket 9)
    const leiste = doc11.getElementById('zielLeiste');
    ok(!!leiste, 'v14: Ziel-Leiste existiert im DOM');
    ok(!leiste.classList.contains('versteckt') && leiste.textContent.includes('🎯'), 'v14: Ziel-Leiste zeigt das nächste Ziel mit Prozent');
    // Startkarte (Paket 15)
    const karte = doc11.getElementById('startKarte');
    ok(!!karte && karte.textContent.includes('Dein Hof auf einen Blick'), 'v14: Startkarte wird in der Felder-Ansicht gerendert');
    ok(karte.textContent.includes('Tages-Verdienst'), 'v14: Startkarte zeigt den Tages-Verdienst');
    ok(karte.querySelectorAll('[data-ziel-ansicht]').length >= 1, 'v14: Startkarte hat Ziel-Knöpfe');
    // Feld-Menü: Automatik + Boden (Pakete 1 + 6)
    doc11.querySelector('#feldRaster [data-feld="2"]').click();
    await warten(30);
    const blatt = doc11.getElementById('blattInhalt');
    ok(blatt.textContent.includes('Feld-Automatik'), 'v14: Feld-Menü zeigt die Feld-Automatik');
    ok(blatt.textContent.includes('Bodenqualität'), 'v14: Feld-Menü zeigt die Bodenqualität');
    ok(!!blatt.querySelector('[data-automatik="an"]'), 'v14: Automatik-Einschalt-Knopf ist da (Level 14 + Sämaschine 3)');
    doc11.getElementById('blattSchliessen').click();
    // Markt: Auto-Verkauf-Auswahl (Paket 3)
    doc11.querySelector('[data-ansicht="markt"]').click();
    await warten(30);
    ok(!!doc11.querySelector('#marktListe [data-auto-verkauf="weizen"]'), 'v14: Markt zeigt die Auto-Verkauf-Auswahl je Ware');
    ok(doc11.getElementById('marktInfo').textContent.length > 0, 'v14: Markt-Info wird gerendert');
    // Upgrades: Tom, Forschung, Offline (Pakete 2, 5, 4)
    doc11.querySelector('[data-ansicht="upgrades"]').click();
    await warten(30);
    const upgrades = doc11.getElementById('upgradeListe');
    ok(upgrades.textContent.includes('Azubi Tom'), 'v14: Upgrades zeigen die Tom-Karte');
    ok(upgrades.textContent.includes('Hof-Labor'), 'v14: Upgrades zeigen den Forschungs-Bereich');
    ok(upgrades.textContent.includes('Offline-Ausbau'), 'v14: Upgrades zeigen die Offline-Karte');
    ok(upgrades.textContent.includes('Ernte-Chef') || upgrades.textContent.includes('Rolle'), 'v14: Karl-Karte zeigt die Rollen-Auswahl');
    // Statistik: Meilensteine, Prestige, Theme-Schalter (Pakete 11, 12, 15)
    doc11.querySelector('[data-ansicht="statistik"]').click();
    await warten(30);
    ok(doc11.getElementById('meilensteinListe').querySelectorAll('.erfolg').length === 30, 'v14: Meilenstein-Leiter zeigt 30 Stufen');
    ok(doc11.getElementById('prestigeKarte').textContent.includes('Hof übergeben'), 'v14: Prestige-Karte wird gerendert');
    const themeKnopf = doc11.getElementById('themeSchalter');
    ok(!!themeKnopf, 'v14: Theme-Schalter existiert');
    themeKnopf.click();
    await warten(30);
    ok(doc11.body.classList.contains('theme-tag'), 'v14: Theme „Tag-Hell“ wird angewendet');
    const gespeichert = JSON.parse(d11.store.get('chantis-farm-v1'));
    ok(gespeichert.einstellungen.theme === 'tag', 'v14: Theme-Auswahl wird gespeichert (persistiert)');
    themeKnopf.click();
    await warten(30);
    ok(!doc11.body.classList.contains('theme-tag'), 'v14: Theme lässt sich zurück auf Nacht-Grün schalten');
    // Ziel-Leiste ausblenden (Paket 9: in den Einstellungen ausblendbar)
    doc11.getElementById('zielLeisteSchalter').click();
    await warten(30);
    ok(doc11.getElementById('zielLeiste').classList.contains('versteckt'), 'v14: Ziel-Leiste lässt sich ausblenden');
    const gespeichert2 = JSON.parse(d11.store.get('chantis-farm-v1'));
    ok(gespeichert2.einstellungen.zielLeiste === false, 'v14: Ziel-Leisten-Schalter wird gespeichert');
    d11.window.close();
  }

  // --- Szenario 12 (v15): Hof-Betriebe – Nav (8 Punkte), Sperr-Vorschau,
  // Linien-Karten, Kauf-Mengen-Umschalter, Kauf, Zyklus-Start, Leiter ---
  {
    // (a) Freigeschaltet: Level 14 mit viel Geld
    const seed = L.neuesSpiel(jetzt0);
    seed.xp = 100000; // Level 14
    seed.geldCent = 50000000;
    const d12 = baueDomV12(store => store.set('chantis-farm-v1', L.exportieren(seed)));
    const doc12 = d12.document;
    await warten(150);
    const los12 = doc12.getElementById('willkommenLosKnopf');
    if (los12 && !doc12.getElementById('willkommenRuecken').classList.contains('versteckt')) los12.click();
    ok(doc12.querySelectorAll('.navi-knopf').length === 8, 'v15: Navigation hat 8 Punkte (Betriebe neu)');
    ok(!!doc12.querySelector('[data-ansicht="betriebe"]'), 'v15: Nav-Punkt „Betriebe“ existiert');
    ok(!!doc12.getElementById('ansicht-betriebe'), 'v15: Betriebe-Ansicht existiert im DOM');
    doc12.querySelector('[data-ansicht="betriebe"]').click();
    await warten(30);
    const inhalt = doc12.getElementById('betriebInhalt');
    ok(inhalt.textContent.includes('Betriebs-Shop'), 'v15: Betriebe-Ansicht zeigt den Betriebs-Shop');
    ok(inhalt.textContent.includes('Weizen-Betrieb') && inhalt.textContent.includes('Kürbis-Betrieb'), 'v15: Linien-Karten werden gerendert');
    ok(inhalt.textContent.includes('Genossenschafts-Vertrag'), 'v15: Shop zeigt die Betriebs-Upgrades');
    ok(!!inhalt.querySelector('[data-kaufmenge="10"]') && !!inhalt.querySelector('[data-kaufmenge="max"]'), 'v15: Kauf-Mengen-Umschalter (×1/×10/Max) ist da');
    // Umschalter auf ×10 → Kauf kauft 10 Weizen-Anlagen
    inhalt.querySelector('[data-kaufmenge="10"]').click();
    await warten(30);
    inhalt.querySelector('[data-betrieb-kaufen="weizen"]').click();
    await warten(30);
    const gespeichert12 = JSON.parse(d12.store.get('chantis-farm-v1'));
    ok(gespeichert12.betriebe.kaufMenge === 10, 'v15: Kauf-Menge ×10 wird gespeichert');
    ok(gespeichert12.betriebe.linien.weizen.anlagen === 10, 'v15: ×10-Kauf legt 10 Weizen-Anlagen an');
    ok(doc12.getElementById('betriebInhalt').textContent.includes('Ertrag ×2'), 'v15: Meilenstein-Abzeichen (10 Anlagen = Ertrag ×2) sichtbar');
    // Zyklus von Hand starten
    const startKnopf = doc12.querySelector('#betriebInhalt [data-betrieb-starten="weizen"]');
    ok(!!startKnopf, 'v15: Start-Knopf für den manuellen Zyklus ist da');
    startKnopf.click();
    await warten(30);
    const gespeichert12b = JSON.parse(d12.store.get('chantis-farm-v1'));
    ok(gespeichert12b.betriebe.linien.weizen.laeuftSeit > 0, 'v15: Zyklus läuft nach dem Tipp (Zeitstempel gesetzt)');
    // Leiter kaufen → Linie läuft automatisch
    doc12.querySelector('#betriebInhalt [data-leiter-kaufen="weizen"]').click();
    await warten(30);
    const gespeichert12c = JSON.parse(d12.store.get('chantis-farm-v1'));
    ok(gespeichert12c.betriebe.linien.weizen.leiter === true, 'v15: Leiter-Kauf wird gespeichert');
    ok(doc12.getElementById('betriebInhalt').textContent.includes('läuft automatisch'), 'v15: Karte zeigt „läuft automatisch“ mit Leiter');
    d12.window.close();

    // (b) Gesperrt: frischer Spielstand (Level 1) zeigt nur die Vorschau
    const seedLow = L.neuesSpiel(jetzt0);
    const d12b = baueDomV12(store => store.set('chantis-farm-v1', L.exportieren(seedLow)));
    const doc12b = d12b.document;
    await warten(150);
    const los12b = doc12b.getElementById('willkommenLosKnopf');
    if (los12b && !doc12b.getElementById('willkommenRuecken').classList.contains('versteckt')) los12b.click();
    doc12b.querySelector('[data-ansicht="betriebe"]').click();
    await warten(30);
    const inhaltLow = doc12b.getElementById('betriebInhalt');
    ok(inhaltLow.textContent.includes('🔒') && inhaltLow.textContent.includes('Level 6'), 'v15: Unter Level 6 zeigt die Ansicht die Sperr-Vorschau');
    ok(!inhaltLow.textContent.includes('Betriebs-Shop'), 'v15: Gesperrt kein Shop und keine Karten');
    d12b.window.close();
  }

  console.log('---');
  console.log(checks + ' Checks, ' + fehler + ' Fehler');
  window.close();
  process.exit(fehler ? 1 : 0);
})().catch(function (err) {
  console.log('FEHLER (Ausnahme): ' + (err && err.stack || err));
  process.exit(1);
});
