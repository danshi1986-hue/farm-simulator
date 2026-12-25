/* Balancing-Simulation für Chantis Farm (v12, Block 5).
   Simuliert einen aktiven Spieler mit den ECHTEN Logik-Funktionen vom Start
   bis Level 10: Er pflügt, sät (jeweils die nach €/Minute beste freigeschaltete
   Pflanze), düngt, behandelt Blattläuse, erntet, verkauft (bei Faktor ≥ 1,0
   oder fast vollem Silo), erfüllt Aufträge, holt Tagesgeschenke ab und kauft
   in fester Priorität: Silo (wenn fast voll) → nächstes Feld → Bienen →
   Hühner → Maschinen-Stufen. Verarbeitung, Gewächshäuser, Bäume u. ä. nutzt
   er NICHT – die Werte sind also eher konservativ (echte Spieler sind durch
   Verarbeitung/Aufträge eher schneller).
   Ausgabe: Zeiten bis zu den Meilensteinen + Plausibilitäts-Prüfung.
   Ausführen: node tests/test-simulation.js */
'use strict';
const L = require('../logik.js');

/* Reproduzierbarer Zufall (Markt, Funde, Schädlinge) */
let samen = 123456789;
function rng() {
  samen = (Math.imul(samen, 1103515245) + 12345) & 0x7fffffff;
  return samen / 0x80000000;
}
Math.random = rng;

let checks = 0, fehler = 0;
function ok(bedingung, name) {
  checks++;
  if (!bedingung) { fehler++; console.log('FEHLER: ' + name); }
}

const T0 = Date.UTC(2026, 0, 5, 8, 0, 0); // Montag, 05.01.2026, 09:00 Berlin
const SCHRITT_MS = 10 * 1000;
const MAX_MS = 500 * 60 * 60 * 1000; // 500 Spielstunden Obergrenze

const s = L.neuesSpiel(T0);
let t = T0;

const meilensteine = {}; // name -> Zeitpunkt (ms ab Start)
function merke(name, bedingung) {
  if (meilensteine[name] === undefined && bedingung) meilensteine[name] = t - T0;
}
function level() { return L.levelFuerXp(s.xp).level; }

function bestePflanze() {
  const verlust = L.MASCHINEN.maehdrescher.stufen[s.maschinen.maehdrescher - 1].verlust;
  let beste = null, besterWert = -Infinity;
  for (const id of L.PFLANZEN_IDS) {
    const p = L.PFLANZEN[id];
    if (p.level > level()) continue;
    if (p.saatCent > s.geldCent) continue;
    const wert = (p.ertrag * p.basisCent * (1 - verlust) - p.saatCent) / (p.wachstumMs / 60000);
    if (wert > besterWert) { besterWert = wert; beste = id; }
  }
  return beste;
}

let tick = 0;
while (t - T0 < MAX_MS) {
  t += SCHRITT_MS;
  tick++;
  L.aktualisiere(s, t, rng);

  // Tagesgeschenk mitnehmen
  if (L.geschenkInfo(s, t).verfuegbar) L.geschenkAbholen(s, t);
  // Honig & Eier einsammeln, wenn Platz ist
  if (s.bienen.gekauft && s.bienen.menge > 0 && L.siloFrei(s) >= s.bienen.menge) L.honigErnten(s);
  if (s.huehner.gekauft && s.huehner.menge > 0 && L.siloFrei(s) >= s.huehner.menge) L.eierSammeln(s);
  // Aufträge erfüllen, sobald der Bestand reicht
  let geliefert = true;
  while (geliefert) {
    geliefert = false;
    for (const a of s.auftraege.slice()) {
      if (L.lagerGesamt(s, a.pflanze) >= a.menge && L.auftragLiefern(s, a.id, t).ok) { geliefert = true; break; }
    }
  }

  // Felder bewirtschaften
  for (const f of s.felder) {
    if (f.id > s.felderBesitz || f.aktion || f.baum || f.reben) continue;
    if (f.zustand === 'erntereif') L.erntenStarten(s, f.id, t);
    else if (f.zustand === 'brach') L.pfluegenStarten(s, f.id, t);
    else if (f.zustand === 'gepfluegt') {
      const pflanze = bestePflanze();
      if (pflanze) L.saeenStarten(s, f.id, pflanze, t);
    } else if (f.zustand === 'wachsend') {
      if (f.befall && s.geldCent >= 5000) L.schaedlingBehandeln(s, f.id);
      else if (!f.geduengt && s.geldCent > 25000) L.duengen(s, f.id);
    }
  }

  // Verkaufen: bei fairem/gutem Preis (Faktor ≥ 1,0) oder fast vollem Silo
  const bestand = L.siloBestand(s), kap = L.siloKapazitaet(s);
  for (const id of L.ALLE_WAREN_IDS) {
    if (L.lagerGesamt(s, id) <= 0) continue;
    const basis = (L.PFLANZEN[id] || L.WAREN[id]).basisCent;
    const faktor = L.marktPreisCent(s, id, t) / basis;
    if (faktor >= 1.0 || bestand >= kap * 0.92) L.verkaufen(s, id, 'alles', t);
  }

  // Käufe in Priorität
  if (bestand >= kap * 0.9 && s.siloStufe < L.SILO_STUFEN.length) {
    if (s.geldCent >= L.SILO_STUFEN[s.siloStufe].preisCent) L.siloKaufen(s);
  }
  const feldPreis = L.naechsterFeldPreis(s);
  if (feldPreis && s.geldCent >= feldPreis * 1.25) L.feldKaufen(s);
  if (!s.bienen.gekauft && level() >= L.BIENEN_LEVEL && s.geldCent >= L.BIENEN_PREIS_CENT) L.bienenKaufen(s);
  if (!s.huehner.gekauft && level() >= L.HUEHNER_LEVEL && s.geldCent >= L.HUEHNER_PREIS_CENT) L.huehnerKaufen(s);
  for (const mid of ['traktor', 'saemaschine', 'maehdrescher']) {
    const kosten = L.maschinenKosten(s, mid);
    if (kosten && s.geldCent >= kosten * 1.5) L.maschineKaufen(s, mid);
  }

  merke('feld4', s.felderBesitz >= 4);
  merke('traktor2', s.maschinen.traktor >= 2);
  merke('bienen', s.bienen.gekauft);
  merke('level7', level() >= 7);
  merke('level9', level() >= 9);
  merke('stufe5', s.maschinen.traktor >= 5 || s.maschinen.saemaschine >= 5 || s.maschinen.maehdrescher >= 5);
  merke('level10', level() >= 10);
  if (meilensteine.stufe5 !== undefined && meilensteine.level10 !== undefined) break;
}

function std(ms) {
  if (ms === undefined) return 'nicht erreicht';
  if (ms < 3600000) return Math.max(1, Math.round(ms / 60000)) + ' Min.';
  return (ms / 3600000).toFixed(1) + ' Std.';
}
console.log('--- Balancing-Simulation (aktiver Spieler, konservativ ohne Verarbeitung) ---');
console.log('Erstes neues Feld (Feld 4, 300 €):   ' + std(meilensteine.feld4));
console.log('Traktor Stufe 2 (1.500 €, Level 2):  ' + std(meilensteine.traktor2));
console.log('Bienenstock (1.500 €, Level 4):      ' + std(meilensteine.bienen));
console.log('Level 7 (Bäckerei-Tor):              ' + std(meilensteine.level7));
console.log('Level 9 (Stufe-5-Maschinen-Tor):     ' + std(meilensteine.level9));
console.log('Erste Maschine auf Stufe 5:          ' + std(meilensteine.stufe5));
console.log('Level 10 erreicht nach:              ' + std(meilensteine.level10));
console.log('Endstand: Level ' + level() + ', Geld ' + L.formatGeld(s.geldCent) +
  ', Felder ' + s.felderBesitz + ', verdient gesamt ' + L.formatGeld(s.statistik.verdientGesamtCent) +
  ', ' + tick + ' Simulations-Schritte');

/* Plausibilitäts-Grenzen (bewusst großzügig – es geht um Ausreißer, nicht um Minuten) */
ok(meilensteine.feld4 !== undefined && meilensteine.feld4 < 3 * 3600000, 'Feld 4 in unter 3 Std. erreichbar');
ok(meilensteine.traktor2 !== undefined && meilensteine.traktor2 < 8 * 3600000, 'Traktor Stufe 2 in unter 8 Std. erreichbar');
ok(meilensteine.bienen !== undefined && meilensteine.bienen < 36 * 3600000, 'Bienenstock in unter 36 Std. erreichbar');
ok(meilensteine.level7 !== undefined && meilensteine.level7 < 96 * 3600000, 'Level 7 in unter 96 Std. erreichbar');
ok(meilensteine.level9 !== undefined && meilensteine.level9 < 300 * 3600000, 'Level 9 in unter 300 Std. erreichbar');
ok(meilensteine.stufe5 !== undefined && meilensteine.stufe5 < 500 * 3600000, 'Stufe-5-Maschine innerhalb der Simulationsgrenze erreichbar');

/* ================= v15: Hof-Betriebe – Ökonomie-Gegenrechnung =================
   Die Betriebe sind eine zusätzliche Einnahmequelle. Geprüft wird grob:
   (1) Amortisation der 1. Anlage je Linie in einem sinnvollen Band,
   (2) Meilenstein 10 ist im Mid-Game erreichbar (kein toter Inhalt),
   (3) ein realistisches Mid-Game-Setup sprengt das bisherige Pacing nicht:
       passives Leiter-Einkommen bleibt in einer Größenordnung, die erst nach
       sechsstelliger Investition (Endgame/Prestige-Phase) entsteht. */
console.log('--- v15: Hof-Betriebe (Adventure-Capitalist-Schicht) ---');
{
  const s = L.neuesSpiel(T0);
  s.xp = L.xpSchwelle(9);
  for (const id of L.BETRIEBE_IDS) {
    const d = L.BETRIEBE[id];
    const amortH = (d.basisPreisCent / d.basisErtragCent) * d.zyklusMs / 3600000;
    console.log('  ' + d.emoji + ' ' + d.name + ': 1. Anlage ' + L.formatGeld(d.basisPreisCent) + ', Ertrag ' + L.formatGeld(d.basisErtragCent) + '/' + (d.zyklusMs / 1000) + ' s → Amortisation ' + amortH.toFixed(1) + ' Std. Zykluszeit');
    ok(amortH >= 0.5 && amortH <= 40, 'v15-Simulation: Amortisation ' + d.name + ' im Band 0,5–40 Std. (' + amortH.toFixed(1) + ')');
  }
  const sigma10Weizen = L.betriebKaufPreis(L.neuesSpiel(T0), 'weizen', 10);
  console.log('  Weizen Meilenstein 10 kostet gesamt: ' + L.formatGeld(sigma10Weizen));
  ok(sigma10Weizen < 2500000, 'v15-Simulation: Meilenstein 10 (Weizen) im Mid-Game erreichbar (< 25.000 €)');
  // Mid-Game-Setup: Weizen 10 + Leiter, Mais 10 + Leiter, Kartoffeln/Tomaten/Eier je 5
  const setup = { weizen: 10, mais: 10, kartoffeln: 5, tomaten: 5, eier: 5 };
  const leiterLinien = { weizen: true, mais: true };
  let invest = 0, passivProStd = 0;
  for (const id of Object.keys(setup)) {
    const frisch = L.neuesSpiel(T0); frisch.xp = L.xpSchwelle(9);
    invest += L.betriebKaufPreis(frisch, id, setup[id]);
    if (leiterLinien[id]) invest += L.betriebLeiterPreisCent(id);
    const z = L.betriebZustand(s, id);
    z.anlagen = setup[id];
    if (leiterLinien[id]) { z.leiter = true; passivProStd += L.betriebErtragProZyklusCent(s, id, T0) * 3600000 / L.betriebDauerMs(s, id); }
  }
  console.log('  Mid-Setup: Invest ' + L.formatGeld(invest) + ' → passiv ' + L.formatGeld(Math.round(passivProStd)) + '/Std. (nur Leiter-Linien), Amortisation ' + (invest / passivProStd).toFixed(1) + ' Std.');
  ok(passivProStd > 0 && passivProStd < 1500000, 'v15-Simulation: Passives Betriebe-Einkommen im Mid-Setup < 15.000 €/Std.');
  ok(invest / passivProStd > 5, 'v15-Simulation: Mid-Setup amortisiert sich erst nach > 5 Std. reinem Betriebe-Lauf');
  console.log('  → Pacing: Betriebe sind bis Level ~9 ein Neben-Einkommen; die AdCap-Explosion');
  console.log('    setzt erst nach sechsstelligen Investitionen ein (Endgame). XP gibt es keine –');
  console.log('    Leveln und Freischaltungen bleiben ans aktive Hof-Spiel gebunden.');
}

console.log('---');
console.log(checks + ' Checks, ' + fehler + ' Fehler');
process.exit(fehler ? 1 : 0);
