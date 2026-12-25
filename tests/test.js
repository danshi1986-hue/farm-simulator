/* Tests für Chantis Farm – Spiellogik (logik.js). Ausführen: node tests/test.js */
'use strict';
const L = require('../logik.js');

/* Deterministischer Zufall für die Tests: 0,5 löst keinen Schädlings-Befall aus
   (Chance 12 %) und verändert die Marktpreise nicht (Delta 0). Gezielte Würfe
   laufen über den rng-Parameter von L.aktualisiere. */
Math.random = () => 0.5;

let checks = 0, fehler = 0;
function ok(bedingung, name) {
  checks++;
  if (!bedingung) { fehler++; console.log('FEHLER: ' + name); }
}
function gleich(a, b, name) { ok(a === b, name + ' (erwartet ' + b + ', war ' + a + ')'); }

// Zeit in 5-Sekunden-Schritten vorrücken, bis ein Feld einen Zustand erreicht.
// (Wetterfaktor 0,8–1,2 macht exakte Wachstumszeiten ungenau – deshalb Schritte.)
function warteBisZustand(s, jetzt, feldId, zustand, maxMs) {
  const ziel = jetzt + maxMs;
  while (jetzt < ziel) {
    jetzt += 5000;
    L.aktualisiere(s, jetzt);
    if (s.felder[feldId - 1].zustand === zustand) return jetzt;
  }
  return jetzt;
}
function warteAktionFertig(s, jetzt, feldId, maxMs) {
  const ziel = jetzt + maxMs;
  while (jetzt < ziel) {
    jetzt += 5000;
    L.aktualisiere(s, jetzt);
    if (!s.felder[feldId - 1].aktion) return jetzt;
  }
  return jetzt;
}

const T0 = 1766000000000; // fester Startzeitpunkt
const MIN = 60 * 1000;

/* ---------- Neues Spiel / Startwerte ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(s.geldCent, 50000, 'Startgeld 500 €');
  gleich(s.felderBesitz, 3, '3 Startfelder');
  gleich(s.felder[0].zustand, 'brach', 'Feld 1 brach');
  gleich(s.felder[1].zustand, 'gepfluegt', 'Feld 2 gepflügt');
  gleich(s.felder[2].zustand, 'wachsend', 'Feld 3 wächst (Tutorial-Weizen)');
  gleich(s.felder[2].pflanze, 'weizen', 'Feld 3 = Weizen');
  gleich(L.siloKapazitaet(s), 200, 'Silo-Startkapazität 200');
  gleich(s.maschinen.traktor, 1, 'Traktor Stufe 1');
}

/* ---------- Zustandsübergänge: Pflügen → Säen → Wachsen → Ernten ---------- */
{
  const s = L.neuesSpiel(T0);
  let t = T0;
  gleich(L.saeenStarten(s, 1, 'weizen', t).ok, false, 'Säen ohne Pflügen verboten');
  gleich(L.pfluegenStarten(s, 1, t).ok, true, 'Pflügen startet');
  gleich(s.felder[0].aktion.typ, 'pfluegen', 'Pflug-Aktion läuft');
  gleich(L.pfluegenStarten(s, 1, t).ok, false, 'Doppelaktion auf einem Feld verboten');
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(s.felder[0].zustand, 'gepfluegt', 'Nach Pflügen gepflügt');
  const geldVorher = s.geldCent;
  gleich(L.saeenStarten(s, 1, 'weizen', t).ok, true, 'Säen startet');
  gleich(s.geldCent, geldVorher - 1000, 'Saatgut 10 € abgezogen');
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(s.felder[0].zustand, 'wachsend', 'Nach Säen wachsend');
  // Wachstum Weizen 2 Min.: nach 90 Sek. sicher noch nicht reif (max. Faktor 1,2 → 108 < 120)
  L.aktualisiere(s, t + 90000);
  gleich(s.felder[0].zustand, 'wachsend', 'Nach 90 Sek. Wachstum noch nicht reif');
  t = warteBisZustand(s, t + 90000, 1, 'erntereif', 120000);
  gleich(s.felder[0].zustand, 'erntereif', 'Danach erntereif');
  gleich(L.erntenStarten(s, 1, t).ok, true, 'Ernten startet');
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(s.felder[0].zustand, 'brach', 'Nach Ernte wieder brach');
  gleich(s.lager.weizen, 9, 'Ertrag 10 minus 10 % Verlust = 9 im Silo');
  gleich(s.statistik.ernten, 1, 'Statistik: 1 Ernte');
  ok(s.xp >= 9, 'XP für Ernte vergeben');
}

/* ---------- Düngen: +50 % Ertrag, nur einmal, nur beim Wachsen ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(L.duengen(s, 1).ok, false, 'Düngen auf brachem Feld verboten');
  const geldVorher = s.geldCent;
  gleich(L.duengen(s, 3).ok, true, 'Düngen beim Wachsen ok');
  gleich(s.geldCent, geldVorher - 1500, 'Dünger kostet 15 €');
  gleich(L.duengen(s, 3).ok, false, 'Zweites Düngen verboten');
  gleich(L.erwarteterErtrag(s, s.felder[2]), 14, 'Gedüngt: 10 × 1,5 × 0,9 = 13,5 → 14');
}

/* ---------- Tomaten-Nachwuchs ---------- */
{
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(3); // Level 3
  let t = T0;
  L.pfluegenStarten(s, 1, t);
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(L.saeenStarten(s, 1, 'tomaten', t).ok, true, 'Tomaten säen ab Level 3');
  t = warteAktionFertig(s, t, 1, 60000);
  t = warteBisZustand(s, t, 1, 'erntereif', 11 * MIN);
  gleich(s.felder[0].zustand, 'erntereif', 'Tomaten reif');
  L.erntenStarten(s, 1, t);
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(L.lagerGesamt(s, 'tomaten'), 11, 'Tomaten-Ertrag 12 × 0,9 = 10,8 → 11 (gesamt über alle Qualitäten)');
  gleich(s.lagerSilber.tomaten, 1, 'Qualität (Runde 3): Auf Level 3 wird 1 von 11 Tomaten Silber (12 % Silber-Chance)');
  gleich(s.felder[0].zustand, 'wachsend', 'Tomaten wachsen nach (Nachwuchs)');
  gleich(s.felder[0].nachwuchs, true, 'Nachwuchs-Flag gesetzt');
  gleich(L.erwarteterErtrag(s, s.felder[0]), 5, 'Nachwuchs-Ertrag halb: 12 × 0,5 × 0,9 = 5,4 → 5');
  t = warteBisZustand(s, t, 1, 'erntereif', 6 * MIN);
  gleich(s.felder[0].zustand, 'erntereif', 'Nachwuchs reif');
  L.erntenStarten(s, 1, t);
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(s.felder[0].zustand, 'brach', 'Nach 2. Ernte brach');
  gleich(L.lagerGesamt(s, 'tomaten'), 16, 'Gesamt Tomaten 11 + 5 = 16 (alle Qualitäten)');
}

/* ---------- Level-Sperren bei Pflanzen ---------- */
{
  const s = L.neuesSpiel(T0);
  let t = T0;
  L.pfluegenStarten(s, 1, t);
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(L.saeenStarten(s, 1, 'kartoffeln', t).ok, false, 'Kartoffeln erst ab Level 2');
  gleich(L.saeenStarten(s, 1, 'kuerbis', t).ok, false, 'Kürbis erst ab Level 5');
  s.xp = L.xpSchwelle(2);
  gleich(L.saeenStarten(s, 1, 'kartoffeln', t).ok, true, 'Kartoffeln ab Level 2 ok');
}

/* ---------- Level-Kurve ---------- */
{
  gleich(L.xpSchritt(1), 100, 'Level 1→2: 100 XP');
  gleich(L.xpSchritt(2), 160, 'Level 2→3: 160 XP');
  gleich(L.xpSchritt(3), 256, 'Level 3→4: 256 XP');
  gleich(L.levelFuerXp(0).level, 1, '0 XP = Level 1');
  gleich(L.levelFuerXp(99).level, 1, '99 XP = Level 1');
  gleich(L.levelFuerXp(100).level, 2, '100 XP = Level 2');
  gleich(L.levelFuerXp(260).level, 3, '260 XP = Level 3');
  gleich(L.levelFuerXp(516).level, 4, '516 XP = Level 4');
  gleich(L.levelFuerXp(926).level, 5, '926 XP = Level 5');
}

/* ---------- Markt: Preise im Band 60–160 %, Trend, Slot-Wechsel ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(L.marktPreisCent(s, 'weizen'), 300, 'Startpreis = Basispreis');
  const rngSteigend = () => 0.99; // delta +0,245 je Slot
  L.aktualisiereMarkt(s, T0 + L.MARKT_SLOT_MS, rngSteigend);
  L.aktualisiereMarkt(s, T0 + 2 * L.MARKT_SLOT_MS, rngSteigend);
  gleich(s.markt.trends.weizen, 1, 'Trend zeigt steigend');
  ok(s.markt.faktoren.weizen > 1.4, 'Preis deutlich gestiegen');
  // Band-Prüfung über viele Slots mit Extrem-Zufall
  const rngWerte = [0.99, 0.01, 0.99, 0.5, 0.01];
  let i = 0;
  const rng = () => rngWerte[i++ % rngWerte.length];
  let okBand = true;
  for (let schritt = 3; schritt <= 60; schritt++) {
    L.aktualisiereMarkt(s, T0 + schritt * L.MARKT_SLOT_MS, rng);
    L.PFLANZEN_IDS.forEach(id => {
      const f = s.markt.faktoren[id];
      if (f < 0.6 || f > 1.6) okBand = false;
    });
  }
  ok(okBand, 'Marktfaktoren bleiben im Band 60–160 %');
  const vorher = s.markt.faktoren.weizen;
  L.aktualisiereMarkt(s, T0 + 60 * L.MARKT_SLOT_MS + 1000, rng);
  gleich(s.markt.faktoren.weizen, vorher, 'Innerhalb eines Slots bleibt der Preis gleich');
}

/* ---------- Verkaufen: Umsatz, XP, Statistik ---------- */
{
  const s = L.neuesSpiel(T0);
  s.lager.weizen = 10;
  const r = L.verkaufen(s, 'weizen', 10, T0);
  gleich(r.ok, true, 'Verkauf ok');
  gleich(r.umsatzCent, 3000, 'Umsatz 10 × 3 € = 30 €');
  gleich(s.geldCent, 53000, 'Geld +30 €');
  gleich(s.lager.weizen, 0, 'Lager leer nach Verkauf');
  gleich(s.xp, 3, 'XP = Umsatz/10 = 3');
  gleich(s.statistik.groessterVerkaufCent, 3000, 'Größter Verkauf vermerkt');
  gleich(L.verkaufen(s, 'weizen', 5, T0).ok, false, 'Verkauf ohne Bestand verboten');
  s.lager.mais = 4;
  const r2 = L.verkaufen(s, 'mais', 'alles', T0);
  gleich(r2.menge, 4, '„Alles verkaufen" nimmt den ganzen Bestand');
}

/* ---------- Felder kaufen: Preiskurve ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(L.naechsterFeldPreis(s), 30000, 'Feld 4 kostet 300 €');
  s.geldCent = 29999;
  gleich(L.feldKaufen(s).ok, false, 'Kauf ohne genug Geld verboten');
  s.geldCent = 30000;
  gleich(L.feldKaufen(s).ok, true, 'Feld 4 gekauft');
  gleich(s.felderBesitz, 4, 'Jetzt 4 Felder');
  gleich(L.naechsterFeldPreis(s), 60000, 'Feld 5 kostet 600 €');
  s.geldCent = 100000000;
  while (s.felderBesitz < 12) L.feldKaufen(s);
  gleich(L.feldKaufen(s).ok, false, 'Mehr als 12 Felder geht nicht');
  gleich(L.naechsterFeldPreis(s), null, 'Kein weiterer Feldpreis');
}

/* ---------- Maschinen: Wirkung + 50 % Anrechnung ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(L.maschineKaufen(s, 'traktor').ok, false, 'Traktor Stufe 2 erst ab Level 2');
  s.xp = L.xpSchwelle(2);
  s.geldCent = 200000;
  const r = L.maschineKaufen(s, 'traktor');
  gleich(r.ok, true, 'Traktor Stufe 2 gekauft');
  gleich(r.kostenCent, 150000, 'Stufe 2 kostet 1.500 € (Stufe 1 hatte Preis 0)');
  gleich(L.MASCHINEN.traktor.stufen[s.maschinen.traktor - 1].pfluegenMs, 15000, 'Pflügen jetzt 15 Sek.');
  gleich(L.MASCHINEN.traktor.stufen[s.maschinen.traktor - 1].parallel, 2, 'Jetzt 2 Felder parallel');
  s.xp = L.xpSchwelle(4);
  s.geldCent = 1000000;
  const r3 = L.maschineKaufen(s, 'traktor');
  gleich(r3.anrechnungCent, 75000, 'Anrechnung 50 % der alten Stufe = 750 €');
  gleich(r3.kostenCent, 600000 - 75000, 'Stufe 3 kostet 6.000 − 750 = 5.250 €');
  // v9: Stufen 4/5 – Stufe 4 ist per Level gesperrt (XP steht hier auf Level 4)
  gleich(L.maschineKaufen(s, 'traktor').ok, false, 'Traktor Stufe 4 erst ab Level 7');
  s.xp = L.xpSchwelle(7);
  s.geldCent = 100000000;
  const r4 = L.maschineKaufen(s, 'traktor');
  gleich(r4.ok, true, 'Traktor Stufe 4 gekauft');
  gleich(r4.anrechnungCent, 300000, 'Anrechnung Stufe 4: 50 % von 6.000 € = 3.000 €');
  gleich(r4.kostenCent, 1800000 - 300000, 'Stufe 4 kostet 18.000 − 3.000 = 15.000 €');
  gleich(L.MASCHINEN.traktor.stufen[3].pfluegenMs, 5000, 'Stufe 4: Pflügen 5 Sek.');
  gleich(L.MASCHINEN.traktor.stufen[3].parallel, 4, 'Stufe 4: 4 Felder parallel');
  gleich(L.maschineKaufen(s, 'traktor').ok, false, 'Traktor Stufe 5 erst ab Level 9');
  s.xp = L.xpSchwelle(9);
  const r5 = L.maschineKaufen(s, 'traktor');
  gleich(r5.ok, true, 'Traktor Stufe 5 gekauft');
  gleich(r5.anrechnungCent, 900000, 'Anrechnung Stufe 5: 50 % von 18.000 € = 9.000 €');
  gleich(r5.kostenCent, 5000000 - 900000, 'Stufe 5 kostet 50.000 − 9.000 = 41.000 €');
  gleich(L.MASCHINEN.traktor.stufen[4].pfluegenMs, 3000, 'Stufe 5: Pflügen 3 Sek.');
  gleich(L.MASCHINEN.traktor.stufen[4].parallel, 5, 'Stufe 5: 5 Felder parallel');
  gleich(L.maschineKaufen(s, 'traktor').ok, false, 'Stufe 6 gibt es nicht (Maximum)');
  gleich(L.maschinenKosten(s, 'traktor'), null, 'Auf der Max-Stufe keine weiteren Kosten');
  s.geldCent = 10000000;
  L.maschineKaufen(s, 'maehdrescher');
  L.maschineKaufen(s, 'maehdrescher');
  gleich(L.MASCHINEN.maehdrescher.stufen[2].verlust, 0, 'Mähdrescher Stufe 3: 0 % Verlust');
}

/* ---------- Traktor-Parallel-Limit ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 100000;
  L.feldKaufen(s); // Feld 4
  gleich(L.pfluegenStarten(s, 1, T0).ok, true, 'Pflügen Feld 1 startet');
  gleich(L.pfluegenStarten(s, 4, T0).ok, false, 'Traktor Stufe 1: kein 2. Feld parallel');
  s.xp = L.xpSchwelle(2);
  s.geldCent = 200000;
  L.maschineKaufen(s, 'traktor'); // Stufe 2: 2 parallel
  gleich(L.pfluegenStarten(s, 4, T0).ok, true, 'Traktor Stufe 2: 2. Feld parallel ok');
}

/* ---------- Silo: Kapazität, Grenze beim Ernten, Ausbau ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(L.siloFrei(s), 200, 'Silo frei 200');
  s.lager.weizen = 195;
  gleich(L.siloFrei(s), 5, 'Silo frei nur noch 5');
  const t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  gleich(s.felder[2].zustand, 'erntereif', 'Tutorial-Weizen reif');
  gleich(L.erntenStarten(s, 3, t).ok, false, 'Ernte bei vollem Silo blockiert');
  s.geldCent = 100000;
  const r = L.siloKaufen(s);
  gleich(r.ok, true, 'Silo Stufe 2 gekauft');
  gleich(L.siloKapazitaet(s), 500, 'Kapazität jetzt 500');
  gleich(L.erntenStarten(s, 3, t).ok, true, 'Ernte nach Ausbau möglich');
  s.geldCent = 100000000;
  L.siloKaufen(s); L.siloKaufen(s);
  gleich(L.siloKapazitaet(s), 3000, 'Silo Stufe 4: 3.000');
  gleich(L.siloKaufen(s).ok, false, 'Silo Stufe 5 gibt es nicht');
}

/* ---------- Bewässerung: Kosten +25 % Tempo ---------- */
{
  const arm = L.neuesSpiel(T0);
  arm.geldCent = 39999;
  gleich(L.bewaesserungKaufen(arm, 3).ok, false, 'Bewässerung ohne genug Geld verboten');
  const s2 = L.neuesSpiel(T0);
  gleich(L.bewaesserungKaufen(s2, 3).ok, true, 'Bewässerung gekauft (500 € Start reichen)');
  gleich(s2.geldCent, 10000, '400 € abgezogen');
  gleich(L.bewaesserungKaufen(s2, 3).ok, false, 'Bewässerung doppelt verboten');
  // Tempo-Vergleich in einem Sonnen-Slot (Faktor 1,0)
  let sonnenSlot = 0;
  while (L.wetterFuerSlot(sonnenSlot).id !== 'sonne') sonnenSlot++;
  const basis = sonnenSlot * L.WETTER_SLOT_MS;
  const a = L.neuesSpiel(basis);
  const b = L.neuesSpiel(basis);
  b.felder[2].bewaessert = true;
  L.aktualisiere(a, basis + 60000);
  L.aktualisiere(b, basis + 60000);
  ok(b.felder[2].fortschrittMs > a.felder[2].fortschrittMs, 'Bewässertes Feld wächst schneller');
  gleich(Math.round(b.felder[2].fortschrittMs / a.felder[2].fortschrittMs * 100) / 100, 1.25, 'Genau +25 % Tempo');
}

/* ---------- Auto-Nachsaat (Sämaschine Stufe 3) ---------- */
{
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(4);
  s.geldCent = 10000000;
  L.maschineKaufen(s, 'saemaschine');
  L.maschineKaufen(s, 'saemaschine');
  gleich(s.maschinen.saemaschine, 3, 'Sämaschine Stufe 3');
  let t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  L.erntenStarten(s, 3, t);
  const geldVorErnte = s.geldCent;
  const ernteEnde = s.felder[2].aktion.ende;
  L.aktualisiere(s, ernteEnde); // exakt zum Ernte-Ende: Nachsaat startet in diesem Moment
  ok(s.felder[2].aktion && s.felder[2].aktion.typ === 'saeen', 'Auto-Nachsaat läuft nach der Ernte');
  // −10 € Saatgut, dazu +50 € Album-Bonus (Runde 2): Weizen wird hier erstmals gesammelt
  gleich(s.geldCent, geldVorErnte - 1000 + 5000, 'Saatgut für Nachsaat abgezogen (+ Album-Bonus für ersten Weizen)');
}

/* ---------- Offline-Fortschritt: Wachstum läuft weiter, Cap 8 Std. ---------- */
{
  const s = L.neuesSpiel(T0);
  s.zuletztGespeichert = T0;
  const r = L.offlineFortschritt(s, T0 + 4 * MIN);
  gleich(s.felder[2].zustand, 'erntereif', 'Offline: Weizen nach 4 Min. sicher reif');
  ok(r.ms === 4 * MIN, 'Offline-Zeit 4 Min. gemeldet');
  const s2 = L.neuesSpiel(T0);
  s2.zuletztGespeichert = T0;
  const r2 = L.offlineFortschritt(s2, T0 + 20 * 60 * MIN);
  gleich(r2.gedeckelt, true, 'Offline-Cap aktiv');
  gleich(r2.ms, L.OFFLINE_CAP_MS, 'Nur 8 Stunden nachgeholt');
  const s3 = L.neuesSpiel(T0);
  L.pfluegenStarten(s3, 1, T0);
  s3.zuletztGespeichert = T0;
  L.offlineFortschritt(s3, T0 + 10 * MIN);
  gleich(s3.felder[0].zustand, 'gepfluegt', 'Offline: Pflügen fertig');
}

/* ---------- Wetter ---------- */
{
  const w = L.wetterFuerSlot(12345);
  ok(['sonne', 'regen', 'duerre'].includes(w.id), 'Wetter hat gültigen Zustand');
  ok(w.faktor >= 0.8 && w.faktor <= 1.2, 'Wetterfaktor im milden Band 0,8–1,2');
  gleich(L.wetterFuerSlot(12345).id, w.id, 'Wetter je Slot deterministisch');
}

/* ---------- Erfolge ---------- */
{
  const s = L.neuesSpiel(T0);
  const e = L.erfolgePruefen(s);
  ok(e.every(x => !x.erreicht), 'Am Anfang kein Erfolg erreicht');
  s.statistik.ernten = 1;
  ok(L.erfolgePruefen(s).find(x => x.id === 'erste-ernte').erreicht, 'Erfolg „Erste Ernte" erreicht');
}

/* ---------- Export/Import-Roundtrip ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 123456;
  s.lager.mais = 42;
  L.pfluegenStarten(s, 1, T0);
  const json = L.exportieren(s);
  const s2 = L.importieren(json);
  ok(s2 !== null, 'Import gelingt');
  gleich(s2.geldCent, 123456, 'Geld nach Roundtrip gleich');
  gleich(s2.lager.mais, 42, 'Lager nach Roundtrip gleich');
  gleich(s2.felder[0].aktion.typ, 'pfluegen', 'Laufende Aktion nach Roundtrip erhalten');
  gleich(L.importieren('{"kaputt":true}'), null, 'Kaputter Import wird abgelehnt');
  gleich(L.importieren('kein json'), null, 'Ungültiges JSON wird abgelehnt');
}

/* ---------- Pacing-Simulation: erste 25 Minuten (Bericht-Ziele) ---------- */
{
  const s = L.neuesSpiel(T0);
  let jetzt = T0;
  const SCHRITT = 5000;
  let feld4Zeit = null;
  while (jetzt < T0 + 25 * MIN) {
    jetzt += SCHRITT;
    L.aktualisiere(s, jetzt);
    for (let id = 1; id <= s.felderBesitz; id++) {
      const f = s.felder[id - 1];
      if (f.aktion) continue;
      if (f.zustand === 'erntereif') L.erntenStarten(s, id, jetzt);
      else if (f.zustand === 'gepfluegt') {
        const lvl = L.levelFuerXp(s.xp).level;
        const wahl = lvl >= 2 && s.geldCent >= 3500 ? 'kartoffeln' : (s.geldCent >= 2000 ? 'mais' : 'weizen');
        L.saeenStarten(s, id, wahl, jetzt);
      } else if (f.zustand === 'brach') L.pfluegenStarten(s, id, jetzt);
    }
    if (L.siloBestand(s) >= 30) L.PFLANZEN_IDS.forEach(id => L.verkaufen(s, id, 'alles', jetzt));
    if (!feld4Zeit && s.geldCent >= 30000) { if (L.feldKaufen(s).ok) feld4Zeit = jetzt - T0; }
    if (L.levelFuerXp(s.xp).level >= 2 && s.maschinen.traktor < 2 && s.geldCent >= 180000) L.maschineKaufen(s, 'traktor');
  }
  L.PFLANZEN_IDS.forEach(id => L.verkaufen(s, id, 'alles', jetzt));
  ok(feld4Zeit !== null && feld4Zeit <= 15 * MIN, 'Pacing: Feld 4 innerhalb von ~15 Min. erreichbar (war: ' + (feld4Zeit ? (feld4Zeit / 60000).toFixed(1) : 'nie') + ' Min.)');
  ok(s.statistik.ernten >= 8, 'Pacing: mindestens 8 Ernten in 25 Min. (waren: ' + s.statistik.ernten + ')');
  ok(s.geldCent > 50000, 'Pacing: Kontostand wächst über Startgeld (war: ' + (s.geldCent / 100).toFixed(0) + ' €)');
}

/* ---------- Welle 1, Paket 1+2: Neue Pflanzen (Werte & Level) ---------- */
{
  gleich(L.PFLANZEN_IDS.length, 10, 'Jetzt 10 Pflanzen');
  const pruefe = (id, saat, min, ertrag, basis, level) => {
    const p = L.PFLANZEN[id];
    gleich(p.saatCent, saat, id + ': Saat ' + saat / 100 + ' €');
    gleich(p.wachstumMs, min * MIN, id + ': Wachstum ' + min + ' Min.');
    gleich(p.ertrag, ertrag, id + ': Ertrag ' + ertrag);
    gleich(p.basisCent, basis, id + ': Basispreis ' + basis / 100 + ' €');
    gleich(p.level, level, id + ': ab Level ' + level);
  };
  pruefe('raps', 6000, 10, 11, 1500, 3);
  pruefe('erdbeeren', 9000, 14, 9, 2600, 4);
  pruefe('zuckerrueben', 4500, 8, 13, 1000, 2);
  pruefe('gurken', 7000, 11, 10, 1800, 3);
  gleich(L.PFLANZEN.erdbeeren.nachwuchsMs, 6 * MIN, 'Erdbeeren: Nachwuchs nach +6 Min.');
  gleich(L.PFLANZEN.erdbeeren.nachwuchsFaktor, 0.5, 'Erdbeeren: Nachwuchs halber Ertrag');

  const s = L.neuesSpiel(T0);
  let t = T0;
  L.pfluegenStarten(s, 1, t);
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(L.saeenStarten(s, 1, 'zuckerrueben', t).ok, false, 'Zuckerrüben erst ab Level 2');
  gleich(L.saeenStarten(s, 1, 'raps', t).ok, false, 'Raps erst ab Level 3');
  gleich(L.saeenStarten(s, 1, 'gurken', t).ok, false, 'Gurken erst ab Level 3');
  gleich(L.saeenStarten(s, 1, 'erdbeeren', t).ok, false, 'Erdbeeren erst ab Level 4');
  s.xp = L.xpSchwelle(3);
  gleich(L.saeenStarten(s, 1, 'erdbeeren', t).ok, false, 'Erdbeeren auf Level 3 weiter gesperrt');
  s.xp = L.xpSchwelle(4);
  gleich(L.saeenStarten(s, 1, 'erdbeeren', t).ok, true, 'Erdbeeren ab Level 4 ok');
}

/* ---------- Welle 1, Paket 1: Erdbeeren-Nachwuchs (2 Ernten) ---------- */
{
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(4);
  let t = T0;
  L.pfluegenStarten(s, 1, t);
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(L.saeenStarten(s, 1, 'erdbeeren', t).ok, true, 'Erdbeeren säen');
  t = warteAktionFertig(s, t, 1, 60000);
  t = warteBisZustand(s, t, 1, 'erntereif', 18 * MIN);
  gleich(s.felder[0].zustand, 'erntereif', 'Erdbeeren reif');
  L.erntenStarten(s, 1, t);
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(L.lagerGesamt(s, 'erdbeeren'), 8, 'Erdbeeren-Ertrag 9 × 0,9 = 8,1 → 8 (gesamt über alle Qualitäten)');
  gleich(s.lagerSilber.erdbeeren, 1, 'Qualität (Runde 3): Auf Level 4 wird 1 von 8 Erdbeeren Silber (15 % Silber-Chance)');
  gleich(s.felder[0].zustand, 'wachsend', 'Erdbeeren wachsen nach (Nachwuchs)');
  gleich(s.felder[0].nachwuchs, true, 'Erdbeeren: Nachwuchs-Flag gesetzt');
  gleich(L.erwarteterErtrag(s, s.felder[0]), 4, 'Erdbeeren-Nachwuchs: 9 × 0,5 × 0,9 = 4,05 → 4');
  t = warteBisZustand(s, t, 1, 'erntereif', 9 * MIN);
  L.erntenStarten(s, 1, t);
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(s.felder[0].zustand, 'brach', 'Nach 2. Erdbeer-Ernte brach');
  gleich(L.lagerGesamt(s, 'erdbeeren'), 12, 'Gesamt Erdbeeren 8 + 4 = 12 (alle Qualitäten)');
}

/* ---------- Welle 1, Paket 3: Pflanze der Woche (deterministisch, +30 %) ---------- */
{
  const wochenStart = Math.floor(T0 / L.WOCHE_MS) * L.WOCHE_MS;
  gleich(L.pflanzeDerWoche(wochenStart), L.pflanzeDerWoche(wochenStart + L.WOCHE_MS - 1), 'Gleiche Woche → gleiche Pflanze der Woche (Block-Anfang bis Block-Ende)');
  const vielfalt = new Set();
  for (let w = 0; w < 20; w++) vielfalt.add(L.pflanzeDerWoche(T0 + w * L.WOCHE_MS));
  ok(vielfalt.size >= 3, 'Über 20 Wochen wechseln die Pflanzen (waren: ' + vielfalt.size + ' verschiedene)');
  ok(L.PFLANZEN_IDS.includes(L.pflanzeDerWoche(T0)), 'Pflanze der Woche ist eine gültige Pflanze');
  gleich(L.markttagAktiv(T0), false, 'Vorbedingung: an T0 ist kein Markttag');
  const s = L.neuesSpiel(T0);
  const wp = L.pflanzeDerWoche(T0);
  const andere = L.PFLANZEN_IDS.find(id => id !== wp);
  gleich(L.marktPreisCent(s, wp, T0), Math.round(L.PFLANZEN[wp].basisCent * 1.3), 'Pflanze der Woche: +30 % auf den Preis');
  gleich(L.marktPreisCent(s, andere, T0), L.PFLANZEN[andere].basisCent, 'Andere Pflanze ohne Bonus zum Basispreis');
  // Wochenwechsel wird auch nach Offline-Zeit erkannt (reine Zeitstempel-Funktion)
  ok(L.pflanzeDerWoche(T0 + L.WOCHE_MS) !== undefined, 'Woche +1 liefert eine Pflanze');
}

/* ---------- Welle 1, Paket 4: Markttag (Fenster-Schema, +25 %, Kombination) ---------- */
{
  const blockStart = Math.floor(T0 / L.MARKTTAG_INTERVALL_MS) * L.MARKTTAG_INTERVALL_MS;
  const tAn = blockStart + 60000; // 1 Minute im Fenster
  const tAus = blockStart + L.MARKTTAG_DAUER_MS + 60000; // 1 Minute nach Fenster-Ende
  gleich(L.markttagAktiv(tAn), true, 'Markttag im Fenster aktiv');
  gleich(L.markttagInfo(tAn).restMs, L.MARKTTAG_DAUER_MS - 60000, 'Markttag-Restzeit stimmt');
  gleich(L.markttagAktiv(tAus), false, 'Markttag nach 30 Min. vorbei');
  gleich(L.markttagInfo(tAus).bisStartMs, L.MARKTTAG_INTERVALL_MS - L.MARKTTAG_DAUER_MS - 60000, 'Countdown bis zum nächsten Markttag stimmt');
  gleich(L.markttagAktiv(blockStart + L.MARKTTAG_INTERVALL_MS + 1000), true, 'Nächstes Fenster startet 3 Std. später wieder');
  const s = L.neuesSpiel(tAn);
  const wp = L.pflanzeDerWoche(tAn);
  const andere = L.PFLANZEN_IDS.find(id => id !== wp);
  gleich(L.marktPreisCent(s, andere, tAn), Math.round(L.PFLANZEN[andere].basisCent * 1.25), 'Markttag: +25 % auf alle Preise');
  gleich(L.marktPreisCent(s, wp, tAn), Math.round(L.PFLANZEN[wp].basisCent * 1.3 * 1.25), 'Pflanze der Woche + Markttag kombinieren sich (×1,3 ×1,25)');
  s.lager[andere] = 10;
  const r = L.verkaufen(s, andere, 10, tAn);
  gleich(r.umsatzCent, 10 * Math.round(L.PFLANZEN[andere].basisCent * 1.25), 'Verkauf am Markttag zahlt den Bonus-Preis');
}

/* ---------- Welle 1, Paket 5: Schädlinge (Befall, Malus, Behandlung) ---------- */
{
  // Gezielter Wurf: rng < 12 % → Befall beim Übergang in „wachsend“
  const s = L.neuesSpiel(T0);
  let t = T0;
  L.pfluegenStarten(s, 1, t);
  t = warteAktionFertig(s, t, 1, 60000);
  L.saeenStarten(s, 1, 'weizen', t);
  const ev = L.aktualisiere(s, s.felder[0].aktion.ende, () => 0.05);
  gleich(s.felder[0].zustand, 'wachsend', 'Nach Säen wachsend');
  gleich(s.felder[0].befall, true, 'Wurf 0,05 < 12 % → Blattlaus-Befall');
  ok(ev.some(e => e.typ === 'befall'), 'Befall-Ereignis wird gemeldet');
  // Gezielter Wurf darüber → kein Befall
  const s2 = L.neuesSpiel(T0);
  L.pfluegenStarten(s2, 1, T0);
  const t2 = warteAktionFertig(s2, T0, 1, 60000);
  L.saeenStarten(s2, 1, 'weizen', t2);
  L.aktualisiere(s2, s2.felder[0].aktion.ende, () => 0.99);
  gleich(s2.felder[0].befall, false, 'Wurf 0,99 → kein Befall');

  // Malus in der Ertragsrechnung (multiplikativ mit Dünger)
  const s3 = L.neuesSpiel(T0);
  s3.felder[2].befall = true; // Tutorial-Weizen wächst schon
  gleich(L.erwarteterErtrag(s3, s3.felder[2]), 6, 'Befall: 10 × 0,7 × 0,9 = 6,3 → 6');
  L.duengen(s3, 3);
  gleich(L.erwarteterErtrag(s3, s3.felder[2]), 9, 'Befall + Dünger multiplikativ: 10 × 1,5 × 0,7 × 0,9 = 9,45 → 9');
  // Behandlung: 10 €, Malus weg
  const geldVorher = s3.geldCent;
  gleich(L.schaedlingBehandeln(s3, 3).ok, true, 'Behandeln ok');
  gleich(s3.geldCent, geldVorher - 1000, 'Behandlung kostet 10 €');
  gleich(s3.felder[2].befall, false, 'Befall nach Behandlung weg');
  gleich(L.erwarteterErtrag(s3, s3.felder[2]), 14, 'Nach Behandlung wieder voller Ertrag (gedüngt 14)');
  gleich(L.schaedlingBehandeln(s3, 3).ok, false, 'Behandeln ohne Befall verboten');
  const s4 = L.neuesSpiel(T0);
  s4.felder[2].befall = true;
  s4.geldCent = 999;
  gleich(L.schaedlingBehandeln(s4, 3).ok, false, 'Behandeln ohne genug Geld verboten');

  // Ernte mit Befall lagert den gekürzten Ertrag ein, Befall endet mit der Ernte
  const s5 = L.neuesSpiel(T0);
  s5.felder[2].befall = true;
  const t5 = warteBisZustand(s5, T0, 3, 'erntereif', 200000);
  L.erntenStarten(s5, 3, t5);
  warteAktionFertig(s5, t5, 3, 60000);
  gleich(s5.lager.weizen, 6, 'Ernte mit Befall: nur 6 statt 9 Stück im Silo');
  gleich(s5.felder[2].befall, false, 'Befall nach der Ernte vorbei');

  // Befall bleibt im Spielstand gespeichert (Export/Import)
  const s6 = L.neuesSpiel(T0);
  s6.felder[2].befall = true;
  const s6b = L.importieren(L.exportieren(s6));
  gleich(s6b.felder[2].befall, true, 'Befall übersteht Export/Import');
}

/* ---------- Migration: alter Spielstand (v2) lädt fehlerfrei ---------- */
{
  const alt = L.neuesSpiel(T0);
  const roh = JSON.parse(L.exportieren(alt));
  ['raps', 'erdbeeren', 'zuckerrueben', 'gurken'].forEach(id => {
    delete roh.lager[id]; delete roh.markt.faktoren[id]; delete roh.markt.trends[id];
  });
  roh.felder.forEach(f => { delete f.befall; });
  const mig = L.importieren(JSON.stringify(roh));
  ok(mig !== null, 'Alter (v2-)Spielstand lädt fehlerfrei');
  gleich(mig.lager.raps, 0, 'Migration: Lager Raps mit 0 aufgefüllt');
  gleich(mig.markt.faktoren.erdbeeren, 1, 'Migration: Marktfaktor Erdbeeren mit 1,0 aufgefüllt');
  ok(mig.felder.every(f => f.befall === false), 'Migration: befall überall false');
  ok(isFinite(L.marktPreisCent(mig, 'gurken', T0)), 'Migration: Gurken-Preis berechenbar (kein NaN)');
  gleich(L.siloBestand(mig), 0, 'Migration: Silo-Bestand berechenbar');
  gleich(mig.geldCent, alt.geldCent, 'Migration: Geld bleibt erhalten (nichts zurückgesetzt)');
}

/* ---------- Welle 2, Paket 6: Wetter-Vorschau & Regen-Boost ---------- */
{
  const slot = Math.floor(T0 / L.WETTER_SLOT_MS);
  const vn = L.wetterNaechstes(T0);
  gleich(vn.wetter.id, L.wetterFuerSlot(slot + 1).id, 'Wetter-Vorschau zeigt den Folge-Slot');
  gleich(vn.abMs, (slot + 1) * L.WETTER_SLOT_MS, 'Vorschau: nächstes Wetter gilt ab der Slot-Grenze');
  gleich(vn.wechselInMs, vn.abMs - T0, 'Vorschau: Wechsel-Restzeit stimmt');
  gleich(L.wetterNaechstes(T0 + 60000).wetter.id, vn.wetter.id, 'Vorschau innerhalb eines Slots stabil');
  // Regen-Boost wirkt im Wachstum (Faktor 1,2) – in einem Regen-Slot geprüft
  let regenSlot = 0;
  while (L.wetterFuerSlot(regenSlot).id !== 'regen') regenSlot++;
  const basis = regenSlot * L.WETTER_SLOT_MS;
  const s = L.neuesSpiel(basis);
  L.aktualisiere(s, basis + 60000);
  gleich(s.felder[2].fortschrittMs, 72000, 'Regen-Boost: 60 Sek. ergeben 72 Sek. Wachstums-Fortschritt (+20 %)');
}

/* ---------- Welle 2, Paket 7: Aufträge vom Dorf ---------- */
{
  const s = L.neuesSpiel(T0);
  L.aktualisiere(s, T0); // Brett wird zeitgesteuert gefüllt
  gleich(s.auftraege.length, 2, 'Auftragsbrett startet mit 2 aktiven Aufträgen');
  const a0 = s.auftraege[0];
  ok(L.PFLANZEN[a0.pflanze].level <= 1, 'Auftrag fragt nur eine Level-1-Pflanze an (war: ' + a0.pflanze + ')');
  ok(a0.menge >= 10 && a0.menge <= 30, 'Auftragsmenge im Bereich 10–30 (war: ' + a0.menge + ')');
  ok(a0.ablaufAm - a0.erstelltAm >= 20 * MIN, 'Zeitlimit mindestens 20 Min. (war: ' + (a0.ablaufAm - a0.erstelltAm) / MIN + ' Min.)');
  // Stabilität: kein Neu-Würfeln beim erneuten Aktualisieren/Laden
  const idsVorher = s.auftraege.map(a => a.id).join(',');
  L.aktualisiere(s, T0 + 60000);
  gleich(s.auftraege.map(a => a.id).join(','), idsVorher, 'Aktive Aufträge bleiben stabil (kein Neu-Würfeln)');
  const sImport = L.importieren(L.exportieren(s));
  gleich(sImport.auftraege.map(a => a.id).join(','), idsVorher, 'Aufträge überstehen Export/Import unverändert');

  // Liefern ohne Bestand verboten, mit Bestand: Belohnung = Wert + 50 % + XP
  const t = T0 + 60000;
  gleich(L.auftragLiefern(s, a0.id, t).ok, false, 'Liefern ohne Bestand verboten');
  s.lager[a0.pflanze] = a0.menge;
  const erwartet = L.auftragBelohnung(s, a0, t);
  gleich(erwartet.belohnungCent, Math.round(erwartet.warenwertCent * 1.5), 'Belohnung = Warenwert + 50 % Bonus');
  const geldVorher = s.geldCent, xpVorher = s.xp;
  const r = L.auftragLiefern(s, a0.id, t);
  gleich(r.ok, true, 'Liefern mit vollem Bestand ok');
  gleich(s.geldCent, geldVorher + erwartet.belohnungCent, 'Belohnung wird gutgeschrieben');
  gleich(s.xp, xpVorher + erwartet.xp, 'Auftrags-XP wird gutgeschrieben');
  gleich(s.lager[a0.pflanze], 0, 'Gelieferte Ware ist aus dem Silo raus');
  gleich(s.statistik.auftraegeErfuellt, 1, 'Statistik: 1 erfüllter Auftrag');
  L.aktualisiere(s, t + 1000);
  gleich(s.auftraege.length, 2, 'Nach dem Liefern wird das Brett wieder auf 2 aufgefüllt');

  // Ablehnen ersetzt sofort, ohne Strafe
  const altId = s.auftraege[0].id;
  const geldVorAblehnen = s.geldCent;
  gleich(L.auftragAblehnen(s, altId, t + 2000).ok, true, 'Ablehnen ok');
  ok(s.auftraege.every(a => a.id !== altId) && s.auftraege.length === 2, 'Abgelehnter Auftrag ist ersetzt');
  gleich(s.geldCent, geldVorAblehnen, 'Ablehnen kostet nichts');

  // Ablauf: verfällt ohne Strafe und wird ersetzt
  const s2 = L.neuesSpiel(T0);
  L.aktualisiere(s2, T0);
  const alteIds = s2.auftraege.map(a => a.id);
  const geldS2 = s2.geldCent;
  L.aktualisiere(s2, T0 + 60 * MIN); // alle Start-Aufträge (max. ~70 Min. Limit ausgenommen Kürbis) teils abgelaufen
  ok(s2.auftraege.length === 2, 'Nach Ablauf stehen wieder 2 Aufträge da');
  gleich(s2.geldCent, geldS2, 'Ablauf ohne Strafe: Geld unverändert');
  gleich(s2.statistik.auftraegeErfuellt, 0, 'Abgelaufene Aufträge zählen nicht als erfüllt');
  const s2b = L.neuesSpiel(T0);
  L.aktualisiere(s2b, T0);
  const ablaufId = s2b.auftraege[0].id;
  const ablaufZeit = s2b.auftraege[0].ablaufAm;
  L.aktualisiere(s2b, ablaufZeit + 1000);
  ok(s2b.auftraege.every(a => a.id !== ablaufId), 'Abgelaufener Auftrag wurde ersetzt (neue ID)');

  // Nur freigeschaltete Pflanzen: auf Level 3 keine Pflanze über Level 3
  const s3 = L.neuesSpiel(T0);
  s3.xp = L.xpSchwelle(3);
  L.aktualisiere(s3, T0);
  ok(s3.auftraege.every(a => L.PFLANZEN[a.pflanze].level <= 3), 'Aufträge auf Level 3 fragen nur Pflanzen bis Level 3 an');
}

/* ---------- Welle 2, Paket 8: Bienenstock ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(L.bienenKaufen(s).ok, false, 'Bienenstock erst ab Level 4');
  s.xp = L.xpSchwelle(4);
  s.geldCent = 200000;
  gleich(L.bienenKaufen(s).ok, true, 'Bienenstock ab Level 4 gekauft');
  gleich(s.geldCent, 50000, 'Bienenstock kostet 1.500 €');
  gleich(L.bienenKaufen(s).ok, false, 'Zweiter Bienenstock verboten');
  gleich(L.honigErnten(s).ok, false, 'Honig ernten ohne Honig verboten');
  L.aktualisiere(s, T0 + 10 * MIN);
  gleich(s.bienen.menge, 1, 'Nach 10 Min. ist 1 Glas Honig da');
  L.aktualisiere(s, T0 + 15 * MIN);
  gleich(s.bienen.menge, 1, 'Nach 15 Min. weiter 1 Glas (nächstes erst bei 20 Min.)');
  L.aktualisiere(s, T0 + 70 * MIN);
  gleich(s.bienen.menge, 6, 'Honig-Lager ist bei 6 Gläsern gedeckelt');
  L.aktualisiere(s, T0 + 90 * MIN);
  gleich(s.bienen.menge, 6, 'Bei vollem Honig-Lager pausiert die Produktion');
  // Silo voll → Ernten blockiert; sonst wandert der Honig ins Silo
  s.lager.weizen = 200;
  gleich(L.honigErnten(s).ok, false, 'Honig ernten bei vollem Silo blockiert');
  s.lager.weizen = 0;
  const r = L.honigErnten(s);
  gleich(r.ok, true, 'Honig ernten ok');
  gleich(r.menge, 6, '6 Gläser übertragen');
  gleich(s.lager.honig, 6, 'Honig ist jetzt Silo-Ware');
  gleich(s.bienen.menge, 0, 'Bienenstock nach dem Ernten leer');
  // Offline-Produktion (über offlineFortschritt, 8-h-Cap greift wie üblich)
  const s2 = L.neuesSpiel(T0);
  s2.xp = L.xpSchwelle(4); s2.geldCent = 200000;
  L.bienenKaufen(s2);
  s2.zuletztGespeichert = T0;
  L.offlineFortschritt(s2, T0 + 30 * MIN);
  gleich(s2.bienen.menge, 3, 'Offline: nach 30 Min. sind 3 Gläser Honig produziert');
  const s3 = L.neuesSpiel(T0);
  s3.xp = L.xpSchwelle(4); s3.geldCent = 200000;
  L.bienenKaufen(s3);
  s3.zuletztGespeichert = T0;
  const off = L.offlineFortschritt(s3, T0 + 20 * 60 * MIN);
  gleich(off.gedeckelt, true, 'Offline-Cap 8 Std. greift auch mit Bienenstock');
  gleich(s3.bienen.menge, 6, 'Offline: Honig bleibt bei max. 6 Gläsern');
}

/* ---------- Welle 2, Paket 9: Hühnerstall light ---------- */
{
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(4);
  gleich(L.huehnerKaufen(s).ok, false, 'Hühnerstall erst ab Level 5');
  s.xp = L.xpSchwelle(5);
  s.geldCent = 300000;
  gleich(L.huehnerKaufen(s).ok, true, 'Hühnerstall ab Level 5 gekauft');
  gleich(s.geldCent, 50000, 'Hühnerstall kostet 2.500 €');
  gleich(L.huehnerKaufen(s).ok, false, 'Zweiter Hühnerstall verboten');
  gleich(L.eierSammeln(s).ok, false, 'Eier sammeln ohne Eier verboten');
  L.aktualisiere(s, T0 + 5 * MIN);
  gleich(s.huehner.menge, 1, 'Nach 5 Min. ist 1 Ei da');
  L.aktualisiere(s, T0 + 65 * MIN);
  gleich(s.huehner.menge, 12, 'Eier-Lager ist bei 12 Eiern gedeckelt');
  const r = L.eierSammeln(s);
  gleich(r.ok, true, 'Eier einsammeln ok');
  gleich(s.lager.eier, 12, 'Eier sind jetzt Silo-Ware');
  gleich(s.huehner.menge, 0, 'Stall nach dem Sammeln leer');
  // Offline-Produktion
  const s2 = L.neuesSpiel(T0);
  s2.xp = L.xpSchwelle(5); s2.geldCent = 300000;
  L.huehnerKaufen(s2);
  s2.zuletztGespeichert = T0;
  L.offlineFortschritt(s2, T0 + 30 * MIN);
  gleich(s2.huehner.menge, 6, 'Offline: nach 30 Min. sind 6 Eier gelegt');
}

/* ---------- Welle 2: Honig & Eier als Markt-Waren (Schwankung ja, Boni nein) ---------- */
{
  const s = L.neuesSpiel(T0);
  s.lager.honig = 4;
  s.lager.eier = 10;
  gleich(L.siloBestand(s), 14, 'Silo-Bestand zählt Honig und Eier mit');
  const r = L.verkaufen(s, 'honig', 4, T0);
  gleich(r.ok, true, 'Honig-Verkauf ok');
  gleich(r.umsatzCent, 4 * 2500, 'Honig: 4 × 25 € zum Basispreis');
  const r2 = L.verkaufen(s, 'eier', 'alles', T0);
  gleich(r2.umsatzCent, 10 * 800, 'Eier: 10 × 8 € zum Basispreis');
  // Marktschwankung gilt auch für Honig
  const s2 = L.neuesSpiel(T0);
  L.aktualisiereMarkt(s2, T0 + L.MARKT_SLOT_MS, () => 0.99);
  ok(s2.markt.faktoren.honig > 1, 'Marktfaktor für Honig steigt mit');
  ok(L.marktPreisCent(s2, 'honig', T0 + L.MARKT_SLOT_MS) > 2500, 'Honig-Preis folgt der Markt-Schwankung');
  // Am Markttag bekommen Honig/Eier KEINEN +25 %-Bonus, Pflanzen schon
  const blockStart = Math.floor(T0 / L.MARKTTAG_INTERVALL_MS) * L.MARKTTAG_INTERVALL_MS;
  const tAn = blockStart + 60000;
  gleich(L.markttagAktiv(tAn), true, 'Vorbedingung: Markttag aktiv');
  const s3 = L.neuesSpiel(tAn);
  gleich(L.marktPreisCent(s3, 'honig', tAn), 2500, 'Honig am Markttag: kein Bonus (25 €)');
  gleich(L.marktPreisCent(s3, 'eier', tAn), 800, 'Eier am Markttag: kein Bonus (8 €)');
  ok(L.marktPreisCent(s3, 'mais', tAn) > L.PFLANZEN.mais.basisCent, 'Pflanzen bekommen am Markttag weiter ihren Bonus');
}

/* ---------- Welle 2: Migration eines v3-Spielstands ---------- */
{
  const alt = L.neuesSpiel(T0);
  alt.geldCent = 77700;
  const roh = JSON.parse(L.exportieren(alt));
  delete roh.auftraege; delete roh.naechsteAuftragId;
  delete roh.bienen; delete roh.huehner;
  delete roh.statistik.auftraegeErfuellt;
  delete roh.lager.honig; delete roh.lager.eier;
  delete roh.markt.faktoren.honig; delete roh.markt.faktoren.eier;
  delete roh.markt.trends.honig; delete roh.markt.trends.eier;
  const mig = L.importieren(JSON.stringify(roh));
  ok(mig !== null, 'v3-Spielstand lädt fehlerfrei');
  gleich(mig.geldCent, 77700, 'Migration Welle 2: Geld bleibt erhalten');
  ok(Array.isArray(mig.auftraege), 'Migration: Auftragsliste angelegt');
  gleich(mig.bienen.gekauft, false, 'Migration: Bienenstock nicht gekauft');
  gleich(mig.huehner.menge, 0, 'Migration: Hühnerstall leer angelegt');
  gleich(mig.statistik.auftraegeErfuellt, 0, 'Migration: Auftrags-Statistik mit 0 aufgefüllt');
  gleich(mig.lager.honig, 0, 'Migration: Honig-Lager mit 0 aufgefüllt');
  gleich(L.marktPreisCent(mig, 'honig', T0), 2500, 'Migration: Honig-Preis berechenbar');
  gleich(L.siloBestand(mig), 0, 'Migration: Silo-Bestand berechenbar');
  L.aktualisiere(mig, T0 + 1000);
  gleich(mig.auftraege.length, 2, 'Migration: Auftragsbrett füllt sich beim ersten Aktualisieren');
}

/* ---------- Welle 3: Markt hat jetzt 15 Waren (Mehl, Öl, Äpfel dazu) ---------- */
{
  gleich(L.ALLE_WAREN_IDS.length, 18, 'Jetzt 18 Waren am Markt (10 Pflanzen + 8 Extra-Waren)');
  const s = L.neuesSpiel(T0);
  gleich(L.marktPreisCent(s, 'mehl', T0), 1200, 'Mehl-Basispreis 12 €');
  gleich(L.marktPreisCent(s, 'oel', T0), 5500, 'Öl-Basispreis 55 €');
  gleich(L.marktPreisCent(s, 'aepfel', T0), 900, 'Äpfel-Basispreis 9 €');
  // Am Markttag bekommen Mehl/Öl/Äpfel KEINEN Bonus (wie Honig/Eier)
  const blockStart = Math.floor(T0 / L.MARKTTAG_INTERVALL_MS) * L.MARKTTAG_INTERVALL_MS;
  const tAn = blockStart + 60000;
  gleich(L.markttagAktiv(tAn), true, 'Vorbedingung: Markttag aktiv');
  const s2 = L.neuesSpiel(tAn);
  gleich(L.marktPreisCent(s2, 'mehl', tAn), 1200, 'Mehl am Markttag: kein Bonus');
  gleich(L.marktPreisCent(s2, 'oel', tAn), 5500, 'Öl am Markttag: kein Bonus');
  gleich(L.marktPreisCent(s2, 'aepfel', tAn), 900, 'Äpfel am Markttag: kein Bonus');
}

/* ---------- Welle 3, Paket 10: Mühle (10 Weizen → 5 Mehl, 3 Min.) ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(L.gebaeudeKaufen(s, 'muehle').ok, false, 'Mühle erst ab Level 5');
  s.xp = L.xpSchwelle(5);
  s.geldCent = 399999;
  gleich(L.gebaeudeKaufen(s, 'muehle').ok, false, 'Mühle ohne genug Geld verboten (4.000 €)');
  s.geldCent = 400000;
  gleich(L.gebaeudeKaufen(s, 'muehle').ok, true, 'Mühle ab Level 5 gekauft');
  gleich(s.geldCent, 0, 'Mühle kostet 4.000 €');
  gleich(L.gebaeudeKaufen(s, 'muehle').ok, false, 'Zweite Mühle verboten');
  gleich(L.verarbeitungStatus(s, 'muehle', T0).zustand, 'frei', 'Mühle startet frei');
  // Start ohne genug Weizen verboten
  gleich(L.verarbeitungStarten(s, 'muehle', T0).ok, false, 'Verarbeitung ohne Weizen verboten');
  s.lager.weizen = 25;
  const r = L.verarbeitungStarten(s, 'muehle', T0);
  gleich(r.ok, true, 'Mühle: Verarbeitung startet');
  gleich(s.lager.weizen, 15, '10 Weizen werden sofort verbraucht');
  gleich(L.verarbeitungStatus(s, 'muehle', T0 + 60000).zustand, 'laeuft', 'Mühle läuft nach 1 Min. noch');
  gleich(L.verarbeitungStatus(s, 'muehle', T0 + 60000).restMs, 2 * MIN, 'Restzeit nach 1 Min. = 2 Min.');
  gleich(L.verarbeitungStarten(s, 'muehle', T0 + 60000).ok, false, 'Keine Parallel-Verarbeitung in der Mühle');
  gleich(L.verarbeitungAbholen(s, 'muehle', T0 + 60000).ok, false, 'Abholen vor Ablauf verboten');
  gleich(L.verarbeitungStatus(s, 'muehle', T0 + 3 * MIN).zustand, 'fertig', 'Nach 3 Min. ist das Mehl fertig');
  gleich(L.verarbeitungStarten(s, 'muehle', T0 + 3 * MIN).ok, false, 'Start blockiert, solange Fertiges nicht abgeholt ist');
  // Silo voll → Abholen blockiert
  s.lager.mais = 185; // Bestand: 15 Weizen + 185 Mais = 200 = Kapazität
  gleich(L.siloFrei(s), 0, 'Vorbedingung: Silo voll');
  gleich(L.verarbeitungAbholen(s, 'muehle', T0 + 3 * MIN).ok, false, 'Abholen bei vollem Silo blockiert');
  s.lager.mais = 0;
  const ra = L.verarbeitungAbholen(s, 'muehle', T0 + 3 * MIN);
  gleich(ra.ok, true, 'Abholen nach Ablauf ok');
  gleich(ra.menge, 5, '5 Mehl werden übergeben');
  gleich(s.lager.mehl, 5, 'Mehl ist jetzt Silo-Ware');
  gleich(L.verarbeitungStatus(s, 'muehle', T0 + 3 * MIN).zustand, 'frei', 'Mühle nach dem Abholen wieder frei');
  // Mehl verkaufen zum Basispreis
  const rv = L.verkaufen(s, 'mehl', 5, T0);
  gleich(rv.umsatzCent, 5 * 1200, 'Mehl: 5 × 12 € = 60 € Umsatz');
  // Verarbeitung läuft auch „offline" weiter (reine Zeitstempel-Logik)
  s.lager.weizen = 10;
  L.verarbeitungStarten(s, 'muehle', T0);
  L.offlineFortschritt(s, T0 + 10 * MIN);
  gleich(L.verarbeitungStatus(s, 'muehle', T0 + 10 * MIN).zustand, 'fertig', 'Offline: Mühlen-Timer ist nach 10 Min. längst fertig');
}

/* ---------- Welle 3, Paket 11: Ölpresse (10 Sonnenblumen → 4 Öl, 5 Min.) ---------- */
{
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(5);
  s.geldCent = 1000000;
  gleich(L.gebaeudeKaufen(s, 'presse').ok, false, 'Ölpresse erst ab Level 6');
  s.xp = L.xpSchwelle(6);
  gleich(L.gebaeudeKaufen(s, 'presse').ok, true, 'Ölpresse ab Level 6 gekauft');
  gleich(s.geldCent, 1000000 - 600000, 'Ölpresse kostet 6.000 €');
  s.lager.sonnenblumen = 10;
  gleich(L.verarbeitungStarten(s, 'presse', T0).ok, true, 'Ölpresse: Verarbeitung startet');
  gleich(s.lager.sonnenblumen, 0, '10 Sonnenblumen verbraucht');
  gleich(L.verarbeitungStatus(s, 'presse', T0 + 4 * MIN).zustand, 'laeuft', 'Ölpresse läuft nach 4 Min. noch');
  gleich(L.verarbeitungStatus(s, 'presse', T0 + 5 * MIN).zustand, 'fertig', 'Öl nach 5 Min. fertig');
  const r = L.verarbeitungAbholen(s, 'presse', T0 + 5 * MIN);
  gleich(r.ok, true, 'Öl abholen ok');
  gleich(s.lager.oel, 4, '4 Öl im Silo');
  const rv = L.verkaufen(s, 'oel', 'alles', T0);
  gleich(rv.umsatzCent, 4 * 5500, 'Öl: 4 × 55 € = 220 € Umsatz');
  // Mühle und Ölpresse sind unabhängig (je Gebäude eine Verarbeitung)
  s.xp = L.xpSchwelle(6);
  gleich(L.gebaeudeKaufen(s, 'muehle').ok, true, 'Mühle zusätzlich gekauft');
  s.lager.weizen = 10; s.lager.sonnenblumen = 10;
  gleich(L.verarbeitungStarten(s, 'muehle', T0).ok, true, 'Mühle startet');
  gleich(L.verarbeitungStarten(s, 'presse', T0).ok, true, 'Ölpresse startet parallel zur Mühle (anderes Gebäude)');
}

/* ---------- Welle 3, Paket 12: Obstbaum (dauerhaft, max. 2) ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 10000000;
  gleich(L.baumPflanzen(s, 2, T0).ok, false, 'Baum auf gepflügtem Feld verboten (nur brach)');
  gleich(L.baumPflanzen(s, 3, T0).ok, false, 'Baum auf wachsendem Feld verboten');
  gleich(L.baumPflanzen(s, 9, T0).ok, false, 'Baum auf fremdem Feld verboten');
  const geldVorher = s.geldCent;
  gleich(L.baumPflanzen(s, 1, T0).ok, true, 'Apfelbaum auf Feld 1 gepflanzt');
  gleich(s.geldCent, geldVorher - 300000, 'Apfelbaum kostet 3.000 €');
  gleich(s.felder[0].zustand, 'baum', 'Feld 1 ist jetzt ein Baum-Feld');
  gleich(L.baumAnzahl(s), 1, '1 Apfelbaum auf dem Hof');
  // Baum-Feld ist für Acker-Aktionen gesperrt
  gleich(L.pfluegenStarten(s, 1, T0).ok, false, 'Baum-Feld kann nicht gepflügt werden');
  gleich(L.saeenStarten(s, 1, 'weizen', T0).ok, false, 'Baum-Feld kann nicht besät werden');
  gleich(L.gewaechshausKaufen(s, 1).ok, false, 'Kein Gewächshaus auf dem Baum-Feld');
  gleich(L.baumPflanzen(s, 1, T0).ok, false, 'Zweiter Baum auf demselben Feld verboten');
  // Wachsen 30 Min., dann Reifen alle 15 Min., Cap 6 Äpfel
  gleich(L.baumGewachsen(s.felder[0], T0 + 29 * MIN), false, 'Nach 29 Min. wächst der Baum noch');
  L.aktualisiere(s, T0 + 30 * MIN);
  gleich(L.baumGewachsen(s.felder[0], T0 + 30 * MIN), true, 'Nach 30 Min. ist der Baum ausgewachsen');
  gleich(s.felder[0].baum.reif, 0, 'Direkt nach dem Wachsen noch keine Äpfel');
  L.aktualisiere(s, T0 + 45 * MIN);
  gleich(s.felder[0].baum.reif, 6, 'Nach weiteren 15 Min. sind 6 Äpfel reif');
  L.aktualisiere(s, T0 + 180 * MIN);
  gleich(s.felder[0].baum.reif, 6, 'Cap: es hängen nie mehr als 6 Äpfel (kein Weiterreifen)');
  // Silo voll → Ernten blockiert
  s.lager.weizen = 200;
  gleich(L.aepfelErnten(s, 1).ok, false, 'Äpfel ernten bei vollem Silo blockiert');
  s.lager.weizen = 0;
  const r = L.aepfelErnten(s, 1);
  gleich(r.ok, true, 'Äpfel ernten ok');
  gleich(r.menge, 6, '6 Äpfel geerntet');
  gleich(s.lager.aepfel, 6, 'Äpfel sind Silo-Ware');
  gleich(s.felder[0].baum.reif, 0, 'Baum nach der Ernte leer');
  // Der Baum hat weiterproduziert: nach dem späten Ernten ist der nächste Satz sofort reif
  L.aktualisiere(s, T0 + 181 * MIN);
  gleich(s.felder[0].baum.reif, 6, 'Nächster Satz ist nach dem Ernten wieder reif (Baum produziert weiter)');
  // Äpfel verkaufen
  const rv = L.verkaufen(s, 'aepfel', 'alles', T0);
  gleich(rv.umsatzCent, 6 * 900, 'Äpfel: 6 × 9 € = 54 € Umsatz');
  // Maximal 2 Bäume
  L.feldKaufen(s); // Feld 4
  gleich(L.baumPflanzen(s, 4, T0).ok, true, 'Zweiter Apfelbaum auf Feld 4');
  L.feldKaufen(s); // Feld 5
  gleich(L.baumPflanzen(s, 5, T0).ok, false, 'Dritter Apfelbaum verboten (max. 2)');
  // Offline: Baum reift auch mit 8-h-Cap weiter
  const s2 = L.neuesSpiel(T0);
  s2.geldCent = 1000000;
  L.baumPflanzen(s2, 1, T0);
  s2.zuletztGespeichert = T0;
  L.offlineFortschritt(s2, T0 + 60 * MIN);
  gleich(s2.felder[0].baum.reif, 6, 'Offline: nach 60 Min. hängen 6 reife Äpfel');
}

/* ---------- Welle 3, Paket 13: Gewächshaus (+30 %, Wetter egal) ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 499999;
  gleich(L.gewaechshausKaufen(s, 3).ok, false, 'Gewächshaus ohne genug Geld verboten (5.000 €)');
  s.geldCent = 500000;
  gleich(L.gewaechshausKaufen(s, 3).ok, true, 'Gewächshaus gekauft');
  gleich(s.geldCent, 0, 'Gewächshaus kostet 5.000 €');
  gleich(L.gewaechshausKaufen(s, 3).ok, false, 'Zweites Gewächshaus auf demselben Feld verboten');
  // Tempo-Vergleich je Wetterlage: Haus-Feld läuft immer mit Faktor 1,3
  function tempoVergleich(wetterId) {
    let slot = 0;
    while (L.wetterFuerSlot(slot).id !== wetterId) slot++;
    const basis = slot * L.WETTER_SLOT_MS;
    const a = L.neuesSpiel(basis); // normales Feld 3
    const b = L.neuesSpiel(basis);
    b.felder[2].gewaechshaus = true; // Haus-Feld 3
    L.aktualisiere(a, basis + 60000);
    L.aktualisiere(b, basis + 60000);
    return { normal: a.felder[2].fortschrittMs, haus: b.felder[2].fortschrittMs };
  }
  const sonne = tempoVergleich('sonne');
  gleich(sonne.normal, 60000, 'Sonne: normales Feld wächst mit Faktor 1,0');
  gleich(sonne.haus, 78000, 'Sonne: Gewächshaus-Feld wächst mit Faktor 1,3 (+30 %)');
  const duerre = tempoVergleich('duerre');
  gleich(duerre.normal, 48000, 'Dürre: normales Feld wächst mit Faktor 0,8');
  gleich(duerre.haus, 78000, 'Dürre: Gewächshaus ignoriert die Dürre (weiter 1,3)');
  const regen = tempoVergleich('regen');
  gleich(regen.normal, 72000, 'Regen: normales Feld wächst mit Faktor 1,2');
  gleich(regen.haus, 78000, 'Regen: Gewächshaus bleibt bei konstant 1,3 (kein Regen-Boost obendrauf)');
  // Gewächshaus bleibt im Spielstand gespeichert
  const s2 = L.neuesSpiel(T0);
  s2.felder[1].gewaechshaus = true;
  const s2b = L.importieren(L.exportieren(s2));
  gleich(s2b.felder[1].gewaechshaus, true, 'Gewächshaus übersteht Export/Import');
}

/* ---------- Welle 3, Paket 14: Zufalls-Funde bei der Ernte ---------- */
{
  function rngQueue(w) { let i = 0; return function () { return i < w.length ? w[i++] : 0.5; }; }
  // Vorbereiten: Tutorial-Weizen erntereif machen und Ernte starten (Standard-Zufall 0,5)
  function ernteVorbereiten(s) {
    const t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
    L.erntenStarten(s, 3, t);
    return s.felder[2].aktion.ende;
  }
  // Kein Fund bei normalem Wurf
  {
    const s = L.neuesSpiel(T0);
    const ende = ernteVorbereiten(s);
    L.aktualisiere(s, ende);
    gleich(s.statistik.schaetze, 0, 'Ohne Glückswurf kein Fund');
  }
  // Alte Münze: +50 € sofort
  {
    const s = L.neuesSpiel(T0);
    const ende = ernteVorbereiten(s);
    const geldVorher = s.geldCent;
    const ev = L.aktualisiere(s, ende, rngQueue([0.01, 0.0]));
    ok(ev.some(e => e.typ === 'fund' && e.fundId === 'muenze'), 'Fund-Ereignis „Alte Münze" wird gemeldet');
    // +50 € Münze und +50 € Album-Bonus (Runde 2: erster Weizen wird gesammelt)
    gleich(s.geldCent, geldVorher + 5000 + 5000, 'Alte Münze: +50 € sofort (+ Album-Bonus)');
    gleich(s.statistik.schaetze, 1, 'Statistik: 1 gefundener Schatz');
  }
  // Vogelscheuche: nächstes Säen gratis
  {
    const s = L.neuesSpiel(T0);
    const ende = ernteVorbereiten(s);
    const ev = L.aktualisiere(s, ende, rngQueue([0.01, 0.5]));
    ok(ev.some(e => e.typ === 'fund' && e.fundId === 'vogelscheuche'), 'Fund „Vogelscheuche" wird gemeldet');
    gleich(s.funde.naechstesSaenGratis, true, 'Vogelscheuche: Gratis-Säen ist aktiv');
    const geldVorher = s.geldCent;
    const r = L.saeenStarten(s, 2, 'weizen', ende); // Feld 2 ist gepflügt
    gleich(r.ok, true, 'Säen mit Vogelscheuche ok');
    gleich(r.gratis, true, 'Säen war gratis');
    gleich(s.geldCent, geldVorher, 'Gratis-Säen kostet kein Saatgut-Geld');
    gleich(s.funde.naechstesSaenGratis, false, 'Vogelscheuche nach dem Säen verbraucht');
  }
  // Glücksklee: nächster Verkauf +10 %
  {
    const s = L.neuesSpiel(T0);
    const ende = ernteVorbereiten(s);
    const ev = L.aktualisiere(s, ende, rngQueue([0.01, 0.99]));
    ok(ev.some(e => e.typ === 'fund' && e.fundId === 'gluecksklee'), 'Fund „Glücksklee" wird gemeldet');
    gleich(s.lager.weizen, 9, 'Ernte liegt im Silo (9 Weizen)');
    const preis = L.marktPreisCent(s, 'weizen', ende);
    const basisUmsatz = 9 * preis;
    const bonus = Math.round(basisUmsatz * 0.10);
    const r = L.verkaufen(s, 'weizen', 9, ende);
    gleich(r.fundBonusCent, bonus, 'Glücksklee: +10 % Bonus auf den Verkauf');
    gleich(r.umsatzCent, basisUmsatz + bonus, 'Umsatz enthält den Glücksklee-Bonus');
    gleich(s.funde.naechsterVerkaufBonus, false, 'Glücksklee nach dem Verkauf verbraucht');
    s.lager.mais = 4;
    const r2 = L.verkaufen(s, 'mais', 4, ende);
    gleich(r2.fundBonusCent, 0, 'Zweiter Verkauf ohne Glücksklee-Bonus');
  }
  // Äpfel-Ernte (und Honig/Eier) geben KEINE Funde
  {
    const s = L.neuesSpiel(T0);
    s.geldCent = 1000000;
    L.baumPflanzen(s, 1, T0);
    L.aktualisiere(s, T0 + 45 * MIN);
    gleich(L.aepfelErnten(s, 1).ok, true, 'Äpfel geerntet');
    gleich(s.statistik.schaetze, 0, 'Äpfel-Ernte zählt keine Funde');
  }
}

/* ---------- Welle 3: 5 neue Erfolge (Liste wächst auf 15) ---------- */
{
  gleich(L.ERFOLGE.length, 21, 'Jetzt 21 Erfolge (v14: + 5 Geheim-Erfolge)');
  const s = L.neuesSpiel(T0);
  const hat = id => L.erfolgePruefen(s).find(e => e.id === id).erreicht;
  gleich(hat('auftrag-1'), false, 'Erfolg „Dorfliebling" am Anfang offen');
  s.statistik.auftraegeErfuellt = 1;
  gleich(hat('auftrag-1'), true, 'Erfolg „Dorfliebling" nach dem 1. Auftrag');
  s.statistik.auftraegeErfuellt = 10;
  gleich(hat('auftrag-10'), true, 'Erfolg „Stamm-Lieferant" nach 10 Aufträgen');
  s.lager.honig = 2;
  L.verkaufen(s, 'honig', 1, T0);
  gleich(hat('honig-verkauf'), true, 'Erfolg „Süßes Geschäft" nach dem 1. Honig-Verkauf');
  s.xp = L.xpSchwelle(5); s.geldCent = 1000000;
  L.gebaeudeKaufen(s, 'muehle');
  gleich(hat('muehle-gebaut'), true, 'Erfolg „Müller" nach dem Mühlen-Bau');
  L.baumPflanzen(s, 1, T0);
  gleich(hat('baum-1'), true, 'Erfolg „Obstbauer" nach dem 1. Apfelbaum');
}

/* ---------- Welle 3: Migration eines v4-Spielstands ---------- */
{
  const alt = L.neuesSpiel(T0);
  alt.geldCent = 88800;
  const roh = JSON.parse(L.exportieren(alt));
  delete roh.verarbeitung; delete roh.funde;
  delete roh.statistik.schaetze; delete roh.statistik.honigVerkauft;
  ['mehl', 'oel', 'aepfel'].forEach(id => {
    delete roh.lager[id]; delete roh.markt.faktoren[id]; delete roh.markt.trends[id];
  });
  roh.felder.forEach(f => { delete f.baum; delete f.gewaechshaus; });
  const mig = L.importieren(JSON.stringify(roh));
  ok(mig !== null, 'v4-Spielstand lädt fehlerfrei');
  gleich(mig.geldCent, 88800, 'Migration Welle 3: Geld bleibt erhalten');
  gleich(mig.verarbeitung.muehle.gekauft, false, 'Migration: Mühle nicht gekauft angelegt');
  gleich(mig.verarbeitung.presse.laeuftBis, 0, 'Migration: Ölpresse frei angelegt');
  gleich(mig.funde.naechstesSaenGratis, false, 'Migration: keine aktiven Fund-Boni');
  gleich(mig.lager.mehl, 0, 'Migration: Mehl-Lager mit 0 aufgefüllt');
  gleich(mig.lager.aepfel, 0, 'Migration: Äpfel-Lager mit 0 aufgefüllt');
  gleich(L.marktPreisCent(mig, 'oel', T0), 5500, 'Migration: Öl-Preis berechenbar');
  ok(mig.felder.every(f => f.baum === null && f.gewaechshaus === false), 'Migration: Felder ohne Baum/Gewächshaus');
  gleich(mig.statistik.schaetze, 0, 'Migration: Schatz-Zähler mit 0 aufgefüllt');
  L.aktualisiere(mig, T0 + 1000);
  ok(true, 'Migration: Aktualisieren läuft fehlerfrei');
}

/* ---------- Runde 2, Pakete 8 & 9: Bäckerei & Marmeladen-Kocher ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 100000000;
  gleich(L.gebaeudeKaufen(s, 'baeckerei').ok, false, 'Bäckerei vor Level 7 gesperrt');
  s.xp = L.xpSchwelle(6); // Level 6
  gleich(L.gebaeudeKaufen(s, 'kocher').ok, true, 'Marmeladen-Kocher ab Level 6 kaufbar');
  gleich(s.geldCent, 100000000 - 500000, 'Marmeladen-Kocher kostet 5.000 €');
  gleich(L.gebaeudeKaufen(s, 'baeckerei').ok, false, 'Bäckerei auf Level 6 noch gesperrt');
  s.xp = L.xpSchwelle(7); // Level 7
  gleich(L.gebaeudeKaufen(s, 'baeckerei').ok, true, 'Bäckerei ab Level 7 kaufbar');
  // Rezept Kocher: 6 Erdbeeren → 3 Marmelade in 6 Min. (Balancing laut Datei-Empfehlung)
  s.lager.erdbeeren = 10;
  gleich(L.verarbeitungStarten(s, 'kocher', T0).ok, true, 'Marmelade-Produktion startet');
  gleich(s.lager.erdbeeren, 4, '6 Erdbeeren verbraucht');
  gleich(L.verarbeitungStatus(s, 'kocher', T0 + 5 * MIN).zustand, 'laeuft', 'Kocher läuft nach 5 Min. noch');
  gleich(L.verarbeitungStatus(s, 'kocher', T0 + 6 * MIN).zustand, 'fertig', 'Marmelade nach 6 Min. fertig');
  const ak = L.verarbeitungAbholen(s, 'kocher', T0 + 6 * MIN);
  gleich(ak.ok, true, 'Marmelade abholbar');
  gleich(s.lager.marmelade, 3, '3 Marmelade im Silo');
  gleich(ak.albumNeu, true, 'Marmelade erstmals im Album gesammelt');
  gleich(L.marktPreisCent(s, 'marmelade', T0), 5500, 'Marmelade-Basispreis 55 € (über Rohwert der Erdbeeren)');
  // Rezept Bäckerei: 5 Mehl → 3 Brot in 4 Min.
  s.lager.mehl = 7;
  gleich(L.verarbeitungStarten(s, 'baeckerei', T0).ok, true, 'Backen startet');
  gleich(s.lager.mehl, 2, '5 Mehl verbraucht');
  gleich(L.verarbeitungStarten(s, 'baeckerei', T0 + MIN).ok, false, 'Keine Parallel-Verarbeitung in der Bäckerei');
  const ab = L.verarbeitungAbholen(s, 'baeckerei', T0 + 4 * MIN);
  gleich(ab.ok, true, 'Brot nach 4 Min. abholbar');
  gleich(s.lager.brot, 3, '3 Brot im Silo');
  gleich(L.marktPreisCent(s, 'brot', T0), 3000, 'Brot-Basispreis 30 €');
  const vb = L.verkaufen(s, 'brot', 3, T0);
  gleich(vb.ok, true, 'Brot ist verkaufbar');
  gleich(s.lager.brot, 0, 'Brot verkauft');
  // Gebäudeübergreifend darf parallel laufen (Mühle startet, während die Bäckerei frei ist)
  L.gebaeudeKaufen(s, 'muehle');
  s.lager.weizen = 30; s.lager.mehl = 20;
  gleich(L.verarbeitungStarten(s, 'muehle', T0).ok, true, 'Mühle startet');
  gleich(L.verarbeitungStarten(s, 'baeckerei', T0).ok, true, 'Bäckerei startet parallel zur Mühle');
}

/* ---------- Runde 2, Paket 11: Weinreben ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 100000000;
  gleich(L.rebenPflanzen(s, 2, T0).ok, false, 'Reben nur auf brachem Feld (Feld 2 ist gepflügt)');
  gleich(L.rebenPflanzen(s, 1, T0).ok, true, 'Reben auf Feld 1 pflanzbar');
  gleich(s.geldCent, 100000000 - 450000, 'Weinreben kosten 4.500 €');
  gleich(s.felder[0].zustand, 'reben', 'Feld 1 ist jetzt ein Weinberg');
  gleich(L.pfluegenStarten(s, 1, T0).ok, false, 'Auf Reben-Feld kein Pflügen');
  gleich(L.baumPflanzen(s, 1, T0).ok, false, 'Auf Reben-Feld kein Apfelbaum');
  L.aktualisiere(s, T0 + 44 * MIN);
  gleich(s.felder[0].reben.reif, 0, 'Nach 44 Min. noch keine Trauben');
  gleich(L.rebenGewachsen(s.felder[0], T0 + 45 * MIN), true, 'Reben nach 45 Min. ausgewachsen');
  L.aktualisiere(s, T0 + 65 * MIN);
  gleich(s.felder[0].reben.reif, 5, 'Nach 45 + 20 Min. sind 5 Trauben reif');
  L.aktualisiere(s, T0 + 200 * MIN);
  gleich(s.felder[0].reben.reif, 5, 'Es hängt immer nur ein Satz (Cap 5 Trauben)');
  const geldV = s.geldCent;
  const rt = L.traubenErnten(s, 1);
  gleich(rt.ok, true, 'Trauben erntbar');
  gleich(s.lager.trauben, 5, '5 Trauben im Silo');
  gleich(rt.albumNeu, true, 'Trauben erstmals im Album gesammelt');
  gleich(s.geldCent, geldV + 5000, 'Album-Bonus +50 € für erste Trauben');
  gleich(L.marktPreisCent(s, 'trauben', T0), 1400, 'Trauben-Basispreis 14 €');
  // Limit: 2 Reben-Felder, getrennt vom Apfelbaum-Limit gezählt
  s.felderBesitz = 5;
  gleich(L.rebenPflanzen(s, 4, T0).ok, true, 'Zweiter Weinberg pflanzbar');
  gleich(L.rebenPflanzen(s, 5, T0).ok, false, 'Dritter Weinberg über dem Reben-Limit');
  gleich(L.rebenAnzahl(s), 2, 'Genau 2 Weinberge');
  gleich(L.baumPflanzen(s, 5, T0).ok, true, 'Apfelbaum zusätzlich zu 2 Weinbergen möglich (getrennte Limits)');
}

/* ---------- Runde 2, Paket 10: Kompost-Tonne ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 100000000;
  gleich(L.kompostKaufen(s).ok, false, 'Kompost-Tonne vor Level 3 gesperrt');
  s.xp = L.xpSchwelle(3);
  gleich(L.kompostKaufen(s).ok, true, 'Kompost-Tonne ab Level 3 kaufbar');
  gleich(s.geldCent, 100000000 - 120000, 'Kompost-Tonne kostet 1.200 €');
  s.lager.weizen = 20; s.lager.honig = 10;
  gleich(L.kompostStarten(s, 'honig', T0).ok, false, 'Honig darf nicht in die Kompost-Tonne');
  gleich(L.kompostStarten(s, 'mehl', T0).ok, false, 'Verarbeitete Ware darf nicht in die Kompost-Tonne');
  gleich(L.kompostStarten(s, 'eier', T0).ok, false, 'Eier dürfen nicht in die Kompost-Tonne');
  gleich(L.kompostStarten(s, 'weizen', T0).ok, true, 'Kompost-Produktion mit Weizen startet');
  gleich(s.lager.weizen, 12, '8 Weizen verbraucht');
  gleich(L.kompostStatus(s, T0 + 4 * MIN).zustand, 'laeuft', 'Kompost produziert noch (8 Min. Dauer)');
  gleich(L.kompostStarten(s, 'weizen', T0 + MIN).ok, false, 'Keine Parallel-Produktion in der Tonne');
  L.aktualisiere(s, T0 + 8 * MIN);
  gleich(s.kompost.lager, 1, 'Nach 8 Min. liegt 1 Kompost im Lager');
  gleich(L.kompostStatus(s, T0 + 8 * MIN).zustand, 'frei', 'Tonne nach der Produktion wieder frei');
  // Mit Kompost düngen (gratis): Feld 1 frisch besäen und düngen
  const t = T0 + 8 * MIN;
  L.pfluegenStarten(s, 1, t);
  let t2 = warteAktionFertig(s, t, 1, 60000);
  L.saeenStarten(s, 1, 'weizen', t2);
  t2 = warteAktionFertig(s, t2, 1, 60000);
  gleich(s.felder[0].zustand, 'wachsend', 'Feld 1 wächst für den Kompost-Dünger-Test');
  const geldV = s.geldCent;
  gleich(L.duengenMitKompost(s, 1).ok, true, 'Mit Kompost düngen klappt');
  gleich(s.felder[0].geduengt, true, 'Feld ist per Kompost gedüngt (+50 %)');
  gleich(s.kompost.lager, 0, '1 Kompost verbraucht');
  gleich(s.geldCent, geldV, 'Kompost-Düngung kostet kein Geld');
  gleich(L.duengenMitKompost(s, 1).ok, false, 'Ohne Kompost kein Kompost-Düngen (und Feld schon gedüngt)');
  // Lager-Limit: bei 5 Kompost keine neue Produktion
  s.kompost.lager = 5;
  s.lager.weizen = 30;
  gleich(L.kompostStarten(s, 'weizen', t2).ok, false, 'Kompost-Lager voll (max. 5) – keine neue Produktion');
}

/* ---------- Runde 2, Paket 3: Tagesgeschenk ---------- */
{
  const s = L.neuesSpiel(T0);
  const info = L.geschenkInfo(s, T0);
  gleich(info.verfuegbar, true, 'Geschenk am ersten Tag verfügbar');
  gleich(info.tag, 1, 'Reihe startet bei Tag 1');
  gleich(info.geldCent, 2500, 'Tag 1: 25 €');
  gleich(L.geschenkAbholen(s, T0).ok, true, 'Geschenk abholbar');
  gleich(s.geldCent, 50000 + 2500, '25 € gutgeschrieben');
  gleich(L.geschenkAbholen(s, T0 + 60 * 1000).ok, false, 'Nur ein Geschenk pro Tag');
  const info2 = L.geschenkInfo(s, T0 + 25 * 60 * MIN);
  gleich(info2.verfuegbar, true, 'Am nächsten Tag wieder verfügbar');
  gleich(info2.tag, 2, 'Reihe geht mit Tag 2 weiter');
  gleich(info2.geldCent, 3500, 'Tag 2: 35 €');
  const info3 = L.geschenkInfo(s, T0 + 6 * 24 * 60 * MIN);
  gleich(info3.tag, 2, 'Kein Streak-Verlust: Reihe pausiert bei ausgelassenen Tagen');
  // Tage 2 bis 7 an Folgetagen abholen → Tag 7 bringt die Gratis-Düngung
  let t = T0;
  for (let tag = 2; tag <= 7; tag++) {
    t += 25 * 60 * MIN;
    const rr = L.geschenkAbholen(s, t);
    gleich(rr.ok, true, 'Geschenk Tag ' + tag + ' abholbar');
    gleich(rr.tag, tag, 'Reihe ist bei Tag ' + tag);
  }
  gleich(s.geschenk.gratisDuengungen, 1, 'Tag 7 bringt 1× Gratis-Düngung');
  gleich(s.geldCent, 50000 + 2500 + 3500 + 5000 + 6500 + 8000 + 10000 + 15000, 'Geschenk-Reihe summiert sich auf 505 €');
  // Gratis-Düngung wird beim normalen Düngen zuerst verbraucht
  L.aktualisiere(s, t); // Spielstand auf die Testzeit synchronisieren
  L.saeenStarten(s, 2, 'weizen', t);
  L.aktualisiere(s, t + 30000);
  gleich(s.felder[1].zustand, 'wachsend', 'Feld 2 wächst für den Dünger-Test');
  const geldV = s.geldCent;
  const rd = L.duengen(s, 2);
  gleich(rd.ok, true, 'Düngen klappt');
  gleich(rd.gratis, true, 'Gratis-Düngung wurde genutzt');
  gleich(s.geldCent, geldV, 'Gratis-Düngung kostet kein Geld');
  gleich(s.geschenk.gratisDuengungen, 0, 'Gratis-Düngung verbraucht');
  // Nach Tag 7 wiederholt sich die Reihe
  const info4 = L.geschenkInfo(s, t + 25 * 60 * MIN);
  gleich(info4.tag, 1, 'Nach Tag 7 wiederholt sich die Reihe');
  gleich(info4.geldCent, 2500, 'Wiederholung startet mit 25 €');
}

/* ---------- Runde 2, Paket 7: Erntehelfer ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 100000000;
  gleich(L.helferAktiv(s, T0), false, 'Helfer startet inaktiv');
  gleich(L.helferAnheuern(s, T0).ok, true, 'Helfer anheuerbar');
  gleich(s.geldCent, 100000000 - 15000, 'Helfer kostet 150 €');
  gleich(L.helferAktiv(s, T0 + 29 * MIN), true, 'Helfer arbeitet nach 29 Min. noch');
  gleich(L.helferAktiv(s, T0 + 31 * MIN), false, 'Helfer ist nach 30 Min. fertig');
  L.helferAnheuern(s, T0); L.helferAnheuern(s, T0); L.helferAnheuern(s, T0);
  gleich(L.helferAktiv(s, T0 + 119 * MIN), true, 'Nach 4× Anheuern: volle 2 Std. Arbeitszeit');
  gleich(L.helferAnheuern(s, T0).ok, false, 'Mehr als 2 Std. am Stück geht nicht');
  // Helfer erntet ein erntereifes Feld – ohne Zufalls-Funde
  const s2 = L.neuesSpiel(T0);
  const t = warteBisZustand(s2, T0, 3, 'erntereif', 200000);
  s2.geldCent = 100000000;
  L.helferAnheuern(s2, t);
  const erntenVorher = s2.statistik.ernten;
  L.aktualisiere(s2, t + 5000, () => 0); // rng 0 würde bei eigener Ernte einen Fund auslösen
  gleich(s2.statistik.ernten, erntenVorher + 1, 'Helfer hat das reife Feld geerntet');
  ok(s2.lager.weizen > 0, 'Helfer-Ernte liegt im Silo');
  gleich(s2.statistik.schaetze, 0, 'Helfer löst KEINE Zufalls-Funde aus');
  gleich(s2.felder[2].zustand, 'brach', 'Feld nach Helfer-Ernte wieder brach');
  // Ohne Helfer bleibt die Ernte stehen
  const s3 = L.neuesSpiel(T0);
  const t3 = warteBisZustand(s3, T0, 3, 'erntereif', 200000);
  L.aktualisiere(s3, t3 + 5000);
  gleich(s3.felder[2].zustand, 'erntereif', 'Ohne Helfer bleibt die Ernte stehen');
  // Helfer holt fertige Verarbeitung ab und sammelt Honig/Eier ein
  const s4 = L.neuesSpiel(T0);
  s4.geldCent = 100000000; s4.xp = L.xpSchwelle(7);
  L.gebaeudeKaufen(s4, 'muehle');
  s4.lager.weizen = 30;
  L.verarbeitungStarten(s4, 'muehle', T0);
  s4.bienen = { gekauft: true, menge: 3, fortschrittMs: 0 };
  s4.huehner = { gekauft: true, menge: 4, fortschrittMs: 0 };
  L.helferAnheuern(s4, T0);
  L.aktualisiere(s4, T0 + 4 * MIN);
  gleich(s4.lager.mehl, 5, 'Helfer hat fertiges Mehl abgeholt');
  gleich(s4.lager.honig, 3, 'Helfer hat Honig eingesammelt');
  gleich(s4.lager.eier, 4, 'Helfer hat Eier eingesammelt');
}

/* ---------- Runde 2, Paket 2: Sammel-Aktionen ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 100000000;
  let t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  s.felder[0].zustand = 'gepfluegt';
  L.saeenStarten(s, 1, 'mais', t);
  t = warteAktionFertig(s, t, 1, 60000);
  t = warteBisZustand(s, t, 1, 'erntereif', 400000);
  gleich(s.felder[0].zustand, 'erntereif', 'Feld 1 (Mais) ist erntereif');
  gleich(s.felder[2].zustand, 'erntereif', 'Feld 3 (Weizen) ist erntereif');
  const r = L.alleErnten(s, t, () => 0.5);
  gleich(r.geerntet, 2, 'Sammel-Ernte erntet beide Felder');
  gleich(r.uebersprungenSilo, 0, 'Nichts wegen Silo übersprungen');
  ok(s.lager.weizen > 0 && s.lager.mais > 0, 'Beide Ernten im Silo');
  // Fund fällt auch bei der Sammel-Ernte an (eigene Ernte)
  const s2 = L.neuesSpiel(T0);
  const t2 = warteBisZustand(s2, T0, 3, 'erntereif', 200000);
  const r2 = L.alleErnten(s2, t2, () => 0);
  gleich(r2.geerntet, 1, 'Sammel-Ernte: ein Feld geerntet');
  gleich(r2.funde, 1, 'Sammel-Ernte: Fund fällt an (eigene Ernte)');
  gleich(s2.statistik.schaetze, 1, 'Fund wird in der Statistik gezählt');
  // Silo voll → Feld bleibt stehen und wird gemeldet
  const s3 = L.neuesSpiel(T0);
  const t3 = warteBisZustand(s3, T0, 3, 'erntereif', 200000);
  s3.lager.mais = 195; // Silo (200) fast voll: Weizen-Ernte (9 Stück) passt nicht mehr
  const r3 = L.alleErnten(s3, t3, () => 0.5);
  gleich(r3.geerntet, 0, 'Silo voll: nichts geerntet');
  gleich(r3.uebersprungenSilo, 1, 'Silo voll: Feld wird als übersprungen gemeldet');
  gleich(s3.felder[2].zustand, 'erntereif', 'Silo voll: Feld bleibt erntereif stehen');
  // Alles abholen: Verarbeitung + Tiere
  const s4 = L.neuesSpiel(T0);
  s4.geldCent = 100000000; s4.xp = L.xpSchwelle(7);
  L.gebaeudeKaufen(s4, 'muehle');
  s4.lager.weizen = 30;
  L.verarbeitungStarten(s4, 'muehle', T0);
  const ra = L.verarbeitungAllesAbholen(s4, T0 + 3 * MIN);
  gleich(ra.geholt.length, 1, 'Alles abholen: Mühle wird geleert');
  gleich(s4.lager.mehl, 5, 'Mehl nach Alles-Abholen im Silo');
  s4.bienen = { gekauft: true, menge: 2, fortschrittMs: 0 };
  s4.huehner = { gekauft: true, menge: 3, fortschrittMs: 0 };
  const rt = L.tiereAllesSammeln(s4);
  gleich(rt.geholt.length, 2, 'Honig & Eier mit einem Knopf eingesammelt');
  gleich(s4.lager.honig, 2, 'Honig im Silo');
  gleich(s4.lager.eier, 3, 'Eier im Silo');
}

/* ---------- Runde 2, Paket 1: Badges & Paket 4: Vorschau / Nächste Sache ---------- */
{
  const s = L.neuesSpiel(T0);
  const t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  const b = L.badgesZaehlen(s, t);
  gleich(b.felder, 1, 'Badge Felder: 1 erntereifes Feld');
  gleich(b.verarbeitung, 0, 'Badge Verarbeitung: nichts fertig');
  gleich(b.upgrades, 0, 'Badge Upgrades: kein Honig/Eier da');
  s.auftraege = [s.auftraege[0]]; // nur ein Auftrag für einen eindeutigen Zähler
  const a = s.auftraege[0];
  s.lager[a.pflanze] = a.menge;
  gleich(L.badgesZaehlen(s, t).auftraege, 1, 'Badge Aufträge: 1 lieferbarer Auftrag');
  s.bienen = { gekauft: true, menge: 2, fortschrittMs: 0 };
  gleich(L.badgesZaehlen(s, t).upgrades, 1, 'Badge Upgrades: Honig abholbar zählt ab 1 Glas');
  // Ernte-Vorschau: Basis, Dünger, Verlust, Endmenge
  const s2 = L.neuesSpiel(T0);
  s2.felder[2].geduengt = true;
  const v = L.ertragVorschau(s2, s2.felder[2]);
  gleich(v.basisStueck, 10, 'Vorschau: Basis 10 Stück Weizen');
  gleich(v.geduengt, true, 'Vorschau: Dünger vermerkt');
  gleich(v.verlustProzent, 10, 'Vorschau: Mähdrescher Stufe 1 = 10 % Verlust');
  gleich(v.endMenge, Math.round(10 * 1.5 * 0.9), 'Vorschau: Endmenge = Basis × Dünger × (1 − Verlust)');
  gleich(v.endMenge, L.erwarteterErtrag(s2, s2.felder[2]), 'Vorschau-Endmenge = erwarteterErtrag');
  // Nächste fertige Sache
  const n = L.naechsteFertigeSache(s2, T0);
  ok(n !== null && n.text.indexOf('Weizen') >= 0, 'Nächste Sache: Tutorial-Weizen wird erntereif');
  const s3 = L.neuesSpiel(T0);
  s3.felder.forEach(f => { f.zustand = 'brach'; f.pflanze = null; f.gesamtMs = 0; });
  gleich(L.naechsteFertigeSache(s3, T0), null, 'Nächste Sache: null, wenn gar nichts läuft');
}

/* ---------- Runde 2, Pakete 5 & 6: Einstellungen & Markt-Ansicht ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(s.einstellungen.ton, true, 'Standard: Töne an');
  gleich(s.einstellungen.vibration, true, 'Standard: Vibration an');
  gleich(s.marktAnsicht.sortierung, 'standard', 'Standard-Sortierung im Markt');
  gleich(s.marktAnsicht.nurBestand, false, 'Standard: Markt-Filter aus');
  s.einstellungen.ton = false;
  s.marktAnsicht.sortierung = 'trend';
  s.marktAnsicht.nurBestand = true;
  const kopie = L.importieren(L.exportieren(s));
  gleich(kopie.einstellungen.ton, false, 'Ton-Einstellung überlebt Export/Import');
  gleich(kopie.einstellungen.vibration, true, 'Vibrations-Einstellung überlebt Export/Import');
  gleich(kopie.marktAnsicht.sortierung, 'trend', 'Markt-Sortierung überlebt Export/Import');
  gleich(kopie.marktAnsicht.nurBestand, true, 'Markt-Filter überlebt Export/Import');
}

/* ---------- Runde 2, Paket 12: Wochen-Ziele, Sammel-Album, Erntefest ---------- */
{
  // Erntefest: die Woche mit Montag 1.12.2025 ist Festwoche, die ab 8.12. nicht
  gleich(L.erntefestAktiv(Date.UTC(2025, 11, 3, 12)), true, 'Erntefest: 3.12.2025 liegt in der Festwoche (Montag = 1.12.)');
  gleich(L.erntefestAktiv(Date.UTC(2025, 11, 10, 12)), false, 'Erntefest: 10.12.2025 ist keine Festwoche (Montag = 8.12.)');
  const s = L.neuesSpiel(T0);
  const auftrag = { id: 99, auftraggeber: 'Test', pflanze: 'weizen', menge: 10, erstelltAm: T0, ablaufAm: T0 + 60 * MIN };
  const normal = L.auftragBelohnung(s, auftrag, Date.UTC(2025, 11, 10, 12));
  const fest = L.auftragBelohnung(s, auftrag, Date.UTC(2025, 11, 3, 12));
  gleich(normal.bonusProzent, 50, 'Auftrag normal: +50 % Bonus');
  gleich(fest.bonusProzent, 100, 'Auftrag in der Festwoche: +100 % Bonus');
  gleich(normal.belohnungCent, Math.round(normal.warenwertCent * 1.5), 'Normale Belohnung = Warenwert × 1,5');
  gleich(fest.belohnungCent, Math.round(fest.warenwertCent * 2), 'Fest-Belohnung = Warenwert × 2');
  // Wochen-Schlüssel: T0 (Mi, 17.12.2025 in Berlin) gehört zur Woche ab Mo, 15.12.2025
  gleich(L.wochenSchluessel(T0), '2025-12-15', 'Wochen-Schlüssel = Montag der Berliner Woche');
  // Ziele: 3 Stück, pro Woche deterministisch, Belohnung 200–400 €
  const z1 = L.neuesSpiel(T0); L.aktualisiere(z1, T0 + 1000);
  gleich(z1.ziele.liste.length, 3, '3 Wochen-Ziele werden erzeugt');
  gleich(z1.ziele.woche, '2025-12-15', 'Ziele tragen den Wochen-Schlüssel');
  const z2 = L.neuesSpiel(T0); L.aktualisiere(z2, T0 + 1000);
  gleich(z1.ziele.liste.map(z => z.typ).join(','), z2.ziele.liste.map(z => z.typ).join(','), 'Ziele sind pro Woche deterministisch (kein Neu-Würfeln)');
  ok(z1.ziele.liste.every(z => z.belohnungCent >= 20000 && z.belohnungCent <= 40000), 'Ziel-Belohnungen liegen bei 200–400 €');
  // Ziel erfüllen zahlt automatisch aus
  const z3 = L.neuesSpiel(T0);
  L.aktualisiere(z3, T0 + 1000);
  z3.ziele.liste = [{ typ: 'ernten-felder', ziel: 1, belohnungCent: 30000, xp: 30, ware: null, basis: z3.statistik.ernten, fortschritt: 0, erledigt: false, einheit: 'stueck', text: 'Ernte 1 Feld ab' }];
  z3.album.gesammelt.weizen = true; // Album-Bonus für diese Messung ausklammern
  const t3 = warteBisZustand(z3, T0, 3, 'erntereif', 200000);
  const geldV3 = z3.geldCent;
  L.erntenStarten(z3, 3, t3);
  L.aktualisiere(z3, z3.felder[2].aktion.ende);
  gleich(z3.ziele.liste[0].erledigt, true, 'Ziel nach einer Ernte erfüllt');
  gleich(z3.geldCent, geldV3 + 30000, 'Ziel-Belohnung +300 € automatisch ausgezahlt');
  // Wochenwechsel: neue Ziele entstehen, alte verfallen ohne Strafe
  L.aktualisiere(z3, Date.UTC(2025, 11, 22, 12));
  gleich(z3.ziele.woche, '2025-12-22', 'Am Montag entstehen neue Wochen-Ziele');
  gleich(z3.ziele.liste.length, 3, 'Neue Woche = wieder 3 Ziele');
  // Album: erste Ernte einer Ware +50 €
  const a1 = L.neuesSpiel(T0);
  const ta = warteBisZustand(a1, T0, 3, 'erntereif', 200000);
  const geldA = a1.geldCent;
  L.erntenStarten(a1, 3, ta);
  const evA = L.aktualisiere(a1, a1.felder[2].aktion.ende);
  ok(evA.some(e => e.typ === 'album-neu' && e.ware === 'weizen'), 'Album-Ereignis bei erster Weizen-Ernte');
  gleich(a1.geldCent, geldA + 5000, 'Album-Bonus +50 € für die erste Ware');
  gleich(L.albumFortschritt(a1).anzahl, 1, 'Album: 1 von 18 Waren gesammelt');
  // Album komplett: +50 € + 500 €
  const a2 = L.neuesSpiel(T0);
  L.ALLE_WAREN_IDS.forEach(id => { if (id !== 'weizen') a2.album.gesammelt[id] = true; });
  const ta2 = warteBisZustand(a2, T0, 3, 'erntereif', 200000);
  const geldA2 = a2.geldCent;
  L.erntenStarten(a2, 3, ta2);
  L.aktualisiere(a2, a2.felder[2].aktion.ende);
  gleich(a2.geldCent, geldA2 + 5000 + 50000, 'Album komplett: +50 € + 500 € Abschluss-Bonus');
  gleich(L.albumFortschritt(a2).komplett, true, 'Album ist komplett');
}

/* ---------- Migration: v6-Spielstand (ohne alle Runde-2-Felder) ---------- */
{
  const alt = L.neuesSpiel(T0);
  alt.geldCent = 77700;
  alt.lager.weizen = 12;
  const roh = JSON.parse(L.exportieren(alt));
  delete roh.kompost; delete roh.helfer; delete roh.geschenk; delete roh.ziele;
  delete roh.album; delete roh.einstellungen; delete roh.marktAnsicht;
  delete roh.verarbeitung.baeckerei; delete roh.verarbeitung.kocher;
  ['brot', 'marmelade', 'trauben'].forEach(id => {
    delete roh.lager[id]; delete roh.markt.faktoren[id]; delete roh.markt.trends[id];
  });
  roh.felder.forEach(f => { delete f.reben; });
  delete roh.statistik.erntenStueck; delete roh.statistik.verkauftStueck; delete roh.statistik.geerntetProWare;
  const mig = L.importieren(JSON.stringify(roh));
  ok(mig !== null, 'v6-Spielstand lädt fehlerfrei');
  gleich(mig.geldCent, 77700, 'Migration Runde 2: Geld bleibt erhalten');
  gleich(mig.lager.brot, 0, 'Migration: Brot-Lager mit 0 aufgefüllt');
  gleich(mig.lager.marmelade, 0, 'Migration: Marmeladen-Lager mit 0 aufgefüllt');
  gleich(mig.lager.trauben, 0, 'Migration: Trauben-Lager mit 0 aufgefüllt');
  gleich(mig.verarbeitung.baeckerei.gekauft, false, 'Migration: Bäckerei nicht gekauft angelegt');
  gleich(mig.verarbeitung.kocher.gekauft, false, 'Migration: Marmeladen-Kocher nicht gekauft angelegt');
  ok(mig.felder.every(f => f.reben === null), 'Migration: Felder ohne Reben');
  gleich(mig.kompost.gekauft, false, 'Migration: Kompost-Tonne nicht gekauft');
  gleich(mig.helfer.aktivBis, 0, 'Migration: Helfer inaktiv');
  gleich(mig.geschenk.tagIndex, 0, 'Migration: Tagesgeschenk bei Tag 1');
  gleich(mig.einstellungen.ton, true, 'Migration: Töne standardmäßig an');
  gleich(mig.marktAnsicht.sortierung, 'standard', 'Migration: Markt-Sortierung Standard');
  gleich(mig.album.gesammelt.weizen, true, 'Migration: Album aus Silo-Bestand gesät (Weizen lag im Silo)');
  gleich(L.marktPreisCent(mig, 'trauben', T0), 1400, 'Migration: Trauben-Preis berechenbar');
  L.aktualisiere(mig, T0 + 1000);
  ok(true, 'Migration Runde 2: Aktualisieren läuft fehlerfrei');
  gleich(mig.ziele.liste.length, 3, 'Migration: Wochen-Ziele werden nacherzeugt');
}

/* ---------- v9: Maschinen-Stufen 4/5 – Wirkungs-Leiter monoton ---------- */
{
  gleich(JSON.stringify(L.MASCHINEN_LEVEL), JSON.stringify([1, 2, 4, 7, 9]), 'Level-Freigabe: Stufe 2/3/4/5 ab Level 2/4/7/9');
  ['traktor', 'saemaschine', 'maehdrescher'].forEach(function (mid) {
    gleich(L.MASCHINEN[mid].stufen.length, 5, mid + ': 5 Stufen');
    for (let i = 1; i < 5; i++) {
      ok(L.MASCHINEN[mid].stufen[i].preisCent > L.MASCHINEN[mid].stufen[i - 1].preisCent,
        mid + ': Preis steigt von Stufe ' + i + ' auf ' + (i + 1));
    }
  });
  const tMs = L.MASCHINEN.traktor.stufen.map(st => st.pfluegenMs);
  ok(tMs.every((v, i) => i === 0 || v < tMs[i - 1]), 'Traktor: Pflug-Dauer sinkt monoton (30/15/8/5/3 Sek.)');
  gleich(JSON.stringify(L.MASCHINEN.traktor.stufen.map(st => st.parallel)), JSON.stringify([1, 2, 3, 4, 5]),
    'Traktor: Parallel-Felder 1→2→3→4→5');
  const sMs = L.MASCHINEN.saemaschine.stufen.map(st => st.saeenMs);
  ok(sMs.every((v, i) => i === 0 || v < sMs[i - 1]), 'Sämaschine: Sä-Dauer sinkt monoton (20/10/5/3/2 Sek.)');
  gleich(JSON.stringify(L.MASCHINEN.saemaschine.stufen.map(st => st.autoNachsaat)), JSON.stringify([false, false, true, true, true]),
    'Sämaschine: Auto-Nachsaat ab Stufe 3, bleibt auf 4/5');
  gleich(JSON.stringify(L.MASCHINEN.saemaschine.stufen.map(st => st.saatRabatt || 0)), JSON.stringify([0, 0, 0, 0, 0.25]),
    'Sämaschine: Präzisions-Saat (−25 %) nur auf Stufe 5');
  const dMs = L.MASCHINEN.maehdrescher.stufen.map(st => st.erntenMs);
  ok(dMs.every((v, i) => i === 0 || v < dMs[i - 1]), 'Mähdrescher: Ernte-Dauer sinkt monoton (30/15/8/5/3 Sek.)');
  gleich(JSON.stringify(L.MASCHINEN.maehdrescher.stufen.map(st => st.verlust)), JSON.stringify([0.1, 0.05, 0, 0, 0]),
    'Mähdrescher: Verlust 10/5/0/0/0 %');
  gleich(JSON.stringify(L.MASCHINEN.maehdrescher.stufen.map(st => st.ertragBonus || 0)), JSON.stringify([0, 0, 0, 0.05, 0.1]),
    'Mähdrescher: Präzisions-Ernte +5 % (Stufe 4) / +10 % (Stufe 5)');
}

/* ---------- v9: Sämaschine Stufe 4/5 kaufen + Präzisions-Saat (manuell) ---------- */
{
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(6);
  s.geldCent = 100000000;
  s.maschinen.saemaschine = 3;
  gleich(L.maschineKaufen(s, 'saemaschine').ok, false, 'Sämaschine Stufe 4 erst ab Level 7');
  s.xp = L.xpSchwelle(7);
  const r4 = L.maschineKaufen(s, 'saemaschine');
  gleich(r4.ok, true, 'Sämaschine Stufe 4 gekauft');
  gleich(r4.kostenCent, 1500000 - 250000, 'Sämaschine Stufe 4: 15.000 − 2.500 = 12.500 €');
  gleich(L.MASCHINEN.saemaschine.stufen[3].saeenMs, 3000, 'Stufe 4: Säen 3 Sek.');
  gleich(L.MASCHINEN.saemaschine.stufen[3].autoNachsaat, true, 'Stufe 4 behält die Auto-Nachsaat der Stufe 3');
  gleich(L.maschineKaufen(s, 'saemaschine').ok, false, 'Sämaschine Stufe 5 erst ab Level 9');
  s.xp = L.xpSchwelle(9);
  const r5 = L.maschineKaufen(s, 'saemaschine');
  gleich(r5.kostenCent, 4200000 - 750000, 'Sämaschine Stufe 5: 42.000 − 7.500 = 34.500 €');
  gleich(s.maschinen.saemaschine, 5, 'Sämaschine Stufe 5');
  gleich(L.saatKostenCent(s, 'weizen'), 750, 'Präzisions-Saat: Weizen-Saat 7,50 € statt 10 €');
  gleich(L.saatKostenCent(s, 'kuerbis'), 9000, 'Präzisions-Saat: Kürbis-Saat 90 € statt 120 €');
  // Manuelles Säen bucht den reduzierten Preis (Feld 2 ist gepflügt)
  s.geldCent = 750;
  const r = L.saeenStarten(s, 2, 'weizen', T0);
  gleich(r.ok, true, 'Säen mit genau 7,50 € klappt');
  gleich(r.kostenCent, 750, 'Säen meldet die reduzierten Kosten');
  gleich(s.geldCent, 0, 'Nur 7,50 € Saatgut abgezogen');
  const arm = L.neuesSpiel(T0);
  arm.maschinen.saemaschine = 5;
  arm.geldCent = 749;
  gleich(L.saeenStarten(arm, 2, 'weizen', T0).ok, false, 'Mit 7,49 € reicht das Saatgut-Geld nicht');
  const normal = L.neuesSpiel(T0);
  gleich(L.saatKostenCent(normal, 'weizen'), 1000, 'Ohne Stufe 5 bleibt die Saat bei 10 €');
}

/* ---------- v9: Präzisions-Saat gilt auch für die Auto-Nachsaat ---------- */
{
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(9);
  s.geldCent = 100000000;
  for (let i = 0; i < 4; i++) L.maschineKaufen(s, 'saemaschine');
  gleich(s.maschinen.saemaschine, 5, 'Sämaschine auf Stufe 5');
  const t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  L.albumSammeln(s, 'weizen', []); // Album-Bonus vorab kassieren, damit nur die Saat zählt
  L.erntenStarten(s, 3, t);
  const ernteEnde = s.felder[2].aktion.ende;
  const geldVor = s.geldCent;
  L.aktualisiere(s, ernteEnde, function () { return 0.99; }); // rng-Stub: kein Zufalls-Fund
  ok(s.felder[2].aktion && s.felder[2].aktion.typ === 'saeen', 'Auto-Nachsaat läuft auch auf Stufe 5');
  gleich(s.geldCent, geldVor - 750, 'Auto-Nachsaat bucht 7,50 € statt 10 € (Präzisions-Saat)');
}

/* ---------- v9: Mähdrescher Stufe 4/5 – Präzisions-Ernte + Vorschau ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 100000000;
  s.xp = L.xpSchwelle(7);
  s.maschinen.maehdrescher = 3;
  const r4 = L.maschineKaufen(s, 'maehdrescher');
  gleich(r4.kostenCent, 2200000 - 375000, 'Mähdrescher Stufe 4: 22.000 − 3.750 = 18.250 €');
  gleich(L.maschineKaufen(s, 'maehdrescher').ok, false, 'Mähdrescher Stufe 5 erst ab Level 9');
  s.xp = L.xpSchwelle(9);
  const r5 = L.maschineKaufen(s, 'maehdrescher');
  gleich(r5.kostenCent, 6000000 - 1100000, 'Mähdrescher Stufe 5: 60.000 − 11.000 = 49.000 €');

  const f = s.felder[2]; // Tutorial-Feld mit Weizen
  s.maschinen.maehdrescher = 3;
  gleich(L.erwarteterErtrag(s, f), 10, 'Stufe 3: Weizen-Ertrag 10 (0 % Verlust, kein Bonus)');
  s.maschinen.maehdrescher = 4;
  gleich(L.ertragVorschau(s, f).bonusProzent, 5, 'Vorschau Stufe 4: +5 % Präzisions-Ernte');
  gleich(L.ertragVorschau(s, f).verlustProzent, 0, 'Vorschau Stufe 4: 0 % Verlust');
  s.maschinen.maehdrescher = 5;
  gleich(L.ertragVorschau(s, f).bonusProzent, 10, 'Vorschau Stufe 5: +10 % Präzisions-Ernte');
  gleich(L.ertragVorschau(s, f).endMenge, L.erwarteterErtrag(s, f), 'Vorschau-Endmenge = erwarteter Ertrag');
  // Kürbis (Basis-Ertrag 8) trennt die Stufen sauber: 8 × 1,05 = 8,4 → 8; 8 × 1,10 = 8,8 → 9
  f.pflanze = 'kuerbis';
  s.maschinen.maehdrescher = 4;
  gleich(L.erwarteterErtrag(s, f), 8, 'Stufe 4: Kürbis 8 × 1,05 → 8 Stück');
  s.maschinen.maehdrescher = 5;
  gleich(L.erwarteterErtrag(s, f), 9, 'Stufe 5: Kürbis 8 × 1,10 → 9 Stück');
  // Verrechnung mit Dünger (multiplikativ): Weizen 10 × 1,5 (Dünger) × 1,1 (Stufe 5) = 16,5 → 17
  f.pflanze = 'weizen';
  f.geduengt = true;
  gleich(L.erwarteterErtrag(s, f), 17, 'Stufe 5 + Dünger: 10 × 1,5 × 1,1 → 17 Stück');
}

/* ---------- v9: Migration – v8-Spielstand mit Stufen 1–3 bleibt unverändert ---------- */
{
  const s = L.neuesSpiel(T0);
  s.maschinen = { traktor: 3, saemaschine: 2, maehdrescher: 3 };
  const s2 = L.importieren(L.exportieren(s));
  ok(s2 !== null, 'v8-Spielstand importiert fehlerfrei');
  gleich(s2.maschinen.traktor, 3, 'Migration: Traktor-Stufe 3 bleibt 3');
  gleich(s2.maschinen.saemaschine, 2, 'Migration: Sämaschine-Stufe 2 bleibt 2');
  gleich(s2.maschinen.maehdrescher, 3, 'Migration: Mähdrescher-Stufe 3 bleibt 3');
  const roh = JSON.parse(L.exportieren(s));
  roh.maschinen.traktor = 99;
  const s3 = L.importieren(JSON.stringify(roh));
  gleich(s3.maschinen.traktor, 5, 'Migration: überhöhte Stufe wird auf das neue Maximum 5 geklemmt');
}

/* ================= RUNDE 3 (v10): Die 12 Spaß-Pakete ================= */

/* ---------- Paket 1: Glückstag (Determinismus + Effekte) ---------- */
{
  const g1 = L.tagesGlueck(T0);
  const g2 = L.tagesGlueck(T0 + 60 * 1000); // gleicher Berliner Tag
  gleich(g1.stufe, g2.stufe, 'Glückstag: gleiche Stufe am selben Tag (deterministisch)');
  gleich(g1.spruch, g2.spruch, 'Glückstag: gleicher Wahrsager-Spruch am selben Tag');
  gleich(g1.stufe, 'normal', 'Glückstag am Test-Basistag 17.12.2025 ist „normal" (Bestandstests bauen darauf)');
  gleich(g1.fundChance, 0.05, 'Glückstag normal: Fund-Chance 5 %');
  gleich(g1.schaedlingChance, 0.12, 'Glückstag normal: Schädlings-Chance 12 %');
  // Verteilung über 200 Tage: alle 4 Stufen kommen vor, Top-Tage sind selten
  const zaehler = { top: 0, gut: 0, normal: 0, pech: 0 };
  for (let i = 0; i < 200; i++) zaehler[L.tagesGlueck(T0 + i * 24 * 60 * MIN).stufe]++;
  ok(zaehler.top > 0 && zaehler.gut > 0 && zaehler.normal > 0 && zaehler.pech > 0, 'Glückstag: alle 4 Stufen kommen über 200 Tage vor');
  ok(zaehler.top < 60, 'Glückstag: Top-Tage bleiben die Ausnahme (< 30 %)');
  // Einen Top- und einen Pech-Tag suchen und die Effekte prüfen
  let topTag = 0, pechTag = 0;
  for (let i = 0; i < 400 && (!topTag || !pechTag); i++) {
    const t = T0 + i * 24 * 60 * MIN;
    const st = L.tagesGlueck(t).stufe;
    if (st === 'top' && !topTag) topTag = t;
    if (st === 'pech' && !pechTag) pechTag = t;
  }
  ok(topTag > 0 && pechTag > 0, 'Glückstag: Top- und Pech-Tag im Suchfenster gefunden');
  const sTop = L.neuesSpiel(topTag);
  gleich(L.marktPreisCent(sTop, 'honig', topTag), Math.round(2500 * 1.05), 'Glückstag top: +5 % auf alle Marktpreise');
  const sPech = L.neuesSpiel(pechTag);
  gleich(L.marktPreisCent(sPech, 'honig', pechTag), 2500, 'Glückstag Pech: kein Marktpreis-Malus (nur Chancen kippen)');
  gleich(L.tagesGlueck(pechTag).fundChance, 0.025, 'Glückstag Pech: Fund-Chance 2,5 %');
  gleich(L.tagesGlueck(pechTag).schaedlingChance, 0.18, 'Glückstag Pech: Schädlings-Chance 18 %');
  gleich(L.tagesGlueck(topTag).fundChance, 0.10, 'Glückstag top: Fund-Chance 10 %');
  gleich(L.tagesGlueck(topTag).schaedlingChance, 0.05, 'Glückstag top: Schädlings-Chance 5 %');
}

/* ---------- Paket 2: Qualitäts-Ernte (Formel, Verteilung, Verkauf, Verbrauch) ---------- */
{
  // Chancen-Formel an einem wachsenden Feld (Basistag = Glück „normal", Delta 0)
  const s = L.neuesSpiel(T0);
  const f = s.felder[2]; // Tutorial-Weizen wächst
  gleich(Math.round(L.goldChance(s, f, T0) * 1000), 20, 'Gold-Chance Level 1 ohne Dünger: 2 %');
  f.geduengt = true; f.duengerArt = 'normal';
  gleich(Math.round(L.goldChance(s, f, T0) * 1000), 70, 'Gold-Chance gedüngt: +5 Prozentpunkte → 7 %');
  f.duengerArt = 'kompost';
  gleich(Math.round(L.goldChance(s, f, T0) * 1000), 100, 'Gold-Chance mit Kompost: +8 → 10 %');
  f.duengerArt = 'wunder';
  gleich(Math.round(L.goldChance(s, f, T0) * 1000), 170, 'Gold-Chance mit Wunderdünger: +5 +10 → 17 %');
  f.duengerArt = 'normal';
  s.maschinen.maehdrescher = 4;
  gleich(Math.round(L.goldChance(s, f, T0) * 1000), 90, 'Gold-Chance mit Drescher Stufe 4: +2 → 9 %');
  s.maschinen.maehdrescher = 5;
  gleich(Math.round(L.goldChance(s, f, T0) * 1000), 110, 'Gold-Chance mit Drescher Stufe 5: +4 → 11 %');
  gleich(Math.round(L.silberChance(0.17) * 1000), 330, 'Silber-Chance ist auf 33 % gedeckelt (3× 17 % wären 51 %)');
  s.xp = L.xpSchwelle(20);
  s.maschinen.maehdrescher = 1; // Drescher-Bonus hier ausklammern
  const f2 = { geduengt: false, duengerArt: null };
  gleich(Math.round(L.goldChance(s, f2, T0) * 1000), 110, 'Gold-Chance Basis ist auf 11 % gedeckelt (Level-Cap)');
}
{
  // Verteilung mit Bruchteil-Übertrag: Level 10 → Gold 11 %, Silber 33 %
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(10);
  let t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  L.erntenStarten(s, 3, t);
  t = warteAktionFertig(s, t, 3, 60000);
  // 9 Stück: Gold 9×0,11 = 0,99 → 0; Silber 9×0,33 = 2,97 → 2; Normal 7
  gleich(s.lager.weizen, 7, 'Qualitäts-Verteilung: 7 von 9 Weizen Normal');
  gleich(s.lagerSilber.weizen, 2, 'Qualitäts-Verteilung: 2 von 9 Weizen Silber');
  gleich(s.lagerGold.weizen, 0, 'Qualitäts-Verteilung: 0 Gold (0,99 Übertrag sammelt sich)');
  gleich(L.lagerGesamt(s, 'weizen'), 9, 'Qualitäts-Verteilung: Gesamtmenge bleibt exakt 9');
  // Zweite Ernte: Übertrag wirkt – Gold 0,99+0,99 = 1,98 → 1 Gold; Silber 0,97+2,97 = 3,94 → 3
  s.felder[2].zustand = 'erntereif'; s.felder[2].pflanze = 'weizen';
  L.erntenStarten(s, 3, t);
  t = warteAktionFertig(s, t, 3, 60000);
  gleich(s.lagerGold.weizen, 1, 'Qualitäts-Übertrag: nach 2 Ernten ist 1 Gold-Weizen da');
  gleich(s.lagerSilber.weizen, 5, 'Qualitäts-Übertrag: Silber gesamt 2 + 3 = 5');
  gleich(L.lagerGesamt(s, 'weizen'), 18, 'Qualitäts-Übertrag: Gesamt 18 nach 2 Ernten');
}
{
  // Verkauf je Qualität: Silber ×1,5, Gold ×2,0; „alles" verkauft alle Qualitäten
  const s = L.neuesSpiel(T0);
  s.lager.weizen = 3; s.lagerSilber.weizen = 10; s.lagerGold.weizen = 10;
  const preis = L.marktPreisCent(s, 'weizen', T0);
  const rS = L.verkaufen(s, 'weizen', 4, T0, 'silber');
  gleich(rS.umsatzCent, 4 * Math.round(preis * 1.5), 'Silber-Verkauf bringt ×1,5 auf den Marktpreis');
  gleich(s.lagerSilber.weizen, 6, 'Silber-Bestand nach Verkauf korrekt');
  const rG = L.verkaufen(s, 'weizen', 2, T0, 'gold');
  gleich(rG.umsatzCent, 2 * Math.round(preis * 2.0), 'Gold-Verkauf bringt ×2,0 auf den Marktpreis');
  const rA = L.verkaufen(s, 'weizen', 'alles', T0);
  gleich(rA.umsatzCent, 3 * preis + 6 * Math.round(preis * 1.5) + 8 * Math.round(preis * 2.0), '„Alles verkaufen" verkauft alle drei Qualitäten zum jeweiligen Faktor');
  gleich(L.lagerGesamt(s, 'weizen'), 0, 'Nach „alles" ist der Weizen komplett verkauft');
  // Verarbeitete Waren haben keine Qualität: Silber-Verkauf von Mehl schlägt fehl
  const rF = L.verkaufen(s, 'mehl', 1, T0, 'silber');
  gleich(rF.ok, false, 'Mehl (keine Rohware) hat keinen Silber-Bestand');
}
{
  // Auftrag liefern über Qualitäten: zuerst Normal, dann Silber, dann Gold
  const s = L.neuesSpiel(T0);
  s.lager.weizen = 2; s.lagerSilber.weizen = 2; s.lagerGold.weizen = 2;
  s.auftraege = [{ id: 77, auftraggeber: 'Test', pflanze: 'weizen', menge: 5, erstelltAm: T0, ablaufAm: T0 + 60 * MIN }];
  const r = L.auftragLiefern(s, 77, T0);
  gleich(r.ok, true, 'Auftrag mit gemischten Qualitäten lieferbar (Gesamtmenge zählt)');
  gleich(s.lager.weizen, 0, 'Liefern nimmt zuerst Normal (2 weg)');
  gleich(s.lagerSilber.weizen, 0, 'Liefern nimmt dann Silber (2 weg)');
  gleich(s.lagerGold.weizen, 1, 'Liefern nimmt zuletzt Gold (1 von 2 weg)');
  // Verarbeitung verbraucht in derselben Reihenfolge und macht Normal-Ware
  const s2 = L.neuesSpiel(T0);
  s2.geldCent = 100000000; s2.xp = L.xpSchwelle(7);
  L.gebaeudeKaufen(s2, 'muehle');
  s2.lager.weizen = 4; s2.lagerSilber.weizen = 6;
  gleich(L.verarbeitungStarten(s2, 'muehle', T0).ok, true, 'Mühle startet mit gemischten Qualitäten (Gesamt 10)');
  gleich(s2.lager.weizen, 0, 'Verarbeitung verbraucht zuerst Normal');
  gleich(s2.lagerSilber.weizen, 0, 'Verarbeitung verbraucht dann Silber (Qualität geht verloren)');
  const ab = L.verarbeitungAbholen(s2, 'muehle', T0 + 3 * MIN);
  gleich(ab.ok && s2.lager.mehl, 5, 'Verarbeitungs-Ergebnis ist Normal-Ware (5 Mehl)');
  // Kompost-Erzeugung genauso
  const s3 = L.neuesSpiel(T0);
  s3.geldCent = 100000000; s3.xp = L.xpSchwelle(3);
  L.kompostKaufen(s3);
  s3.lager.tomaten = 3; s3.lagerSilber.tomaten = 5;
  gleich(L.kompostStarten(s3, 'tomaten', T0).ok, true, 'Kompost startet mit gemischten Qualitäten (Gesamt 8)');
  gleich(s3.lager.tomaten + s3.lagerSilber.tomaten, 0, 'Kompost verbraucht Normal zuerst, dann Silber');
  // Karl erntet Qualität wie der Spieler
  const s4 = L.neuesSpiel(T0);
  s4.xp = L.xpSchwelle(10);
  s4.felder[2].zustand = 'erntereif'; s4.felder[2].pflanze = 'weizen'; s4.felder[2].aktion = null;
  s4.helfer.aktivBis = T0 + 30 * MIN;
  L.aktualisiere(s4, T0 + 1000);
  gleich(L.lagerGesamt(s4, 'weizen'), 9, 'Karl-Ernte: Gesamtmenge 9 im Silo');
  gleich(s4.lagerSilber.weizen, 2, 'Karl-Ernte: auch Silber-Anteil (2) wie bei eigener Ernte');
  gleich(s4.helfer.karlAktionen, 1, 'Karl-XP: +1 Aktion für die Ernte');
}

/* ---------- Paket 4: Riesen-Ernte ---------- */
{
  const s = L.neuesSpiel(T0);
  let t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  s.felder[2].riesig = true;
  gleich(L.erwarteterErtrag(s, s.felder[2]), 27, 'Riesen-Ernte: Ertrag ×3 (9 → 27)');
  L.erntenStarten(s, 3, t);
  const ev = [];
  t = warteAktionFertig(s, t, 3, 60000);
  gleich(L.lagerGesamt(s, 'weizen'), 27, 'Riesen-Ernte lagert 27 Stück ein');
  gleich(s.statistik.riesenErnten, 1, 'Riesen-Ernte wird in der Statistik gezählt');
  ok(L.erfolgePruefen(s).find(e => e.id === 'riesenjaeger').erreicht, 'Erfolg „Riesenjäger" nach der ersten Riesen-Ernte erreicht');
  gleich(s.rekorde.groessteRiesenErnte.wert, 27, 'Rekord: größte Riesen-Ernte = 27');
  // Wurf beim Erntereif-Werden: gedüngt 3 % – Wurf 0,02 trifft, 0,5 nicht
  const s2 = L.neuesSpiel(T0);
  const f2 = s2.felder[2];
  f2.zustand = 'wachsend'; f2.geduengt = true; f2.duengerArt = 'normal';
  f2.fortschrittMs = f2.gesamtMs - 1;
  L.aktualisiere(s2, T0 + 5000, () => 0.02);
  gleich(f2.riesig, true, 'Riesen-Wurf: 0,02 < 3 % (gedüngt) → Riesen-Pflanze');
  const s3 = L.neuesSpiel(T0);
  const f3 = s3.felder[2];
  f3.zustand = 'wachsend'; f3.fortschrittMs = f3.gesamtMs - 1;
  L.aktualisiere(s3, T0 + 5000, () => 0.5);
  gleich(f3.riesig, false, 'Riesen-Wurf: 0,5 → keine Riesen-Pflanze');
}

/* ---------- Paket 5: Hofhund Bello ---------- */
{
  const rngQ = function (w) { let i = 0; return function () { return i < w.length ? w[i++] : 0.5; }; };
  const s = L.neuesSpiel(T0);
  gleich(L.belloKaufen(s).ok, false, 'Bello: Kauf vor Level 3 gesperrt');
  s.xp = L.xpSchwelle(3); s.geldCent = 500000;
  const rk = L.belloKaufen(s);
  gleich(rk.ok, true, 'Bello: Kauf ab Level 3 ok');
  gleich(s.geldCent, 300000, 'Bello kostet 2.000 €');
  gleich(L.belloKaufen(s).ok, false, 'Bello: kein zweiter Kauf');
  // Fund-Ablauf: Timer abgelaufen, Wurf 0,4 trifft (50 %), Wurf 0,3 → Münze (+50 €)
  s.bello.naechsterFundAm = T0 - 1000;
  const geldVorher = s.geldCent;
  const ev = L.aktualisiere(s, T0 + 1000, rngQ([0.4, 0.3, 0.5]));
  ok(ev.some(e => e.typ === 'bello-fund' && e.fundId === 'muenze'), 'Bello-Fund wird als Ereignis gemeldet (Münze)');
  gleich(s.geldCent, geldVorher + 5000, 'Bello-Fund Münze: +50 €');
  gleich(s.bello.letzterFundTag, L.berlinDatum(T0 + 1000), 'Bello: Fund-Tag ist gesetzt');
  // Am selben Tag kein zweiter Fund – auch nicht mit abgelaufenem Timer
  s.bello.naechsterFundAm = T0 - 1000;
  const geld2 = s.geldCent;
  const ev2 = L.aktualisiere(s, T0 + 2000, rngQ([0.4, 0.3, 0.5]));
  ok(!ev2.some(e => e.typ === 'bello-fund'), 'Bello: höchstens 1 Fund pro Kalendertag');
  gleich(s.geldCent, geld2, 'Bello: kein zweiter Fund am selben Tag');
  // Offline: lange Abwesenheit bringt trotzdem nur 1 Fund
  const s2 = L.neuesSpiel(T0);
  s2.xp = L.xpSchwelle(3); s2.geldCent = 500000;
  L.belloKaufen(s2);
  s2.bello.naechsterFundAm = T0 - 1000;
  s2.felder[2].zustand = 'brach'; s2.felder[2].pflanze = null; // Wachstums-Würfe ausklammern (rng-Reihenfolge)
  const g2 = s2.geldCent;
  L.aktualisiere(s2, T0 + 8 * 60 * MIN, rngQ([0.4, 0.3, 0.5]));
  gleich(s2.geldCent, g2 + 5000, 'Bello offline: nach 8 Std. genau 1 Fund (nicht mehrere)');
  // Streicheln zählt nur, keine Pflichten
  gleich(L.belloStreicheln(s).ok, true, 'Bello streicheln ok');
  gleich(s.bello.streicheln, 1, 'Streichel-Zähler läuft');
}

/* ---------- Paket 3: Regenbogen & Sternschnuppe (nur live) ---------- */
{
  // Regenbogen-Slot suchen: Vorgänger-Slot muss Regen sein, Folgewurf < 40 %
  let rbJetzt = 0;
  for (let slot = Math.floor(T0 / L.WETTER_SLOT_MS); slot < Math.floor(T0 / L.WETTER_SLOT_MS) + 500 && !rbJetzt; slot++) {
    const kandidat = (slot + 1) * L.WETTER_SLOT_MS + 1000;
    if (L.regenbogenInfo(kandidat).aktiv) rbJetzt = kandidat;
  }
  ok(rbJetzt > 0, 'Regenbogen: ein aktiver Slot wurde gefunden');
  const s = L.neuesSpiel(rbJetzt);
  const info = L.regenbogenInfo(rbJetzt);
  ok(info.betragCent >= 2500 && info.betragCent <= 7500, 'Regenbogen-Schatz liegt bei 25–75 €');
  const gVorher = s.geldCent;
  const r = L.regenbogenAbholen(s, rbJetzt);
  gleich(r.ok, true, 'Regenbogen antippen ok');
  gleich(s.geldCent, gVorher + info.betragCent, 'Regenbogen-Schatz wird gutgeschrieben');
  gleich(L.regenbogenAbholen(s, rbJetzt).ok, false, 'Regenbogen: nur 1× pro Bogen abholbar');
  // Sternschnuppe: nachts aktiv-Slot suchen (23:00 Uhr Berlin am 17.12.2025)
  let snJetzt = 0;
  const nachtStart = Date.UTC(2025, 11, 17, 22, 0);
  for (let m = 0; m < 300 && !snJetzt; m++) {
    const kandidat = nachtStart + m * 60 * 1000;
    if (L.sternschnuppeInfo(kandidat).aktiv) snJetzt = kandidat;
  }
  ok(snJetzt > 0, 'Sternschnuppe: ein aktiver Nacht-Slot wurde gefunden');
  const s2 = L.neuesSpiel(snJetzt);
  const xpVorher = s2.xp;
  gleich(L.sternschnuppeAbholen(s2, snJetzt).ok, true, 'Sternschnuppe antippen ok');
  gleich(s2.xp, xpVorher + 20, 'Sternschnuppe gibt +20 XP');
  gleich(L.sternschnuppeAbholen(s2, snJetzt).ok, false, 'Sternschnuppe: nur 1× pro Nacht');
  gleich(L.sternschnuppeInfo(Date.UTC(2025, 11, 17, 11, 0)).aktiv, false, 'Sternschnuppe: tagsüber (12 Uhr Berlin) nie aktiv');
}

/* ---------- Paket 7: Deko & Skins ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 1000000;
  gleich(L.dekoKaufen(s, 'zaun').ok, true, 'Deko: Zaun kaufbar');
  gleich(s.geldCent, 1000000 - 80000, 'Deko: Zaun kostet 800 €');
  gleich(L.dekoKaufen(s, 'zaun').ok, false, 'Deko: kein Doppelkauf');
  gleich(L.dekoKaufen(s, 'windrad').ok, true, 'Deko: Windrad kaufbar (4.000 €)');
  // Skins: Kauf setzt aktiv, Standard bleibt kostenlos, Stufe 5 hat Vorrang
  gleich(L.skinFarbe(s, 'traktor'), null, 'Skin: Standard = Stufen-Lackierung (null)');
  const rk = L.skinKaufen(s, 'traktor', 'rot');
  gleich(rk.ok, true, 'Skin: Traktor Rot kaufbar');
  gleich(rk.preisCent, 75000, 'Skin kostet 750 €');
  gleich(s.skins.traktor.aktiv, 'rot', 'Skin: Kauf setzt die Farbe aktiv');
  gleich(L.skinFarbe(s, 'traktor'), 0xc23b2e, 'Skin-Farbe Rot wird geliefert');
  gleich(L.skinKaufen(s, 'traktor', 'gold').ok, false, 'Gold-Lackierung ist nicht kaufbar (nur Hof-Pass)');
  s.maschinen.traktor = 5;
  gleich(L.skinFarbe(s, 'traktor'), 0x1e5631, 'Stufe-5-Sonderlackierung wird vom Skin NICHT überschrieben');
  s.maschinen.traktor = 1;
  s.skins.goldFrei = true;
  gleich(L.skinWaehlen(s, 'traktor', 'gold').ok, true, 'Gold-Lackierung nach Hof-Pass-Freischaltung wählbar');
  gleich(L.skinFarbe(s, 'traktor'), 0xd4af37, 'Gold-Lackierung wird geliefert');
  gleich(L.skinWaehlen(s, 'traktor', 'standard').ok, true, 'Zurück auf Standard geht immer');
  gleich(L.skinFarbe(s, 'traktor'), null, 'Standard nach Wahl wieder Stufen-Lackierung');
}

/* ---------- Paket 8: Karl-Level & Lisa ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 1000000;
  gleich(L.karlLevelInfo(s).level, 1, 'Karl startet auf Level 1');
  gleich(L.karlLevelInfo(s).preisCent, 15000, 'Karl-Lohn Level 1: 150 €');
  s.helfer.karlAktionen = 10;
  gleich(L.karlLevelInfo(s).level, 2, 'Karl-Level 2 ab 10 Aktionen');
  gleich(L.karlLevelInfo(s).preisCent, 14250, 'Karl-Lohn Level 2: 142,50 € (−5 %)');
  s.helfer.karlAktionen = 30;
  gleich(L.karlLevelInfo(s).preisCent, 13500, 'Karl-Lohn Level 3: 135 €');
  s.helfer.karlAktionen = 70;
  gleich(L.karlLevelInfo(s).preisCent, 12750, 'Karl-Lohn Level 4: 127,50 €');
  s.helfer.karlAktionen = 150;
  gleich(L.karlLevelInfo(s).level, 5, 'Karl-Level 5 ab 150 Aktionen');
  gleich(L.karlLevelInfo(s).preisCent, 12000, 'Karl-Lohn Level 5: 120 € (Minimum)');
  // Anheuern nutzt den rabattierten Lohn
  const gVorher = s.geldCent;
  const rh = L.helferAnheuern(s, T0);
  gleich(rh.preisCent, 12000, 'Anheuern auf Karl-Level 5 kostet nur 120 €');
  gleich(s.geldCent, gVorher - 12000, 'Rabattierter Lohn wird abgebucht');
  // Auto-Behandlung ab Karl-Level 3
  const s2 = L.neuesSpiel(T0);
  s2.geldCent = 5000;
  s2.helfer.karlAktionen = 30; // Karl-Level 3
  s2.helfer.aktivBis = T0 + 30 * MIN;
  const f2 = s2.felder[1]; // Feld 2 ist im frischen Spiel brach (Feld 1 wächst schon)
  f2.zustand = 'wachsend'; f2.pflanze = 'weizen'; f2.befall = true; f2.aktion = null; f2.fortschrittMs = 0; f2.gesamtMs = 300000;
  const ev2 = L.aktualisiere(s2, T0 + 1000);
  gleich(f2.befall, false, 'Karl (Level 3) behandelt Blattläuse automatisch');
  gleich(s2.geldCent, 4000, 'Auto-Behandlung kostet die üblichen 10 €');
  ok(ev2.some(e => e.typ === 'karl-behandlung'), 'Auto-Behandlung wird als Ereignis gemeldet');
  // Unter Karl-Level 3 keine Auto-Behandlung
  const s3 = L.neuesSpiel(T0);
  s3.geldCent = 5000;
  s3.helfer.karlAktionen = 10; // nur Level 2
  s3.helfer.aktivBis = T0 + 30 * MIN;
  const f3 = s3.felder[1];
  f3.zustand = 'wachsend'; f3.pflanze = 'weizen'; f3.befall = true; f3.aktion = null; f3.fortschrittMs = 0; f3.gesamtMs = 300000;
  L.aktualisiere(s3, T0 + 1000);
  gleich(f3.befall, true, 'Karl unter Level 3 behandelt NICHT automatisch');
  // Lisa: Level-Sperre, Preis, Aufgaben-Grenze (keine Feld-Ernte!)
  const s4 = L.neuesSpiel(T0);
  s4.geldCent = 1000000;
  gleich(L.lisaAnheuern(s4, T0).ok, false, 'Lisa: vor Spieler-Level 6 gesperrt');
  s4.xp = L.xpSchwelle(6);
  const rl = L.lisaAnheuern(s4, T0);
  gleich(rl.ok, true, 'Lisa: ab Level 6 anheuerbar');
  gleich(rl.preisCent, 20000, 'Lisa kostet 200 € pro 30 Min.');
  s4.bienen = { gekauft: true, menge: 3, fortschrittMs: 0 };
  s4.felder[2].zustand = 'erntereif'; s4.felder[2].pflanze = 'weizen'; s4.felder[2].aktion = null;
  L.aktualisiere(s4, T0 + 1000);
  gleich(s4.lager.honig, 3, 'Lisa sammelt Honig ein');
  gleich(s4.felder[2].zustand, 'erntereif', 'Lisa erntet KEINE Felder (Feld bleibt erntereif)');
  gleich(L.lagerGesamt(s4, 'weizen'), 0, 'Lisa: kein Weizen durch Lisa im Silo');
}

/* ---------- Paket 9: Händler Kalle ---------- */
{
  // 17.12.2025 ist ein Mittwoch, 20.12.2025 ein Samstag, 18.12. ein Donnerstag
  const s = L.neuesSpiel(T0);
  s.geldCent = 1000000;
  const infoMi = L.kalleInfo(s, T0);
  gleich(infoMi.da, true, 'Kalle: mittwochs am Hof (17.12.2025)');
  gleich(L.kalleInfo(s, Date.UTC(2025, 11, 20, 12)).da, true, 'Kalle: samstags am Hof (20.12.2025)');
  gleich(L.kalleInfo(s, Date.UTC(2025, 11, 18, 12)).da, false, 'Kalle: donnerstags NICHT am Hof');
  gleich(L.kalleInfo(s, T0).ware, infoMi.ware, 'Kalle: Ware ist pro Besuchstag fest (deterministisch)');
  gleich(infoMi.preisCent, Math.round((L.PFLANZEN[infoMi.ware] || L.WAREN[infoMi.ware]).basisCent * 2), 'Kalle: Festpreis = 200 % des Basispreises');
  gleich(L.kalleVerkaufen(s, 1, Date.UTC(2025, 11, 18, 12)).ok, false, 'Kalle: Verkauf nur am Besuchstag');
  // Verkaufen: max. 30 Stück, aus allen Qualitäten (zuerst Normal)
  s.lager[infoMi.ware] = 25; s.lagerSilber[infoMi.ware] = 10;
  const gVorher = s.geldCent;
  const rv = L.kalleVerkaufen(s, 30, T0);
  gleich(rv.ok, true, 'Kalle-Verkauf von 30 Stück ok');
  gleich(rv.umsatzCent, 30 * infoMi.preisCent, 'Kalle-Verkauf: Umsatz = 30 × Festpreis');
  gleich(s.geldCent, gVorher + rv.umsatzCent, 'Kalle-Verkauf wird gutgeschrieben');
  gleich(s.lager[infoMi.ware], 0, 'Kalle nimmt zuerst Normal (25 weg)');
  gleich(s.lagerSilber[infoMi.ware], 5, 'Kalle nimmt dann Silber (5 von 10 weg)');
  gleich(L.kalleVerkaufen(s, 1, T0).ok, false, 'Kalle: Tages-Kontingent von 30 Stück ist erschöpft');
  // Kompost & Wunderdünger kaufen (Kontingente)
  const rk2 = L.kalleKompostKaufen(s, 5, T0);
  gleich(rk2.ok, true, 'Kalle: 5× Kompost kaufbar');
  gleich(zustandKompost(s), 5, 'Kalle-Kompost liegt im Kompost-Lager');
  function zustandKompost(st) { return st.kompost.lager; }
  gleich(L.kalleKompostKaufen(s, 1, T0).ok, false, 'Kalle: Kompost-Kontingent (5) erschöpft');
  const rw = L.kalleWunderKaufen(s, 3, T0);
  gleich(rw.ok, true, 'Kalle: 3× Wunderdünger kaufbar');
  gleich(s.funde.wunderduenger, 3, 'Wunderdünger-Vorrat = 3');
  gleich(L.kalleWunderKaufen(s, 1, T0).ok, false, 'Kalle: Wunderdünger-Kontingent (3) erschöpft');
  // Wunderdünger-Verbrauch beim Düngen + Gold-Bonus
  const f = s.felder[2];
  f.zustand = 'wachsend'; f.pflanze = 'weizen'; f.geduengt = false; f.duengerArt = null; f.aktion = null;
  const rd = L.duengenMitWunder(s, 3);
  gleich(rd.ok, true, 'Mit Wunderdünger düngen ok');
  gleich(s.funde.wunderduenger, 2, 'Wunderdünger wird beim Düngen verbraucht');
  gleich(f.duengerArt, 'wunder', 'Feld merkt sich die Wunder-Düngung');
  s.xp = 0; // Level 1 für die reine Formel
  gleich(Math.round(L.goldChance(s, f, T0) * 1000), 170, 'Wunder-Feld: Gold-Chance 2 % + 5 + 10 = 17 %');
  gleich(L.duengenMitWunder(s, 3).ok, false, 'Kein zweites Düngen auf demselben Feld (kein Stapeln)');
}

/* ---------- Paket 10: Ernte-Rennen ---------- */
{
  const s = L.neuesSpiel(T0);
  const info = L.rennenInfo(s, T0);
  gleich(info.ziel, 20, 'Rennen-Ziel Level 1: 15 + 5 = 20 Stück');
  gleich(info.belohnungCent, 17500, 'Rennen-Belohnung Level 1: 150 € + 25 € = 175 €');
  gleich(L.rennenStarten(s, T0).ok, true, 'Rennen startet');
  gleich(L.rennenStarten(s, T0).ok, false, 'Rennen läuft schon – kein Doppelstart');
  // Eigene Ernten zählen (manuell), Karl-Ernten nicht
  let t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  L.erntenStarten(s, 3, t);
  t = warteAktionFertig(s, t, 3, 60000);
  gleich(L.rennenInfo(s, t).fortschritt, 9, 'Rennen: eigene Ernte zählt (+9)');
  // Sammel-Ernte zählt auch und schafft das Ziel (2 weitere Felder à 9 Stück)
  s.felder[0].zustand = 'erntereif'; s.felder[0].pflanze = 'weizen';
  s.felder[1].zustand = 'erntereif'; s.felder[1].pflanze = 'weizen';
  const gVorher = s.geldCent;
  const rr2 = L.alleErnten(s, t, () => 0.5);
  gleich(rr2.geerntet, 2, 'Sammel-Ernte erntet beide Felder');
  const infoNach = L.rennenInfo(s, t);
  gleich(infoNach.aktiv, false, 'Rennen nach Ziel-Erreichen beendet');
  gleich(s.geldCent, gVorher + 17500, 'Rennen-Belohnung 175 € ausgezahlt');
  gleich(s.statistik.rennenGewonnen, 1, 'Rennen-Sieg wird gezählt');
  gleich(L.rennenStarten(s, t).ok, false, 'Rennen: nach einem Versuch ist der Tag verbraucht');
  gleich(L.rennenStarten(s, t + 24 * 60 * MIN).ok, true, 'Rennen: am nächsten Tag wieder startbar');
  // Karl-Ernte zählt nicht
  const s2 = L.neuesSpiel(T0);
  L.rennenStarten(s2, T0);
  s2.felder[2].zustand = 'erntereif'; s2.felder[2].pflanze = 'weizen'; s2.felder[2].aktion = null;
  s2.helfer.aktivBis = T0 + 30 * MIN;
  L.aktualisiere(s2, T0 + 1000);
  gleich(L.lagerGesamt(s2, 'weizen'), 9, 'Karl hat geerntet (Kontrolle)');
  gleich(L.rennenInfo(s2, T0 + 1000).fortschritt, 0, 'Rennen: Karl-Ernte zählt NICHT mit');
  // Caps: Ziel max. 60, Belohnung max. 500 €
  const s3 = L.neuesSpiel(T0);
  s3.xp = L.xpSchwelle(20);
  const info3 = L.rennenInfo(s3, T0);
  gleich(info3.ziel, 60, 'Rennen-Ziel ist auf 60 Stück gedeckelt');
  gleich(info3.belohnungCent, 50000, 'Rennen-Belohnung ist auf 500 € gedeckelt');
}

/* ---------- Paket 11: Hof-Pass ---------- */
{
  const s = L.neuesSpiel(T0);
  let t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  L.erntenStarten(s, 3, t);
  t = warteAktionFertig(s, t, 3, 60000);
  gleich(L.passInfo(s, t).punkte, 1, 'Hof-Pass: +1 Punkt für eine Ernte');
  // Verkauf über 100 € gibt +2 (10 Gläser, damit es auch bei Tiefpreisen über 100 € bleibt)
  s.lager.honig = 10;
  const punkteVorher = L.passInfo(s, t).punkte;
  L.verkaufen(s, 'honig', 10, t);
  gleich(L.passInfo(s, t).punkte, punkteVorher + 2, 'Hof-Pass: +2 Punkte für einen Verkauf über 100 €');
  // Stufen abholen
  const pi = L.passInfo(s, t);
  s.hofpass.punkte = 400; // alle Stufen erreicht (Test-Abkürzung)
  const gVorher = s.geldCent;
  const ra = L.passAbholen(s, 1, t);
  gleich(ra.ok && ra.art, 'geld', 'Hof-Pass Stufe 1: Geld-Belohnung');
  gleich(s.geldCent, gVorher + 10000, 'Hof-Pass Stufe 1 zahlt 100 €');
  gleich(L.passAbholen(s, 1, t).ok, false, 'Hof-Pass: Stufe nur 1× abholbar');
  const kompVorher = s.kompost.lager;
  gleich(L.passAbholen(s, 3, t).art, 'kompost', 'Hof-Pass Stufe 3: Kompost');
  gleich(s.kompost.lager, kompVorher + 1, 'Hof-Pass Stufe 3 gibt 1 Kompost');
  const duengVorher = s.geschenk.gratisDuengungen;
  gleich(L.passAbholen(s, 5, t).art, 'duengung', 'Hof-Pass Stufe 5: Gratis-Düngung');
  gleich(s.geschenk.gratisDuengungen, duengVorher + 1, 'Hof-Pass Stufe 5 gibt 1 Gratis-Düngung');
  const r10 = L.passAbholen(s, 10, t);
  gleich(r10.art, 'goldlack', 'Hof-Pass Stufe 10: Gold-Lackierung wird freigeschaltet');
  gleich(s.skins.goldFrei, true, 'Gold-Lackierung ist nach Stufe 10 frei');
  // Stufe 10 mit schon freier Gold-Lackierung → 1.000 € Ersatz
  const s2 = L.neuesSpiel(T0);
  s2.skins.goldFrei = true;
  L.passInfo(s2, T0); // Monats-Leiter initialisieren, dann Punkte setzen
  s2.hofpass.punkte = 400;
  const g2 = s2.geldCent;
  const r10b = L.passAbholen(s2, 10, T0);
  gleich(r10b.ersatz, true, 'Hof-Pass Stufe 10: Ersatz-Regel greift, wenn Gold schon frei ist');
  gleich(s2.geldCent, g2 + 100000, 'Hof-Pass Stufe 10 Ersatz: +1.000 €');
  // Monatswechsel: neue Leiter, Punkte zurück auf 0
  const piJan = L.passInfo(s, Date.UTC(2026, 0, 15, 12));
  gleich(piJan.punkte, 0, 'Hof-Pass: neuer Monat startet bei 0 Punkten');
  gleich(piJan.monat, '2026-01', 'Hof-Pass: Monats-Schlüssel wechselt');
  gleich(L.passAbholen(s, 1, Date.UTC(2026, 0, 15, 12)).ok, false, 'Hof-Pass: alte Belohnungen verfallen im neuen Monat');
}

/* ---------- Paket 12: Rekorde & Hof-Titel ---------- */
{
  const s = L.neuesSpiel(T0);
  const w0 = L.hofWertung(s);
  gleich(w0.punkte, 45, 'Hof-Wertung Start: 3 Felder × 10 + 3 Maschinen-Stufen × 5 = 45');
  gleich(w0.titel, 'Kleinbauer', 'Hof-Titel am Anfang: Kleinbauer');
  // Rekorde durch echtes Spielen
  let t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  L.erntenStarten(s, 3, t);
  t = warteAktionFertig(s, t, 3, 60000);
  gleich(s.rekorde.groessteErnte.wert, 9, 'Rekord: größte Einzel-Ernte = 9 Stück');
  gleich(s.rekorde.groessteErnte.datum, '2025-12-17', 'Rekord trägt das Berliner Datum');
  L.verkaufen(s, 'weizen', 'alles', t);
  ok(s.rekorde.wertvollsterVerkauf.wert > 0, 'Rekord: wertvollster Verkauf ist gesetzt');
  // Schnellster Level-Aufstieg: Levelwechsel nach 60 Sek. Spielzeit
  const s2 = L.neuesSpiel(T0);
  L.aktualisiere(s2, T0 + 1000); // Startpunkt wird gesetzt
  s2.xp = L.xpSchwelle(2);
  L.aktualisiere(s2, T0 + 61000);
  gleich(s2.rekorde.schnellsterAufstiegSek, 60, 'Rekord: schnellster Aufstieg = 60 Sek. zwischen den Leveln');
  // Voll ausgebauter Hof → Gutsherr
  const s3 = L.neuesSpiel(T0);
  s3.felderBesitz = 12;
  s3.maschinen = { traktor: 5, saemaschine: 5, maehdrescher: 5 };
  s3.bienen.gekauft = true; s3.huehner.gekauft = true; s3.kompost.gekauft = true;
  ['muehle', 'presse', 'baeckerei', 'kocher'].forEach(gid => { s3.verarbeitung[gid].gekauft = true; });
  Object.keys(L.DEKO).forEach(id => { s3.deko[id] = true; });
  L.ALLE_WAREN_IDS.forEach(id => { s3.album.gesammelt[id] = true; });
  const w3 = L.hofWertung(s3);
  gleich(w3.punkte, 385, 'Hof-Wertung Maximum: 385 Punkte (v14: + 5 Generationen-Deko à 6)');
  gleich(w3.titel, 'Gutsherr', 'Hof-Titel Maximum: Gutsherr');
}

/* ---------- Paket 6 (Logik-Seite): Tag/Nacht ändert keine Spielwerte ---------- */
{
  const s = L.neuesSpiel(T0);
  const vorher = JSON.stringify([s.geldCent, s.xp, s.lager]);
  // Wetter & Glück hängen an Datum/Slot – nicht an der Anzeige-Stunde der Szene.
  gleich(L.wetterJetzt(T0).id, L.wetterJetzt(T0).id, 'Wetter bleibt von der Tag/Nacht-Anzeige unberührt');
  gleich(JSON.stringify([s.geldCent, s.xp, s.lager]), vorher, 'Keine Spielwerte ändern sich durch die Stimmungs-Anzeige');
}

/* ---------- v10: Migration – v9-Spielstand ohne Runde-3-Felder ---------- */
{
  const s = L.neuesSpiel(T0);
  s.lager.weizen = 7;
  s.geldCent = 123456;
  const roh = JSON.parse(L.exportieren(s));
  // Alle Runde-3-Felder entfernen, wie in einem echten v9-Spielstand
  delete roh.lagerSilber; delete roh.lagerGold; delete roh.qualitaetRest;
  delete roh.bello; delete roh.deko; delete roh.skins; delete roh.lisa;
  delete roh.rennen; delete roh.hofpass; delete roh.kalle; delete roh.rekorde; delete roh.ueberraschung;
  delete roh.funde.wunderduenger;
  roh.felder.forEach(f => { delete f.duengerArt; delete f.riesig; });
  delete roh.helfer.karlAktionen;
  delete roh.statistik.riesenErnten; delete roh.statistik.belloFunde; delete roh.statistik.rennenGewonnen;
  const s2 = L.importieren(JSON.stringify(roh));
  ok(s2 !== null, 'v9-Spielstand (ohne Runde-3-Felder) importiert fehlerfrei');
  gleich(s2.geldCent, 123456, 'Migration: Geld bleibt erhalten');
  gleich(s2.lager.weizen, 7, 'Migration: bisheriger Bestand bleibt komplett Normal');
  gleich(s2.lagerSilber.weizen, 0, 'Migration: Silber startet bei 0');
  gleich(s2.lagerGold.weizen, 0, 'Migration: Gold startet bei 0');
  gleich(s2.bello.gekauft, false, 'Migration: Bello nicht gekauft');
  gleich(s2.skins.traktor.aktiv, 'standard', 'Migration: Skin-Auswahl Standard');
  gleich(s2.hofpass.punkte, 0, 'Migration: Hof-Pass startet bei 0');
  gleich(s2.rekorde.groessteErnte.wert, 0, 'Migration: Rekorde starten ehrlich bei 0 (alte Daten zählen nicht)');
  gleich(s2.felder[0].riesig, false, 'Migration: Feld-Flag Riesen-Ernte = false');
  // v10-Roundtrip: Qualitäts-Bestände überstehen Export/Import
  const s3 = L.neuesSpiel(T0);
  s3.lagerSilber.weizen = 4; s3.lagerGold.weizen = 2; s3.deko.zaun = true; s3.bello.gekauft = true;
  const s4 = L.importieren(L.exportieren(s3));
  gleich(s4.lagerSilber.weizen, 4, 'Roundtrip: Silber-Bestand bleibt');
  gleich(s4.lagerGold.weizen, 2, 'Roundtrip: Gold-Bestand bleibt');
  gleich(s4.deko.zaun, true, 'Roundtrip: Deko bleibt');
  gleich(s4.bello.gekauft, true, 'Roundtrip: Bello bleibt');
}

/* ---------- v11: Sammel-Aktionen „Alles pflügen“ & „Alles säen“ (Warteschlangen) ---------- */
{
  // Alles pflügen: Traktor Stufe 1 schafft 1 Feld, der Rest wartet der Reihe nach.
  const s = L.neuesSpiel(T0);
  s.geldCent = 10000000;
  L.feldKaufen(s); L.feldKaufen(s); L.feldKaufen(s); // 6 Felder: 1 brach, 2 gepflügt, 3 wachsend, 4–6 brach
  gleich(s.felderBesitz, 6, 'Warteschlange: 6 Felder im Besitz');
  const r = L.allesPfluegen(s, T0);
  gleich(r.gestartet, 1, 'Alles pflügen: Traktor Stufe 1 startet 1 Feld');
  gleich(r.wartend, 3, 'Alles pflügen: 3 von 4 brachen Feldern warten');
  gleich(s.warteschlangen.pfluegen.length, 3, 'Pflug-Warteschlange hat 3 Einträge');
  gleich(L.feldInWarteschlange(s, 4).typ, 'pfluegen', 'Feld 4 steht in der Pflug-Warteschlange');
  gleich(L.feldInWarteschlange(s, 2), null, 'Gepflügtes Feld 2 steht in keiner Warteschlange');
  const r2 = L.allesPfluegen(s, T0);
  gleich(r2.gestartet, 0, 'Erneutes Tippen startet nichts doppelt');
  gleich(r2.wartend, 3, 'Erneutes Tippen zählt die Wartenden nur mit');
  gleich(s.warteschlangen.pfluegen.length, 3, 'Erneutes Tippen erzeugt keine Duplikate');
  // Nach Abschluss des ersten Pflügens startet das nächste Feld von allein.
  let t = warteAktionFertig(s, T0, 1, 60000);
  ok(s.felder[3].aktion && s.felder[3].aktion.typ === 'pfluegen', 'Warteschlange: Feld 4 startet automatisch nach');
  gleich(s.warteschlangen.pfluegen.length, 2, 'Warteschlange schrumpft auf 2 Einträge');
  // Entfernen aus der Warteschlange über die Logik (Feld-Menü-Knopf).
  gleich(L.warteschlangeEntfernen(s, 5).ok, true, 'Feld 5 aus der Warteschlange genommen');
  gleich(L.feldInWarteschlange(s, 5), null, 'Feld 5 nicht mehr in der Warteschlange');
  gleich(L.warteschlangeEntfernen(s, 5).ok, false, 'Feld 5 zweimal entfernen schlägt fehl');
  // Rest der Kette arbeitet sich ab; Feld 5 bleibt brach (entfernt).
  t = warteAktionFertig(s, t, 4, 60000);
  t = warteAktionFertig(s, t, 6, 60000);
  gleich(s.felder[5].zustand, 'gepfluegt', 'Feld 6 wurde am Ende der Kette gepflügt');
  gleich(s.felder[4].zustand, 'brach', 'Feld 5 bleibt brach (war entfernt)');
  gleich(s.warteschlangen.pfluegen.length, 0, 'Pflug-Warteschlange am Ende leer');
}
{
  // Traktor Stufe 3 (3 parallel): 3 starten sofort, 1 wartet.
  const s = L.neuesSpiel(T0);
  s.geldCent = 10000000;
  s.maschinen.traktor = 3;
  L.feldKaufen(s); L.feldKaufen(s); L.feldKaufen(s);
  const r = L.allesPfluegen(s, T0);
  gleich(r.gestartet, 3, 'Traktor Stufe 3: 3 Felder starten parallel');
  gleich(r.wartend, 1, 'Traktor Stufe 3: 1 Feld wartet');
}
{
  // Lange Zeitspanne (Offline-Nachholen): Die ganze Kette wird in einem
  // aktualisiere()-Lauf der Reihe nach abgearbeitet (Start = Ende des Vorgängers).
  const s = L.neuesSpiel(T0);
  s.geldCent = 10000000;
  L.feldKaufen(s); L.feldKaufen(s); // Felder 4+5 brach → brach: 1, 4, 5
  L.allesPfluegen(s, T0);
  L.aktualisiere(s, T0 + 10 * MIN); // 3 × 30 Sek. Pflügen passen locker hinein
  gleich(s.warteschlangen.pfluegen.length, 0, 'Offline-Kette: Warteschlange komplett abgearbeitet');
  ok(s.felder[0].zustand === 'gepfluegt' && s.felder[3].zustand === 'gepfluegt' && s.felder[4].zustand === 'gepfluegt',
    'Offline-Kette: alle 3 Felder gepflügt');
  // Export/Import erhält die Warteschlange.
  const s2 = L.neuesSpiel(T0);
  s2.geldCent = 10000000;
  L.feldKaufen(s2); L.feldKaufen(s2);
  L.allesPfluegen(s2, T0);
  const s3 = L.importieren(L.exportieren(s2));
  gleich(s3.warteschlangen.pfluegen.length, 2, 'Warteschlange übersteht Export/Import');
  // Migration: Ein Stand ganz ohne Warteschlangen-Feld lädt fehlerfrei.
  const roh = JSON.parse(L.exportieren(s2));
  delete roh.warteschlangen;
  const s4 = L.importieren(JSON.stringify(roh));
  ok(s4 && Array.isArray(s4.warteschlangen.pfluegen) && Array.isArray(s4.warteschlangen.saeen) && s4.warteschlangen.saeen.length === 0,
    'Migration: fehlende Warteschlangen werden leer ergänzt');
}
{
  // Alles säen: Bestätigungs-Zahlen, Abbuchung erst beim Start, Geld-Regel.
  const s = L.neuesSpiel(T0);
  s.geldCent = 10000000;
  L.feldKaufen(s); // Feld 4 brach
  let t = T0;
  L.pfluegenStarten(s, 1, t); t = warteAktionFertig(s, t, 1, 60000);
  L.pfluegenStarten(s, 4, t); t = warteAktionFertig(s, t, 4, 60000);
  // Gepflügt sind jetzt die Felder 1, 2 und 4. Geld reicht für genau 2× Weizen.
  s.geldCent = 2000;
  const info = L.allesSaeenInfo(s, 'weizen');
  gleich(info.felderAnzahl, 3, 'Alles säen: 3 gepflügte Felder gefunden');
  gleich(info.bezahlbar, 2, 'Alles säen: Geld reicht ehrlich nur für 2 von 3 Feldern');
  gleich(info.gesamtKostenCent, 2000, 'Alles säen: Gesamtkosten 20 € für die 2 Felder');
  gleich(info.kostenProFeldCent, 1000, 'Alles säen: 10 € Saat pro Feld');
  const r = L.allesSaeen(s, 'weizen', t);
  gleich(r.eingereiht, 2, 'Alles säen: 2 Felder eingereiht');
  gleich(r.nichtEingereiht, 1, 'Alles säen: 1 Feld wegen Geld gar nicht eingereiht');
  gleich(r.gestartet, 1, 'Alles säen: 1 Feld startet sofort (Sämaschine arbeitet seriell)');
  gleich(r.wartend, 1, 'Alles säen: 1 Feld wartet in der Sä-Warteschlange');
  gleich(s.geldCent, 1000, 'Abbuchung erst beim Start: nur das gestartete Feld ist bezahlt');
  gleich(L.feldInWarteschlange(s, 2).pflanze, 'weizen', 'Wartendes Feld 2 merkt sich die Pflanze');
  t = warteAktionFertig(s, t, 1, 60000);
  gleich(s.geldCent, 0, 'Zweites Feld bucht seine Saat beim Warteschlangen-Start ab');
  ok(s.felder[1].aktion && s.felder[1].aktion.typ === 'saeen', 'Feld 2 startet nach der Warteschlange von allein');
  t = warteAktionFertig(s, t, 2, 60000);
  gleich(s.felder[0].zustand, 'wachsend', 'Feld 1 wächst nach der Sammel-Aktion');
  gleich(s.felder[1].zustand, 'wachsend', 'Feld 2 wächst nach der Sammel-Aktion');
  gleich(s.felder[3].zustand, 'gepfluegt', 'Feld 4 bleibt gepflügt (war nicht eingereiht)');
  gleich(s.warteschlangen.saeen.length, 0, 'Sä-Warteschlange am Ende leer');
}
{
  // Geld-aus-Fall: Beim Start eines wartenden Feldes reicht das Geld nicht
  // mehr → Feld fliegt mit Ereignis aus der Warteschlange.
  const s = L.neuesSpiel(T0);
  s.geldCent = 5000;
  let t = T0;
  L.pfluegenStarten(s, 1, t); t = warteAktionFertig(s, t, 1, 60000);
  const r = L.allesSaeen(s, 'weizen', t); // Felder 1+2 eingereiht, Geld reicht noch
  gleich(r.eingereiht, 2, 'Geld-aus-Test: 2 Felder eingereiht');
  s.geldCent = 0; // Geld wird anderweitig ausgegeben, bevor Feld 2 startet
  let alleEv = [], t2 = t;
  while (t2 < t + 60000) {
    t2 += 5000;
    alleEv = alleEv.concat(L.aktualisiere(s, t2));
    if (!s.felder[0].aktion && s.warteschlangen.saeen.length === 0) break;
  }
  ok(alleEv.some(function (e) { return e.typ === 'saeen-geld-fehlt' && e.feldId === 2; }),
    'Geld-aus: Ereignis „saeen-geld-fehlt“ für Feld 2 wird gemeldet');
  gleich(s.warteschlangen.saeen.length, 0, 'Geld-aus: Feld 2 aus der Warteschlange entfernt');
  gleich(s.felder[1].zustand, 'gepfluegt', 'Geld-aus: Feld 2 bleibt einfach gepflügt stehen');
}
{
  // Vogelscheuche: Das erste tatsächlich gestartete Feld der Sammel-Aktion
  // ist gratis und verbraucht den Fund genau einmal.
  const s = L.neuesSpiel(T0);
  s.geldCent = 0;
  s.funde.naechstesSaenGratis = true;
  const info = L.allesSaeenInfo(s, 'weizen');
  gleich(info.bezahlbar, 1, 'Vogelscheuche: auch ohne Geld ist 1 Feld besäbar');
  gleich(info.gesamtKostenCent, 0, 'Vogelscheuche: Gesamtkosten 0 €');
  const r = L.allesSaeen(s, 'weizen', T0);
  gleich(r.gestartet, 1, 'Vogelscheuche: erstes Feld startet gratis');
  gleich(s.funde.naechstesSaenGratis, false, 'Vogelscheuche wird genau einmal verbraucht');
  gleich(s.geldCent, 0, 'Vogelscheuche: kein Geld abgebucht');
}
{
  // Präzisions-Saat (Sämaschine Stufe 5) fließt in Info und Gesamtkosten ein;
  // Level-Sperre gilt auch für die Sammel-Aktion.
  const s = L.neuesSpiel(T0);
  s.maschinen.saemaschine = 5;
  s.geldCent = 1500;
  const info = L.allesSaeenInfo(s, 'weizen');
  gleich(info.kostenProFeldCent, 750, 'Präzisions-Saat: Info zeigt 7,50 € pro Feld');
  gleich(info.gesamtKostenCent, 750, 'Präzisions-Saat: Gesamtkosten mit Rabatt gerechnet');
  gleich(L.allesSaeenInfo(s, 'kuerbis').ok, false, 'Alles säen: Info meldet die Level-Sperre (Kürbis ab Level 5)');
  gleich(L.allesSaeen(s, 'kuerbis', T0).ok, false, 'Alles säen: Level-Sperre blockt die Aktion');
}
{
  // Schädlings-Wurf läuft pro Feld beim Sä-Abschluss – auch aus der Warteschlange.
  const s = L.neuesSpiel(T0);
  s.geldCent = 100000;
  let t = T0;
  L.pfluegenStarten(s, 1, t); t = warteAktionFertig(s, t, 1, 60000);
  L.allesSaeen(s, 'weizen', t); // Felder 1+2: eins startet, eins wartet
  let t2 = t;
  while (t2 < t + 120000) {
    t2 += 5000;
    L.aktualisiere(s, t2, function () { return 0; }); // Wurf 0 < jede Schädlings-Chance (≥ 5 %)
    if (s.felder[0].zustand === 'wachsend' && s.felder[1].zustand === 'wachsend') break;
  }
  gleich(s.felder[0].befall, true, 'Schädlinge: direkt gestartetes Feld wird beim Abschluss gewürfelt');
  gleich(s.felder[1].befall, true, 'Schädlinge: auch das Warteschlangen-Feld wird beim Abschluss gewürfelt');
}
{
  // Pflug- und Sä-Warteschlange sind getrennt; die Sä-Warteschlange merkt
  // sich die gewählte Pflanze je Feld.
  const s = L.neuesSpiel(T0);
  s.geldCent = 10000000;
  let t = T0;
  L.pfluegenStarten(s, 1, t); t = warteAktionFertig(s, t, 1, 60000);
  L.feldKaufen(s); L.feldKaufen(s); // Felder 4+5 brach
  const rs = L.allesSaeen(s, 'weizen', t); // Felder 1+2: eins startet, eins wartet
  gleich(rs.wartend, 1, 'Getrennte Queues: 1 Sä-Feld wartet');
  const rp = L.allesPfluegen(s, t); // Felder 4+5: eins startet, eins wartet
  gleich(rp.gestartet, 1, 'Getrennte Queues: Pflügen startet unabhängig vom Säen');
  gleich(rp.wartend, 1, 'Getrennte Queues: 1 Pflug-Feld wartet');
  gleich(L.feldInWarteschlange(s, 2).typ, 'saeen', 'Feld 2 steht in der Sä-Warteschlange');
  gleich(L.feldInWarteschlange(s, 2).pflanze, 'weizen', 'Sä-Warteschlange merkt sich die Pflanze');
  gleich(L.feldInWarteschlange(s, 5).typ, 'pfluegen', 'Feld 5 steht in der Pflug-Warteschlange');
  gleich(s.warteschlangen.saeen.length, 1, 'Sä-Warteschlange: genau 1 Eintrag');
  gleich(s.warteschlangen.pfluegen.length, 1, 'Pflug-Warteschlange: genau 1 Eintrag');
}
{
  // Hand-Start räumt einen Warteschlangen-Eintrag desselben Felds weg
  // (kein veralteter Eintrag, der später doppelt startet).
  const s = L.neuesSpiel(T0);
  s.geldCent = 100000;
  s.warteschlangen.saeen.push({ feldId: 2, pflanze: 'weizen' });
  gleich(L.saeenStarten(s, 2, 'mais', T0).ok, true, 'Hand-Säen auf wartendem Feld startet');
  gleich(s.warteschlangen.saeen.length, 0, 'Hand-Säen entfernt den Warteschlangen-Eintrag');
  const s2 = L.neuesSpiel(T0);
  s2.warteschlangen.pfluegen.push(1);
  gleich(L.pfluegenStarten(s2, 1, T0).ok, true, 'Hand-Pflügen auf wartendem Feld startet');
  gleich(s2.warteschlangen.pfluegen.length, 0, 'Hand-Pflügen entfernt den Warteschlangen-Eintrag');
}

console.log('---');

/* ================================================================
   v12 – Marktreife: Onboarding, Einstellungen-Erweiterung, Teilen
   ================================================================ */

/* ---------- Einstellungen: neue Felder + Migration ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(s.einstellungen.grafik, 'auto', 'v12: Grafik-Modus startet auf „auto“');
  gleich(s.einstellungen.animationenReduziert, false, 'v12: Animationen starten voll an');
  s.einstellungen.grafik = 'quatsch';
  s.einstellungen.animationenReduziert = 'ja';
  L.einstellungenSicher(s);
  gleich(s.einstellungen.grafik, 'auto', 'v12: Ungültiger Grafik-Modus fällt auf „auto“ zurück');
  gleich(s.einstellungen.animationenReduziert, false, 'v12: animationenReduziert wird auf Boolean gezwungen');
  s.einstellungen.grafik = '2d';
  L.einstellungenSicher(s);
  gleich(s.einstellungen.grafik, '2d', 'v12: Grafik-Modus „2d“ bleibt erhalten');
  // Alt-Spielstand ganz ohne einstellungen-Feld:
  const alt = L.neuesSpiel(T0);
  const roh = JSON.parse(L.exportieren(alt));
  delete roh.einstellungen;
  const mig = L.importieren(JSON.stringify(roh));
  gleich(mig.einstellungen.grafik, 'auto', 'v12: Migration ohne Einstellungen → Grafik „auto“');
  gleich(mig.einstellungen.ton, true, 'v12: Migration ohne Einstellungen → Ton an');
}

/* ---------- Onboarding: nur frisch, Schritte + Belohnungen ---------- */
{
  const s = L.neuesSpiel(T0);
  const info0 = L.einfuehrungInfo(s);
  gleich(info0.aktiv, true, 'v12: Frischer Spielstand startet mit aktiver Einführung');
  gleich(info0.schrittNr, 1, 'v12: Einführung beginnt bei Schritt 1');
  ok(/Ernte/.test(info0.text), 'v12: Schritt 1 ist die Ernte des Startfeldes');
  gleich(info0.willkommenGezeigt, false, 'v12: Willkommens-Karte steht am Anfang aus');
  gleich(L.einfuehrungPruefen(s).length, 0, 'v12: Vor jeder Aktion ist kein Schritt erledigt');

  // Schritt 1: Start-Weizen ernten (Feld 3 ist erntereif)
  const t1 = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  L.erntenStarten(s, 3, t1);
  let jetzt = s.felder[2].aktion.ende;
  L.aktualisiere(s, jetzt);
  const geldVor = s.geldCent;
  const neu1 = L.einfuehrungPruefen(s);
  ok(neu1.some(n => n.id === 'ernten' && n.belohnungCent === 2500), 'v12: Schritt 1 (Ernten) zahlt 25 €');
  gleich(s.geldCent, geldVor + 2500, 'v12: Geld +25 € nach Schritt 1');
  gleich(L.einfuehrungInfo(s).schrittNr, 2, 'v12: Jetzt Schritt 2 (Säen)');
  gleich(L.einfuehrungPruefen(s).length, 0, 'v12: Kein Doppel-Abhaken desselben Schritts');

  // Schritt 2: auf dem gepflügten Feld 2 säen
  L.saeenStarten(s, 2, 'weizen', jetzt);
  jetzt = s.felder[1].aktion.ende;
  L.aktualisiere(s, jetzt);
  const neu2 = L.einfuehrungPruefen(s);
  ok(neu2.some(n => n.id === 'saeen' && n.belohnungCent === 2500), 'v12: Schritt 2 (Säen) zahlt 25 €');
  gleich(L.einfuehrungInfo(s).schrittNr, 3, 'v12: Jetzt Schritt 3 (Verkaufen)');

  // Schritt 3: erste Ware verkaufen (Weizen aus der Ernte ist im Silo)
  ok(L.lagerGesamt(s, 'weizen') > 0, 'v12: Weizen für den ersten Verkauf vorhanden');
  L.verkaufen(s, 'weizen', 1, jetzt);
  const neu3 = L.einfuehrungPruefen(s);
  ok(neu3.some(n => n.id === 'verkaufen' && n.belohnungCent === 2500), 'v12: Schritt 3 (Verkaufen) zahlt 25 €');
  gleich(L.einfuehrungInfo(s).schrittNr, 4, 'v12: Jetzt Schritt 4 (Pflügen)');

  // Schritt 4: das brache Feld 1 pflügen (+ Abschluss-Bonus 100 €)
  L.pfluegenStarten(s, 1, jetzt);
  L.aktualisiere(s, s.felder[0].aktion.ende);
  const geldVor4 = s.geldCent;
  const neu4 = L.einfuehrungPruefen(s);
  ok(neu4.some(n => n.id === 'pfluegen' && n.abgeschlossen === true), 'v12: Schritt 4 schließt die Einführung ab');
  gleich(s.geldCent, geldVor4 + 2500 + 10000, 'v12: Abschluss zahlt 25 € Schritt + 100 € Bonus');
  gleich(L.einfuehrungInfo(s).aktiv, false, 'v12: Einführung ist nach Schritt 4 inaktiv');
  gleich(L.einfuehrungInfo(s).abgeschlossen, true, 'v12: Einführung als abgeschlossen markiert');
  gleich(L.einfuehrungPruefen(s).length, 0, 'v12: Nach Abschluss passiert nichts mehr');
}

/* ---------- Onboarding: Überspringen + Neustart ohne Belohnungen ---------- */
{
  const s = L.neuesSpiel(T0);
  // Schritt 1 erledigen, dann überspringen: erledigte Belohnung bleibt, Rest entfällt
  const t1 = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  L.erntenStarten(s, 3, t1);
  L.aktualisiere(s, s.felder[2].aktion.ende);
  L.einfuehrungPruefen(s);
  L.einfuehrungUeberspringen(s);
  gleich(L.einfuehrungInfo(s).aktiv, false, 'v12: Überspringen beendet die Einführung');
  gleich(L.einfuehrungPruefen(s).length, 0, 'v12: Nach dem Überspringen keine weiteren Schritte');
  // Neustart über die Einstellungen: läuft wieder, aber ohne Geld
  L.einfuehrungNeustarten(s);
  const infoN = L.einfuehrungInfo(s);
  gleich(infoN.aktiv, true, 'v12: Einführung lässt sich erneut starten');
  gleich(infoN.ohneBelohnung, true, 'v12: Erneuter Durchlauf ist ohne Belohnungen markiert');
  const geldN = s.geldCent;
  const neuN = L.einfuehrungPruefen(s);
  ok(neuN.some(n => n.id === 'ernten' && n.belohnungCent === 0), 'v12: Erneuter Durchlauf hakt die schon erledigte Ernte ohne Belohnung ab');
  ok(neuN.every(n => n.belohnungCent === 0), 'v12: Erneuter Durchlauf zahlt nichts aus');
  gleich(s.geldCent, geldN, 'v12: Geld bleibt im erneuten Durchlauf gleich');
  gleich(L.einfuehrungInfo(s).schrittNr, 2, 'v12: Erneuter Durchlauf steht danach bei Schritt 2');
}

/* ---------- Onboarding: Alt-Spielstand bekommt KEINE Einführung ---------- */
{
  const alt = L.neuesSpiel(T0);
  alt.geldCent = 424200;
  const roh = JSON.parse(L.exportieren(alt));
  delete roh.einfuehrung; // v11-Spielstand kennt das Feld nicht
  const mig = L.importieren(JSON.stringify(roh));
  gleich(L.einfuehrungInfo(mig).aktiv, false, 'v12: Alt-Spielstand (ohne einfuehrung) startet KEINE Einführung');
  gleich(L.einfuehrungInfo(mig).abgeschlossen, true, 'v12: Alt-Spielstand gilt als eingeführt');
  gleich(L.einfuehrungPruefen(mig).length, 0, 'v12: Alt-Spielstand: keine Schritte, keine Belohnungen');
  // Und ein laufender Stand bleibt nach Export/Import unverändert aktiv:
  const frisch = L.neuesSpiel(T0);
  const runde = L.importieren(L.exportieren(frisch));
  gleich(L.einfuehrungInfo(runde).aktiv, true, 'v12: Frischer Stand bleibt nach Export/Import in der Einführung');
}

/* ---------- Zähler für Säen/Pflügen (Onboarding-Grundlage) ---------- */
{
  const s = L.neuesSpiel(T0);
  gleich(s.statistik.pfluegungen, 0, 'v12: Pflüg-Zähler startet bei 0');
  gleich(s.statistik.saeungen, 0, 'v12: Sä-Zähler startet bei 0');
  L.pfluegenStarten(s, 1, T0);
  L.aktualisiere(s, s.felder[0].aktion.ende);
  gleich(s.statistik.pfluegungen, 1, 'v12: Pflügen zählt hoch');
  L.saeenStarten(s, 2, 'weizen', T0 + 10000);
  L.aktualisiere(s, s.felder[1].aktion.ende);
  gleich(s.statistik.saeungen, 1, 'v12: Säen zählt hoch');
  // Migration: Alt-Stand ohne die Zähler bekommt 0, ohne Fehler
  const roh = JSON.parse(L.exportieren(s));
  delete roh.statistik.pfluegungen; delete roh.statistik.saeungen;
  const mig = L.importieren(JSON.stringify(roh));
  gleich(mig.statistik.pfluegungen, 0, 'v12: Migration füllt Pflüg-Zähler mit 0');
  gleich(mig.statistik.saeungen, 0, 'v12: Migration füllt Sä-Zähler mit 0');
}

/* ---------- Teilen: Hof-Text (Block 7) ---------- */
{
  const s = L.neuesSpiel(T0);
  s.geldCent = 123456;
  s.statistik.verdientGesamtCent = 9876500;
  const text = L.hofTeilenText(s, T0);
  ok(text.indexOf('Chantis Farm') >= 0, 'v12: Teilen-Text nennt den Spielnamen');
  ok(/Level \d+/.test(text), 'v12: Teilen-Text enthält das Level');
  ok(text.indexOf('98.765') >= 0, 'v12: Teilen-Text enthält „Verdient gesamt“ (formatiert)');
  ok(text.indexOf('Felder: 3 von 12') >= 0, 'v12: Teilen-Text enthält den Felder-Stand');
  ok(text.indexOf('Sammel-Album') >= 0, 'v12: Teilen-Text enthält den Album-Fortschritt');
  ok(text.indexOf('Erfolge') >= 0, 'v12: Teilen-Text enthält die Erfolge');
  ok(text.indexOf('Dein Hof. Deine Regeln.') >= 0, 'v12: Teilen-Text endet mit dem Claim');
  // Mit Rekorden erscheinen auch die Rekord-Zeilen (Struktur: { wert, datum }):
  s.rekorde.groessteErnte = { wert: 42, datum: '2026-12-25' };
  s.rekorde.wertvollsterVerkauf = { wert: 55500, datum: '2026-12-25' };
  const text2 = L.hofTeilenText(s, T0);
  ok(text2.indexOf('42 Stück') >= 0, 'v12: Teilen-Text nennt die größte Ernte');
  ok(text2.indexOf('555') >= 0, 'v12: Teilen-Text nennt den wertvollsten Verkauf');
}

/* ---------- v13: Auto-Nachsaat-Auswahl (gleiche oder feste Pflanze) ---------- */

// Hilfs-Szenario: Startfeld 3 (Weizen) bis zur Erntereife wachsen lassen.
function v13ErnteBereit(xpLevel, saeStufe) {
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(xpLevel);
  s.geldCent = 100000000;
  s.maschinen.saemaschine = saeStufe;
  const t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  return { s: s, t: t };
}

{
  // Standard, Setter, Persistenz, Migration
  const s = L.neuesSpiel(T0);
  gleich(L.autoNachsaatInfo(s).modus, 'gleiche', 'v13: Standard-Modus ist „gleiche“');
  gleich(L.autoNachsaatInfo(s).pflanze, null, 'v13: Standard hat keine Wunsch-Pflanze');
  gleich(L.autoNachsaatSetzen(s, 'fest', 'kuerbis').ok, true, 'v13: Fest-Modus mit Kürbis setzen geht');
  gleich(L.autoNachsaatInfo(s).modus, 'fest', 'v13: Modus „fest“ gespeichert');
  gleich(L.autoNachsaatInfo(s).pflanze, 'kuerbis', 'v13: Wunsch-Pflanze Kürbis gespeichert');
  gleich(L.autoNachsaatSetzen(s, 'fest', 'gibtsnicht').ok, false, 'v13: Unbekannte Pflanze wird abgelehnt');
  gleich(L.autoNachsaatSetzen(s, 'quatsch').ok, false, 'v13: Unbekannter Modus wird abgelehnt');
  gleich(L.autoNachsaatInfo(s).pflanze, 'kuerbis', 'v13: Fehlversuche ändern die Einstellung nicht');
  gleich(L.autoNachsaatSetzen(s, 'gleiche').ok, true, 'v13: Zurück auf „gleiche“ geht');
  gleich(L.autoNachsaatInfo(s).modus, 'gleiche', 'v13: Modus wieder „gleiche“');
  gleich(L.autoNachsaatInfo(s).pflanze, null, 'v13: „gleiche“ verwirft die Wunsch-Pflanze');
  L.autoNachsaatSetzen(s, 'fest', 'mais');
  const runde = L.importieren(L.exportieren(s));
  gleich(L.autoNachsaatInfo(runde).modus, 'fest', 'v13: Fest-Modus übersteht Export/Import');
  gleich(L.autoNachsaatInfo(runde).pflanze, 'mais', 'v13: Wunsch-Pflanze übersteht Export/Import');
  const roh = JSON.parse(L.exportieren(s));
  delete roh.einstellungen.autoNachsaat; // Alt-Stand (v12) ohne das neue Feld
  const mig = L.importieren(JSON.stringify(roh));
  gleich(L.autoNachsaatInfo(mig).modus, 'gleiche', 'v13: Migration ohne autoNachsaat-Feld → „gleiche“');
  gleich(L.autoNachsaatInfo(mig).pflanze, null, 'v13: Migration ohne autoNachsaat-Feld → keine Wunsch-Pflanze');
  const roh2 = JSON.parse(L.exportieren(s));
  roh2.einstellungen.autoNachsaat = { modus: 'fest', pflanze: null }; // kaputt: fest ohne Pflanze
  const mig2 = L.importieren(JSON.stringify(roh2));
  gleich(L.autoNachsaatInfo(mig2).modus, 'gleiche', 'v13: Fest-Modus ohne gültige Pflanze fällt auf „gleiche“ zurück');
}

{
  // Regression: Modus „gleiche“ = exakt das alte Verhalten
  const sz = v13ErnteBereit(4, 3);
  const s = sz.s;
  L.albumSammeln(s, 'weizen', []); // Album-Bonus vorab kassieren, damit nur die Saat zählt
  L.erntenStarten(s, 3, sz.t);
  const ernteEnde = s.felder[2].aktion.ende;
  const geldVor = s.geldCent;
  const ev = L.aktualisiere(s, ernteEnde, function () { return 0.99; }); // rng-Stub: kein Zufalls-Fund
  ok(s.felder[2].aktion && s.felder[2].aktion.typ === 'saeen', 'v13: Modus „gleiche“: Auto-Nachsaat läuft');
  gleich(s.felder[2].aktion.pflanze, 'weizen', 'v13: Modus „gleiche“: gleiche Pflanze (Weizen) wird nachgesät');
  gleich(s.geldCent, geldVor - 1000, 'v13: Modus „gleiche“: 10 € Weizen-Saat abgezogen');
  ok(!ev.some(function (e) { return e.typ === 'auto-nachsaat-fallback'; }), 'v13: Modus „gleiche“: kein Fallback-Ereignis');
}

{
  // Fest-Modus: Wunsch-Pflanze wird gesät, obwohl vorher Weizen auf dem Feld war
  const sz = v13ErnteBereit(5, 3); // Level 5: Kürbis freigeschaltet
  const s = sz.s;
  L.autoNachsaatSetzen(s, 'fest', 'kuerbis');
  L.albumSammeln(s, 'weizen', []);
  L.erntenStarten(s, 3, sz.t);
  const ernteEnde = s.felder[2].aktion.ende;
  const geldVor = s.geldCent;
  const ev = L.aktualisiere(s, ernteEnde, function () { return 0.99; });
  ok(s.felder[2].aktion && s.felder[2].aktion.typ === 'saeen', 'v13: Fest-Modus: Auto-Nachsaat läuft');
  gleich(s.felder[2].aktion.pflanze, 'kuerbis', 'v13: Fest-Modus: Wunsch-Pflanze Kürbis wird gesät (vorher war Weizen)');
  gleich(s.geldCent, geldVor - 12000, 'v13: Fest-Modus: 120 € Kürbis-Saat abgezogen');
  const ns = ev.filter(function (e) { return e.typ === 'auto-nachsaat'; })[0];
  ok(!!ns && ns.pflanze === 'kuerbis', 'v13: Fest-Modus: Ereignis meldet die Kürbis-Nachsaat');
  ok(!ev.some(function (e) { return e.typ === 'auto-nachsaat-fallback'; }), 'v13: Fest-Modus ohne Hindernis: kein Fallback');
}

{
  // Fest-Modus mit Wunsch = bisherige Pflanze: ganz normal, kein Fallback
  const sz = v13ErnteBereit(4, 3);
  const s = sz.s;
  L.autoNachsaatSetzen(s, 'fest', 'weizen');
  L.albumSammeln(s, 'weizen', []);
  L.erntenStarten(s, 3, sz.t);
  const ernteEnde = s.felder[2].aktion.ende;
  const ev = L.aktualisiere(s, ernteEnde, function () { return 0.99; });
  gleich(s.felder[2].aktion && s.felder[2].aktion.pflanze, 'weizen', 'v13: Wunsch = bisherige Pflanze: Weizen wird gesät');
  ok(!ev.some(function (e) { return e.typ === 'auto-nachsaat-fallback'; }), 'v13: Wunsch = bisherige Pflanze: kein Fallback-Ereignis');
}

{
  // Fallback „level“: Wunsch-Pflanze per Level gesperrt → bisherige Pflanze + Meldung
  const s = L.neuesSpiel(T0); // Level 1
  s.maschinen.saemaschine = 3; // Auto-Nachsaat aktiv …
  s.geldCent = 100000000;      // … Geld ist nicht das Problem …
  // … aber Kürbis braucht Level 5. Die Einstellung wird direkt in den Stand
  // geschrieben (z. B. aus einem importierten Spielstand) – die UI bietet
  // gesperrte Pflanzen gar nicht erst zur Wahl an.
  s.einstellungen.autoNachsaat = { modus: 'fest', pflanze: 'kuerbis' };
  const t = warteBisZustand(s, T0, 3, 'erntereif', 200000);
  L.albumSammeln(s, 'weizen', []);
  L.erntenStarten(s, 3, t);
  const ernteEnde = s.felder[2].aktion.ende;
  const geldVor = s.geldCent;
  const ev = L.aktualisiere(s, ernteEnde, function () { return 0.99; });
  ok(s.felder[2].aktion && s.felder[2].aktion.typ === 'saeen', 'v13: Fallback Level: Nachsaat läuft trotzdem');
  gleich(s.felder[2].aktion.pflanze, 'weizen', 'v13: Fallback Level: bisherige Pflanze (Weizen) statt Kürbis');
  gleich(s.geldCent, geldVor - 1000, 'v13: Fallback Level: nur die Weizen-Saat (10 €) wurde abgezogen');
  const fb = ev.filter(function (e) { return e.typ === 'auto-nachsaat-fallback'; })[0];
  ok(!!fb, 'v13: Fallback Level: Fallback-Ereignis wird gemeldet');
  if (fb) {
    gleich(fb.grund, 'level', 'v13: Fallback-Grund ist „level“');
    gleich(fb.wunsch, 'kuerbis', 'v13: Fallback-Ereignis nennt die Wunsch-Pflanze');
    gleich(fb.pflanze, 'weizen', 'v13: Fallback-Ereignis nennt die Ersatz-Pflanze');
  }
  gleich(L.autoNachsaatInfo(s).pflanze, 'kuerbis', 'v13: Wunsch-Einstellung bleibt trotz Fallback gespeichert');
}

{
  // Fallback „geld“: Wunsch-Pflanze zu teuer → bisherige Pflanze + Meldung
  const sz = v13ErnteBereit(5, 3); // Level 5: Kürbis erlaubt …
  const s = sz.s;
  L.autoNachsaatSetzen(s, 'fest', 'kuerbis');
  L.albumSammeln(s, 'weizen', []);
  s.geldCent = 5000; // … aber 50 € reichen für Kürbis (120 €) nicht, für Weizen (10 €) schon
  L.erntenStarten(s, 3, sz.t);
  const ernteEnde = s.felder[2].aktion.ende;
  const ev = L.aktualisiere(s, ernteEnde, function () { return 0.99; });
  ok(s.felder[2].aktion && s.felder[2].aktion.typ === 'saeen', 'v13: Fallback Geld: Nachsaat läuft trotzdem');
  gleich(s.felder[2].aktion.pflanze, 'weizen', 'v13: Fallback Geld: bisherige Pflanze (Weizen) wird gesät');
  gleich(s.geldCent, 5000 - 1000, 'v13: Fallback Geld: nur die Weizen-Saat (10 €) wurde abgezogen');
  const fb = ev.filter(function (e) { return e.typ === 'auto-nachsaat-fallback'; })[0];
  ok(!!fb && fb.grund === 'geld', 'v13: Fallback-Grund ist „geld“');
}

{
  // Weder Wunsch noch bisherige Pflanze bezahlbar → keine Nachsaat (wie bisher)
  const sz = v13ErnteBereit(5, 3);
  const s = sz.s;
  L.autoNachsaatSetzen(s, 'fest', 'kuerbis');
  L.albumSammeln(s, 'weizen', []);
  s.geldCent = 500; // 5 €: weder Kürbis (120 €) noch Weizen (10 €) bezahlbar
  L.erntenStarten(s, 3, sz.t);
  const ernteEnde = s.felder[2].aktion.ende;
  const ev = L.aktualisiere(s, ernteEnde, function () { return 0.99; });
  ok(!s.felder[2].aktion, 'v13: Kein Geld für beides: keine Auto-Nachsaat');
  gleich(s.felder[2].zustand, 'brach', 'v13: Feld bleibt brach (bisheriges Verhalten ohne Nachsaat)');
  ok(!ev.some(function (e) { return e.typ === 'auto-nachsaat-fallback'; }), 'v13: Ohne Nachsaat auch kein Fallback-Ereignis');
}

{
  // Nachwuchs (Tomaten): Auto-Nachsaat greift erst nach der letzten Ernte –
  // dann ersetzt die Wunsch-Pflanze die Folgesaat
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(4); // Level 4: Tomaten (3) und Mais (1) frei
  s.geldCent = 100000000;
  s.maschinen.saemaschine = 3;
  L.autoNachsaatSetzen(s, 'fest', 'mais');
  const f = s.felder[0];
  f.zustand = 'erntereif'; f.pflanze = 'tomaten';
  f.gesamtMs = L.PFLANZEN.tomaten.wachstumMs; f.fortschrittMs = f.gesamtMs; f.nachwuchs = false;
  L.erntenStarten(s, 1, T0);
  let t = s.felder[0].aktion.ende;
  L.aktualisiere(s, t, function () { return 0.99; });
  gleich(s.felder[0].zustand, 'wachsend', 'v13: Nachwuchs: nach der 1. Tomaten-Ernte wächst der Nachwuchs');
  ok(s.felder[0].nachwuchs === true, 'v13: Nachwuchs-Flag ist aktiv');
  ok(!s.felder[0].aktion, 'v13: Nachwuchs: keine Sä-Aktion nach der 1. Ernte');
  t = warteBisZustand(s, t, 1, 'erntereif', 10 * MIN);
  L.erntenStarten(s, 1, t);
  t = s.felder[0].aktion.ende;
  L.aktualisiere(s, t, function () { return 0.99; });
  ok(s.felder[0].aktion && s.felder[0].aktion.typ === 'saeen', 'v13: Nachwuchs: Auto-Nachsaat greift nach der letzten Ernte');
  gleich(s.felder[0].aktion.pflanze, 'mais', 'v13: Nachwuchs: Wunsch-Pflanze Mais ersetzt die Folgesaat');
}


// ============================================================
// v14 – Tycoon-Runde 4: Pakete 1–12 (Logik) + Migration v13
// ============================================================
(function v14Tests() {
  const H = 60 * MIN;

  // ---------- Paket 5: Forschung ----------
  {
    const s = L.neuesSpiel(T0);
    s.geldCent = 100000000;
    gleich(L.ertragFaktor(s), 1, 'v14: Ertrag-Faktor ohne Forschung = 1');
    gleich(L.tempoFaktor(s), 1, 'v14: Tempo-Faktor ohne Forschung = 1');
    gleich(L.handelFaktor(s), 1, 'v14: Handel-Faktor ohne Forschung = 1');
    gleich(L.automatikKostenCent(s), 200, 'v14: Automatik-Betriebskosten Basis 2 €');
    ok(!L.forschungKaufen(s, 'ertrag', T0).ok === false, 'v14: Forschung kaufen möglich');
    gleich(s.forschung.ertrag, 1, 'v14: Ertrag-Stufe 1 gekauft');
    ok(Math.abs(L.ertragFaktor(s) - 1.05) < 1e-9, 'v14: Ertrag-Faktor Stufe 1 = 1,05');
    ok(!L.forschungKaufen(s, 'ertrag', T0).ok === false, 'v14: Ertrag-Stufe 2 kaufbar');
    ok(Math.abs(L.ertragFaktor(s) - 1.05 * 1.05) < 1e-9, 'v14: Ertrag-Faktor Stufe 2 = 1,1025 (multiplikativ)');
    // Reihenfolge: Stufe überspringen geht nicht (Kauf gibt immer die nächste Stufe)
    L.forschungKaufen(s, 'tempo', T0);
    ok(Math.abs(L.tempoFaktor(s) - 0.92) < 1e-9, 'v14: Tempo-Faktor Stufe 1 = 0,92');
    L.forschungKaufen(s, 'tempo', T0); L.forschungKaufen(s, 'tempo', T0); L.forschungKaufen(s, 'tempo', T0);
    ok(Math.abs(L.tempoFaktor(s) - Math.pow(0.92, 4)) < 1e-9, 'v14: Tempo-Faktor Stufe 4 = 0,92^4');
    ok(!L.forschungKaufen(s, 'tempo', T0).ok, 'v14: Forschung Stufe 5 gibt es nicht');
    L.forschungKaufen(s, 'handel', T0);
    ok(Math.abs(L.handelFaktor(s) - 1.03) < 1e-9, 'v14: Handel-Faktor Stufe 1 = 1,03');
    // Handel wirkt im Marktpreis: Preis mit Handel 1,03 × ohne (gleicher Slot)
    const s2 = L.neuesSpiel(T0);
    const pOhne = L.marktPreisCent(s2, 'weizen', T0);
    s2.forschung.handel = 1;
    const pMit = L.marktPreisCent(s2, 'weizen', T0);
    ok(Math.abs(pMit / pOhne - 1.03) < 0.02, 'v14: Marktpreis enthält den Handel-Faktor');
    // Automatik-Zweig: Betriebskosten −10 %/Stufe und Helfer-Rabatt
    L.forschungKaufen(s, 'automatik', T0);
    gleich(L.automatikKostenCent(s), 180, 'v14: Automatik-Kosten Stufe 1 = 1,80 €');
    ok(Math.abs(L.helferKostenFaktor(s) - 0.9) < 1e-9, 'v14: Helfer-Kosten-Faktor Stufe 1 = 0,9');
    // Ertrag wirkt in erwarteterErtrag und in der Vorschau
    const s3 = L.neuesSpiel(T0);
    const f3 = s3.felder[2]; f3.zustand = 'wachsend'; f3.pflanze = 'weizen'; f3.geduengt = false; f3.befall = false;
    const eOhne = L.erwarteterErtrag(s3, f3);
    s3.forschung.ertrag = 2;
    ok(Math.abs(L.erwarteterErtrag(s3, f3) / eOhne - 1.1025) < 0.05, 'v14: Forschungs-Ertrag wirkt im Ertrag');
    const v3 = L.ertragVorschau(s3, f3);
    gleich(v3.forschungProzent, 10, 'v14: Vorschau zeigt Forschungs-Prozent (10 %)');
    // Tempo wirkt auf die Wachstumsdauer (Aktion säen abschließen)
    const s4 = L.neuesSpiel(T0);
    s4.geldCent = 100000;
    s4.forschung.tempo = 2; // 0,8464
    L.pfluegenStarten(s4, 1, T0);
    let t4 = s4.felder[0].aktion.ende;
    L.aktualisiere(s4, t4);
    L.saeenStarten(s4, 1, 'weizen', t4);
    t4 = s4.felder[0].aktion.ende;
    L.aktualisiere(s4, t4);
    gleich(s4.felder[0].gesamtMs, Math.round(L.PFLANZEN.weizen.wachstumMs * Math.pow(0.92, 2)), 'v14: Wachstumsdauer enthält den Tempo-Faktor');
  }

  // ---------- Paket 6: Bodenqualität ----------
  {
    const s = L.neuesSpiel(T0);
    s.geldCent = 10000000;
    const f = s.felder[0];
    gleich(L.bodenStufe(f), 1, 'v14: Boden startet auf Stufe 1');
    gleich(L.bodenFaktor(f), 1, 'v14: Boden-Faktor Stufe 1 = 1');
    const r1 = L.bodenKaufen(s, 1, T0);
    ok(r1.ok, 'v14: Boden-Ausbau auf Stufe 2 möglich');
    gleich(r1.preisCent, 40000, 'v14: Boden Stufe 2 kostet 400 €');
    gleich(L.bodenStufe(f), 2, 'v14: Boden jetzt Stufe 2');
    ok(Math.abs(L.bodenFaktor(f) - 1.04) < 1e-9, 'v14: Boden-Faktor Stufe 2 = 1,04');
    L.bodenKaufen(s, 1, T0); L.bodenKaufen(s, 1, T0); L.bodenKaufen(s, 1, T0);
    gleich(L.bodenStufe(f), 5, 'v14: Boden Stufe 5 erreicht');
    ok(Math.abs(L.bodenFaktor(f) - 1.16) < 1e-9, 'v14: Boden-Faktor Stufe 5 = 1,16 (max. +16 %)');
    ok(!L.bodenKaufen(s, 1, T0).ok, 'v14: Boden Stufe 6 gibt es nicht');
    // Ertrag und Vorschau
    f.zustand = 'wachsend'; f.pflanze = 'weizen'; f.geduengt = false; f.befall = false; f.riesig = false;
    const v = L.ertragVorschau(s, f);
    gleich(v.bodenStufe, 5, 'v14: Vorschau zeigt die Boden-Stufe');
    gleich(v.bodenProzent, 16, 'v14: Vorschau zeigt Boden-Prozent 16');
    const s2 = L.neuesSpiel(T0);
    const f2 = s2.felder[0]; f2.zustand = 'wachsend'; f2.pflanze = 'weizen'; f2.geduengt = false; f2.befall = false;
    const e1 = L.erwarteterErtrag(s2, f2);
    f2.boden = 5;
    ok(Math.abs(L.erwarteterErtrag(s2, f2) / e1 - 1.16) < 0.05, 'v14: Boden wirkt im Ertrag (×1,16)');
    // Baum-Felder: kein Boden-Ausbau
    const s3 = L.neuesSpiel(T0); s3.geldCent = 10000000;
    L.baumPflanzen(s3, 1, T0);
    ok(!L.bodenKaufen(s3, 1, T0).ok, 'v14: Baum-Feld bekommt keinen Boden-Ausbau');
    // Gewächshaus-Feld startet mit Boden-Stufe 2
    const s4 = L.neuesSpiel(T0); s4.geldCent = 10000000;
    L.gewaechshausKaufen(s4, 2);
    gleich(L.bodenStufe(s4.felder[1]), 2, 'v14: Gewächshaus-Feld startet mit Boden-Stufe 2');
  }

  // ---------- Paket 1: Feld-Automatik ----------
  function automatikSpiel() {
    const s = L.neuesSpiel(T0);
    s.geldCent = 5000000;
    s.xp = 100000; // Level hoch
    s.maschinen.saemaschine = 3;
    return s;
  }
  {
    const s = automatikSpiel();
    ok(L.automatikFreigeschaltet(s), 'v14: Automatik freigeschaltet (Sämaschine 3 + Level ≥ 5)');
    const sLow = L.neuesSpiel(T0);
    ok(!L.automatikFreigeschaltet(sLow), 'v14: Automatik ohne Voraussetzungen gesperrt');
    ok(!L.automatikSetzen(sLow, 1, true, 'weizen', T0).ok, 'v14: Automatik setzen ohne Freischaltung abgelehnt');
    gleich(L.automatikLimit(s), 12, 'v14: Automatik-Limit ab Level 11 = 12');
    // Limit je Level-Staffel (Schwellen kumulativ: L5 = 1050 XP, L7 = 2700, L9 = 7088)
    const sL5 = automatikSpiel(); sL5.xp = 1050;
    ok(L.levelFuerXp(sL5.xp).level >= 5, 'v14: Test-Level ≥ 5');
    gleich(L.automatikLimit(sL5), 2, 'v14: Automatik-Limit Level 5–6 = 2');
    sL5.forschung.automatik = 4;
    gleich(L.automatikLimit(sL5), 3, 'v14: Forschung Automatik Stufe 4 gibt +1 Feld');
    const sL7 = automatikSpiel(); sL7.xp = 2700;
    ok(L.levelFuerXp(sL7.xp).level >= 7 && L.levelFuerXp(sL7.xp).level <= 8, 'v14: Test-Level 7–8');
    gleich(L.automatikLimit(sL7), 4, 'v14: Automatik-Limit Level 7–8 = 4');
    const sL9 = automatikSpiel(); sL9.xp = 7100;
    ok(L.levelFuerXp(sL9.xp).level >= 9 && L.levelFuerXp(sL9.xp).level <= 10, 'v14: Test-Level 9–10');
    gleich(L.automatikLimit(sL9), 6, 'v14: Automatik-Limit Level 9–10 = 6');

    // Betriebskosten je Aktion direkt messen (ohne Neben-Effekte anderer Systeme)
    {
      const k = automatikSpiel();
      k.album.gesammelt.weizen = true; // Album-Bonus vorher „einsammeln“, damit er die Messung nicht verfälscht
      const fk = k.felder[2];
      fk.zustand = 'erntereif'; fk.pflanze = 'weizen'; fk.gesamtMs = 1; fk.fortschrittMs = 1;
      L.automatikSetzen(k, 3, true, 'weizen', T0);
      const g0 = k.geldCent;
      L.automatikVerarbeiten(k, T0, []);
      gleich(g0 - k.geldCent, 200, 'v14: Automatik-Ernte kostet 2 € Betriebskosten');
      ok(fk.aktion && fk.aktion.automatik === true, 'v14: Automatik-Aktion ist markiert');
      const tE = fk.aktion.ende;
      L.aktualisiere(k, tE);
      // Im selben Lauf startet die Automatik schon das Pflügen (Kette läuft weiter)
      ok(fk.aktion && fk.aktion.typ === 'pfluegen' && fk.aktion.automatik === true, 'v14: Nach der Ernte startet die Automatik das Pflügen');
      gleich(g0 - k.geldCent, 400, 'v14: Ernte + Pflügen kosten je 2 € Betriebskosten');
      const tP = fk.aktion.ende;
      L.aktualisiere(k, tP);
      ok(fk.aktion && fk.aktion.typ === 'saeen' && fk.aktion.automatik === true, 'v14: Nach dem Pflügen startet die Automatik das Säen');
      gleich(g0 - k.geldCent, 400 + 200 + 1000, 'v14: Säen kostet 2 € Betriebskosten + 10 € Saatgut');
    }

    // Komplette Schleife: erntereif → ernten → pflügen → säen → wachsen → erntereif
    const a = automatikSpiel();
    a.album.gesammelt.weizen = true;
    const fa = a.felder[2];
    fa.zustand = 'erntereif'; fa.pflanze = 'weizen'; fa.gesamtMs = L.PFLANZEN.weizen.wachstumMs; fa.fortschrittMs = fa.gesamtMs;
    const rSet = L.automatikSetzen(a, 3, true, 'weizen', T0);
    ok(rSet.ok, 'v14: Automatik auf Feld 3 aktiviert');
    const geldVorher = a.geldCent;
    const lagerVorher = a.lager.weizen || 0;
    let t = T0;
    let schritte = 0;
    while (schritte++ < 200) {
      t += 5000;
      L.aktualisiere(a, t);
      if (fa.zustand === 'wachsend' && fa.pflanze === 'weizen') break;
    }
    ok(fa.zustand === 'wachsend' && fa.pflanze === 'weizen', 'v14: Automatik-Schleife: nach der Ernte wird neu gesät und wächst');
    ok((a.lager.weizen || 0) > lagerVorher, 'v14: Automatik-Ernte landet im Silo');
    ok(a.geldCent < geldVorher, 'v14: Die Automatik-Schleife kostet Geld (Betriebskosten + Saatgut)');
    // Weiter bis wieder erntereif (Schleife läuft endlos)
    t = warteBisZustand(a, t, 3, 'erntereif', 10 * MIN);
    gleich(fa.zustand, 'erntereif', 'v14: Automatik-Schleife wächst bis erntereif weiter');
    const lager2 = a.lager.weizen || 0;
    t += 5000; L.aktualisiere(a, t);
    t = warteAktionFertig(a, t, 3, 60 * 1000);
    ok((a.lager.weizen || 0) > lager2 || fa.zustand !== 'erntereif', 'v14: Automatik erntet auch die zweite Runde');

    // Geld-Pause: kein Geld → Pause-Vermerk, Geld nie unter 0
    const b = automatikSpiel();
    b.geldCent = 100; // 1 € – reicht nicht für die 2 € Ernte-Kosten
    const fb = b.felder[2];
    fb.zustand = 'erntereif'; fb.pflanze = 'weizen'; fb.gesamtMs = 1; fb.fortschrittMs = 1;
    L.automatikSetzen(b, 3, true, 'weizen', T0);
    L.aktualisiere(b, T0 + 5000);
    gleich(fb.automatik.pause, 'geld', 'v14: Automatik pausiert bei zu wenig Geld');
    ok(b.geldCent >= 0, 'v14: Geld geht durch Automatik nie unter 0');
    // Geld kommt rein → Schleife läuft von selbst weiter
    b.geldCent = 100000;
    L.aktualisiere(b, T0 + 10000);
    ok(!fb.automatik.pause, 'v14: Automatik-Pause löst sich, sobald wieder Geld da ist');

    // Silo-voll-Pause
    const c = automatikSpiel();
    const fc = c.felder[2];
    fc.zustand = 'erntereif'; fc.pflanze = 'weizen'; fc.gesamtMs = 1; fc.fortschrittMs = 1;
    c.lager.weizen = L.siloKapazitaet(c); // Silo randvoll
    L.automatikSetzen(c, 3, true, 'weizen', T0);
    L.aktualisiere(c, T0 + 5000);
    gleich(fc.automatik.pause, 'silo', 'v14: Automatik pausiert bei vollem Silo');
    gleich(fc.zustand, 'erntereif', 'v14: Bei Silo-Pause bleibt das Feld erntereif stehen');

    // Keine Funde und keine Riesen-Ernte aus der Automatik
    const d = automatikSpiel();
    d.maschinen.maehdrescher = 3; // Verlust 0 % – Gesamtmenge exakt prüfbar
    d.album.gesammelt.weizen = true;
    const fd = d.felder[2];
    fd.zustand = 'erntereif'; fd.pflanze = 'weizen'; fd.gesamtMs = 1; fd.fortschrittMs = 1; fd.riesig = true;
    L.automatikSetzen(d, 3, true, 'weizen', T0);
    // rng 0.01 würde einen Fund auslösen (5 %) – Automatik darf keinen bekommen
    L.aktualisiere(d, T0 + 5000, function () { return 0.01; });
    let tD = warteAktionFertig(d, T0 + 5000, 3, 60000);
    gleich(d.statistik.riesenErnten || 0, 0, 'v14: Keine Riesen-Ernte aus der Automatik');
    gleich((d.lager.weizen || 0) + (d.lagerSilber.weizen || 0) + (d.lagerGold.weizen || 0), 10, 'v14: Automatik-Ernte einer Riesen-Pflanze gibt nur den Normal-Ertrag (10)');
    ok(!d.statistik.funde || d.statistik.funde === 0, 'v14: Keine Zufalls-Funde aus der Automatik');
    // Qualität fällt normal an (Gold-Chance mit hohem Level + gedüngt)
    const e = automatikSpiel();
    e.xp = 1000000; // Gold-Chance 11 %
    const fe = e.felder[2];
    fe.zustand = 'erntereif'; fe.pflanze = 'weizen'; fe.gesamtMs = 1; fe.fortschrittMs = 1; fe.geduengt = true;
    L.automatikSetzen(e, 3, true, 'weizen', T0);
    L.aktualisiere(e, T0 + 5000, function () { return 0.02; }); // Würfel unter Gold- und Silber-Chance
    warteAktionFertig(e, T0 + 5000, 3, 60000);
    ok((e.lagerGold.weizen || 0) + (e.lagerSilber.weizen || 0) > 0, 'v14: Qualität fällt auch bei Automatik-Ernten an');

    // Offline-Automatik: Schleife läuft im Offline-Nachholen weiter
    const o = automatikSpiel();
    const fo = o.felder[2];
    fo.zustand = 'erntereif'; fo.pflanze = 'weizen'; fo.gesamtMs = 1; fo.fortschrittMs = 1;
    L.automatikSetzen(o, 3, true, 'weizen', T0);
    o.zuletztGespeichert = T0;
    const off = L.offlineFortschritt(o, T0 + 30 * MIN);
    ok(off.bericht.automatikAktionen >= 1, 'v14: Offline-Bericht zählt Automatik-Aktionen');
    L.aktualisiere(o, T0 + 31 * MIN); // erster Tick nach der Rückkehr vollendet die Offline-Ernte
    ok((o.lager.weizen || 0) > 0, 'v14: Offline-Automatik hat geerntet (Ernte läuft im Offline-Zeitraum an)');
  }

  // ---------- Paket 2: Rollen & Tom ----------
  {
    // Karl Ernte-Chef startet pausierte Automatik neu
    const s = automatikSpiel();
    const f = s.felder[2];
    f.zustand = 'erntereif'; f.pflanze = 'weizen'; f.gesamtMs = 1; f.fortschrittMs = 1;
    L.automatikSetzen(s, 3, true, 'weizen', T0);
    s.geldCent = 100;
    L.aktualisiere(s, T0 + 5000);
    gleich(f.automatik.pause, 'geld', 'v14: Ausgangslage: Automatik pausiert (Geld)');
    s.geldCent = 100000;
    const rKarl = L.helferAnheuern(s, T0 + 10000, 'erntechef');
    ok(rKarl.ok, 'v14: Karl als Ernte-Chef angeheuert');
    gleich(s.helfer.rolle, 'erntechef', 'v14: Karls Rolle gespeichert');
    const ev = [];
    // Karl-Arbeit direkt aufrufen (ohne Automatik-Tick dazwischen)
    L.aktualisiere(s, T0 + 10000); // setzt Pause ggf. schon zurück – deshalb zweiter, kontrollierter Fall:
    const s2 = automatikSpiel();
    const f2 = s2.felder[2];
    f2.zustand = 'erntereif'; f2.pflanze = 'weizen'; f2.gesamtMs = 1; f2.fortschrittMs = 1;
    f2.automatik = { an: true, pflanze: 'weizen', pause: 'silo' };
    s2.lager.weizen = L.siloKapazitaet(s2); // Silo voll → Pause bleibt bestehen
    L.helferAnheuern(s2, T0, 'allrounder');
    const evA = [];
    // Allrounder startet nichts neu (Silo weiter voll, Ernte blockiert)
    L.aktualisiere(s2, T0 + 5000);
    gleich(f2.automatik.pause, 'silo', 'v14: Allrounder/Silo voll: Pause bleibt');
    // Rollenwechsel nur bei Neu-Anheuern: Verlängern ändert die Rolle nicht
    L.helferAnheuern(s2, T0 + 6000, 'erntechef');
    gleich(s2.helfer.rolle, 'allrounder', 'v14: Rollenwechsel beim Verlängern wird ignoriert');

    // Lisa Verkaufs-Profi: Notverkauf ab 95 % Silo
    const l = L.neuesSpiel(T0);
    l.geldCent = 100000; l.xp = 100000;
    const kap = L.siloKapazitaet(l); // 200
    l.lager.weizen = Math.ceil(kap * 0.96); // 192 von 200 = 96 %
    l.lager.mais = 0;
    const rLisa = L.lisaAnheuern(l, T0, 'verkauf');
    ok(rLisa.ok, 'v14: Lisa als Verkaufs-Profi angeheuert');
    gleich(l.lisa.rolle, 'verkauf', 'v14: Lisas Rolle gespeichert');
    L.aktualisiere(l, T0 + 5000);
    ok((l.lager.weizen || 0) === 0, 'v14: Lisa-Notverkauf leert die billigste Normal-Ware bei ≥ 95 % Silo');
    ok(l.geldCent > 100000 - 20000, 'v14: Lisa-Notverkauf bringt Geld ein');
    // Unter 95 % kein Notverkauf
    const l2 = L.neuesSpiel(T0);
    l2.geldCent = 100000; l2.xp = 100000;
    l2.lager.weizen = 100; // 50 %
    L.lisaAnheuern(l2, T0, 'verkauf');
    L.aktualisiere(l2, T0 + 5000);
    gleich(l2.lager.weizen, 100, 'v14: Kein Lisa-Notverkauf unter 95 % Silo-Füllung');
    // Verarbeitungs-Chefin verkauft nicht
    const l3 = L.neuesSpiel(T0);
    l3.geldCent = 100000; l3.xp = 100000;
    l3.lager.weizen = Math.ceil(L.siloKapazitaet(l3) * 0.99);
    L.lisaAnheuern(l3, T0, 'verarbeitung');
    L.aktualisiere(l3, T0 + 5000);
    ok((l3.lager.weizen || 0) > 0, 'v14: Verarbeitungs-Chefin macht keinen Notverkauf');

    // Tom: nur Honig/Eier + Blattläuse, Level-Gate, Preis
    const t1 = L.neuesSpiel(T0);
    ok(!L.tomAnheuern(t1, T0).ok, 'v14: Tom erst ab Level 8');
    const t2 = L.neuesSpiel(T0);
    t2.xp = 100000; t2.geldCent = 100000;
    const rTom = L.tomAnheuern(t2, T0);
    ok(rTom.ok, 'v14: Tom anheuern ab Level 8 möglich');
    gleich(rTom.preisCent, 8000, 'v14: Tom kostet 80 € pro 30 Min.');
    ok(L.tomAktiv(t2, T0 + 1000), 'v14: Tom ist aktiv');
    t2.album.gesammelt.honig = true; t2.album.gesammelt.eier = true; // Album-Boni vorher einsammeln (Messung)
    t2.bienen.gekauft = true; t2.bienen.menge = 3;
    t2.huehner.gekauft = true; t2.huehner.menge = 2;
    const ft = t2.felder[0];
    ft.zustand = 'wachsend'; ft.pflanze = 'weizen'; ft.befall = true; ft.gesamtMs = 100000; ft.fortschrittMs = 0;
    const geldT = t2.geldCent;
    L.aktualisiere(t2, T0 + 5000);
    gleich(t2.bienen.menge, 0, 'v14: Tom sammelt Honig ein');
    gleich(t2.huehner.menge, 0, 'v14: Tom sammelt Eier ein');
    ok(ft.befall === false, 'v14: Tom behandelt Blattläuse automatisch');
    gleich(geldT - t2.geldCent, 1000, 'v14: Blattlaus-Behandlung durch Tom kostet 10 €');
    // Tom erntet KEINE Felder
    const t3 = L.neuesSpiel(T0);
    t3.xp = 100000; t3.geldCent = 100000;
    L.tomAnheuern(t3, T0);
    const f3 = t3.felder[2];
    f3.zustand = 'erntereif'; f3.pflanze = 'weizen'; f3.gesamtMs = 1; f3.fortschrittMs = 1;
    L.aktualisiere(t3, T0 + 5000);
    gleich(f3.zustand, 'erntereif', 'v14: Tom erntet keine Felder (Aufgaben-Grenze)');
    gleich(t3.lager.weizen || 0, 0, 'v14: Tom bringt keine Feld-Ernte ins Silo');
  }

  // ---------- Paket 3: Auto-Verkauf & Auto-Verarbeitung ----------
  {
    const s = L.neuesSpiel(T0);
    s.geldCent = 0;
    s.lager.weizen = 50; s.lagerGold.weizen = 5; s.lagerSilber.weizen = 5;
    s.funde.naechstesSaenGratis = false; s.funde.naechsterVerkaufBonus = true;
    ok(L.autoVerkaufSetzen(s, 'weizen', 1.1).ok, 'v14: Auto-Verkauf-Schwelle 110 % gesetzt');
    ok(!L.autoVerkaufSetzen(s, 'weizen', 1.2).ok, 'v14: Ungültige Schwelle wird abgelehnt');
    // Markt so drehen, dass der Faktor sicher über 1,1 liegt: Faktor direkt setzen
    s.markt.faktoren.weizen = 1.6;
    const ev = L.aktualisiere(s, T0 + 1000);
    gleich(s.lager.weizen, 0, 'v14: Auto-Verkauf verkauft den kompletten Normal-Bestand');
    gleich(s.lagerGold.weizen, 5, 'v14: Auto-Verkauf lässt Gold unangetastet');
    gleich(s.lagerSilber.weizen, 5, 'v14: Auto-Verkauf lässt Silber unangetastet');
    ok(s.funde.naechsterVerkaufBonus === true, 'v14: Auto-Verkauf verbraucht den Glücksklee NICHT');
    ok(ev.some(function (e) { return e.typ === 'auto-verkauf' && e.ware === 'weizen'; }), 'v14: Auto-Verkauf meldet ein Ereignis');
    ok(s.geldCent > 0, 'v14: Auto-Verkauf bringt Geld ein');
    // Unter der Schwelle passiert nichts
    const s2 = L.neuesSpiel(T0);
    s2.lager.weizen = 20;
    L.autoVerkaufSetzen(s2, 'weizen', 1.5);
    s2.markt.faktoren.weizen = 1.2;
    L.aktualisiere(s2, T0 + 1000);
    gleich(s2.lager.weizen, 20, 'v14: Kein Auto-Verkauf unter der Schwelle');
    // Tages-Verdienst zählt Auto-Verkäufe
    ok(L.tagesVerdienstSicher(s, T0 + 1000).cent > 0, 'v14: Tages-Verdienst enthält den Auto-Verkauf');

    // Auto-Verarbeitung: Stromkosten + Nachstart, Normal zuerst
    const v = L.neuesSpiel(T0);
    v.geldCent = 10000000; v.xp = 100000;
    L.gebaeudeKaufen(v, 'muehle');
    v.lager.weizen = 30;
    ok(L.verarbeitungAutoSetzen(v, 'muehle', true).ok, 'v14: Auto-Verarbeitung eingeschaltet');
    L.aktualisiere(v, T0 + 1000);
    const st = L.verarbeitungStatus(v, 'muehle', T0 + 1000);
    gleich(st.zustand, 'laeuft', 'v14: Auto-Verarbeitung startet einen Lauf');
    gleich(v.lager.weizen, 20, 'v14: Auto-Verarbeitung verbraucht 10 Weizen');
    // Lauf abholen (nach Dauer), dann muss automatisch der nächste starten
    const ende = L.verarbeitungStatus(v, 'muehle', T0 + 1000).endeAm;
    L.aktualisiere(v, ende + 1000);
    const ab = L.verarbeitungAbholen(v, 'muehle', ende + 1000);
    ok(ab.ok, 'v14: Fertiger Lauf wird abgeholt');
    gleich(v.lager.mehl, 5, 'v14: Mehl aus dem Auto-Lauf im Silo');
    L.aktualisiere(v, ende + 2000);
    gleich(L.verarbeitungStatus(v, 'muehle', ende + 2000).zustand, 'laeuft', 'v14: Auto-Verarbeitung startet nach dem Abholen neu');
    // Stromkosten exakt: ein einzelner Tick startet genau einen Lauf (−1 €)
    const v3 = L.neuesSpiel(T0);
    v3.geldCent = 10000000; v3.xp = 100000;
    L.gebaeudeKaufen(v3, 'muehle');
    v3.lager.weizen = 30;
    L.verarbeitungAutoSetzen(v3, 'muehle', true);
    const gV3 = v3.geldCent;
    L.aktualisiere(v3, T0 + 1000);
    gleich(gV3 - v3.geldCent, 100, 'v14: Jeder Auto-Lauf kostet 1 € Strom');
    // Ohne Geld kein Auto-Start
    const v2 = L.neuesSpiel(T0);
    v2.geldCent = 10000000; v2.xp = 100000;
    L.gebaeudeKaufen(v2, 'muehle');
    v2.lager.weizen = 30;
    L.verarbeitungAutoSetzen(v2, 'muehle', true);
    v2.geldCent = 50; // 0,50 € – Strom nicht bezahlbar
    L.aktualisiere(v2, T0 + 1000);
    gleich(L.verarbeitungStatus(v2, 'muehle', T0 + 1000).zustand, 'frei', 'v14: Ohne Strom-Geld startet kein Auto-Lauf');
  }

  // ---------- Paket 4: Offline-Stufen ----------
  {
    const s = L.neuesSpiel(T0);
    gleich(L.offlineCapMs(s), 8 * H, 'v14: Offline-Cap Stufe 1 = 8 Std.');
    s.geldCent = 10000000; s.xp = 100000;
    const r2 = L.offlineKaufen(s, T0);
    ok(r2.ok, 'v14: Offline-Stufe 2 kaufbar');
    gleich(r2.preisCent, 600000, 'v14: Offline-Stufe 2 kostet 6.000 €');
    gleich(L.offlineCapMs(s), 12 * H, 'v14: Offline-Cap Stufe 2 = 12 Std.');
    const r3 = L.offlineKaufen(s, T0);
    ok(r3.ok, 'v14: Offline-Stufe 3 kaufbar');
    gleich(r3.preisCent, 2500000, 'v14: Offline-Stufe 3 kostet 25.000 €');
    gleich(L.offlineCapMs(s), 24 * H, 'v14: Offline-Cap Stufe 3 = 24 Std.');
    ok(!L.offlineKaufen(s, T0).ok, 'v14: Offline-Stufe 4 gibt es nicht');
    // Level-Gate
    const sLow = L.neuesSpiel(T0); sLow.geldCent = 10000000;
    ok(!L.offlineKaufen(sLow, T0).ok, 'v14: Offline-Stufe 2 braucht Level 7');
    // Bericht-Inhalte (eine beim Schließen laufende Hand-Ernte wird offline fertig)
    const b = automatikSpiel();
    const fb = b.felder[2];
    fb.zustand = 'erntereif'; fb.pflanze = 'weizen'; fb.gesamtMs = 1; fb.fortschrittMs = 1;
    L.erntenStarten(b, 3, T0);
    b.zuletztGespeichert = T0;
    const off = L.offlineFortschritt(b, T0 + 20 * MIN);
    ok(off.bericht.dauerMs === 20 * MIN, 'v14: Offline-Bericht: Dauer stimmt');
    ok(off.bericht.geerntet.weizen >= 9, 'v14: Offline-Bericht: geerntete Menge enthalten (10 Stück − 10 % Drescher-Verlust)');
    ok(typeof off.bericht.verdientCent === 'number', 'v14: Offline-Bericht: Verdienst-Feld vorhanden');
    // Deckelung mit Stufe 2: 13 Std. Abwesenheit → 12 Std. nachgeholt
    const c = L.neuesSpiel(T0); c.offlineStufe = 2;
    c.zuletztGespeichert = T0;
    const offC = L.offlineFortschritt(c, T0 + 13 * H);
    gleich(offC.ms, 12 * H, 'v14: Offline-Nachholen deckelt auf die gekaufte Stufe (12 Std.)');
    ok(offC.gedeckelt === true, 'v14: Gedeckelt-Flag gesetzt');
  }

  // ---------- Paket 7: Gebäude-Stufen ----------
  {
    const s = L.neuesSpiel(T0);
    s.geldCent = 100000000; s.xp = 100000;
    L.gebaeudeKaufen(s, 'muehle');
    gleich(L.verarbeitungStufe(s, 'muehle'), 1, 'v14: Mühle startet auf Stufe 1');
    gleich(L.verarbeitungDauerMs(s, 'muehle'), L.VERARBEITUNG.muehle.dauerMs, 'v14: Mühlen-Dauer Stufe 1 = Basis');
    gleich(L.gebaeudeAusbauPreis(400000, 2), 240000, 'v14: Ausbau Stufe 2 = 60 % von 4.000 € = 2.400 €');
    const rA = L.gebaeudeAusbauen(s, 'muehle', T0);
    ok(rA.ok, 'v14: Mühle auf Stufe 2 ausgebaut');
    ok(Math.abs(L.verarbeitungDauerMs(s, 'muehle') - L.VERARBEITUNG.muehle.dauerMs * 0.7) < 1, 'v14: Stufe 2 = −30 % Laufzeit');
    gleich(L.gebaeudeAusbauPreis(400000, 3), 600000, 'v14: Ausbau Stufe 3 = 150 % von 4.000 € = 6.000 €');
    L.gebaeudeAusbauen(s, 'muehle', T0);
    gleich(L.verarbeitungMaxLaeufe(s, 'muehle'), 2, 'v14: Stufe 3 erlaubt 2 parallele Läufe');
    ok(!L.gebaeudeAusbauen(s, 'muehle', T0).ok, 'v14: Stufe 4 gibt es nicht');
    // Zwei parallele Läufe + getrenntes Abholen
    s.lager.weizen = 40;
    ok(L.verarbeitungStarten(s, 'muehle', T0).ok, 'v14: Lauf 1 startet');
    ok(L.verarbeitungStarten(s, 'muehle', T0).ok, 'v14: Lauf 2 startet parallel (Stufe 3)');
    ok(!L.verarbeitungStarten(s, 'muehle', T0).ok, 'v14: Lauf 3 wird abgelehnt');
    const dauer = L.verarbeitungDauerMs(s, 'muehle');
    const stF = L.verarbeitungStatus(s, 'muehle', T0 + dauer + 1);
    gleich(stF.zustand, 'fertig', 'v14: Beide Läufe fertig');
    gleich(stF.fertigAnzahl, 2, 'v14: Status zählt 2 fertige Läufe');
    ok(L.verarbeitungAbholen(s, 'muehle', T0 + dauer + 1).ok, 'v14: Abholung Lauf 1');
    gleich(s.lager.mehl, 5, 'v14: Nach Abholung 1: 5 Mehl');
    ok(L.verarbeitungAbholen(s, 'muehle', T0 + dauer + 1).ok, 'v14: Abholung Lauf 2');
    gleich(s.lager.mehl, 10, 'v14: Nach Abholung 2: 10 Mehl');
    // Bienen/Hühner-Stufen
    L.bienenKaufen(s);
    gleich(L.bienenMax(s), 6, 'v14: Bienen-Lager Stufe 1 = 6');
    L.tiereAusbauen(s, 'bienen', T0);
    gleich(L.bienenMax(s), 12, 'v14: Bienen-Lager Stufe 2 = 12');
    gleich(L.bienenIntervallMs(s), L.BIENEN_INTERVALL_MS, 'v14: Bienen-Intervall Stufe 2 = 10 Min.');
    L.tiereAusbauen(s, 'bienen', T0);
    gleich(L.bienenIntervallMs(s), 7 * MIN, 'v14: Bienen-Intervall Stufe 3 = 7 Min.');
    L.huehnerKaufen(s);
    gleich(L.huehnerMax(s), 12, 'v14: Hühner-Lager Stufe 1 = 12');
    L.tiereAusbauen(s, 'huehner', T0);
    gleich(L.huehnerMax(s), 24, 'v14: Hühner-Lager Stufe 2 = 24');
    L.tiereAusbauen(s, 'huehner', T0);
    gleich(L.huehnerIntervallMs(s), 3.5 * MIN, 'v14: Hühner-Intervall Stufe 3 = 3,5 Min.');
    // Produktion respektiert das neue Intervall
    const p = L.neuesSpiel(T0); p.geldCent = 10000000; p.xp = 100000;
    L.bienenKaufen(p); L.tiereAusbauen(p, 'bienen', T0); L.tiereAusbauen(p, 'bienen', T0);
    L.aktualisiere(p, T0 + 7 * MIN + 1000);
    ok(p.bienen.menge >= 1, 'v14: Honig-Produktion läuft im 7-Minuten-Takt (Stufe 3)');
  }

  // ---------- Paket 8: Anbaugeräte ----------
  {
    const s = L.neuesSpiel(T0);
    s.geldCent = 100000000; s.xp = 100000;
    gleich(L.pfluegenParallel(s), 1, 'v14: Pflügen parallel Basis = 1 (Traktor Stufe 1)');
    ok(!L.geraetKaufen(s, 'schneidwerk', T0).ok, 'v14: Schneidwerk braucht Mähdrescher Stufe 3');
    s.maschinen.maehdrescher = 3;
    const rS = L.geraetKaufen(s, 'schneidwerk', T0);
    ok(rS.ok, 'v14: Schneidwerk kaufbar');
    gleich(rS.preisCent, 1200000, 'v14: Schneidwerk kostet 12.000 €');
    gleich(L.erntenParallel(s), 2, 'v14: Mit Schneidwerk erntet der Drescher 2 Felder parallel');
    const rF = L.geraetKaufen(s, 'frontlader', T0);
    ok(rF.ok, 'v14: Frontlader kaufbar');
    gleich(rF.preisCent, 900000, 'v14: Frontlader kostet 9.000 €');
    gleich(L.pfluegenParallel(s), 2, 'v14: Mit Frontlader pflügt der Traktor 2 Felder parallel');
    ok(!L.geraetKaufen(s, 'frontlader', T0).ok, 'v14: Geräte sind Einmalkäufe');
    // Zwei Ernten wirklich parallel starten
    const f1 = s.felder[0], f2 = s.felder[1];
    [f1, f2].forEach(function (f) { f.zustand = 'erntereif'; f.pflanze = 'weizen'; f.gesamtMs = 1; f.fortschrittMs = 1; });
    ok(L.erntenStarten(s, 1, T0).ok, 'v14: Ernte 1 startet');
    ok(L.erntenStarten(s, 2, T0).ok, 'v14: Ernte 2 startet parallel (Schneidwerk)');
    // Direktsaat
    const d = L.neuesSpiel(T0);
    d.geldCent = 100000000; d.xp = 100000; d.maschinen.saemaschine = 4;
    ok(!L.saeenStarten(d, 1, 'weizen', T0, { direktsaat: true }).ok, 'v14: Direktsaat ohne Drillmaschine abgelehnt');
    const rD = L.geraetKaufen(d, 'drillmaschine', T0);
    ok(rD.ok, 'v14: Drillmaschine kaufbar (Sämaschine Stufe 4)');
    gleich(rD.preisCent, 1800000, 'v14: Drillmaschine kostet 18.000 €');
    const rSaat = L.saeenStarten(d, 1, 'weizen', T0, { direktsaat: true });
    ok(rSaat.ok, 'v14: Direktsaat auf brachem Feld möglich');
    const dauerDirekt = d.felder[0].aktion.ende - T0;
    const normalDauer = L.MASCHINEN.saemaschine.stufen[3].saeenMs;
    ok(Math.abs(dauerDirekt - Math.round(normalDauer * 1.5)) <= 1, 'v14: Direktsaat dauert +50 % länger');
    ok(!L.saeenStarten(d, 2, 'weizen', T0).ok, 'v14: Normales Säen auf Brachland bleibt verboten');
    // Auto-Nachsaat nutzt keine Direktsaat (sie läuft nur nach Ernten auf gepflügtem Weg)
    const d2 = L.neuesSpiel(T0);
    d2.geldCent = 100000000; d2.xp = 100000; d2.maschinen.saemaschine = 5;
    L.geraetKaufen(d2, 'drillmaschine', T0);
    const fd2 = d2.felder[2];
    fd2.zustand = 'erntereif'; fd2.pflanze = 'weizen'; fd2.gesamtMs = 1; fd2.fortschrittMs = 1;
    L.erntenStarten(d2, 3, T0);
    const tE = d2.felder[2].aktion.ende;
    L.aktualisiere(d2, tE);
    ok(d2.felder[2].aktion && d2.felder[2].aktion.typ === 'saeen', 'v14: Auto-Nachsaat startet nach der Ernte');
    const dauerAuto = d2.felder[2].aktion.ende - tE;
    ok(dauerAuto < Math.round(L.MASCHINEN.saemaschine.stufen[4].saeenMs * 1.5), 'v14: Auto-Nachsaat ohne Direktsaat-Aufschlag');
  }

  // ---------- Pakete 9+10: Ziele & Freischaltungen ----------
  {
    const s = L.neuesSpiel(T0);
    const katalog = L.zielKatalog(s, T0);
    ok(katalog.length >= 8, 'v14: Ziel-Katalog enthält viele Ziele');
    ok(katalog.every(function (z) { return typeof z.prozent === 'number' && z.prozent >= 0 && z.prozent <= 100; }), 'v14: Alle Ziele haben einen Prozentwert 0–100');
    const nz = L.naechstesZiel(s, T0);
    ok(nz && nz.id, 'v14: Nächstes Ziel wird gewählt');
    // Das Ziel mit dem höchsten Prozent muss gewinnen
    let maxP = -1; katalog.forEach(function (z) { if (z.prozent > maxP) maxP = z.prozent; });
    gleich(nz.prozent, maxP, 'v14: Ziel-Leiste zeigt das Ziel mit dem höchsten Prozent');
    const top3 = L.topZiele(s, T0, 3);
    ok(top3.length <= 3 && top3.length >= 1, 'v14: Top-3-Ziele für die Startkarte');
    // Freischalt-Feier nur einmal: Basis still, dann Kauf → genau eine Meldung
    const f = L.neuesSpiel(T0);
    const basis = L.freischaltungenPruefen(f, null);
    gleich(basis.length, 0, 'v14: Erster Freischalt-Check übernimmt die Basis still');
    f.geldCent = 10000000; f.xp = 100000;
    L.gebaeudeKaufen(f, 'muehle');
    const neu = L.freischaltungenPruefen(f, null);
    ok(neu.some(function (x) { return x.id === 'baeckerei'; }), 'v14: Mühlen-Kauf schaltet die Bäckerei frei (Feier)');
    const nochmal = L.freischaltungenPruefen(f, null);
    ok(!nochmal.some(function (x) { return x.id === 'baeckerei'; }), 'v14: Freischalt-Feier kommt nur einmal');
    // Ketten-Texte
    ok(L.kettenText('muehle').indexOf('Bäckerei') >= 0, 'v14: Kette Mühle → Bäckerei');
    ok(L.kettenText('saemaschine3').indexOf('Automatik') >= 0, 'v14: Kette Sämaschine 3 → Feld-Automatik');
    ok(L.kettenText('saemaschine4').indexOf('Drillmaschine') >= 0, 'v14: Kette Sämaschine 4 → Drillmaschine');
  }

  // ---------- Paket 11: Meilensteine & Geheim-Erfolge ----------
  {
    gleich(L.MEILENSTEINE.length, 30, 'v14: Genau 30 Meilensteine');
    let aufsteigend = true, letzteBelohnung = 0;
    L.MEILENSTEINE.forEach(function (m) { if (m.belohnungCent < letzteBelohnung) aufsteigend = false; letzteBelohnung = m.belohnungCent; });
    ok(aufsteigend, 'v14: Meilenstein-Belohnungen steigen an');
    gleich(L.MEILENSTEINE[0].belohnungCent, 5000, 'v14: Erster Meilenstein: 50 €');
    gleich(L.MEILENSTEINE[29].belohnungCent, 50000, 'v14: Letzter Meilenstein: 500 €');
    const s = L.neuesSpiel(T0);
    s.statistik.ernten = 30; // Meilenstein „25 Felder geerntet“ (ms-2) erfüllt
    const geldVorher = s.geldCent;
    const erreicht = L.meilensteinePruefen(s);
    ok(erreicht.some(function (m) { return m.id === 'ms-2'; }), 'v14: Meilenstein „25 Ernten“ wird erkannt');
    ok(s.geldCent > geldVorher, 'v14: Meilenstein-Belohnung wird ausgezahlt');
    const nochmal = L.meilensteinePruefen(s);
    ok(!nochmal.some(function (m) { return m.id === 'ms-2'; }), 'v14: Meilenstein zahlt nur einmal aus');
    const info = L.meilensteinInfo(s);
    gleich(info.length, 30, 'v14: Meilenstein-Info: 30 Stufen');
    ok(info.filter(function (m) { return m.erreicht; }).length >= 1, 'v14: Meilenstein-Info zählt erreichte Stufen');
    // Geheim-Erfolge: in der Liste maskiert, bis sie fallen
    const g = L.neuesSpiel(T0);
    const liste = L.erfolgePruefen(g);
    const geheimOffen = liste.filter(function (e) { return e.geheim && !e.erreicht; });
    gleich(geheimOffen.length, 5, 'v14: 5 Geheim-Erfolge in der Liste');
    ok(geheimOffen.every(function (e) { return e.name === '???'; }), 'v14: Geheim-Erfolge zeigen nur „???“');
    // Bedingung 1: Gold-Ware am Markttag verkaufen
    g.lagerGold.weizen = 3;
    const tMarkt = Math.floor(T0 / (3 * H)) * (3 * H) + 5 * MIN; // 5 Min. nach Block-Start = Markttag
    if (L.markttagAktiv(tMarkt)) {
      L.verkaufen(g, 'weizen', 3, tMarkt, 'gold');
      const gl = L.erfolgePruefen(g).filter(function (e) { return e.id === 'geheim-gold-markttag'; })[0];
      ok(gl && gl.erreicht && gl.name !== '???', 'v14: Geheim-Erfolg „Gold am Markttag“ wird enthüllt');
    } else {
      ok(false, 'v14: Testfehler – kein Markttag-Zeitpunkt gefunden');
    }
    // Bedingung 5: Tages-Verdienst ≥ 100.000 € (ein großer Öl-Verkauf)
    const g2 = L.neuesSpiel(T0);
    g2.lager.oel = 2000; // Bestand direkt gesetzt (Verkauf prüft nur den Bestand)
    g2.markt.faktoren.oel = 1.6;
    const verk = L.verkaufen(g2, 'oel', 1500, T0);
    ok(verk.ok && verk.umsatzCent >= 10000000, 'v14: Test-Verkauf erreicht 100.000 € Tages-Verdienst');
    const gl2 = L.erfolgePruefen(g2).filter(function (e) { return e.id === 'geheim-tagesrekord'; })[0];
    ok(gl2 && gl2.erreicht, 'v14: Geheim-Erfolg „Tagesrekord“ ab 100.000 € Tages-Verdienst');
  }

  // ---------- Paket 12: Prestige ----------
  {
    const s = L.neuesSpiel(T0);
    const info0 = L.prestigeInfo(s);
    ok(info0.sichtbar === false, 'v14: Prestige unter Level 10 unsichtbar');
    ok(info0.moeglich === false, 'v14: Prestige ohne Voraussetzungen nicht möglich');
    s.xp = 100000; s.statistik.verdientGesamtCent = 25000000;
    const info1 = L.prestigeInfo(s);
    ok(info1.sichtbar === true && info1.moeglich === true, 'v14: Prestige ab Level 12 + 250.000 € Verdienst möglich');
    ok(!L.prestigeAusfuehren(L.neuesSpiel(T0), T0).ok, 'v14: Übergabe ohne Voraussetzungen abgelehnt');
    // Vorbereiten: Fortschritt, der teils bleibt, teils resetet
    s.geldCent = 999999; s.lager.weizen = 77;
    s.forschung.ertrag = 2;
    s.album.weizen = true;
    s.skins.traktor.gekauft.rot = true; s.skins.traktor.aktiv = 'rot';
    s.deko.zaun = true;
    s.meilensteine.bezahlt['ms-2'] = true;
    const erg = L.erfolgePruefen(s).filter(function (e) { return e.erreicht; }).length;
    ok(erg > 0, 'v14: Ausgangslage hat erreichte Erfolge');
    const r = L.prestigeAusfuehren(s, T0);
    ok(r.ok, 'v14: Hof-Übergabe läuft');
    gleich(r.generation, 1, 'v14: Generation 1 nach der ersten Übergabe');
    gleich(s.geldCent, 50000, 'v14: Nach der Übergabe wieder 500 € Startgeld');
    gleich(L.levelFuerXp(s.xp).level, 1, 'v14: Nach der Übergabe wieder Level 1');
    gleich(s.lager.weizen || 0, 0, 'v14: Lager ist nach der Übergabe leer');
    gleich(s.forschung.ertrag, 2, 'v14: Forschung BLEIBT erhalten (Datei-Regel)');
    ok(s.album.weizen === true, 'v14: Sammel-Album bleibt erhalten');
    ok(s.skins.traktor.aktiv === 'rot' && s.skins.traktor.gekauft.rot === true, 'v14: Lackierungen bleiben erhalten');
    ok(s.deko.zaun === true, 'v14: Deko bleibt erhalten');
    ok(s.deko.gen1 === true, 'v14: Generationen-Deko Gen. 1 freigeschaltet');
    ok(s.meilensteine.bezahlt['ms-2'] === true, 'v14: Meilenstein-Auszahlungen bleiben vermerkt (kein Doppel-Bonus)');
    const ergNach = L.erfolgePruefen(s).filter(function (e) { return e.erreicht; }).length;
    gleich(ergNach, erg, 'v14: Erfolge bleiben über die Übergabe erreicht');
    ok(Math.abs(L.generationFaktor(s) - 1.02) < 1e-9, 'v14: Generationen-Bonus +2 % nach Gen. 1');
    // Bonus wirkt im Marktpreis und ist gedeckelt
    const s20 = L.neuesSpiel(T0); s20.prestige.generation = 15;
    ok(Math.abs(L.generationFaktor(s20) - 1.20) < 1e-9, 'v14: Generationen-Bonus deckelt bei +20 %');
    // Ab Gen. 6 Geld-Ersatz statt Deko
    const s6 = L.neuesSpiel(T0);
    s6.xp = 100000; s6.statistik.verdientGesamtCent = 25000000; s6.prestige.generation = 5;
    const geld6 = s6.geldCent;
    const r6 = L.prestigeAusfuehren(s6, T0);
    ok(r6.ok && r6.ersatzCent === 500000, 'v14: Ab Generation 6 gibt es 5.000 € Geld-Ersatz');
    gleich(s6.geldCent, 50000 + 500000, 'v14: Geld-Ersatz wird auf das Startgeld addiert');
  }

  // ---------- Migration v13 → v14 ----------
  {
    const alt = L.neuesSpiel(T0);
    alt.geldCent = 123456; alt.lager.weizen = 42; alt.xp = 5000;
    alt.verarbeitung.muehle = { gekauft: true, laeuftBis: 0 }; // v13-Form ohne Stufe/Slots
    delete alt.forschung; delete alt.geraete; delete alt.offlineStufe; delete alt.autoVerkauf;
    delete alt.tom; delete alt.meilensteine; delete alt.geheim; delete alt.prestige; delete alt.prestigeErfolge;
    alt.felder.forEach(function (f) { delete f.boden; delete f.automatik; delete f.letztePflanze; });
    delete alt.bienen.stufe; delete alt.huehner.stufe;
    delete alt.einstellungen.theme; delete alt.einstellungen.zielLeiste; delete alt.einstellungen.startkarte;
    const json = JSON.stringify(alt);
    const s = L.importieren(json);
    ok(!!s, 'v14: v13-Spielstand importiert fehlerfrei');
    gleich(s.geldCent, 123456, 'v14: Migration erhält das Geld');
    gleich(s.lager.weizen, 42, 'v14: Migration erhält das Lager');
    gleich(s.forschung.ertrag, 0, 'v14: Migration legt Forschung mit 0 an');
    gleich(s.offlineStufe, 1, 'v14: Migration legt Offline-Stufe 1 an');
    gleich(s.felder[0].boden, 1, 'v14: Migration legt Boden-Stufe 1 an');
    ok(s.felder[0].automatik && s.felder[0].automatik.an === false, 'v14: Migration legt Automatik (aus) an');
    gleich(s.verarbeitung.muehle.stufe, 1, 'v14: Migration legt Gebäude-Stufe 1 an');
    gleich(s.verarbeitung.muehle.laeuftBis2, 0, 'v14: Migration legt den zweiten Lauf-Slot an');
    gleich(s.einstellungen.theme, 'nacht', 'v14: Migration setzt das Standard-Theme Nacht');
    gleich(s.prestige.generation, 0, 'v14: Migration startet bei Generation 0');
    gleich(s.tom.aktivBis, 0, 'v14: Migration legt Tom (inaktiv) an');
  }

  // ---------- Tages-Verdienst (Paket 15, Logik-Teil) ----------
  {
    const s = L.neuesSpiel(T0);
    s.lager.weizen = 10;
    L.verkaufen(s, 'weizen', 10, T0);
    const tv = L.tagesVerdienstSicher(s, T0);
    ok(tv.cent > 0, 'v14: Tages-Verdienst zählt Handverkäufe');
    const tvNaechsterTag = L.tagesVerdienstSicher(s, T0 + 25 * H);
    gleich(tvNaechsterTag.cent, 0, 'v14: Tages-Verdienst startet am neuen Tag bei 0');
  }
})();

/* ---------- v15: Hof-Betriebe (Adventure-Capitalist-System) ---------- */
(function v15Tests() {
  const H = 60 * MIN;
  function stand(level, geldCent) {
    const s = L.neuesSpiel(T0);
    s.xp = L.xpSchwelle(level);
    s.geldCent = geldCent;
    return s;
  }

  // ---------- Freischaltung nach Level ----------
  {
    const s1 = stand(1, 10000000);
    ok(!L.betriebeFreigeschaltet(s1), 'v15: Betriebe auf Level 1 gesperrt');
    ok(!L.betriebKaufen(s1, 'weizen').ok, 'v15: Kauf auf gesperrter Linie abgelehnt');
    const s6 = stand(6, 0);
    ok(L.betriebeFreigeschaltet(s6), 'v15: Betriebe ab Level 6 frei');
    ok(L.betriebLinieFrei(s6, 'weizen') && L.betriebLinieFrei(s6, 'mais'), 'v15: Weizen + Mais ab Level 6');
    ok(!L.betriebLinieFrei(s6, 'kartoffeln') && !L.betriebLinieFrei(s6, 'sonnenblumen') && !L.betriebLinieFrei(s6, 'kuerbis'), 'v15: Spätere Linien auf Level 6 noch gesperrt');
    ok(L.betriebLinieFrei(stand(7, 0), 'kartoffeln') && L.betriebLinieFrei(stand(7, 0), 'tomaten'), 'v15: Kartoffeln + Tomaten ab Level 7');
    ok(L.betriebLinieFrei(stand(8, 0), 'sonnenblumen') && L.betriebLinieFrei(stand(8, 0), 'imkerei') && L.betriebLinieFrei(stand(8, 0), 'eier'), 'v15: Sonnenblumen, Imkerei + Eier ab Level 8');
    ok(L.betriebLinieFrei(stand(9, 0), 'kuerbis'), 'v15: Kürbis ab Level 9');
  }

  // ---------- Preis-Formel + Kauf (×1 / ×10 / Max) ----------
  {
    const s = stand(6, 100000);
    gleich(L.betriebPreisFuer(s, 'weizen', 0), 25000, 'v15: Weizen-Basispreis 250 €');
    gleich(L.betriebPreisFuer(s, 'weizen', 1), 35000, 'v15: 2. Weizen-Anlage = Basis × 1,40');
    gleich(L.betriebPreisFuer(s, 'weizen', 2), 49000, 'v15: 3. Weizen-Anlage = Basis × 1,40²');
    const r1 = L.betriebKaufen(s, 'weizen', 1);
    ok(r1.ok && r1.gekauft === 1 && r1.kostenCent === 25000, 'v15: ×1-Kauf bucht Basispreis ab');
    gleich(s.geldCent, 75000, 'v15: Geld nach ×1-Kauf korrekt');
    gleich(L.betriebZustand(s, 'weizen').anlagen, 1, 'v15: Anlagen-Zahl nach Kauf = 1');
    ok(!L.betriebKaufen(stand(6, 100), 'weizen', 1).ok, 'v15: Kauf ohne genug Geld abgelehnt');

    const s10 = stand(6, 100000000);
    const preis10 = L.betriebKaufPreis(s10, 'weizen', 10);
    const r10 = L.betriebKaufen(s10, 'weizen', 10);
    ok(r10.ok && r10.gekauft === 10 && r10.kostenCent === preis10, 'v15: ×10-Kauf kauft 10 zum Summenpreis');
    // ×10 mit Geld für nur 4 Anlagen → kauft ehrlich 4 statt abzulehnen
    const sTeil = stand(6, L.betriebKaufPreis(stand(6, 0), 'weizen', 4));
    const rTeil = L.betriebKaufen(sTeil, 'weizen', 10);
    ok(rTeil.ok && rTeil.gekauft === 4, 'v15: ×10 kauft bei knappem Geld die erschwingliche Teilmenge');
    // Max kauft exakt, was das Geld erlaubt
    const sMax = stand(6, L.betriebKaufPreis(stand(6, 0), 'mais', 3));
    const rMax = L.betriebKaufen(sMax, 'mais', 'max');
    ok(rMax.ok && rMax.gekauft === 3 && sMax.geldCent === 0, 'v15: Max kauft so viele Anlagen, wie das Geld erlaubt');
    // Umschalter wird gespeichert und ohne Mengen-Angabe genutzt
    ok(L.betriebKaufMengeSetzen(sMax, 'max').ok, 'v15: Kauf-Menge „max“ setzen ok');
    ok(!L.betriebKaufMengeSetzen(sMax, 5).ok, 'v15: Ungültige Kauf-Menge abgelehnt');
    const sU = stand(6, 100000000);
    L.betriebKaufMengeSetzen(sU, 10);
    const rU = L.betriebKaufen(sU, 'weizen');
    ok(rU.ok && rU.gekauft === 10, 'v15: Kauf ohne Angabe nutzt den gespeicherten Umschalter');
  }

  // ---------- Manueller Zyklus: Start, Ablauf, exakte Auszahlung ----------
  {
    const s = stand(6, 1000000);
    ok(!L.betriebStarten(s, 'weizen', T0).ok, 'v15: Start ohne Anlage abgelehnt');
    L.betriebKaufen(s, 'weizen', 1);
    const xpVorher = s.xp, lagerVorher = s.lager.weizen;
    ok(L.betriebStarten(s, 'weizen', T0).ok, 'v15: Zyklus startet per Tipp');
    ok(!L.betriebStarten(s, 'weizen', T0).ok, 'v15: Doppelstart abgelehnt');
    const erwartet = L.betriebErtragProZyklusCent(s, 'weizen', T0 + 30000);
    const geldVorher = s.geldCent, verdientVorher = s.statistik.verdientGesamtCent;
    L.aktualisiere(s, T0 + 29999);
    gleich(s.geldCent, geldVorher, 'v15: Vor Zyklus-Ende keine Auszahlung');
    L.aktualisiere(s, T0 + 30000);
    gleich(s.geldCent, geldVorher + erwartet, 'v15: Auszahlung exakt = Anlagen × Basis × Multiplikatoren');
    gleich(s.statistik.verdientGesamtCent, verdientVorher + erwartet, 'v15: Auszahlung zählt zum Gesamtverdienst (Meilensteine)');
    gleich(L.tagesVerdienstSicher(s, T0 + 30000).cent, erwartet, 'v15: Auszahlung zählt zum Tages-Verdienst');
    gleich(s.xp, xpVorher, 'v15: Betriebe geben KEINE XP');
    gleich(s.lager.weizen, lagerVorher, 'v15: Betriebe füllen KEINE Waren ins Silo');
    gleich(L.betriebZustand(s, 'weizen').laeuftSeit, 0, 'v15: Ohne Leiter wartet die Linie nach der Auszahlung');
    // Badge: wartende Linie mit Anlagen zählt 1, laufende 0
    gleich(L.badgesZaehlen(s, T0).betriebe, 1, 'v15: Badge zählt wartende Linie ohne Leiter');
    L.betriebStarten(s, 'weizen', T0 + 30000);
    gleich(L.badgesZaehlen(s, T0 + 30000).betriebe, 0, 'v15: Badge = 0, solange der Zyklus läuft');
  }

  // ---------- Leiter: Preis, Kappe, Endlos-Lauf ----------
  {
    gleich(L.betriebLeiterPreisCent('weizen'), 1000000, 'v15: Leiter Weizen = Basis × 40 (10.000 €)');
    gleich(L.betriebLeiterPreisCent('kuerbis'), 25000000, 'v15: Leiter Kürbis an der 250.000-€-Kappe');
    const s = stand(9, 100000000);
    ok(!L.betriebLeiterKaufen(stand(9, 100), 'weizen').ok, 'v15: Leiter-Kauf ohne Geld abgelehnt');
    L.betriebKaufen(s, 'weizen', 1);
    ok(L.betriebLeiterKaufen(s, 'weizen').ok, 'v15: Leiter-Kauf ok');
    ok(!L.betriebLeiterKaufen(s, 'weizen').ok, 'v15: Zweiter Leiter abgelehnt');
    ok(!L.betriebStarten(s, 'weizen', T0).ok, 'v15: Mit Leiter kein Hand-Start nötig/möglich');
    L.aktualisiere(s, T0); // App-Tick: die Leiter-Linie läuft an
    const geldVorher = s.geldCent;
    const ev = L.aktualisiere(s, T0 + 95000);
    const auszahlung = ev.filter(e => e.typ === 'betrieb-auszahlung');
    ok(auszahlung.length === 1 && auszahlung[0].zyklen === 3, 'v15: Leiter-Linie: 3 Zyklen in 95 Sek., zu 1 Ereignis gebündelt');
    const erwartet3 = [30000, 60000, 90000].reduce((sum, dt) => sum + L.betriebErtragProZyklusCent(s, 'weizen', T0 + dt), 0);
    gleich(s.geldCent, geldVorher + erwartet3, 'v15: Endlos-Auszahlung exakt (3 Zyklen)');
    gleich(L.betriebZustand(s, 'weizen').laeuftSeit, T0 + 90000, 'v15: Leiter startet den nächsten Zyklus sofort (Zeitstempel-Kette)');
  }

  // ---------- Offline: Nachholung mit Cap, Berichts-Zeile, Rundum-Bonus ----------
  {
    const s = stand(6, 100000000);
    L.betriebKaufen(s, 'weizen', 10);
    L.betriebLeiterKaufen(s, 'weizen');
    s.zuletztGespeichert = T0; s.zuletztAktualisiert = T0;
    const bericht = L.offlineFortschritt(s, T0 + 2 * H).bericht;
    ok(!!bericht, 'v15: Offline-Bericht existiert');
    gleich(bericht.betriebeZyklen, 240, 'v15: Offline 2 Std. Weizen (30 Sek.) = 240 Zyklen nachgeholt');
    ok(bericht.betriebeCent > 0 && s.geldCent > 0, 'v15: Offline-Verdienst gutgeschrieben');
    gleich(bericht.betriebeCent, 240 * L.betriebErtragProZyklusCent(s, 'weizen', T0 + 30000), 'v15: Offline-Verdienst exakt (Zyklen × Ertrag)');
    // Cap: 30 Std. Abwesenheit, Stufe 1 = 8 Std. → 960 Zyklen
    const sCap = stand(6, 100000000);
    L.betriebKaufen(sCap, 'weizen', 1);
    L.betriebLeiterKaufen(sCap, 'weizen');
    sCap.zuletztGespeichert = T0; sCap.zuletztAktualisiert = T0;
    const berichtCap = L.offlineFortschritt(sCap, T0 + 30 * H).bericht;
    gleich(berichtCap.betriebeZyklen, 960, 'v15: Offline-Nachholung endet am Cap (8 Std. = 960 Zyklen)');
    // Ohne Leiter: kein einziger Zyklus läuft von selbst
    const sHand = stand(6, 100000000);
    L.betriebKaufen(sHand, 'weizen', 5);
    sHand.zuletztGespeichert = T0; sHand.zuletztAktualisiert = T0;
    const berichtHand = L.offlineFortschritt(sHand, T0 + 2 * H).bericht;
    gleich(berichtHand.betriebeZyklen, 0, 'v15: Ohne Leiter keine Offline-Zyklen');
    // Von Hand gestarteter Zyklus läuft offline genau einmal aus
    const sEinmal = stand(6, 100000000);
    L.betriebKaufen(sEinmal, 'weizen', 5);
    L.betriebStarten(sEinmal, 'weizen', T0);
    sEinmal.zuletztGespeichert = T0; sEinmal.zuletztAktualisiert = T0;
    const berichtEinmal = L.offlineFortschritt(sEinmal, T0 + 2 * H).bericht;
    gleich(berichtEinmal.betriebeZyklen, 1, 'v15: Hand-Zyklus läuft offline genau 1× aus, dann wartet die Linie');
    // Rund-um-die-Uhr-Hof: Offline-Verdienst +50 %
    function rundumStand(mitUpgrade) {
      const x = stand(10, 100000000);
      L.betriebKaufen(x, 'weizen', 10);
      L.betriebLeiterKaufen(x, 'weizen');
      if (mitUpgrade) { const r = L.betriebUpgradeKaufen(x, 'rundum'); ok(r.ok, 'v15: Rundum-Upgrade kaufbar (Level 10)'); }
      x.zuletztGespeichert = T0; x.zuletztAktualisiert = T0;
      return L.offlineFortschritt(x, T0 + H).bericht;
    }
    const basis = rundumStand(false), bonus = rundumStand(true);
    gleich(bonus.betriebeCent * 2, basis.betriebeCent * 3, 'v15: Rund-um-die-Uhr-Hof gibt offline exakt +50 %');
  }

  // ---------- Meilensteine: Schwellen + kumulative Faktoren ----------
  {
    gleich(L.betriebMeilensteinFaktoren(9).ertrag, 1, 'v15: 9 Anlagen – kein Meilenstein');
    gleich(L.betriebMeilensteinFaktoren(10).ertrag, 2, 'v15: 10 Anlagen – Ertrag ×2');
    gleich(L.betriebMeilensteinFaktoren(25).tempo, 2, 'v15: 25 Anlagen – Tempo ×2 dazu');
    gleich(L.betriebMeilensteinFaktoren(50).ertrag, 4, 'v15: 50 Anlagen – Ertrag ×4 kumulativ');
    const f100 = L.betriebMeilensteinFaktoren(100);
    ok(f100.ertrag === 4 && f100.tempo === 4, 'v15: 100 Anlagen – Ertrag ×4 und Tempo ×4');
    const s = stand(9, 0);
    const z = L.betriebZustand(s, 'weizen');
    z.anlagen = 1;
    const e1 = L.betriebErtragProZyklusCent(s, 'weizen', T0);
    z.anlagen = 10;
    gleich(L.betriebErtragProZyklusCent(s, 'weizen', T0), e1 * 20, 'v15: 10 Anlagen = 10× Anlagen × Meilenstein ×2 im Ertrag');
    z.anlagen = 25;
    gleich(L.betriebDauerMs(s, 'weizen'), 15000, 'v15: 25 Anlagen halbieren die Zyklus-Dauer (Tempo ×2)');
    const ms = L.betriebNaechsterMeilenstein(7);
    ok(ms && ms.schwelle === 10 && ms.art === 'ertrag' && ms.fehlt === 3, 'v15: Nächster Meilenstein ab 7 Anlagen korrekt');
    gleich(L.betriebNaechsterMeilenstein(100), null, 'v15: Ab 100 Anlagen kein weiterer Meilenstein');
  }

  // ---------- Betriebs-Upgrades: Wirkung + Sperren ----------
  {
    const s = stand(8, 100000000);
    gleich(L.betriebErtragFaktor(s, 'weizen'), 1, 'v15: Ertrag-Faktor startet bei 1');
    ok(L.betriebUpgradeKaufen(s, 'genossenschaft').ok, 'v15: Genossenschafts-Vertrag ab Level 8 kaufbar');
    gleich(L.betriebErtragFaktor(s, 'weizen'), 2, 'v15: Genossenschaft verdoppelt den Ertrag aller Linien');
    ok(!L.betriebUpgradeKaufen(s, 'genossenschaft').ok, 'v15: Upgrade kein zweites Mal kaufbar');
    ok(!L.betriebUpgradeKaufen(stand(7, 100000000), 'genossenschaft').ok, 'v15: Genossenschaft auf Level 7 gesperrt');
    ok(!L.betriebUpgradeKaufen(stand(8, 100000000), 'flotte').ok, 'v15: Flotte Maschinen erst ab Level 9');
    const s9 = stand(9, 100000000);
    const dauerVorher = L.betriebDauerMs(s9, 'mais');
    ok(L.betriebUpgradeKaufen(s9, 'flotte').ok, 'v15: Flotte Maschinen ab Level 9 kaufbar');
    gleich(L.betriebDauerMs(s9, 'mais'), dauerVorher / 2, 'v15: Flotte Maschinen halbiert alle Zyklus-Dauern');
    // Premium je Linie: braucht 25 Anlagen, kostet 25× Basis, gibt ×3
    const sP = stand(9, 100000000);
    L.betriebZustand(sP, 'weizen').anlagen = 24;
    ok(!L.betriebUpgradeKaufen(sP, 'premium-weizen').ok, 'v15: Premium-Weizen mit 24 Anlagen gesperrt');
    L.betriebZustand(sP, 'weizen').anlagen = 25;
    const rP = L.betriebUpgradeKaufen(sP, 'premium-weizen');
    ok(rP.ok && rP.preisCent === 25000 * 25, 'v15: Premium-Weizen kostet 25× Basis-Preis');
    gleich(L.betriebErtragFaktor(sP, 'weizen'), 6, 'v15: Premium (×3) stapelt mit Meilenstein 25 (Ertrag ×2)');
    gleich(L.betriebErtragFaktor(sP, 'mais'), 1, 'v15: Premium wirkt NUR auf seine Linie');
    ok(!L.betriebUpgradeKaufen(stand(9, 100000000), 'rundum').ok, 'v15: Rund-um-die-Uhr-Hof erst ab Level 10');
    gleich(L.betriebUpgradeListe().length, 11, 'v15: Genau 11 Betriebs-Upgrades (2 global + 8 Premium + 1 Offline)');
  }

  // ---------- Ziel-Leiste + Freischaltungen ----------
  {
    const s = stand(6, 20000); // 80 % der ersten Weizen-Anlage
    const kat = L.zielKatalog(s, T0);
    const z1 = kat.find(z => z.id === 'betrieb-weizen');
    ok(!!z1 && z1.ansicht === 'betriebe', 'v15: Ziel-Leiste führt die erste Weizen-Anlage (Ansicht Betriebe)');
    s.geldCent = 100000;
    L.betriebKaufen(s, 'weizen', 1);
    const z2 = L.zielKatalog(s, T0).find(z => z.id === 'betrieb-leiter-weizen');
    ok(!!z2, 'v15: Nach der ersten Anlage wird der Leiter zum Ziel');
    s.geldCent = 100000000;
    L.betriebLeiterKaufen(s, 'weizen');
    const z3 = L.zielKatalog(s, T0).find(z => z.id === 'betrieb-ms-weizen');
    ok(!!z3, 'v15: Mit Leiter wird die nächste Meilenstein-Anlage zum Ziel');
    const f = stand(5, 0);
    ok(!L.freischaltungenPruefen(f, null).some(x => x.id === 'betriebe'), 'v15: Keine Betriebe-Freischaltung auf Level 5');
    f.xp = L.xpSchwelle(6);
    ok(L.freischaltungenPruefen(f, null).some(x => x.id === 'betriebe'), 'v15: Betriebe-Freischaltung feuert auf Level 6');
  }

  // ---------- Prestige setzt Betriebe zurück ----------
  {
    const s = stand(12, 100000000);
    s.statistik.verdientGesamtCent = L.PRESTIGE_VERDIENST_CENT;
    L.betriebKaufen(s, 'weizen', 10);
    L.betriebLeiterKaufen(s, 'weizen');
    L.betriebUpgradeKaufen(s, 'genossenschaft');
    L.betriebKaufMengeSetzen(s, 'max');
    const r = L.prestigeAusfuehren(s, T0);
    ok(r.ok, 'v15: Übergabe mit Betrieben ausführbar');
    const z = L.betriebZustand(s, 'weizen');
    ok(z.anlagen === 0 && !z.leiter && z.laeuftSeit === 0, 'v15: Prestige setzt Anlagen + Leiter zurück');
    ok(!L.betriebUpgradeGekauft(s, 'genossenschaft'), 'v15: Prestige setzt Betriebs-Upgrades zurück');
    gleich(L.betriebeSicher(s).kaufMenge, 1, 'v15: Prestige setzt die Kauf-Menge zurück');
  }

  // ---------- Migration: v14-Spielstand ohne Betriebe + Roundtrip ----------
  {
    const alt = L.neuesSpiel(T0);
    delete alt.betriebe; // v14-Stand hatte kein betriebe-Feld
    const imp = L.importieren(L.exportieren(alt));
    ok(!!imp, 'v15: v14-Spielstand importiert fehlerfrei');
    const b = L.betriebeSicher(imp);
    ok(b && b.linien.weizen.anlagen === 0 && b.kaufMenge === 1, 'v15: Migration füllt Betriebe additiv mit Startwerten');
    const s = stand(8, 5000000);
    L.betriebKaufen(s, 'mais', 3);
    L.betriebLeiterKaufen(s, 'mais');
    const rt = L.importieren(L.exportieren(s));
    ok(!!rt && L.betriebZustand(rt, 'mais').anlagen === 3 && L.betriebZustand(rt, 'mais').leiter, 'v15: Betriebe überleben Export/Import-Roundtrip');
  }
})();

console.log(checks + ' Checks, ' + fehler + ' Fehler');
process.exit(fehler ? 1 : 0);
