/* Chantis Farm – Spiellogik (rein, ohne DOM).
   Läuft im Browser (window.FarmLogik) und in Node (module.exports) für die Tests.
   Alle Geldwerte in Cent. Alle Zeiten in Millisekunden (Zeitstempel-basiert). */
(function (global) {
  'use strict';

  /* ---------- Konstanten laut Balancing-Bericht (Abschnitt 3.3) ---------- */

  var STARTGELD_CENT = 50000; // 500 €
  var OFFLINE_CAP_MS = 8 * 60 * 60 * 1000; // Offline-Fortschritt max. 8 Stunden
  var DUENGER_KOSTEN_CENT = 1500; // 15 € pro Feld
  var DUENGER_FAKTOR = 1.5; // +50 % Ertrag
  var BEWAESSERUNG_KOSTEN_CENT = 40000; // 400 € pro Feld
  var BEWAESSERUNG_FAKTOR = 1.25; // +25 % Wachstumstempo

  var PFLANZEN = {
    weizen:       { id: 'weizen',       name: 'Weizen',       emoji: '🌾', level: 1, saatCent: 1000,  wachstumMs: 2 * 60 * 1000,  ertrag: 10, basisCent: 300 },
    mais:         { id: 'mais',         name: 'Mais',         emoji: '🌽', level: 1, saatCent: 2000,  wachstumMs: 4 * 60 * 1000,  ertrag: 12, basisCent: 500 },
    zuckerrueben: { id: 'zuckerrueben', name: 'Zuckerrüben',  emoji: '🍠', level: 2, saatCent: 4500,  wachstumMs: 8 * 60 * 1000,  ertrag: 13, basisCent: 1000 },
    kartoffeln:   { id: 'kartoffeln',   name: 'Kartoffeln',   emoji: '🥔', level: 2, saatCent: 3500,  wachstumMs: 6 * 60 * 1000,  ertrag: 14, basisCent: 700 },
    raps:         { id: 'raps',         name: 'Raps',         emoji: '🌼', level: 3, saatCent: 6000,  wachstumMs: 10 * 60 * 1000, ertrag: 11, basisCent: 1500 },
    tomaten:      { id: 'tomaten',      name: 'Tomaten',      emoji: '🍅', level: 3, saatCent: 5000,  wachstumMs: 8 * 60 * 1000,  ertrag: 12, basisCent: 1100, nachwuchsMs: 4 * 60 * 1000, nachwuchsFaktor: 0.5 },
    gurken:       { id: 'gurken',       name: 'Gurken',       emoji: '🥒', level: 3, saatCent: 7000,  wachstumMs: 11 * 60 * 1000, ertrag: 10, basisCent: 1800 },
    erdbeeren:    { id: 'erdbeeren',    name: 'Erdbeeren',    emoji: '🍓', level: 4, saatCent: 9000,  wachstumMs: 14 * 60 * 1000, ertrag: 9,  basisCent: 2600, nachwuchsMs: 6 * 60 * 1000, nachwuchsFaktor: 0.5 },
    sonnenblumen: { id: 'sonnenblumen', name: 'Sonnenblumen', emoji: '🌻', level: 4, saatCent: 8000,  wachstumMs: 12 * 60 * 1000, ertrag: 10, basisCent: 2000 },
    kuerbis:      { id: 'kuerbis',      name: 'Kürbis',       emoji: '🎃', level: 5, saatCent: 12000, wachstumMs: 20 * 60 * 1000, ertrag: 8,  basisCent: 3800 }
  };
  var PFLANZEN_IDS = ['weizen', 'mais', 'zuckerrueben', 'kartoffeln', 'raps', 'tomaten', 'gurken', 'erdbeeren', 'sonnenblumen', 'kuerbis'];

  // Preis je weiterer Parzelle: Feld 4 bis 12
  var FELDPREISE_CENT = [30000, 60000, 120000, 250000, 500000, 1000000, 2000000, 4000000, 7500000];
  var MAX_FELDER = 12;

  var MASCHINEN = {
    traktor: {
      id: 'traktor', name: 'Traktor', emoji: '🚜',
      stufen: [
        { preisCent: 0,       pfluegenMs: 30000, parallel: 1 },
        { preisCent: 150000,  pfluegenMs: 15000, parallel: 2 },
        { preisCent: 600000,  pfluegenMs: 8000,  parallel: 3 },
        { preisCent: 1800000, pfluegenMs: 5000,  parallel: 4 },
        { preisCent: 5000000, pfluegenMs: 3000,  parallel: 5 }
      ]
    },
    saemaschine: {
      id: 'saemaschine', name: 'Sämaschine', emoji: '🌱',
      stufen: [
        { preisCent: 0,       saeenMs: 20000, autoNachsaat: false, saatRabatt: 0 },
        { preisCent: 120000,  saeenMs: 10000, autoNachsaat: false, saatRabatt: 0 },
        { preisCent: 500000,  saeenMs: 5000,  autoNachsaat: true,  saatRabatt: 0 },
        { preisCent: 1500000, saeenMs: 3000,  autoNachsaat: true,  saatRabatt: 0 },
        { preisCent: 4200000, saeenMs: 2000,  autoNachsaat: true,  saatRabatt: 0.25 }
      ]
    },
    maehdrescher: {
      id: 'maehdrescher', name: 'Mähdrescher', emoji: '🌾',
      stufen: [
        { preisCent: 0,       erntenMs: 30000, verlust: 0.10, ertragBonus: 0 },
        { preisCent: 180000,  erntenMs: 15000, verlust: 0.05, ertragBonus: 0 },
        { preisCent: 750000,  erntenMs: 8000,  verlust: 0,    ertragBonus: 0 },
        { preisCent: 2200000, erntenMs: 5000,  verlust: 0,    ertragBonus: 0.05 },
        { preisCent: 6000000, erntenMs: 3000,  verlust: 0,    ertragBonus: 0.10 }
      ]
    }
  };
  // Level-Freigabe der Maschinen-Stufen (Stufe 2 ab Level 2, Stufe 3 ab Level 4,
  // Stufe 4 ab Level 7, Stufe 5 ab Level 9 – passend zur XP-Kurve: Level 7 ≈
  // 2.630 XP, Level 9 ≈ 6.992 XP; bis dahin hat ein Spieler durch Verkäufe
  // erfahrungsgemäß deutlich mehr umgesetzt, als die Spitzen-Stufen kosten.)
  var MASCHINEN_LEVEL = [1, 2, 4, 7, 9];

  var SILO_STUFEN = [
    { kapazitaet: 200,  preisCent: 0 },
    { kapazitaet: 500,  preisCent: 80000 },
    { kapazitaet: 1200, preisCent: 300000 },
    { kapazitaet: 3000, preisCent: 1200000 }
  ];

  var MARKT_SLOT_MS = 2 * 60 * 1000; // neue Preise alle 2 Minuten
  var MARKT_MIN = 0.6, MARKT_MAX = 1.6;
  var WETTER_SLOT_MS = 5 * 60 * 1000; // Wetter wechselt alle 5 Minuten

  /* ---------- Welle 1: Pflanze der Woche, Markttag, Schädlinge ---------- */
  var WOCHE_MS = 7 * 24 * 60 * 60 * 1000; // Kalenderwoche als Zeitblock ab Epoche
  var WOCHEN_BONUS_FAKTOR = 1.3; // Pflanze der Woche: +30 % Marktpreis
  var MARKTTAG_INTERVALL_MS = 3 * 60 * 60 * 1000; // alle 3 Stunden ein Markttag-Fenster
  var MARKTTAG_DAUER_MS = 30 * 60 * 1000; // … das 30 Minuten dauert
  var MARKTTAG_BONUS_FAKTOR = 1.25; // Markttag: +25 % auf alle Marktpreise
  var SCHAEDLING_CHANCE = 0.12; // 12 % Befall-Chance je frisch gesätem Feld
  var SCHAEDLING_FAKTOR = 0.7; // Blattläuse: Ertrag × 0,7 (−30 %)
  var SCHAEDLING_BEHANDLUNG_CENT = 1000; // Behandlung kostet 10 €

  /* ---------- Welle 2: Aufträge, Bienenstock, Hühnerstall, Extra-Waren ---------- */
  var AUFTRAG_ANZAHL = 2; // immer bis zu 2 aktive Aufträge
  var AUFTRAG_BONUS_FAKTOR = 1.5; // Belohnung = aktueller Warenwert + 50 % Bonus
  var AUFTRAG_MENGE_MIN = 10, AUFTRAG_MENGE_MAX = 30; // Stück je Auftrag
  var AUFTRAG_MIN_ZEIT_MS = 20 * 60 * 1000; // Zeitlimit mindestens 20 Minuten
  var AUFTRAGGEBER = ['Der Bäcker', 'Die Bäckerin', 'Das Gasthaus „Zur Linde“', 'Der Gemüseladen', 'Die Schulkantine', 'Das Café am Markt', 'Der Hofladen'];
  var BIENEN_PREIS_CENT = 150000, BIENEN_LEVEL = 4; // Bienenstock: 1.500 €, ab Level 4
  var BIENEN_INTERVALL_MS = 10 * 60 * 1000, BIENEN_MAX = 6; // 1 Glas Honig / 10 Min., max. 6 Gläser
  var HUEHNER_PREIS_CENT = 250000, HUEHNER_LEVEL = 5; // Hühnerstall: 2.500 €, ab Level 5, 6 Hühner
  var HUEHNER_INTERVALL_MS = 5 * 60 * 1000, HUEHNER_MAX = 12; // 1 Ei / 5 Min., max. 12 Eier

  // Extra-Waren (keine Pflanzen): Honig & Eier aus Welle 2, Mehl, Öl & Äpfel
  // aus Welle 3. Sie schwanken am Markt mit, bekommen aber KEINE
  // Pflanze-der-Woche- und KEINE Markttag-Boni.
  var WAREN = {
    honig:  { id: 'honig',  name: 'Honig',  emoji: '🍯', basisCent: 2500 },
    eier:   { id: 'eier',   name: 'Eier',   emoji: '🥚', basisCent: 800 },
    mehl:   { id: 'mehl',   name: 'Mehl',   emoji: '🥣', basisCent: 1200 },
    oel:    { id: 'oel',    name: 'Öl',     emoji: '🛢️', basisCent: 5500 },
    aepfel: { id: 'aepfel', name: 'Äpfel',  emoji: '🍎', basisCent: 900 },
    brot:   { id: 'brot',   name: 'Brot',   emoji: '🍞', basisCent: 3000 },
    marmelade: { id: 'marmelade', name: 'Marmelade', emoji: '🫙', basisCent: 5500 },
    trauben: { id: 'trauben', name: 'Trauben', emoji: '🍇', basisCent: 1400 }
  };
  var WAREN_IDS = ['honig', 'eier', 'mehl', 'oel', 'aepfel', 'brot', 'marmelade', 'trauben'];
  var ALLE_WAREN_IDS = PFLANZEN_IDS.concat(WAREN_IDS);

  /* ---------- Welle 3: Mühle, Ölpresse, Obstbaum, Gewächshaus, Zufalls-Funde ---------- */
  var VERARBEITUNG = {
    muehle: { id: 'muehle', name: 'Mühle',    emoji: '🏭', preisCent: 400000, level: 5,
              von: 'weizen',       vonMenge: 10, zu: 'mehl', zuMenge: 5, dauerMs: 3 * 60 * 1000 },
    presse: { id: 'presse', name: 'Ölpresse', emoji: '🛢️', preisCent: 600000, level: 6,
              von: 'sonnenblumen', vonMenge: 10, zu: 'oel',  zuMenge: 4, dauerMs: 5 * 60 * 1000 },
    baeckerei: { id: 'baeckerei', name: 'Bäckerei', emoji: '🥖', preisCent: 800000, level: 7,
              von: 'mehl',       vonMenge: 5, zu: 'brot', zuMenge: 3, dauerMs: 4 * 60 * 1000 },
    kocher: { id: 'kocher', name: 'Marmeladen-Kocher', emoji: '🫙', preisCent: 500000, level: 6,
              von: 'erdbeeren', vonMenge: 6, zu: 'marmelade', zuMenge: 3, dauerMs: 6 * 60 * 1000 }
  };
  var BAUM_PREIS_CENT = 300000; // Apfelbaum: 3.000 € (Datei nennt kein Level → keine Level-Sperre)
  var BAUM_WACHSEN_MS = 30 * 60 * 1000; // Baum wächst einmalig 30 Min.
  var BAUM_REIFEN_MS = 15 * 60 * 1000; // danach reifen alle 15 Min. neue Äpfel
  var BAUM_ERTRAG = 6; // 6 Äpfel je Satz – mehr hängt nie gleichzeitig am Baum
  var BAUM_MAX = 2; // maximal 2 Apfelbäume pro Hof
  var GEWAECHSHAUS_PREIS_CENT = 500000; // 5.000 € pro Feld
  var GEWAECHSHAUS_FAKTOR = 1.3; // +30 % Wachstum, Wetter (Regen & Dürre) wirkungslos
  var FUND_CHANCE = 0.05; // 5 % Chance auf einen Zufalls-Fund je Feld-Ernte
  var FUND_MUENZE_CENT = 5000; // Alte Münze: +50 €
  var FUND_VERKAUF_BONUS = 0.10; // Glücksklee: nächster Verkauf +10 %
  var FUNDE = [
    { id: 'muenze',       name: 'Alte Münze',  text: '+50 € sofort' },
    { id: 'vogelscheuche', name: 'Vogelscheuche', text: 'Dein nächstes Säen ist gratis' },
    { id: 'gluecksklee',  name: 'Glücksklee',  text: 'Dein nächster Verkauf bringt +10 %' }
  ];

  /* ---------- Verbesserungen Runde 2 (Pakete 1–12) ---------- */
  // Tagesgeschenk: 7-Tage-Reihe, danach wiederholt sie sich. KEIN Streak-Verlust:
  // ein ausgelassener Tag pausiert die Reihe einfach (Zähler läuft erst beim
  // nächsten Abholen weiter).
  var GESCHENK_REIHE = [
    { geldCent: 2500,  duengung: false }, // Tag 1: 25 €
    { geldCent: 3500,  duengung: false }, // Tag 2: 35 €
    { geldCent: 5000,  duengung: false }, // Tag 3: 50 €
    { geldCent: 6500,  duengung: false }, // Tag 4: 65 €
    { geldCent: 8000,  duengung: false }, // Tag 5: 80 €
    { geldCent: 10000, duengung: false }, // Tag 6: 100 €
    { geldCent: 15000, duengung: true }   // Tag 7: 150 € + 1× Gratis-Düngung
  ];
  var HELFER_PREIS_CENT = 15000; // Erntehelfer: 150 € pro 30 Min.
  var HELFER_DAUER_MS = 30 * 60 * 1000;
  var HELFER_MAX_MS = 2 * 60 * 60 * 1000; // höchstens 2 Std. am Stück buchbar
  var KOMPOST_PREIS_CENT = 120000, KOMPOST_LEVEL = 3; // Kompost-Tonne: 1.200 €, ab Level 3
  var KOMPOST_EINGABE = 8; // 8 Stück Frucht → 1 Kompost
  var KOMPOST_DAUER_MS = 8 * 60 * 1000; // Produktion dauert 8 Min. (Wert aus der Datei)
  var KOMPOST_MAX = 5; // Kompost-Lager: max. 5 Stück
  // Nur Feld-/Baum-/Rebenfrüchte zählen – keine verarbeiteten Waren, kein Honig, keine Eier.
  var KOMPOST_WAREN = PFLANZEN_IDS.concat(['aepfel', 'trauben']);
  var REBEN_PREIS_CENT = 450000; // Weinreben: 4.500 € pro Feld (dauerhaft wie der Apfelbaum)
  var REBEN_WACHSEN_MS = 45 * 60 * 1000; // Reben wachsen einmalig 45 Min.
  var REBEN_REIFEN_MS = 20 * 60 * 1000; // danach reifen alle 20 Min. neue Trauben
  var REBEN_ERTRAG = 5; // 5 Trauben je Satz – mehr hängt nie gleichzeitig
  var REBEN_MAX = 2; // maximal 2 Reben-Felder (getrennt vom Baum-Limit gezählt)
  var ALBUM_BONUS_CENT = 5000; // Sammel-Album: +50 € je erstmals gesammelter Ware
  var ALBUM_KOMPLETT_CENT = 50000; // +500 €, wenn das Album komplett ist
  var ERNTEFEST_BONUS_FAKTOR = 2.0; // Erntefest-Woche: Aufträge +100 % statt +50 %
  // Wochen-Ziele (jeden Montag neu, Belohnung 200–400 € + XP wie beim Verkaufen)
  var ZIEL_POOL = [
    { typ: 'ernten-stueck', ziel: 100, belohnungCent: 30000 },
    { typ: 'ernten-felder', ziel: 10,  belohnungCent: 25000 },
    { typ: 'ernten-ware',   ziel: 40,  belohnungCent: 40000 },
    { typ: 'verdiene',      ziel: 200000, belohnungCent: 35000 },
    { typ: 'auftraege',     ziel: 3,   belohnungCent: 30000 },
    { typ: 'verkaufe-stueck', ziel: 100, belohnungCent: 25000 }
  ];

  var ERFOLGE = [
    { id: 'erste-ernte',   name: 'Erste Ernte',          beschreibung: 'Ernte dein erstes Feld ab.',        pruefe: function (s) { return s.statistik.ernten >= 1; } },
    { id: 'ernten-25',     name: 'Fleißiger Bauer',      beschreibung: '25 Ernten gesamt.',                  pruefe: function (s) { return s.statistik.ernten >= 25; } },
    { id: 'ernten-100',    name: 'Erntemaschine',        beschreibung: '100 Ernten gesamt.',                 pruefe: function (s) { return s.statistik.ernten >= 100; } },
    { id: 'geld-1000',     name: 'Erste 1.000 €',        beschreibung: '1.000 € Gesamtumsatz durch Verkäufe.', pruefe: function (s) { return s.statistik.verdientGesamtCent >= 100000; } },
    { id: 'geld-10000',    name: 'Farm-Tycoon',          beschreibung: '10.000 € Gesamtumsatz durch Verkäufe.', pruefe: function (s) { return s.statistik.verdientGesamtCent >= 1000000; } },
    { id: 'felder-6',      name: 'Halber Hof',           beschreibung: 'Besitze 6 Felder.',                  pruefe: function (s) { return felderAnzahl(s) >= 6; } },
    { id: 'felder-12',     name: 'Großgrundbesitzer',    beschreibung: 'Besitze alle 12 Felder.',            pruefe: function (s) { return felderAnzahl(s) >= 12; } },
    { id: 'maschine-3',    name: 'Vollausstattung',      beschreibung: 'Eine Maschine auf Stufe 3.',         pruefe: function (s) { return s.maschinen.traktor >= 3 || s.maschinen.saemaschine >= 3 || s.maschinen.maehdrescher >= 3; } },
    { id: 'level-5',       name: 'Profi-Landwirt',       beschreibung: 'Erreiche Level 5.',                  pruefe: function (s) { return levelFuerXp(s.xp).level >= 5; } },
    { id: 'silo-max',      name: 'Riesensilo',           beschreibung: 'Baue das Silo auf Stufe 4 aus.',     pruefe: function (s) { return s.siloStufe >= 4; } },
    { id: 'auftrag-1',     name: 'Dorfliebling',         beschreibung: 'Erfülle deinen ersten Auftrag.',     pruefe: function (s) { return (s.statistik.auftraegeErfuellt || 0) >= 1; } },
    { id: 'auftrag-10',    name: 'Stamm-Lieferant',      beschreibung: 'Erfülle 10 Aufträge.',               pruefe: function (s) { return (s.statistik.auftraegeErfuellt || 0) >= 10; } },
    { id: 'honig-verkauf', name: 'Süßes Geschäft',       beschreibung: 'Verkaufe dein erstes Glas Honig.',   pruefe: function (s) { return (s.statistik.honigVerkauft || 0) >= 1; } },
    { id: 'muehle-gebaut', name: 'Müller',               beschreibung: 'Baue die Mühle.',                    pruefe: function (s) { return !!(s.verarbeitung && s.verarbeitung.muehle.gekauft); } },
    { id: 'baum-1',        name: 'Obstbauer',            beschreibung: 'Pflanze deinen ersten Apfelbaum.',   pruefe: function (s) { return s.felder.some(function (f) { return !!f.baum; }); } }
  ];

  /* ---------- Level / XP ---------- */

  // XP, die für den Aufstieg von Level n nach n+1 nötig sind: 100, dann je ×1,6
  function xpSchritt(level) {
    return Math.round(100 * Math.pow(1.6, level - 1));
  }
  // Kumulierte XP-Schwelle, ab der ein Level erreicht ist (Level 1 = 0)
  function xpSchwelle(level) {
    var summe = 0;
    for (var l = 1; l < level; l++) summe += xpSchritt(l);
    return summe;
  }
  function levelFuerXp(xp) {
    var level = 1;
    while (xp >= xpSchwelle(level + 1)) level++;
    var basis = xpSchwelle(level);
    var schritt = xpSchritt(level);
    return { level: level, imLevel: xp - basis, schritt: schritt, prozent: Math.min(100, Math.floor((xp - basis) / schritt * 100)) };
  }

  /* ---------- Wetter (deterministisch je 5-Minuten-Slot) ---------- */

  function wetterFuerSlot(slot) {
    var x = Math.abs(Math.floor(slot * 2654435761) % 100);
    if (x < 55) return { id: 'sonne', name: 'Sonne', emoji: '☀️', faktor: 1.0 };
    if (x < 80) return { id: 'regen', name: 'Regen', emoji: '🌧️', faktor: 1.2 };
    return { id: 'duerre', name: 'Dürre', emoji: '🌡️', faktor: 0.8 };
  }
  function wetterJetzt(jetzt) {
    return wetterFuerSlot(Math.floor(jetzt / WETTER_SLOT_MS));
  }
  // Wetter-Vorschau: das nächste Wetter und der Zeitpunkt, ab dem es gilt.
  // Rein deterministisch aus dem Folge-Slot – auch nach Offline-Zeit korrekt.
  function wetterNaechstes(jetzt) {
    var slot = Math.floor(jetzt / WETTER_SLOT_MS);
    var abMs = (slot + 1) * WETTER_SLOT_MS;
    return { wetter: wetterFuerSlot(slot + 1), abMs: abMs, wechselInMs: abMs - jetzt };
  }

  /* ---------- Kalender in Europe/Berlin (Tagesgeschenk, Wochen-Ziele, Erntefest) ---------- */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // Kalenderdatum (Jahr/Monat/Tag), wie es in Europe/Berlin gerade gilt.
  function berlinTeile(jetzt) {
    try {
      var fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
      var teile = {};
      fmt.formatToParts(new Date(jetzt)).forEach(function (p) { teile[p.type] = p.value; });
      return { jahr: parseInt(teile.year, 10), monat: parseInt(teile.month, 10), tag: parseInt(teile.day, 10) };
    } catch (e) {
      var d = new Date(jetzt);
      return { jahr: d.getFullYear(), monat: d.getMonth() + 1, tag: d.getDate() };
    }
  }
  function berlinDatum(jetzt) {
    var t = berlinTeile(jetzt);
    return t.jahr + '-' + pad2(t.monat) + '-' + pad2(t.tag);
  }
  // Der Montag der aktuellen Berliner Kalenderwoche (als UTC-Datum des Berliner Tages).
  function berlinMontagDatum(jetzt) {
    var t = berlinTeile(jetzt);
    var d = new Date(Date.UTC(t.jahr, t.monat - 1, t.tag));
    var seitMontag = (d.getUTCDay() + 6) % 7; // Montag = 0 … Sonntag = 6
    d.setUTCDate(d.getUTCDate() - seitMontag);
    return d;
  }
  function wochenSchluessel(jetzt) {
    var m = berlinMontagDatum(jetzt);
    return m.getUTCFullYear() + '-' + pad2(m.getUTCMonth() + 1) + '-' + pad2(m.getUTCDate());
  }
  // Erntefest-Woche: die erste Woche jedes Monats, deren Montag im Monat liegt
  // (Montag hat den 1.–7. als Tag) – genau eine Festwoche pro Monat.
  function erntefestAktiv(jetzt) {
    return berlinMontagDatum(jetzt).getUTCDate() <= 7;
  }
  // Deterministischer Zufall aus einem Text-Samen (für die Wochen-Ziele:
  // dieselbe Woche erzeugt überall dieselben Ziele, ohne Neu-Würfeln).
  function samenRng(samen) {
    var h = 2166136261;
    var text = String(samen);
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    var a = h >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- Neues Spiel ---------- */

  function neuesFeld(id) {
    return {
      id: id, zustand: 'brach', pflanze: null,
      fortschrittMs: 0, gesamtMs: 0,
      geduengt: false, bewaessert: false, nachwuchs: false, befall: false,
      baum: null, // Welle 3: { gepflanztAm, naechsteAm, reif } – dauerhaftes Apfelbaum-Feld
      reben: null, // Runde 2: { gepflanztAm, naechsteAm, reif } – dauerhaftes Weinreben-Feld
      gewaechshaus: false, // Welle 3: Gewächshaus-Upgrade (dauerhaft)
      aktion: null // { typ: 'pfluegen'|'saeen'|'ernten', start, ende, pflanze }
    };
  }

  function neuesSpiel(jetzt) {
    var felder = [];
    for (var i = 1; i <= MAX_FELDER; i++) felder.push(neuesFeld(i));
    // Start laut Bericht: 1× brach, 1× gepflügt, 1× mit Weizen gesät (Tutorial)
    felder[1].zustand = 'gepfluegt';
    felder[2].zustand = 'wachsend';
    felder[2].pflanze = 'weizen';
    felder[2].gesamtMs = PFLANZEN.weizen.wachstumMs;
    var lager = {};
    ALLE_WAREN_IDS.forEach(function (id) { lager[id] = 0; });
    var faktoren = {}, trends = {};
    ALLE_WAREN_IDS.forEach(function (id) { faktoren[id] = 1.0; trends[id] = 0; });
    return {
      version: 1,
      geldCent: STARTGELD_CENT,
      xp: 0,
      felderBesitz: 3,
      felder: felder,
      lager: lager,
      maschinen: { traktor: 1, saemaschine: 1, maehdrescher: 1 },
      siloStufe: 1,
      markt: { slot: Math.floor(jetzt / MARKT_SLOT_MS), faktoren: faktoren, trends: trends },
      auftraege: [], // wird beim ersten Aktualisieren zeitgesteuert gefüllt
      naechsteAuftragId: 1,
      bienen: { gekauft: false, menge: 0, fortschrittMs: 0 },
      huehner: { gekauft: false, menge: 0, fortschrittMs: 0 },
      verarbeitung: { // Welle 3: Mühle & Ölpresse, Runde 2: + Bäckerei & Marmeladen-Kocher
        muehle: { gekauft: false, laeuftBis: 0 },
        presse: { gekauft: false, laeuftBis: 0 },
        baeckerei: { gekauft: false, laeuftBis: 0 },
        kocher: { gekauft: false, laeuftBis: 0 }
      },
      funde: { naechstesSaenGratis: false, naechsterVerkaufBonus: false }, // Welle 3: aktive Fund-Boni
      kompost: { gekauft: false, lager: 0, laeuftBis: 0, ware: null }, // Runde 2: Kompost-Tonne
      helfer: { aktivBis: 0 }, // Runde 2: Erntehelfer Karl (Zeitstempel, bis wann er arbeitet)
      geschenk: { tagIndex: 0, letztesAbholDatum: null, gratisDuengungen: 0 }, // Runde 2: Tagesgeschenk
      ziele: { woche: null, liste: [] }, // Runde 2: Wochen-Ziele (werden zeitgesteuert erzeugt)
      album: { gesammelt: {}, komplettBonus: false }, // Runde 2: Sammel-Album
      einstellungen: { ton: true, vibration: true }, // Runde 2: Sound & Vibration (Standard an)
      marktAnsicht: { sortierung: 'standard', nurBestand: false }, // Runde 2: Markt-Komfort
      statistik: { ernten: 0, verdientGesamtCent: 0, groessterVerkaufCent: 0, spielzeitSek: 0, verkaeufe: 0, auftraegeErfuellt: 0, schaetze: 0, honigVerkauft: 0, erntenStueck: 0, verkauftStueck: 0, geerntetProWare: {} },
      erstelltAm: jetzt,
      zuletztAktualisiert: jetzt,
      zuletztGespeichert: jetzt
    };
  }

  /* ---------- Hilfen ---------- */

  function felderAnzahl(s) { return s.felderBesitz; }
  function siloKapazitaet(s) { return SILO_STUFEN[s.siloStufe - 1].kapazitaet; }
  function siloBestand(s) {
    var n = 0;
    ALLE_WAREN_IDS.forEach(function (id) { n += s.lager[id] || 0; });
    return n;
  }
  function siloFrei(s) { return siloKapazitaet(s) - siloBestand(s); }
  function feld(s, feldId) {
    for (var i = 0; i < s.felder.length; i++) if (s.felder[i].id === feldId) return s.felder[i];
    return null;
  }
  function aktiveAktionen(s, typ) {
    var n = 0;
    s.felder.forEach(function (f) { if (f.aktion && f.aktion.typ === typ) n++; });
    return n;
  }
  function traktorDaten(s) { return MASCHINEN.traktor.stufen[s.maschinen.traktor - 1]; }
  function saeDaten(s) { return MASCHINEN.saemaschine.stufen[s.maschinen.saemaschine - 1]; }
  function drescherDaten(s) { return MASCHINEN.maehdrescher.stufen[s.maschinen.maehdrescher - 1]; }

  // Effektive Saatgut-Kosten einer Pflanze: Die Sämaschine Stufe 5
  // („Präzisions-Saat") gibt 25 % Rabatt – gilt für manuelles Säen UND
  // für die Auto-Nachsaat, damit Preis-Anzeige und Abbuchung gleich sind.
  function saatKostenCent(s, pflanzeId) {
    var p = PFLANZEN[pflanzeId];
    if (!p) return 0;
    var rabatt = saeDaten(s).saatRabatt || 0;
    return Math.round(p.saatCent * (1 - rabatt));
  }

  // Erwarteter Ertrag eines erntereifen/wachsenden Felds (inkl. Dünger, Schädlings-Malus, Ernteverlust
  // und Präzisions-Ernte-Bonus des Mähdreschers Stufe 4/5)
  function erwarteterErtrag(s, f) {
    if (!f.pflanze) return 0;
    var p = PFLANZEN[f.pflanze];
    var basis = p.ertrag * (f.nachwuchs ? (p.nachwuchsFaktor || 1) : 1);
    if (f.geduengt) basis *= DUENGER_FAKTOR;
    if (f.befall) basis *= SCHAEDLING_FAKTOR; // Dünger-Bonus und Schädlings-Malus verrechnen sich multiplikativ
    basis *= (1 - drescherDaten(s).verlust);
    basis *= (1 + (drescherDaten(s).ertragBonus || 0)); // Präzisions-Ernte: +5 % (Stufe 4) / +10 % (Stufe 5)
    return Math.max(1, Math.round(basis));
  }

  // Ernte-Vorschau (Paket 4): zerlegt den erwarteten Ertrag in seine Teile,
  // damit das Feld-Menü Basis, Boni/Mali und das Endergebnis zeigen kann.
  function ertragVorschau(s, f) {
    if (!f.pflanze) return null;
    var p = PFLANZEN[f.pflanze];
    return {
      basisStueck: p.ertrag * (f.nachwuchs ? (p.nachwuchsFaktor || 1) : 1),
      geduengt: !!f.geduengt,
      befall: !!f.befall,
      verlustProzent: Math.round(drescherDaten(s).verlust * 100),
      bonusProzent: Math.round((drescherDaten(s).ertragBonus || 0) * 100),
      endMenge: erwarteterErtrag(s, f)
    };
  }

  function wareInfo(wareId) { return PFLANZEN[wareId] || WAREN[wareId] || null; }
  function wareName(wareId) { var w = wareInfo(wareId); return w ? w.name : wareId; }

  /* ---------- Sammel-Album (Paket 12b) ---------- */

  function albumSicher(s) {
    if (!s.album || typeof s.album !== 'object') s.album = { gesammelt: {}, komplettBonus: false };
    if (!s.album.gesammelt || typeof s.album.gesammelt !== 'object') s.album.gesammelt = {};
    if (typeof s.album.komplettBonus !== 'boolean') s.album.komplettBonus = false;
    return s.album;
  }

  // Eine Ware wird erstmals gesammelt (geerntet/produziert): +50 € Bonus;
  // ist das Album komplett, gibt es einmalig +500 € obendrauf.
  // `ereignisse` darf null sein – dann meldet der Aufrufer den Bonus selbst.
  function albumSammeln(s, wareId, ereignisse) {
    var album = albumSicher(s);
    if (album.gesammelt[wareId]) return { neu: false, bonusCent: 0, komplett: false };
    album.gesammelt[wareId] = true;
    var bonus = ALBUM_BONUS_CENT;
    s.geldCent += bonus;
    var komplett = false;
    var anzahl = ALLE_WAREN_IDS.filter(function (id) { return album.gesammelt[id]; }).length;
    if (anzahl >= ALLE_WAREN_IDS.length && !album.komplettBonus) {
      album.komplettBonus = true;
      bonus += ALBUM_KOMPLETT_CENT;
      s.geldCent += ALBUM_KOMPLETT_CENT;
      komplett = true;
    }
    if (ereignisse) ereignisse.push({ typ: 'album-neu', ware: wareId, bonusCent: ALBUM_BONUS_CENT, komplett: komplett });
    return { neu: true, bonusCent: bonus, komplett: komplett };
  }

  function albumFortschritt(s) {
    var album = albumSicher(s);
    var anzahl = ALLE_WAREN_IDS.filter(function (id) { return album.gesammelt[id]; }).length;
    return { anzahl: anzahl, gesamt: ALLE_WAREN_IDS.length, komplett: anzahl >= ALLE_WAREN_IDS.length };
  }

  // Zählt eine geerntete Menge in die Pro-Ware-Statistik (Wochen-Ziele & Album-Basis).
  function ernteZaehlen(s, wareId, menge) {
    s.statistik.erntenStueck = (s.statistik.erntenStueck || 0) + menge;
    if (!s.statistik.geerntetProWare || typeof s.statistik.geerntetProWare !== 'object') s.statistik.geerntetProWare = {};
    s.statistik.geerntetProWare[wareId] = (s.statistik.geerntetProWare[wareId] || 0) + menge;
  }

  /* ---------- Pflanze der Woche & Markttag (deterministisch, Zeitstempel-basiert) ---------- */

  // Jede Woche (fester 7-Tage-Block) ist eine andere Pflanze die „Pflanze der Woche“.
  // Deterministisch aus der Wochennummer abgeleitet – auch nach Offline-Zeit korrekt.
  function pflanzeDerWoche(jetzt) {
    var woche = Math.floor(jetzt / WOCHE_MS);
    var idx = Math.abs(Math.floor(woche * 2654435761) % PFLANZEN_IDS.length);
    return PFLANZEN_IDS[idx];
  }

  // Markttag: deterministisches Fenster-Schema – in jedem 3-Stunden-Block ab der
  // Epoche sind die ersten 30 Minuten Markttag. Kein Zufall, kein Neu-Würfeln beim Laden.
  function markttagInfo(jetzt) {
    var blockStart = Math.floor(jetzt / MARKTTAG_INTERVALL_MS) * MARKTTAG_INTERVALL_MS;
    var seitStart = jetzt - blockStart;
    if (seitStart < MARKTTAG_DAUER_MS) return { aktiv: true, restMs: MARKTTAG_DAUER_MS - seitStart, bisStartMs: 0 };
    return { aktiv: false, restMs: 0, bisStartMs: MARKTTAG_INTERVALL_MS - seitStart };
  }
  function markttagAktiv(jetzt) { return markttagInfo(jetzt).aktiv; }

  /* ---------- Markt ---------- */

  // Aktueller Verkaufspreis: Basispreis × Marktfaktor, plus Boni (Pflanze der Woche
  // +30 %, Markttag +25 %). Die Boni schlagen auf den Basispreis auf und kombinieren
  // sich multiplikativ: Basis × Faktor × 1,3 × 1,25.
  // Für Extra-Waren (Honig, Eier) gilt nur der Marktfaktor – keine Boni.
  function marktPreisCent(s, wareId, jetzt) {
    var p = PFLANZEN[wareId] || WAREN[wareId];
    if (!p) return 0;
    if (typeof jetzt !== 'number') jetzt = s.zuletztAktualisiert || 0;
    var preis = p.basisCent * (s.markt.faktoren[wareId] || 1);
    if (PFLANZEN[wareId]) {
      if (pflanzeDerWoche(jetzt) === wareId) preis *= WOCHEN_BONUS_FAKTOR;
      if (markttagAktiv(jetzt)) preis *= MARKTTAG_BONUS_FAKTOR;
    }
    return Math.max(1, Math.round(preis));
  }

  function aktualisiereMarkt(s, jetzt, rng) {
    rng = rng || Math.random;
    var slot = Math.floor(jetzt / MARKT_SLOT_MS);
    if (slot <= s.markt.slot) return false;
    // Mehrere Slots übersprungen (offline): trotzdem nur ein Schritt, ehrlich & ruhig
    ALLE_WAREN_IDS.forEach(function (id) {
      var alt = s.markt.faktoren[id];
      var neu = alt + (rng() * 0.5 - 0.25);
      neu = Math.max(MARKT_MIN, Math.min(MARKT_MAX, neu));
      s.markt.faktoren[id] = Math.round(neu * 1000) / 1000;
      s.markt.trends[id] = neu > alt ? 1 : (neu < alt ? -1 : 0);
    });
    s.markt.slot = slot;
    return true;
  }

  /* ---------- Aktionen abschließen + Wachstum (Zeitstempel-basiert) ---------- */

  // Führt eine Ernte auf einem erntereifen Feld direkt aus: Ertrag ins Silo,
  // XP, Statistik, Album, ggf. Zufalls-Fund, Tomaten-/Erdbeeren-Nachwuchs und
  // Auto-Nachsaat. Genutzt von der Ernte-Aktion (Mähdrescher), der Sammel-Ernte
  // (Paket 2) und dem Erntehelfer (Paket 7). Funde gibt es nur bei eigener
  // Ernte (mitFund) – der Helfer löst keine Funde aus.
  function ernteAusfuehren(s, f, ereignisse, optionen) {
    optionen = optionen || {};
    var rng = optionen.rng || Math.random;
    var zeitpunkt = typeof optionen.zeitpunkt === 'number' ? optionen.zeitpunkt : s.zuletztAktualisiert;
    var pflanzeId = f.pflanze;
    var menge = erwarteterErtrag(s, f);
    var warNachwuchs = f.nachwuchs;
    f.befall = false; // Mit der Ernte ist der Befall vorbei (kein neuer Wurf für den Nachwuchs)
    s.lager[pflanzeId] = (s.lager[pflanzeId] || 0) + menge;
    s.xp += menge; // XP je Ernte = Ertrag des Felds
    s.statistik.ernten += 1;
    ernteZaehlen(s, pflanzeId, menge);
    ereignisse.push({ typ: 'geerntet', feldId: f.id, pflanze: pflanzeId, menge: menge, helfer: !!optionen.helfer });
    albumSammeln(s, pflanzeId, ereignisse);
    // Zufalls-Fund (Welle 3, Paket 14): 5 % Chance bei eigener Feld-Ernte –
    // auch bei der Nachwuchs-Ernte. Bei Äpfeln/Trauben gibt es keine Funde.
    if (optionen.mitFund && rng() < FUND_CHANCE) {
      var fund = FUNDE[Math.min(FUNDE.length - 1, Math.floor(rng() * FUNDE.length))];
      fundAnwenden(s, fund);
      s.statistik.schaetze = (s.statistik.schaetze || 0) + 1;
      ereignisse.push({ typ: 'fund', feldId: f.id, fundId: fund.id, name: fund.name, text: fund.text });
    }
    // Tomaten-Nachwuchs: nach der 1. Ernte wächst eine 2. Ernte (halber Ertrag) nach
    var p = PFLANZEN[pflanzeId];
    if (p && p.nachwuchsMs && !warNachwuchs) {
      f.zustand = 'wachsend';
      f.fortschrittMs = 0;
      f.gesamtMs = p.nachwuchsMs;
      f.geduengt = false;
      f.nachwuchs = true;
      return;
    }
    f.zustand = 'brach';
    f.pflanze = null;
    f.fortschrittMs = 0;
    f.gesamtMs = 0;
    f.geduengt = false;
    f.nachwuchs = false;
    // Auto-Nachsaat (Sämaschine ab Stufe 3): gleiche Pflanze erneut säen, wenn bezahlbar.
    // Die Präzisions-Saat (Stufe 5) macht auch die Nachsaat 25 % günstiger.
    if (saeDaten(s).autoNachsaat && pflanzeId && s.geldCent >= saatKostenCent(s, pflanzeId)) {
      s.geldCent -= saatKostenCent(s, pflanzeId);
      f.zustand = 'gepfluegt';
      f.aktion = { typ: 'saeen', start: zeitpunkt, ende: zeitpunkt + saeDaten(s).saeenMs, pflanze: pflanzeId };
      ereignisse.push({ typ: 'auto-nachsaat', feldId: f.id, pflanze: pflanzeId });
    }
  }

  function aktionAbschliessen(s, f, ereignisse, rng) {
    rng = rng || Math.random;
    var aktion = f.aktion;
    var ende = aktion.ende;
    f.aktion = null;
    if (aktion.typ === 'pfluegen') {
      f.zustand = 'gepfluegt';
      ereignisse.push({ typ: 'gepfluegt', feldId: f.id });
    } else if (aktion.typ === 'saeen') {
      f.zustand = 'wachsend';
      f.pflanze = aktion.pflanze;
      f.fortschrittMs = 0;
      f.gesamtMs = PFLANZEN[aktion.pflanze].wachstumMs;
      f.geduengt = false;
      f.nachwuchs = false;
      // Schädlings-Ereignis: Beim Übergang in „wachsend“ (nach dem Säen) kann das
      // Feld von Blattläusen befallen werden (Ertrag −30 %, bis es behandelt wird).
      f.befall = rng() < SCHAEDLING_CHANCE;
      ereignisse.push({ typ: 'gesaet', feldId: f.id, pflanze: aktion.pflanze });
      if (f.befall) ereignisse.push({ typ: 'befall', feldId: f.id, pflanze: aktion.pflanze });
    } else if (aktion.typ === 'ernten') {
      ernteAusfuehren(s, f, ereignisse, { mitFund: true, rng: rng, zeitpunkt: ende });
    }
  }

  // Verarbeitet alle fälligen Aktionen (chronologisch) und lässt Pflanzen wachsen.
  // Offline-Zeit (dt > 10 Min.) wächst neutral (Wetterfaktor 1,0), gedeckelt durch den Aufrufer.
  function aktualisiere(s, jetzt, rng) {
    var ereignisse = [];
    if (jetzt < s.zuletztAktualisiert) jetzt = s.zuletztAktualisiert;
    var startAktualisiert = s.zuletztAktualisiert;
    var dt = jetzt - s.zuletztAktualisiert;
    s.statistik.spielzeitSek += Math.floor(dt / 1000);

    // Aktionen chronologisch abschließen (Auto-Nachsaat kann neue Aktionen erzeugen)
    var sicherheit = 0;
    var laeuft = true;
    while (laeuft && sicherheit < 500) {
      sicherheit++;
      laeuft = false;
      var naechstes = null;
      s.felder.forEach(function (f) {
        if (f.aktion && f.aktion.ende <= jetzt && (!naechstes || f.aktion.ende < naechstes.aktion.ende)) naechstes = f;
      });
      if (naechstes) { aktionAbschliessen(s, naechstes, ereignisse, rng); laeuft = true; }
    }

    // Wachstum
    var faktor = dt > 10 * 60 * 1000 ? 1.0 : wetterJetzt(jetzt).faktor;
    s.felder.forEach(function (f) {
      if (f.zustand === 'wachsend' && !f.aktion) {
        // Gewächshaus-Felder: konstant +30 % – das Klima im Haus ist immer gleich,
        // Regen-Boost und Dürre wirken dort NICHT (bewusste Entscheidung, Paket 13).
        var tempo = (f.gewaechshaus ? GEWAECHSHAUS_FAKTOR : faktor) * (f.bewaessert ? BEWAESSERUNG_FAKTOR : 1);
        f.fortschrittMs += dt * tempo;
        if (f.fortschrittMs >= f.gesamtMs) {
          f.fortschrittMs = f.gesamtMs;
          f.zustand = 'erntereif';
          ereignisse.push({ typ: 'erntereif', feldId: f.id, pflanze: f.pflanze });
        }
      }
    });

    // Apfelbäume: nach dem Wachsen (30 Min.) reifen alle 15 Min. 6 Äpfel.
    // Reine Zeitstempel-Logik – läuft auch offline (8-h-Cap des Aufrufers gilt).
    // Es hängt immer nur ein Satz (6 Stück): kein Verderben, kein Weiterreifen darüber.
    s.felder.forEach(function (f) {
      if (!f.baum) return;
      var baum = f.baum;
      if (baum.reif <= 0 && jetzt >= baum.naechsteAm) {
        baum.reif = BAUM_ERTRAG;
        while (baum.naechsteAm <= jetzt) baum.naechsteAm += BAUM_REIFEN_MS;
        ereignisse.push({ typ: 'aepfel-reif', feldId: f.id });
      }
    });

    // Weinreben (Runde 2, Paket 11): gleiche Zeit-Logik wie die Apfelbäume –
    // nach 45 Min. Wachsen reifen alle 20 Min. 5 Trauben (immer nur ein Satz).
    s.felder.forEach(function (f) {
      if (!f.reben) return;
      var reben = f.reben;
      if (reben.reif <= 0 && jetzt >= reben.naechsteAm) {
        reben.reif = REBEN_ERTRAG;
        while (reben.naechsteAm <= jetzt) reben.naechsteAm += REBEN_REIFEN_MS;
        ereignisse.push({ typ: 'trauben-reif', feldId: f.id });
      }
    });

    // Produktion von Bienenstock & Hühnerstall (passiv, über die verstrichene Zeit)
    produktionAktualisieren(s, dt);

    // Kompost-Tonne: fertige Produktion wandert automatisch ins Kompost-Lager
    kompostFertigstellen(s, jetzt, ereignisse);

    // Erntehelfer (Paket 7): War er in diesem Zeitfenster aktiv (aktivBis liegt
    // nach dem letzten Aktualisieren), erntet er jetzt alles Reife ein – auch
    // offline, bis seine Arbeitszeit abläuft. Funde löst er nicht aus.
    if (helferSicher(s).aktivBis > startAktualisiert) helferArbeiten(s, jetzt, ereignisse);

    // Aufträge pflegen: abgelaufene ersetzen, auf 2 aktive auffüllen (zeitgesteuert)
    auftraegePflegen(s, jetzt, rng);

    // Wochen-Ziele (Paket 12a): Wochenwechsel erkennen + erfüllte Ziele auszahlen
    var zielEreignisse = zieleAktualisieren(s, jetzt);
    for (var zi = 0; zi < zielEreignisse.length; zi++) ereignisse.push(zielEreignisse[zi]);

    aktualisiereMarkt(s, jetzt);
    s.zuletztAktualisiert = jetzt;
    return ereignisse;
  }

  // Offline-Fortschritt beim Öffnen: vergangene Zeit nachholen, Cap 8 Stunden.
  function offlineFortschritt(s, jetzt) {
    var vergangen = jetzt - (s.zuletztGespeichert || s.zuletztAktualisiert);
    if (vergangen < 60 * 1000) { aktualisiere(s, jetzt); return { ms: Math.max(0, vergangen), gedeckelt: false, ereignisse: [] }; }
    var gedeckelt = vergangen > OFFLINE_CAP_MS;
    var ziel = gedeckelt ? (s.zuletztGespeichert + OFFLINE_CAP_MS) : jetzt;
    var ereignisse = aktualisiere(s, ziel);
    if (gedeckelt) {
      // Restzeit verfällt ehrlich: Zeitstempel auf jetzt setzen, ohne Wachstum dafür
      s.zuletztAktualisiert = jetzt;
      s.felder.forEach(function (f) {
        if (f.aktion && f.aktion.start < ziel) { /* laufende Aktion läuft ab jetzt normal weiter */ }
      });
    }
    return { ms: Math.min(vergangen, OFFLINE_CAP_MS), gedeckelt: gedeckelt, ereignisse: ereignisse };
  }

  /* ---------- Welle 2: Aufträge vom Dorf ---------- */

  // Neuer Auftrag: nur Pflanzen, die der Spieler auf seinem Level anbauen kann.
  // Menge 10–30 Stück, Zeitlimit passend zur Wachstumszeit (mind. 20 Min.).
  function neuerAuftrag(s, jetzt, rng) {
    rng = rng || Math.random;
    var lvl = levelFuerXp(s.xp).level;
    var pool = PFLANZEN_IDS.filter(function (id) { return PFLANZEN[id].level <= lvl; });
    var pflanzeId = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
    var p = PFLANZEN[pflanzeId];
    var menge = AUFTRAG_MENGE_MIN + Math.floor(rng() * (AUFTRAG_MENGE_MAX - AUFTRAG_MENGE_MIN + 1));
    var zeitMs = Math.max(AUFTRAG_MIN_ZEIT_MS, p.wachstumMs * 3 + 10 * 60 * 1000);
    var auftraggeber = AUFTRAGGEBER[Math.min(AUFTRAGGEBER.length - 1, Math.floor(rng() * AUFTRAGGEBER.length))];
    return {
      id: s.naechsteAuftragId++,
      auftraggeber: auftraggeber,
      pflanze: pflanzeId,
      menge: menge,
      erstelltAm: jetzt,
      ablaufAm: jetzt + zeitMs
    };
  }

  // Abgelaufene Aufträge verfallen ohne Strafe und werden ersetzt; das Brett wird
  // auf 2 aktive Aufträge aufgefüllt. Ein aktiver Auftrag bleibt stabil, bis er
  // erfüllt oder abgelaufen ist – kein Neu-Würfeln beim Laden.
  function auftraegePflegen(s, jetzt, rng) {
    if (!Array.isArray(s.auftraege)) s.auftraege = [];
    if (typeof s.naechsteAuftragId !== 'number') s.naechsteAuftragId = 1;
    s.auftraege = s.auftraege.filter(function (a) { return a && a.ablaufAm > jetzt; });
    while (s.auftraege.length < AUFTRAG_ANZAHL) s.auftraege.push(neuerAuftrag(s, jetzt, rng));
  }

  // Belohnung eines Auftrags zum Zeitpunkt `jetzt`: aktueller Warenwert (Marktpreis
  // inkl. Schwankung/Boni) + 50 % Bonus; in der Erntefest-Woche (Paket 12c) gibt
  // es +100 % Bonus. XP wie beim Verkaufen (Belohnung ÷ 10 in €).
  function auftragBelohnung(s, a, jetzt) {
    var fest = erntefestAktiv(jetzt);
    var faktor = fest ? ERNTEFEST_BONUS_FAKTOR : AUFTRAG_BONUS_FAKTOR;
    var warenwert = a.menge * marktPreisCent(s, a.pflanze, jetzt);
    var belohnung = Math.round(warenwert * faktor);
    return { warenwertCent: warenwert, belohnungCent: belohnung, bonusCent: belohnung - warenwert, bonusProzent: Math.round((faktor - 1) * 100), festAktiv: fest, xp: Math.floor(belohnung / 1000) };
  }

  // Liefern nur komplett aus dem Silo-Bestand (keine Teillieferung).
  function auftragLiefern(s, auftragId, jetzt) {
    if (!Array.isArray(s.auftraege)) s.auftraege = [];
    var idx = -1;
    for (var i = 0; i < s.auftraege.length; i++) if (s.auftraege[i].id === auftragId) idx = i;
    if (idx < 0) return { ok: false, fehler: 'Diesen Auftrag gibt es nicht mehr.' };
    var a = s.auftraege[idx];
    if (jetzt >= a.ablaufAm) {
      s.auftraege.splice(idx, 1);
      return { ok: false, fehler: 'Der Auftrag ist leider abgelaufen.' };
    }
    if ((s.lager[a.pflanze] || 0) < a.menge)
      return { ok: false, fehler: 'Nicht genug ' + PFLANZEN[a.pflanze].name + ' im Silo (du hast ' + (s.lager[a.pflanze] || 0) + ' von ' + a.menge + ').' };
    var b = auftragBelohnung(s, a, jetzt);
    s.lager[a.pflanze] -= a.menge;
    s.geldCent += b.belohnungCent;
    s.xp += b.xp;
    s.statistik.auftraegeErfuellt = (s.statistik.auftraegeErfuellt || 0) + 1;
    s.auftraege.splice(idx, 1);
    return { ok: true, belohnungCent: b.belohnungCent, warenwertCent: b.warenwertCent, bonusCent: b.bonusCent, xp: b.xp, pflanze: a.pflanze, menge: a.menge };
  }

  // Ablehnen ersetzt den Auftrag sofort durch einen neuen (ohne Strafe).
  function auftragAblehnen(s, auftragId, jetzt, rng) {
    if (!Array.isArray(s.auftraege)) s.auftraege = [];
    var idx = -1;
    for (var i = 0; i < s.auftraege.length; i++) if (s.auftraege[i].id === auftragId) idx = i;
    if (idx < 0) return { ok: false, fehler: 'Diesen Auftrag gibt es nicht mehr.' };
    s.auftraege.splice(idx, 1);
    var neu = neuerAuftrag(s, jetzt, rng);
    s.auftraege.push(neu);
    return { ok: true, auftrag: neu };
  }

  /* ---------- Welle 2: Bienenstock & Hühnerstall (passive Produktion) ---------- */

  // Produktion läuft über die verstrichene Zeit (dt) – online in Sekunden-Schritten,
  // offline über den (auf 8 Std. gedeckelten) Fortschritt in aktualisiere().
  // Ist das Lager voll, pausiert die Produktion ehrlich (Fortschritt startet nach
  // dem Einsammeln wieder bei 0).
  function produktionSchritt(p, dt, intervallMs, max) {
    if (!p || !p.gekauft) return;
    if (p.menge >= max) { p.fortschrittMs = 0; return; }
    p.fortschrittMs = (p.fortschrittMs || 0) + dt;
    while (p.fortschrittMs >= intervallMs && p.menge < max) {
      p.menge++;
      p.fortschrittMs -= intervallMs;
    }
    if (p.menge >= max) p.fortschrittMs = 0;
  }
  function produktionAktualisieren(s, dt) {
    produktionSchritt(s.bienen, dt, BIENEN_INTERVALL_MS, BIENEN_MAX);
    produktionSchritt(s.huehner, dt, HUEHNER_INTERVALL_MS, HUEHNER_MAX);
  }

  function bienenKaufen(s) {
    if (s.bienen && s.bienen.gekauft) return { ok: false, fehler: 'Du hast schon einen Bienenstock.' };
    if (levelFuerXp(s.xp).level < BIENEN_LEVEL) return { ok: false, fehler: 'Den Bienenstock gibt es erst ab Level ' + BIENEN_LEVEL + '.' };
    if (s.geldCent < BIENEN_PREIS_CENT) return { ok: false, fehler: 'Nicht genug Geld für den Bienenstock (1.500 €).' };
    s.geldCent -= BIENEN_PREIS_CENT;
    s.bienen = { gekauft: true, menge: 0, fortschrittMs: 0 };
    return { ok: true, preisCent: BIENEN_PREIS_CENT };
  }

  function huehnerKaufen(s) {
    if (s.huehner && s.huehner.gekauft) return { ok: false, fehler: 'Du hast schon einen Hühnerstall.' };
    if (levelFuerXp(s.xp).level < HUEHNER_LEVEL) return { ok: false, fehler: 'Den Hühnerstall gibt es erst ab Level ' + HUEHNER_LEVEL + '.' };
    if (s.geldCent < HUEHNER_PREIS_CENT) return { ok: false, fehler: 'Nicht genug Geld für den Hühnerstall (2.500 €).' };
    s.geldCent -= HUEHNER_PREIS_CENT;
    s.huehner = { gekauft: true, menge: 0, fortschrittMs: 0 };
    return { ok: true, preisCent: HUEHNER_PREIS_CENT };
  }

  // Honig ernten: überträgt alle Gläser aus dem Bienenstock ins Silo (normale
  // Silo-Ware, zählt zur Silo-Kapazität – bei vollem Silo erst verkaufen/ausbauen).
  function honigErnten(s) {
    if (!s.bienen || !s.bienen.gekauft) return { ok: false, fehler: 'Du hast noch keinen Bienenstock.' };
    if (s.bienen.menge <= 0) return { ok: false, fehler: 'Noch kein Honig da – die Bienen arbeiten noch.' };
    if (siloFrei(s) < s.bienen.menge) return { ok: false, fehler: 'Silo zu voll – erst verkaufen oder Silo ausbauen.' };
    var menge = s.bienen.menge;
    s.lager.honig = (s.lager.honig || 0) + menge;
    s.bienen.menge = 0;
    var albumH = albumSammeln(s, 'honig', null);
    return { ok: true, menge: menge, albumNeu: albumH.neu, albumBonusCent: albumH.bonusCent };
  }

  // Eier einsammeln: wie Honig – alle Eier aus dem Stall ins Silo.
  function eierSammeln(s) {
    if (!s.huehner || !s.huehner.gekauft) return { ok: false, fehler: 'Du hast noch keinen Hühnerstall.' };
    if (s.huehner.menge <= 0) return { ok: false, fehler: 'Noch keine Eier da – die Hühner legen noch.' };
    if (siloFrei(s) < s.huehner.menge) return { ok: false, fehler: 'Silo zu voll – erst verkaufen oder Silo ausbauen.' };
    var menge = s.huehner.menge;
    s.lager.eier = (s.lager.eier || 0) + menge;
    s.huehner.menge = 0;
    var albumE = albumSammeln(s, 'eier', null);
    return { ok: true, menge: menge, albumNeu: albumE.neu, albumBonusCent: albumE.bonusCent };
  }

  /* ---------- Welle 3: Zufalls-Funde ---------- */

  function fundeSicher(s) {
    if (!s.funde || typeof s.funde !== 'object')
      s.funde = { naechstesSaenGratis: false, naechsterVerkaufBonus: false };
    if (typeof s.funde.naechstesSaenGratis !== 'boolean') s.funde.naechstesSaenGratis = false;
    if (typeof s.funde.naechsterVerkaufBonus !== 'boolean') s.funde.naechsterVerkaufBonus = false;
    return s.funde;
  }

  // Sound-/Vibrations-Einstellungen (Paket 5) – Standard: beides an.
  function einstellungenSicher(s) {
    if (!s.einstellungen || typeof s.einstellungen !== 'object')
      s.einstellungen = { ton: true, vibration: true };
    if (typeof s.einstellungen.ton !== 'boolean') s.einstellungen.ton = true;
    if (typeof s.einstellungen.vibration !== 'boolean') s.einstellungen.vibration = true;
    return s.einstellungen;
  }

  // Markt-Ansicht-Vorlieben (Paket 6): Sortierung + Filter, werden gespeichert.
  function marktAnsichtSicher(s) {
    if (!s.marktAnsicht || typeof s.marktAnsicht !== 'object')
      s.marktAnsicht = { sortierung: 'standard', nurBestand: false };
    if (['standard', 'trend', 'bestand', 'wert'].indexOf(s.marktAnsicht.sortierung) < 0) s.marktAnsicht.sortierung = 'standard';
    if (typeof s.marktAnsicht.nurBestand !== 'boolean') s.marktAnsicht.nurBestand = false;
    return s.marktAnsicht;
  }

  // Fund sofort anwenden: Münze = Geld, Vogelscheuche/Glücksklee = aktiver Bonus,
  // der bei der nächsten passenden Aktion verbraucht wird.
  function fundAnwenden(s, fund) {
    var funde = fundeSicher(s);
    if (fund.id === 'muenze') s.geldCent += FUND_MUENZE_CENT;
    else if (fund.id === 'vogelscheuche') funde.naechstesSaenGratis = true;
    else if (fund.id === 'gluecksklee') funde.naechsterVerkaufBonus = true;
  }

  /* ---------- Welle 3: Mühle & Ölpresse (Verarbeitung) ---------- */

  function verarbeitungSicher(s) {
    if (!s.verarbeitung || typeof s.verarbeitung !== 'object') s.verarbeitung = {};
    Object.keys(VERARBEITUNG).forEach(function (gid) {
      var v = s.verarbeitung[gid];
      if (!v || typeof v !== 'object') s.verarbeitung[gid] = { gekauft: false, laeuftBis: 0 };
      else {
        if (typeof v.gekauft !== 'boolean') v.gekauft = false;
        if (typeof v.laeuftBis !== 'number') v.laeuftBis = 0;
      }
    });
    return s.verarbeitung;
  }

  function gebaeudeKaufen(s, gebaeudeId) {
    var g = VERARBEITUNG[gebaeudeId];
    if (!g) return { ok: false, fehler: 'Unbekanntes Gebäude.' };
    var v = verarbeitungSicher(s)[gebaeudeId];
    if (v.gekauft) return { ok: false, fehler: 'Du hast die ' + g.name + ' schon.' };
    if (levelFuerXp(s.xp).level < g.level) return { ok: false, fehler: 'Die ' + g.name + ' gibt es erst ab Level ' + g.level + '.' };
    if (s.geldCent < g.preisCent) return { ok: false, fehler: 'Nicht genug Geld für die ' + g.name + ' (' + formatGeld(g.preisCent) + ').' };
    s.geldCent -= g.preisCent;
    v.gekauft = true;
    v.laeuftBis = 0;
    return { ok: true, preisCent: g.preisCent };
  }

  // Status eines Gebäudes: 'nicht-gekauft' | 'frei' | 'laeuft' (mit Restzeit) | 'fertig'
  function verarbeitungStatus(s, gebaeudeId, jetzt) {
    var g = VERARBEITUNG[gebaeudeId];
    if (!g) return { zustand: 'unbekannt' };
    var v = verarbeitungSicher(s)[gebaeudeId];
    if (!v.gekauft) return { zustand: 'nicht-gekauft' };
    if (!v.laeuftBis) return { zustand: 'frei' };
    if (jetzt < v.laeuftBis) return { zustand: 'laeuft', restMs: v.laeuftBis - jetzt, endeAm: v.laeuftBis };
    return { zustand: 'fertig' };
  }

  // Verarbeitung starten: verbraucht die Eingangs-Ware sofort. Nur eine
  // Verarbeitung je Gebäude; das Ergebnis muss absehbar ins Silo passen
  // (freier Platz nach Abzug der Eingangs-Ware ≥ Ergebnis-Menge).
  function verarbeitungStarten(s, gebaeudeId, jetzt) {
    var g = VERARBEITUNG[gebaeudeId];
    if (!g) return { ok: false, fehler: 'Unbekanntes Gebäude.' };
    var v = verarbeitungSicher(s)[gebaeudeId];
    if (!v.gekauft) return { ok: false, fehler: 'Du hast die ' + g.name + ' noch nicht gebaut.' };
    if (v.laeuftBis && jetzt < v.laeuftBis) return { ok: false, fehler: 'Die ' + g.name + ' arbeitet noch.' };
    if (v.laeuftBis) return { ok: false, fehler: 'Die Ware in der ' + g.name + ' ist fertig – hol sie erst ab.' };
    if ((s.lager[g.von] || 0) < g.vonMenge)
      return { ok: false, fehler: 'Nicht genug ' + wareName(g.von) + ' im Silo (du hast ' + (s.lager[g.von] || 0) + ' von ' + g.vonMenge + ').' };
    if (siloFrei(s) + g.vonMenge < g.zuMenge)
      return { ok: false, fehler: 'Das Silo ist zu voll – das Ergebnis hätte keinen Platz. Erst verkaufen oder Silo ausbauen.' };
    s.lager[g.von] -= g.vonMenge;
    v.laeuftBis = jetzt + g.dauerMs;
    return { ok: true, endeAm: v.laeuftBis };
  }

  // Fertige Ware abholen: erst nach Ablauf des Timers, mit Silo-Kapazitätsprüfung.
  function verarbeitungAbholen(s, gebaeudeId, jetzt) {
    var g = VERARBEITUNG[gebaeudeId];
    if (!g) return { ok: false, fehler: 'Unbekanntes Gebäude.' };
    var v = verarbeitungSicher(s)[gebaeudeId];
    if (!v.gekauft) return { ok: false, fehler: 'Du hast die ' + g.name + ' noch nicht gebaut.' };
    if (!v.laeuftBis) return { ok: false, fehler: 'In der ' + g.name + ' läuft gerade nichts.' };
    if (jetzt < v.laeuftBis) return { ok: false, fehler: 'Noch nicht fertig – die ' + g.name + ' arbeitet noch.' };
    if (siloFrei(s) < g.zuMenge) return { ok: false, fehler: 'Silo zu voll – erst verkaufen oder Silo ausbauen.' };
    s.lager[g.zu] = (s.lager[g.zu] || 0) + g.zuMenge;
    v.laeuftBis = 0;
    var albumV = albumSammeln(s, g.zu, null);
    return { ok: true, menge: g.zuMenge, ware: g.zu, albumNeu: albumV.neu, albumBonusCent: albumV.bonusCent };
  }

  /* ---------- Welle 3: Obstbaum ---------- */

  function baumAnzahl(s) {
    return s.felder.filter(function (f) { return !!f.baum; }).length;
  }
  function baumGewachsen(f, jetzt) {
    return !!f.baum && jetzt - f.baum.gepflanztAm >= BAUM_WACHSEN_MS;
  }

  // Ein eigenes, freies (braches) Feld wird DAUERHAFT zum Apfelbaum-Feld:
  // kein Pflügen/Säen mehr, keine Rückwandlung, max. 2 Bäume pro Hof.
  function baumPflanzen(s, feldId, jetzt) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.baum) return { ok: false, fehler: 'Hier steht schon ein Apfelbaum.' };
    if (baumAnzahl(s) >= BAUM_MAX) return { ok: false, fehler: 'Du hast schon ' + BAUM_MAX + ' Apfelbäume (Maximum).' };
    if (f.aktion) return { ok: false, fehler: 'Hier läuft schon eine Aktion.' };
    if (f.zustand !== 'brach') return { ok: false, fehler: 'Der Baum kann nur auf einem freien (brachen) Feld gepflanzt werden.' };
    if (s.geldCent < BAUM_PREIS_CENT) return { ok: false, fehler: 'Nicht genug Geld für den Apfelbaum (3.000 €).' };
    s.geldCent -= BAUM_PREIS_CENT;
    f.zustand = 'baum';
    f.pflanze = null;
    f.fortschrittMs = 0;
    f.gesamtMs = 0;
    f.geduengt = false;
    f.nachwuchs = false;
    f.befall = false;
    f.baum = { gepflanztAm: jetzt, naechsteAm: jetzt + BAUM_WACHSEN_MS + BAUM_REIFEN_MS, reif: 0 };
    return { ok: true, preisCent: BAUM_PREIS_CENT };
  }

  // Reife Äpfel vom Baum ins Silo ernten (Kapazitätsprüfung wie überall).
  function aepfelErnten(s, feldId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (!f.baum) return { ok: false, fehler: 'Hier steht kein Apfelbaum.' };
    if (f.baum.reif <= 0) return { ok: false, fehler: 'Noch keine reifen Äpfel am Baum.' };
    if (siloFrei(s) < f.baum.reif) return { ok: false, fehler: 'Silo zu voll – erst verkaufen oder Silo ausbauen.' };
    var menge = f.baum.reif;
    s.lager.aepfel = (s.lager.aepfel || 0) + menge;
    f.baum.reif = 0;
    ernteZaehlen(s, 'aepfel', menge);
    var albumA = albumSammeln(s, 'aepfel', null);
    return { ok: true, menge: menge, albumNeu: albumA.neu, albumBonusCent: albumA.bonusCent };
  }

  /* ---------- Welle 3: Gewächshaus-Feld ---------- */

  // Dauerhaftes Upgrade pro Feld: +30 % Wachstum, Wetter wirkt nicht mehr.
  // Nicht für Baum-Felder, nicht umkehrbar.
  function gewaechshausKaufen(s, feldId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.baum) return { ok: false, fehler: 'Auf einem Apfelbaum-Feld geht kein Gewächshaus.' };
    if (f.gewaechshaus) return { ok: false, fehler: 'Dieses Feld hat schon ein Gewächshaus.' };
    if (s.geldCent < GEWAECHSHAUS_PREIS_CENT) return { ok: false, fehler: 'Nicht genug Geld für das Gewächshaus (5.000 €).' };
    s.geldCent -= GEWAECHSHAUS_PREIS_CENT;
    f.gewaechshaus = true;
    return { ok: true, preisCent: GEWAECHSHAUS_PREIS_CENT };
  }

  /* ---------- Runde 2, Paket 11: Weinreben (Dauerpflanze wie der Apfelbaum) ---------- */

  function rebenAnzahl(s) {
    return s.felder.filter(function (f) { return !!f.reben; }).length;
  }
  function rebenGewachsen(f, jetzt) {
    return !!f.reben && jetzt - f.reben.gepflanztAm >= REBEN_WACHSEN_MS;
  }

  // Ein eigenes, freies (braches) Feld wird DAUERHAFT zum Weinberg: kein
  // Pflügen/Säen mehr, keine Rückwandlung, max. 2 Reben-Felder (das Limit zählt
  // getrennt vom Apfelbaum-Limit – bis zu 2 Bäume + 2 Reben sind möglich).
  function rebenPflanzen(s, feldId, jetzt) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.reben) return { ok: false, fehler: 'Hier wachsen schon Weinreben.' };
    if (f.baum) return { ok: false, fehler: 'Hier steht schon ein Apfelbaum.' };
    if (rebenAnzahl(s) >= REBEN_MAX) return { ok: false, fehler: 'Du hast schon ' + REBEN_MAX + ' Weinberge (Maximum).' };
    if (f.aktion) return { ok: false, fehler: 'Hier läuft schon eine Aktion.' };
    if (f.zustand !== 'brach') return { ok: false, fehler: 'Die Reben können nur auf einem freien (brachen) Feld gepflanzt werden.' };
    if (s.geldCent < REBEN_PREIS_CENT) return { ok: false, fehler: 'Nicht genug Geld für die Weinreben (4.500 €).' };
    s.geldCent -= REBEN_PREIS_CENT;
    f.zustand = 'reben';
    f.pflanze = null;
    f.fortschrittMs = 0;
    f.gesamtMs = 0;
    f.geduengt = false;
    f.nachwuchs = false;
    f.befall = false;
    f.reben = { gepflanztAm: jetzt, naechsteAm: jetzt + REBEN_WACHSEN_MS + REBEN_REIFEN_MS, reif: 0 };
    return { ok: true, preisCent: REBEN_PREIS_CENT };
  }

  // Reife Trauben vom Weinberg ins Silo ernten (Kapazitätsprüfung wie überall).
  function traubenErnten(s, feldId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (!f.reben) return { ok: false, fehler: 'Hier wachsen keine Weinreben.' };
    if (f.reben.reif <= 0) return { ok: false, fehler: 'Noch keine reifen Trauben an den Reben.' };
    if (siloFrei(s) < f.reben.reif) return { ok: false, fehler: 'Silo zu voll – erst verkaufen oder Silo ausbauen.' };
    var menge = f.reben.reif;
    s.lager.trauben = (s.lager.trauben || 0) + menge;
    f.reben.reif = 0;
    ernteZaehlen(s, 'trauben', menge);
    var albumT = albumSammeln(s, 'trauben', null);
    return { ok: true, menge: menge, albumNeu: albumT.neu, albumBonusCent: albumT.bonusCent };
  }

  /* ---------- Runde 2, Paket 10: Kompost-Tonne ---------- */

  function kompostSicher(s) {
    if (!s.kompost || typeof s.kompost !== 'object')
      s.kompost = { gekauft: false, lager: 0, laeuftBis: 0, ware: null };
    if (typeof s.kompost.gekauft !== 'boolean') s.kompost.gekauft = false;
    if (typeof s.kompost.lager !== 'number') s.kompost.lager = 0;
    if (typeof s.kompost.laeuftBis !== 'number') s.kompost.laeuftBis = 0;
    if (typeof s.kompost.ware === 'undefined') s.kompost.ware = null;
    return s.kompost;
  }

  function kompostKaufen(s) {
    var k = kompostSicher(s);
    if (k.gekauft) return { ok: false, fehler: 'Du hast schon eine Kompost-Tonne.' };
    if (levelFuerXp(s.xp).level < KOMPOST_LEVEL) return { ok: false, fehler: 'Die Kompost-Tonne gibt es erst ab Level ' + KOMPOST_LEVEL + '.' };
    if (s.geldCent < KOMPOST_PREIS_CENT) return { ok: false, fehler: 'Nicht genug Geld für die Kompost-Tonne (1.200 €).' };
    s.geldCent -= KOMPOST_PREIS_CENT;
    k.gekauft = true;
    return { ok: true, preisCent: KOMPOST_PREIS_CENT };
  }

  // Fertige Produktion ins Kompost-Lager übernehmen (läuft in aktualisiere()).
  function kompostFertigstellen(s, jetzt, ereignisse) {
    var k = kompostSicher(s);
    if (k.gekauft && k.laeuftBis && jetzt >= k.laeuftBis) {
      k.lager = Math.min(KOMPOST_MAX, k.lager + 1);
      k.laeuftBis = 0;
      k.ware = null;
      if (ereignisse) ereignisse.push({ typ: 'kompost-fertig' });
      return true;
    }
    return false;
  }

  // Status: 'nicht-gekauft' | 'frei' | 'laeuft' (mit Restzeit und Eingangsware)
  function kompostStatus(s, jetzt) {
    var k = kompostSicher(s);
    if (!k.gekauft) return { zustand: 'nicht-gekauft' };
    if (k.laeuftBis && jetzt < k.laeuftBis) return { zustand: 'laeuft', restMs: k.laeuftBis - jetzt, endeAm: k.laeuftBis, ware: k.ware };
    return { zustand: 'frei' };
  }

  // Produktion starten: 8 Stück einer Feld-/Baum-/Rebenfrucht aus dem Silo
  // werden in 8 Minuten zu 1 Kompost. Nur eine Produktion gleichzeitig.
  function kompostStarten(s, wareId, jetzt) {
    var k = kompostSicher(s);
    if (!k.gekauft) return { ok: false, fehler: 'Du hast noch keine Kompost-Tonne.' };
    kompostFertigstellen(s, jetzt, null);
    if (k.laeuftBis) return { ok: false, fehler: 'Die Kompost-Tonne arbeitet noch.' };
    if (k.lager >= KOMPOST_MAX) return { ok: false, fehler: 'Das Kompost-Lager ist voll (max. ' + KOMPOST_MAX + ' Stück).' };
    if (KOMPOST_WAREN.indexOf(wareId) < 0)
      return { ok: false, fehler: 'In die Kompost-Tonne kommen nur Feld-, Baum- und Rebenfrüchte – keine verarbeiteten Waren, kein Honig, keine Eier.' };
    if ((s.lager[wareId] || 0) < KOMPOST_EINGABE)
      return { ok: false, fehler: 'Nicht genug ' + wareName(wareId) + ' im Silo (du hast ' + (s.lager[wareId] || 0) + ' von ' + KOMPOST_EINGABE + ').' };
    s.lager[wareId] -= KOMPOST_EINGABE;
    k.laeuftBis = jetzt + KOMPOST_DAUER_MS;
    k.ware = wareId;
    return { ok: true, endeAm: k.laeuftBis };
  }

  // Mit Kompost düngen: wirkt exakt wie die 15-€-Düngung (+50 % Ertrag), kostet
  // aber 1 Kompost statt Geld.
  function duengenMitKompost(s, feldId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.zustand !== 'wachsend' || f.aktion) return { ok: false, fehler: 'Düngen geht nur, während die Pflanze wächst.' };
    if (f.geduengt) return { ok: false, fehler: 'Dieses Feld ist schon gedüngt.' };
    var k = kompostSicher(s);
    if (k.lager <= 0) return { ok: false, fehler: 'Du hast keinen Kompost da.' };
    k.lager -= 1;
    f.geduengt = true;
    return { ok: true };
  }

  /* ---------- Runde 2, Paket 3: Tagesgeschenk ---------- */

  function geschenkSicher(s) {
    if (!s.geschenk || typeof s.geschenk !== 'object')
      s.geschenk = { tagIndex: 0, letztesAbholDatum: null, gratisDuengungen: 0 };
    if (typeof s.geschenk.tagIndex !== 'number') s.geschenk.tagIndex = 0;
    if (typeof s.geschenk.letztesAbholDatum === 'undefined') s.geschenk.letztesAbholDatum = null;
    if (typeof s.geschenk.gratisDuengungen !== 'number') s.geschenk.gratisDuengungen = 0;
    return s.geschenk;
  }

  // Verfügbarkeit rein über das Berliner Kalenderdatum: ein Geschenk pro Tag.
  // Ausgelassene Tage setzen NICHTS zurück – die Reihe pausiert einfach.
  function geschenkInfo(s, jetzt) {
    var g = geschenkSicher(s);
    var eintrag = GESCHENK_REIHE[g.tagIndex % GESCHENK_REIHE.length];
    return {
      verfuegbar: g.letztesAbholDatum !== berlinDatum(jetzt),
      tag: (g.tagIndex % GESCHENK_REIHE.length) + 1,
      geldCent: eintrag.geldCent,
      duengung: eintrag.duengung,
      gratisDuengungen: g.gratisDuengungen
    };
  }

  function geschenkAbholen(s, jetzt) {
    var info = geschenkInfo(s, jetzt);
    if (!info.verfuegbar) return { ok: false, fehler: 'Dein heutiges Geschenk hast du schon abgeholt – morgen gibt es das nächste!' };
    var g = geschenkSicher(s);
    s.geldCent += info.geldCent;
    if (info.duengung) g.gratisDuengungen += 1;
    g.tagIndex += 1;
    g.letztesAbholDatum = berlinDatum(jetzt);
    return { ok: true, geldCent: info.geldCent, duengung: info.duengung, tag: info.tag };
  }

  /* ---------- Runde 2, Paket 7: Erntehelfer ---------- */

  function helferSicher(s) {
    if (!s.helfer || typeof s.helfer !== 'object' || typeof s.helfer.aktivBis !== 'number')
      s.helfer = { aktivBis: 0 };
    return s.helfer;
  }
  function helferAktiv(s, jetzt) { return helferSicher(s).aktivBis > jetzt; }

  // Karl anheuern oder verlängern: 150 € je 30 Min. Die Gesamt-Restzeit darf
  // 2 Stunden nicht überschreiten (max. 2 Std. am Stück buchbar).
  function helferAnheuern(s, jetzt) {
    var h = helferSicher(s);
    var neuBis = Math.max(jetzt, h.aktivBis) + HELFER_DAUER_MS;
    if (neuBis - jetzt > HELFER_MAX_MS) return { ok: false, fehler: 'Karl kann höchstens 2 Stunden am Stück arbeiten – mehr geht nicht auf einmal.' };
    if (s.geldCent < HELFER_PREIS_CENT) return { ok: false, fehler: 'Nicht genug Geld für den Erntehelfer (150 €).' };
    s.geldCent -= HELFER_PREIS_CENT;
    h.aktivBis = neuBis;
    return { ok: true, preisCent: HELFER_PREIS_CENT, aktivBis: neuBis };
  }

  // Ein Helfer-Durchlauf: erntet erntereife Felder, holt reife Äpfel/Trauben,
  // fertige Verarbeitung und Honig/Eier ins Silo – alles nur mit Silo-Platz.
  // Er pflügt/sät/düngt NICHT und löst KEINE Zufalls-Funde aus.
  function helferArbeiten(s, jetzt, ereignisse) {
    var gearbeitet = 0;
    s.felder.forEach(function (f) {
      if (f.id > s.felderBesitz) return;
      if (f.baum && f.baum.reif > 0) {
        var ra = aepfelErnten(s, f.id);
        if (ra.ok) { gearbeitet++; ereignisse.push({ typ: 'helfer-abgeholt', feldId: f.id, ware: 'aepfel', menge: ra.menge }); }
      } else if (f.reben && f.reben.reif > 0) {
        var rt = traubenErnten(s, f.id);
        if (rt.ok) { gearbeitet++; ereignisse.push({ typ: 'helfer-abgeholt', feldId: f.id, ware: 'trauben', menge: rt.menge }); }
      } else if (!f.aktion && f.zustand === 'erntereif') {
        if (siloFrei(s) >= erwarteterErtrag(s, f)) {
          ernteAusfuehren(s, f, ereignisse, { mitFund: false, zeitpunkt: jetzt, helfer: true });
          gearbeitet++;
        }
      }
    });
    Object.keys(VERARBEITUNG).forEach(function (gid) {
      if (verarbeitungStatus(s, gid, jetzt).zustand === 'fertig') {
        var rv = verarbeitungAbholen(s, gid, jetzt);
        if (rv.ok) { gearbeitet++; ereignisse.push({ typ: 'helfer-abgeholt', gebaeude: gid, ware: rv.ware, menge: rv.menge }); }
      }
    });
    if (s.bienen && s.bienen.gekauft && s.bienen.menge > 0) {
      var rh = honigErnten(s);
      if (rh.ok) { gearbeitet++; ereignisse.push({ typ: 'helfer-abgeholt', ware: 'honig', menge: rh.menge }); }
    }
    if (s.huehner && s.huehner.gekauft && s.huehner.menge > 0) {
      var re = eierSammeln(s);
      if (re.ok) { gearbeitet++; ereignisse.push({ typ: 'helfer-abgeholt', ware: 'eier', menge: re.menge }); }
    }
    return gearbeitet;
  }

  /* ---------- Runde 2, Paket 12a: Wochen-Ziele ---------- */

  function zieleSicher(s) {
    if (!s.ziele || typeof s.ziele !== 'object') s.ziele = { woche: null, liste: [] };
    if (!Array.isArray(s.ziele.liste)) s.ziele.liste = [];
    return s.ziele;
  }

  function zielBasisWert(s, typ, ware) {
    switch (typ) {
      case 'ernten-stueck': return s.statistik.erntenStueck || 0;
      case 'ernten-felder': return s.statistik.ernten || 0;
      case 'ernten-ware': return (s.statistik.geerntetProWare && s.statistik.geerntetProWare[ware]) || 0;
      case 'verdiene': return s.statistik.verdientGesamtCent || 0;
      case 'auftraege': return s.statistik.auftraegeErfuellt || 0;
      case 'verkaufe-stueck': return s.statistik.verkauftStueck || 0;
    }
    return 0;
  }

  function zielFortschritt(s, z) {
    return Math.max(0, zielBasisWert(s, z.typ, z.ware) - (z.basis || 0));
  }

  function zielText(z) {
    switch (z.typ) {
      case 'ernten-stueck': return 'Ernte insgesamt ' + z.ziel + ' Stück Ware';
      case 'ernten-felder': return 'Ernte ' + z.ziel + ' Felder ab';
      case 'ernten-ware': return 'Ernte ' + z.ziel + ' Stück ' + wareName(z.ware);
      case 'verdiene': return 'Verdiene ' + formatGeld(z.ziel) + ' durch Verkäufe';
      case 'auftraege': return 'Erfülle ' + z.ziel + ' Aufträge vom Dorf';
      case 'verkaufe-stueck': return 'Verkaufe ' + z.ziel + ' Stück Ware';
    }
    return z.typ;
  }

  // 3 neue Ziele jeden Montag (Berlin). Deterministisch aus dem Wochen-Schlüssel
  // erzeugt – dieselbe Woche liefert immer dieselben Ziele (kein Neu-Würfeln
  // beim Laden, auch nach Offline-Zeit korrekt). Ziele zählen nur Fortschritt
  // ab Wochenstart (Basis-Werte werden bei der Erzeugung festgehalten) und nur
  // Inhalte, die der Spieler auf seinem Level erreichen kann.
  function zieleGenerieren(s, jetzt) {
    var schluessel = wochenSchluessel(jetzt);
    var rng = samenRng('ziele-' + schluessel);
    var lvl = levelFuerXp(s.xp).level;
    var pool = ZIEL_POOL.slice();
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    var liste = [];
    for (var k = 0; k < pool.length && liste.length < 3; k++) {
      var vorlage = pool[k];
      var ziel = {
        typ: vorlage.typ, ziel: vorlage.ziel, belohnungCent: vorlage.belohnungCent,
        xp: Math.floor(vorlage.belohnungCent / 1000), // XP wie beim Verkaufen: Belohnung ÷ 10 in €
        ware: null, basis: 0, fortschritt: 0, erledigt: false,
        einheit: vorlage.typ === 'verdiene' ? 'cent' : 'stueck', text: ''
      };
      if (vorlage.typ === 'ernten-ware') {
        var poolPflanzen = PFLANZEN_IDS.filter(function (id) { return PFLANZEN[id].level <= lvl; });
        ziel.ware = poolPflanzen[Math.floor(rng() * poolPflanzen.length)];
      }
      ziel.basis = zielBasisWert(s, ziel.typ, ziel.ware);
      ziel.text = zielText(ziel);
      liste.push(ziel);
    }
    s.ziele = { woche: schluessel, liste: liste };
    return s.ziele;
  }

  // Wochenwechsel erkennen, Fortschritte nachziehen und frisch erfüllte Ziele
  // automatisch auszahlen (Geld + XP). Nicht erfüllte Ziele verfallen am
  // Montag ohne Strafe – sie werden einfach durch die neuen ersetzt.
  function zieleAktualisieren(s, jetzt) {
    var ziele = zieleSicher(s);
    if (ziele.woche !== wochenSchluessel(jetzt)) zieleGenerieren(s, jetzt);
    var ereignisse = [];
    zieleSicher(s).liste.forEach(function (z) {
      if (z.erledigt) return;
      z.fortschritt = Math.min(z.ziel, zielFortschritt(s, z));
      if (z.fortschritt >= z.ziel) {
        z.erledigt = true;
        s.geldCent += z.belohnungCent;
        s.xp += z.xp;
        ereignisse.push({ typ: 'ziel-erfuellt', text: z.text, belohnungCent: z.belohnungCent, xp: z.xp });
      }
    });
    return ereignisse;
  }

  /* ---------- Runde 2, Paket 1: Bereit-Badges ---------- */

  // Zählt, wo gerade etwas zu tun ist: erntereife Felder (inkl. reifer Äpfel/
  // Trauben), lieferbare Aufträge, fertige Verarbeitungen, abholbarer Honig/
  // Eier (ab 1 Stück – „abholbar“ zählt, nicht erst bei vollem Lager).
  function badgesZaehlen(s, jetzt) {
    var felderBadge = 0;
    s.felder.forEach(function (f) {
      if (f.id > s.felderBesitz) return;
      if (f.zustand === 'erntereif') felderBadge++;
      else if (f.baum && f.baum.reif > 0) felderBadge++;
      else if (f.reben && f.reben.reif > 0) felderBadge++;
    });
    var auftraegeBadge = 0;
    (s.auftraege || []).forEach(function (a) {
      if (a.ablaufAm > jetzt && (s.lager[a.pflanze] || 0) >= a.menge) auftraegeBadge++;
    });
    var verarbeitungBadge = 0;
    Object.keys(VERARBEITUNG).forEach(function (gid) {
      if (verarbeitungStatus(s, gid, jetzt).zustand === 'fertig') verarbeitungBadge++;
    });
    var upgradesBadge = 0;
    if (s.bienen && s.bienen.gekauft && s.bienen.menge >= 1) upgradesBadge++;
    if (s.huehner && s.huehner.gekauft && s.huehner.menge >= 1) upgradesBadge++;
    return { felder: felderBadge, auftraege: auftraegeBadge, verarbeitung: verarbeitungBadge, upgrades: upgradesBadge };
  }

  /* ---------- Runde 2, Paket 4: „Als Nächstes fertig“-Übersicht ---------- */

  // Das jeweils nächste fertige Ereignis auf dem Hof (Wachstum, Aktionen,
  // Verarbeitung, Honig/Eier, Äpfel/Trauben, Kompost) mit Restzeit-Schätzung.
  // Wachstums-Restzeiten sind Schätzwerte (aktuelles Wetter-Tempo eingerechnet).
  function naechsteFertigeSache(s, jetzt) {
    var kandidaten = [];
    function dazu(text, inMs) { if (typeof inMs === 'number' && inMs >= 0) kandidaten.push({ text: text, inMs: inMs }); }
    var wetterFaktor = wetterJetzt(jetzt).faktor;
    s.felder.forEach(function (f) {
      if (f.id > s.felderBesitz) return;
      if (f.aktion) {
        var namen = { pfluegen: 'Pflügen', saeen: 'Säen', ernten: 'Ernten' };
        dazu(namen[f.aktion.typ] + ' auf Feld ' + f.id + ' fertig', f.aktion.ende - jetzt);
      } else if (f.zustand === 'wachsend' && f.pflanze) {
        var tempo = (f.gewaechshaus ? GEWAECHSHAUS_FAKTOR : wetterFaktor) * (f.bewaessert ? BEWAESSERUNG_FAKTOR : 1);
        dazu(PFLANZEN[f.pflanze].name + ' auf Feld ' + f.id + ' erntereif', (f.gesamtMs - f.fortschrittMs) / tempo);
      }
      if (f.baum) {
        if (!baumGewachsen(f, jetzt)) dazu('Apfelbaum auf Feld ' + f.id + ' ausgewachsen', f.baum.gepflanztAm + BAUM_WACHSEN_MS - jetzt);
        else if (f.baum.reif <= 0) dazu('Äpfel auf Feld ' + f.id + ' reif', f.baum.naechsteAm - jetzt);
      }
      if (f.reben) {
        if (!rebenGewachsen(f, jetzt)) dazu('Weinreben auf Feld ' + f.id + ' ausgewachsen', f.reben.gepflanztAm + REBEN_WACHSEN_MS - jetzt);
        else if (f.reben.reif <= 0) dazu('Trauben auf Feld ' + f.id + ' reif', f.reben.naechsteAm - jetzt);
      }
    });
    Object.keys(VERARBEITUNG).forEach(function (gid) {
      var st = verarbeitungStatus(s, gid, jetzt);
      if (st.zustand === 'laeuft') dazu(VERARBEITUNG[gid].name + ' fertig', st.restMs);
    });
    if (s.bienen && s.bienen.gekauft && s.bienen.menge < BIENEN_MAX)
      dazu('Nächstes Glas Honig fertig', BIENEN_INTERVALL_MS - (s.bienen.fortschrittMs || 0));
    if (s.huehner && s.huehner.gekauft && s.huehner.menge < HUEHNER_MAX)
      dazu('Nächstes Ei gelegt', HUEHNER_INTERVALL_MS - (s.huehner.fortschrittMs || 0));
    var k = kompostSicher(s);
    if (k.gekauft && k.laeuftBis) dazu('Kompost fertig', k.laeuftBis - jetzt);
    if (!kandidaten.length) return null;
    kandidaten.sort(function (a, b) { return a.inMs - b.inMs; });
    return kandidaten[0];
  }

  /* ---------- Runde 2, Paket 2: Sammel-Aktionen ---------- */

  // „Alle ernten“: arbeitet alle erntereifen Felder direkt ab (der Ernteverlust
  // der Mähdrescher-Stufe gilt weiter über erwarteterErtrag) und holt reife
  // Äpfel/Trauben ein. Die Silo-Kapazität wird respektiert: Was nicht mehr
  // hineinpasst, bleibt stehen und wird im Ergebnis gemeldet. Funde fallen
  // wie bei der Einzel-Ernte an (eigene Ernte).
  function alleErnten(s, jetzt, rng) {
    var ereignisse = [];
    var geerntet = 0, uebersprungen = 0;
    s.felder.forEach(function (f) {
      if (f.id > s.felderBesitz) return;
      if (f.baum && f.baum.reif > 0) {
        var ra = aepfelErnten(s, f.id);
        if (ra.ok) geerntet++; else uebersprungen++;
        return;
      }
      if (f.reben && f.reben.reif > 0) {
        var rt = traubenErnten(s, f.id);
        if (rt.ok) geerntet++; else uebersprungen++;
        return;
      }
      if (f.aktion || f.zustand !== 'erntereif') return;
      if (siloFrei(s) < erwarteterErtrag(s, f)) { uebersprungen++; return; }
      ernteAusfuehren(s, f, ereignisse, { mitFund: true, rng: rng, zeitpunkt: jetzt });
      geerntet++;
    });
    var fundeAnzahl = ereignisse.filter(function (e) { return e.typ === 'fund'; }).length;
    return { ok: true, geerntet: geerntet, uebersprungenSilo: uebersprungen, funde: fundeAnzahl, ereignisse: ereignisse };
  }

  // „Alles abholen“ für die Verarbeitungs-Ansicht: alle fertigen Gebäude leeren.
  function verarbeitungAllesAbholen(s, jetzt) {
    var geholt = [];
    Object.keys(VERARBEITUNG).forEach(function (gid) {
      if (verarbeitungStatus(s, gid, jetzt).zustand === 'fertig') {
        var r = verarbeitungAbholen(s, gid, jetzt);
        if (r.ok) geholt.push({ gebaeude: gid, ware: r.ware, menge: r.menge });
      }
    });
    return { ok: true, geholt: geholt };
  }

  // „Honig & Eier einsammeln“ für die Upgrades-Ansicht: beide Tier-Produkte
  // mit einem Tipp ins Silo (jeweils mit Kapazitätsprüfung).
  function tiereAllesSammeln(s) {
    var geholt = [];
    if (s.bienen && s.bienen.gekauft && s.bienen.menge > 0) {
      var rh = honigErnten(s);
      if (rh.ok) geholt.push({ ware: 'honig', menge: rh.menge });
    }
    if (s.huehner && s.huehner.gekauft && s.huehner.menge > 0) {
      var re = eierSammeln(s);
      if (re.ok) geholt.push({ ware: 'eier', menge: re.menge });
    }
    return { ok: true, geholt: geholt };
  }

  /* ---------- Spieler-Aktionen (geben {ok} oder {ok:false, fehler} zurück) ---------- */

  function pfluegenStarten(s, feldId, jetzt) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.aktion) return { ok: false, fehler: 'Hier läuft schon eine Aktion.' };
    if (f.zustand !== 'brach') return { ok: false, fehler: 'Nur brache Felder können gepflügt werden.' };
    if (aktiveAktionen(s, 'pfluegen') >= traktorDaten(s).parallel)
      return { ok: false, fehler: 'Dein Traktor ist ausgelastet (max. ' + traktorDaten(s).parallel + ' Feld gleichzeitig).' };
    var dauer = traktorDaten(s).pfluegenMs;
    f.aktion = { typ: 'pfluegen', start: jetzt, ende: jetzt + dauer };
    return { ok: true };
  }

  function saeenStarten(s, feldId, pflanzeId, jetzt) {
    var f = feld(s, feldId);
    var p = PFLANZEN[pflanzeId];
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (!p) return { ok: false, fehler: 'Unbekannte Pflanze.' };
    if (f.aktion) return { ok: false, fehler: 'Hier läuft schon eine Aktion.' };
    if (f.zustand !== 'gepfluegt') return { ok: false, fehler: 'Das Feld muss erst gepflügt sein.' };
    if (levelFuerXp(s.xp).level < p.level) return { ok: false, fehler: p.name + ' gibt es erst ab Level ' + p.level + '.' };
    if (aktiveAktionen(s, 'saeen') >= 1) return { ok: false, fehler: 'Die Sämaschine ist gerade unterwegs.' };
    // Fund-Bonus „Vogelscheuche": das nächste (manuelle) Säen ist gratis –
    // der Bonus wird nur bei einem erfolgreichen Start verbraucht.
    // Präzisions-Saat (Sämaschine Stufe 5): Saatgut kostet 25 % weniger.
    var gratis = fundeSicher(s).naechstesSaenGratis;
    var kosten = saatKostenCent(s, pflanzeId);
    if (!gratis && s.geldCent < kosten) return { ok: false, fehler: 'Nicht genug Geld für das Saatgut.' };
    if (gratis) s.funde.naechstesSaenGratis = false;
    else s.geldCent -= kosten;
    f.aktion = { typ: 'saeen', start: jetzt, ende: jetzt + saeDaten(s).saeenMs, pflanze: pflanzeId };
    return { ok: true, gratis: gratis, kostenCent: kosten };
  }

  function duengen(s, feldId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.zustand !== 'wachsend' || f.aktion) return { ok: false, fehler: 'Düngen geht nur, während die Pflanze wächst.' };
    if (f.geduengt) return { ok: false, fehler: 'Dieses Feld ist schon gedüngt.' };
    // Gratis-Düngung aus dem Tagesgeschenk (Tag 7) wird vor dem Geld genutzt.
    var g = geschenkSicher(s);
    if (g.gratisDuengungen > 0) {
      g.gratisDuengungen -= 1;
      f.geduengt = true;
      return { ok: true, gratis: true };
    }
    if (s.geldCent < DUENGER_KOSTEN_CENT) return { ok: false, fehler: 'Nicht genug Geld für Dünger (15 €).' };
    s.geldCent -= DUENGER_KOSTEN_CENT;
    f.geduengt = true;
    return { ok: true };
  }

  // Blattläuse behandeln: kostet 10 €, entfernt den Befall sofort (wieder voller Ertrag).
  function schaedlingBehandeln(s, feldId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (!f.befall) return { ok: false, fehler: 'Dieses Feld hat keine Blattläuse.' };
    if (f.aktion) return { ok: false, fehler: 'Während einer Aktion kann nicht behandelt werden.' };
    if (f.zustand !== 'wachsend' && f.zustand !== 'erntereif') return { ok: false, fehler: 'Behandeln geht nur bei wachsenden oder erntereifen Pflanzen.' };
    if (s.geldCent < SCHAEDLING_BEHANDLUNG_CENT) return { ok: false, fehler: 'Nicht genug Geld für die Behandlung (10 €).' };
    s.geldCent -= SCHAEDLING_BEHANDLUNG_CENT;
    f.befall = false;
    return { ok: true };
  }

  function erntenStarten(s, feldId, jetzt) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.aktion) return { ok: false, fehler: 'Hier läuft schon eine Aktion.' };
    if (f.zustand !== 'erntereif') return { ok: false, fehler: 'Noch nicht erntereif.' };
    if (aktiveAktionen(s, 'ernten') >= 1) return { ok: false, fehler: 'Der Mähdrescher ist gerade unterwegs.' };
    var menge = erwarteterErtrag(s, f);
    if (siloFrei(s) < menge) return { ok: false, fehler: 'Silo zu voll – erst verkaufen oder Silo ausbauen.' };
    f.aktion = { typ: 'ernten', start: jetzt, ende: jetzt + drescherDaten(s).erntenMs };
    return { ok: true };
  }

  function feldKaufen(s) {
    if (s.felderBesitz >= MAX_FELDER) return { ok: false, fehler: 'Du hast schon alle 12 Felder.' };
    var preis = FELDPREISE_CENT[s.felderBesitz - 3];
    if (s.geldCent < preis) return { ok: false, fehler: 'Nicht genug Geld für das nächste Feld.' };
    s.geldCent -= preis;
    s.felderBesitz += 1;
    return { ok: true, feldId: s.felderBesitz, preisCent: preis };
  }
  function naechsterFeldPreis(s) {
    if (s.felderBesitz >= MAX_FELDER) return null;
    return FELDPREISE_CENT[s.felderBesitz - 3];
  }

  function maschineKaufen(s, maschinenId) {
    var m = MASCHINEN[maschinenId];
    if (!m) return { ok: false, fehler: 'Unbekannte Maschine.' };
    var stufe = s.maschinen[maschinenId];
    if (stufe >= m.stufen.length) return { ok: false, fehler: 'Schon auf der höchsten Stufe.' };
    var zielStufe = stufe + 1;
    if (levelFuerXp(s.xp).level < MASCHINEN_LEVEL[zielStufe - 1])
      return { ok: false, fehler: 'Stufe ' + zielStufe + ' gibt es erst ab Level ' + MASCHINEN_LEVEL[zielStufe - 1] + '.' };
    var listenpreis = m.stufen[zielStufe - 1].preisCent;
    var anrechnung = Math.floor(m.stufen[stufe - 1].preisCent * 0.5); // 50 % Rückkauf der alten Stufe
    var kosten = listenpreis - anrechnung;
    if (s.geldCent < kosten) return { ok: false, fehler: 'Nicht genug Geld für diese Maschine.' };
    s.geldCent -= kosten;
    s.maschinen[maschinenId] = zielStufe;
    return { ok: true, kostenCent: kosten, anrechnungCent: anrechnung };
  }
  function maschinenKosten(s, maschinenId) {
    var m = MASCHINEN[maschinenId];
    var stufe = s.maschinen[maschinenId];
    if (stufe >= m.stufen.length) return null;
    return m.stufen[stufe].preisCent - Math.floor(m.stufen[stufe - 1].preisCent * 0.5);
  }

  function siloKaufen(s) {
    if (s.siloStufe >= SILO_STUFEN.length) return { ok: false, fehler: 'Das Silo ist schon maximal ausgebaut.' };
    var preis = SILO_STUFEN[s.siloStufe].preisCent;
    if (s.geldCent < preis) return { ok: false, fehler: 'Nicht genug Geld für den Silo-Ausbau.' };
    s.geldCent -= preis;
    s.siloStufe += 1;
    return { ok: true, preisCent: preis, kapazitaet: siloKapazitaet(s) };
  }

  function bewaesserungKaufen(s, feldId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.bewaessert) return { ok: false, fehler: 'Dieses Feld hat schon eine Bewässerung.' };
    if (s.geldCent < BEWAESSERUNG_KOSTEN_CENT) return { ok: false, fehler: 'Nicht genug Geld für die Bewässerung (400 €).' };
    s.geldCent -= BEWAESSERUNG_KOSTEN_CENT;
    f.bewaessert = true;
    return { ok: true };
  }

  function verkaufen(s, wareId, menge, jetzt) {
    var p = PFLANZEN[wareId] || WAREN[wareId];
    if (!p) return { ok: false, fehler: 'Unbekannte Ware.' };
    var bestand = s.lager[wareId] || 0;
    if (menge === 'alles') menge = bestand;
    menge = Math.floor(menge);
    if (!menge || menge <= 0) return { ok: false, fehler: 'Nichts zu verkaufen da.' };
    if (menge > bestand) return { ok: false, fehler: 'So viel ist nicht im Silo.' };
    var preis = marktPreisCent(s, wareId, jetzt);
    var umsatz = preis * menge;
    // Fund-Bonus „Glücksklee": der nächste Verkauf bringt +10 % (wird verbraucht).
    var fundBonusCent = 0;
    if (fundeSicher(s).naechsterVerkaufBonus) {
      fundBonusCent = Math.round(umsatz * FUND_VERKAUF_BONUS);
      umsatz += fundBonusCent;
      s.funde.naechsterVerkaufBonus = false;
    }
    s.lager[wareId] -= menge;
    s.geldCent += umsatz;
    s.xp += Math.floor(umsatz / 1000); // XP je Verkauf = Umsatz ÷ 10 (in €)
    s.statistik.verdientGesamtCent += umsatz;
    s.statistik.verkaeufe += 1;
    s.statistik.verkauftStueck = (s.statistik.verkauftStueck || 0) + menge;
    if (wareId === 'honig') s.statistik.honigVerkauft = (s.statistik.honigVerkauft || 0) + menge;
    if (umsatz > s.statistik.groessterVerkaufCent) s.statistik.groessterVerkaufCent = umsatz;
    return { ok: true, umsatzCent: umsatz, preisCent: preis, menge: menge, fundBonusCent: fundBonusCent };
  }

  function erfolgePruefen(s) {
    return ERFOLGE.map(function (e) {
      return { id: e.id, name: e.name, beschreibung: e.beschreibung, erreicht: !!e.pruefe(s) };
    });
  }

  /* ---------- Export / Import ---------- */

  function exportieren(s) {
    var kopie = JSON.parse(JSON.stringify(s));
    kopie.exportiertAm = Date.now();
    return JSON.stringify(kopie, null, 2);
  }

  function importieren(json) {
    try {
      var s = typeof json === 'string' ? JSON.parse(json) : json;
      if (!s || typeof s !== 'object') return null;
      if (typeof s.geldCent !== 'number' || !Array.isArray(s.felder) || s.felder.length !== MAX_FELDER) return null;
      if (!s.lager || !s.maschinen || !s.markt || !s.statistik) return null;
      if (typeof s.felderBesitz !== 'number' || s.felderBesitz < 3 || s.felderBesitz > MAX_FELDER) return null;
      // Migration älterer Spielstände (z. B. v2/v3): neue Pflanzen, neue Waren und
      // neue Feld-Werte mit Standardwerten auffüllen – nichts wird zurückgesetzt.
      if (!s.markt.faktoren) s.markt.faktoren = {};
      if (!s.markt.trends) s.markt.trends = {};
      ALLE_WAREN_IDS.forEach(function (id) {
        if (typeof s.lager[id] !== 'number') s.lager[id] = 0;
        if (typeof s.markt.faktoren[id] !== 'number') s.markt.faktoren[id] = 1.0;
        if (typeof s.markt.trends[id] !== 'number') s.markt.trends[id] = 0;
      });
      s.felder.forEach(function (f) {
        if (typeof f.befall !== 'boolean') f.befall = false;
      });
      // Welle 2: Aufträge, Bienenstock, Hühnerstall, Auftrags-Statistik
      if (!Array.isArray(s.auftraege)) s.auftraege = [];
      s.auftraege = s.auftraege.filter(function (a) {
        return a && PFLANZEN[a.pflanze] && typeof a.menge === 'number' && typeof a.ablaufAm === 'number' && typeof a.id === 'number';
      });
      if (typeof s.naechsteAuftragId !== 'number' || s.naechsteAuftragId < 1) {
        s.naechsteAuftragId = s.auftraege.reduce(function (m, a) { return Math.max(m, a.id); }, 0) + 1;
      }
      ['bienen', 'huehner'].forEach(function (schluessel) {
        var p = s[schluessel];
        if (!p || typeof p !== 'object') s[schluessel] = { gekauft: false, menge: 0, fortschrittMs: 0 };
        else {
          if (typeof p.gekauft !== 'boolean') p.gekauft = false;
          if (typeof p.menge !== 'number') p.menge = 0;
          if (typeof p.fortschrittMs !== 'number') p.fortschrittMs = 0;
        }
      });
      if (typeof s.statistik.auftraegeErfuellt !== 'number') s.statistik.auftraegeErfuellt = 0;
      // Welle 3: Verarbeitung, Funde, Baum-/Gewächshaus-Felder, neue Statistik-Werte.
      // (Lager/Markt für Mehl, Öl & Äpfel füllt die ALLE_WAREN_IDS-Schleife oben schon auf.)
      verarbeitungSicher(s);
      fundeSicher(s);
      s.felder.forEach(function (f) {
        if (typeof f.baum === 'undefined') f.baum = null;
        if (f.baum && (typeof f.baum.gepflanztAm !== 'number' || typeof f.baum.naechsteAm !== 'number' || typeof f.baum.reif !== 'number')) f.baum = null;
        if (f.baum && f.zustand !== 'baum') f.zustand = 'baum';
        if (typeof f.gewaechshaus !== 'boolean') f.gewaechshaus = false;
      });
      if (typeof s.statistik.schaetze !== 'number') s.statistik.schaetze = 0;
      if (typeof s.statistik.honigVerkauft !== 'number') s.statistik.honigVerkauft = 0;
      // Verbesserungen Runde 2: Weinreben-Felder, Kompost, Helfer, Tagesgeschenk,
      // Wochen-Ziele, Album, Einstellungen, Markt-Ansicht, neue Zähler.
      // (Lager/Markt für Brot, Marmelade & Trauben füllt die ALLE_WAREN_IDS-Schleife
      // oben schon auf; Bäckerei & Marmeladen-Kocher ergänzt verarbeitungSicher.)
      s.felder.forEach(function (f) {
        if (typeof f.reben === 'undefined') f.reben = null;
        if (f.reben && (typeof f.reben.gepflanztAm !== 'number' || typeof f.reben.naechsteAm !== 'number' || typeof f.reben.reif !== 'number')) f.reben = null;
        if (f.reben && f.zustand !== 'reben') f.zustand = 'reben';
      });
      kompostSicher(s);
      helferSicher(s);
      geschenkSicher(s);
      zieleSicher(s);
      albumSicher(s);
      einstellungenSicher(s);
      marktAnsichtSicher(s);
      if (typeof s.statistik.erntenStueck !== 'number') s.statistik.erntenStueck = 0;
      if (typeof s.statistik.verkauftStueck !== 'number') s.statistik.verkauftStueck = 0;
      if (!s.statistik.geerntetProWare || typeof s.statistik.geerntetProWare !== 'object') s.statistik.geerntetProWare = {};
      // v9: Maschinen haben jetzt 5 Stufen (vorher 3). Die gespeicherten Stufen
      // sind Zahlen und bleiben unverändert gültig – nur der gültige Bereich
      // wird sicherheitshalber auf 1 bis Stufen-Anzahl geklemmt.
      Object.keys(MASCHINEN).forEach(function (mid) {
        var w = s.maschinen[mid];
        if (typeof w !== 'number' || isNaN(w)) w = 1;
        s.maschinen[mid] = Math.max(1, Math.min(MASCHINEN[mid].stufen.length, Math.floor(w)));
      });
      // Album rückwirkend aus dem aktuellen Silo-Bestand säen (ohne Bonus-Auszahlung):
      // Was schon im Silo liegt, wurde nachweislich schon einmal gesammelt.
      ALLE_WAREN_IDS.forEach(function (id) { if ((s.lager[id] || 0) > 0) s.album.gesammelt[id] = true; });
      if ((s.statistik.honigVerkauft || 0) > 0) s.album.gesammelt.honig = true;
      // Zeitstempel auffrischen, damit importierte Aktions-Enden nicht rückwärts laufen
      var jetzt = Date.now();
      s.zuletztAktualisiert = jetzt;
      s.zuletztGespeichert = jetzt;
      delete s.exportiertAm;
      return s;
    } catch (e) {
      return null;
    }
  }

  /* ---------- Formatierung ---------- */

  function formatGeld(cent) {
    return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cent / 100);
  }
  function formatDauer(ms) {
    var sek = Math.ceil(ms / 1000);
    if (sek < 60) return sek + ' Sek.';
    var min = Math.floor(sek / 60);
    var rest = sek % 60;
    if (min < 60) return rest ? min + ':' + String(rest).padStart(2, '0') + ' Min.' : min + ' Min.';
    var std = Math.floor(min / 60);
    return std + ' Std. ' + (min % 60) + ' Min.';
  }

  var API = {
    STARTGELD_CENT: STARTGELD_CENT, OFFLINE_CAP_MS: OFFLINE_CAP_MS,
    DUENGER_KOSTEN_CENT: DUENGER_KOSTEN_CENT, DUENGER_FAKTOR: DUENGER_FAKTOR,
    BEWAESSERUNG_KOSTEN_CENT: BEWAESSERUNG_KOSTEN_CENT, BEWAESSERUNG_FAKTOR: BEWAESSERUNG_FAKTOR,
    PFLANZEN: PFLANZEN, PFLANZEN_IDS: PFLANZEN_IDS,
    FELDPREISE_CENT: FELDPREISE_CENT, MAX_FELDER: MAX_FELDER,
    MASCHINEN: MASCHINEN, MASCHINEN_LEVEL: MASCHINEN_LEVEL,
    SILO_STUFEN: SILO_STUFEN, MARKT_SLOT_MS: MARKT_SLOT_MS, MARKT_MIN: MARKT_MIN, MARKT_MAX: MARKT_MAX,
    WETTER_SLOT_MS: WETTER_SLOT_MS, ERFOLGE: ERFOLGE,
    WOCHE_MS: WOCHE_MS, WOCHEN_BONUS_FAKTOR: WOCHEN_BONUS_FAKTOR,
    MARKTTAG_INTERVALL_MS: MARKTTAG_INTERVALL_MS, MARKTTAG_DAUER_MS: MARKTTAG_DAUER_MS,
    MARKTTAG_BONUS_FAKTOR: MARKTTAG_BONUS_FAKTOR,
    SCHAEDLING_CHANCE: SCHAEDLING_CHANCE, SCHAEDLING_FAKTOR: SCHAEDLING_FAKTOR,
    SCHAEDLING_BEHANDLUNG_CENT: SCHAEDLING_BEHANDLUNG_CENT,
    pflanzeDerWoche: pflanzeDerWoche, markttagInfo: markttagInfo, markttagAktiv: markttagAktiv,
    schaedlingBehandeln: schaedlingBehandeln,
    WAREN: WAREN, WAREN_IDS: WAREN_IDS, ALLE_WAREN_IDS: ALLE_WAREN_IDS,
    AUFTRAG_ANZAHL: AUFTRAG_ANZAHL, AUFTRAG_BONUS_FAKTOR: AUFTRAG_BONUS_FAKTOR,
    AUFTRAGGEBER: AUFTRAGGEBER,
    BIENEN_PREIS_CENT: BIENEN_PREIS_CENT, BIENEN_LEVEL: BIENEN_LEVEL,
    BIENEN_INTERVALL_MS: BIENEN_INTERVALL_MS, BIENEN_MAX: BIENEN_MAX,
    HUEHNER_PREIS_CENT: HUEHNER_PREIS_CENT, HUEHNER_LEVEL: HUEHNER_LEVEL,
    HUEHNER_INTERVALL_MS: HUEHNER_INTERVALL_MS, HUEHNER_MAX: HUEHNER_MAX,
    wetterNaechstes: wetterNaechstes,
    auftraegePflegen: auftraegePflegen, auftragBelohnung: auftragBelohnung,
    auftragLiefern: auftragLiefern, auftragAblehnen: auftragAblehnen,
    bienenKaufen: bienenKaufen, huehnerKaufen: huehnerKaufen,
    honigErnten: honigErnten, eierSammeln: eierSammeln,
    VERARBEITUNG: VERARBEITUNG,
    BAUM_PREIS_CENT: BAUM_PREIS_CENT, BAUM_WACHSEN_MS: BAUM_WACHSEN_MS,
    BAUM_REIFEN_MS: BAUM_REIFEN_MS, BAUM_ERTRAG: BAUM_ERTRAG, BAUM_MAX: BAUM_MAX,
    GEWAECHSHAUS_PREIS_CENT: GEWAECHSHAUS_PREIS_CENT, GEWAECHSHAUS_FAKTOR: GEWAECHSHAUS_FAKTOR,
    FUND_CHANCE: FUND_CHANCE, FUNDE: FUNDE, FUND_MUENZE_CENT: FUND_MUENZE_CENT,
    FUND_VERKAUF_BONUS: FUND_VERKAUF_BONUS,
    gebaeudeKaufen: gebaeudeKaufen, verarbeitungStatus: verarbeitungStatus,
    verarbeitungStarten: verarbeitungStarten, verarbeitungAbholen: verarbeitungAbholen,
    baumAnzahl: baumAnzahl, baumGewachsen: baumGewachsen,
    baumPflanzen: baumPflanzen, aepfelErnten: aepfelErnten,
    gewaechshausKaufen: gewaechshausKaufen,
    GESCHENK_REIHE: GESCHENK_REIHE,
    HELFER_PREIS_CENT: HELFER_PREIS_CENT, HELFER_DAUER_MS: HELFER_DAUER_MS, HELFER_MAX_MS: HELFER_MAX_MS,
    KOMPOST_PREIS_CENT: KOMPOST_PREIS_CENT, KOMPOST_LEVEL: KOMPOST_LEVEL,
    KOMPOST_EINGABE: KOMPOST_EINGABE, KOMPOST_DAUER_MS: KOMPOST_DAUER_MS, KOMPOST_MAX: KOMPOST_MAX,
    KOMPOST_WAREN: KOMPOST_WAREN,
    REBEN_PREIS_CENT: REBEN_PREIS_CENT, REBEN_WACHSEN_MS: REBEN_WACHSEN_MS,
    REBEN_REIFEN_MS: REBEN_REIFEN_MS, REBEN_ERTRAG: REBEN_ERTRAG, REBEN_MAX: REBEN_MAX,
    ALBUM_BONUS_CENT: ALBUM_BONUS_CENT, ALBUM_KOMPLETT_CENT: ALBUM_KOMPLETT_CENT,
    ERNTEFEST_BONUS_FAKTOR: ERNTEFEST_BONUS_FAKTOR, ZIEL_POOL: ZIEL_POOL,
    berlinDatum: berlinDatum, wochenSchluessel: wochenSchluessel, erntefestAktiv: erntefestAktiv,
    geschenkInfo: geschenkInfo, geschenkAbholen: geschenkAbholen,
    helferAktiv: helferAktiv, helferAnheuern: helferAnheuern,
    kompostKaufen: kompostKaufen, kompostStatus: kompostStatus, kompostStarten: kompostStarten,
    duengenMitKompost: duengenMitKompost,
    rebenAnzahl: rebenAnzahl, rebenGewachsen: rebenGewachsen,
    rebenPflanzen: rebenPflanzen, traubenErnten: traubenErnten,
    zieleAktualisieren: zieleAktualisieren, zielFortschritt: zielFortschritt,
    albumFortschritt: albumFortschritt, albumSammeln: albumSammeln,
    badgesZaehlen: badgesZaehlen, naechsteFertigeSache: naechsteFertigeSache,
    ertragVorschau: ertragVorschau, wareInfo: wareInfo, wareName: wareName,
    alleErnten: alleErnten, verarbeitungAllesAbholen: verarbeitungAllesAbholen,
    tiereAllesSammeln: tiereAllesSammeln,
    neuesSpiel: neuesSpiel, levelFuerXp: levelFuerXp, xpSchritt: xpSchritt, xpSchwelle: xpSchwelle,
    wetterFuerSlot: wetterFuerSlot, wetterJetzt: wetterJetzt,
    siloKapazitaet: siloKapazitaet, siloBestand: siloBestand, siloFrei: siloFrei,
    felderAnzahl: felderAnzahl, erwarteterErtrag: erwarteterErtrag,
    marktPreisCent: marktPreisCent, aktualisiereMarkt: aktualisiereMarkt,
    aktualisiere: aktualisiere, offlineFortschritt: offlineFortschritt,
    pfluegenStarten: pfluegenStarten, saeenStarten: saeenStarten, duengen: duengen,
    erntenStarten: erntenStarten, feldKaufen: feldKaufen, naechsterFeldPreis: naechsterFeldPreis,
    maschineKaufen: maschineKaufen, maschinenKosten: maschinenKosten,
    saatKostenCent: saatKostenCent,
    siloKaufen: siloKaufen, bewaesserungKaufen: bewaesserungKaufen,
    verkaufen: verkaufen, erfolgePruefen: erfolgePruefen,
    exportieren: exportieren, importieren: importieren,
    formatGeld: formatGeld, formatDauer: formatDauer
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  global.FarmLogik = API;
})(typeof window !== 'undefined' ? window : globalThis);
