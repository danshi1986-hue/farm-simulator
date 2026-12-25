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

  /* ---------- Spaß-Runde 3 (Pakete 1–12, v10) ---------- */
  // Paket 1: Glückstag – deterministisches Tagesglück je Berliner Kalendertag.
  // Verteilung über den Datums-Hash: 15 % Top, 35 % Gut, 35 % Normal, 15 % Pech.
  // Pech bestraft nie hart – es kippen nur die Zufalls-Chancen.
  var GLUECK_STUFEN = {
    pech:   { id: 'pech',   name: 'Heute lieber vorsichtig', emoji: '🌧️', fundChance: 0.025, schaedlingChance: 0.18, marktFaktor: 1.0,  qualitaetDelta: -0.02,
              sprueche: ['Die Geister sind heute missmutig …', 'Der Wahrsager runzelt die Stirn: Heute lieber vorsichtig.'] },
    normal: { id: 'normal', name: 'Ein normaler Tag', emoji: '🙂', fundChance: 0.05, schaedlingChance: 0.12, marktFaktor: 1.0,  qualitaetDelta: 0,
              sprueche: ['Die Geister sind heute neutral gestimmt.', 'Ein ganz normaler Tag auf dem Hof.'] },
    gut:    { id: 'gut',    name: 'Etwas Glück liegt in der Luft', emoji: '🌤️', fundChance: 0.075, schaedlingChance: 0.08, marktFaktor: 1.0,  qualitaetDelta: 0.02,
              sprueche: ['Die Geister sind dir heute wohlgesonnen.', 'Etwas Glück liegt in der Luft …'] },
    top:    { id: 'top',    name: 'Die Sterne stehen gut', emoji: '🍀', fundChance: 0.10, schaedlingChance: 0.05, marktFaktor: 1.05, qualitaetDelta: 0.02,
              sprueche: ['Die Geister sind heute SEHR wohlgesonnen – ein Glückstag!', 'Die Sterne stehen gut: Heute gelingt fast alles!'] }
  };
  // Paket 2: Qualitäts-Ernte – nur für die 12 Rohwaren (10 Pflanzen + Äpfel + Trauben).
  var ROHWAREN_IDS = PFLANZEN_IDS.concat(['aepfel', 'trauben']);
  var QUALITAET_FAKTOREN = { normal: 1, silber: 1.5, gold: 2.0 }; // Verkaufspreis-Multiplikatoren
  // Paket 4: Riesen-Ernte – Chance beim Erntereif-Werden, Ertrag ×3.
  var RIESEN_CHANCE_NORMAL = 0.01, RIESEN_CHANCE_GEDUENGT = 0.03, RIESEN_CHANCE_KOMPOST = 0.04;
  var RIESEN_FAKTOR = 3;
  // Paket 5: Hofhund Bello – 2.000 €, ab Level 3. Fund-Versuch alle 2–4 Std.,
  // 50 % Treffer-Chance, höchstens 1 Fund pro Kalendertag.
  var BELLO_PREIS_CENT = 200000, BELLO_LEVEL = 3;
  var BELLO_MIN_MS = 2 * 60 * 60 * 1000, BELLO_MAX_MS = 4 * 60 * 60 * 1000; // Fund-Timer: alle 2–4 Std.
  var BELLO_FUNDE = [
    { id: 'muenze',    name: 'Alte Münze',       text: '+50 €', anteil: 0.40, geldCent: 5000 },
    { id: 'gummiball', name: 'Gummiball',        text: 'Nur Freude – Bello freut sich!', anteil: 0.25 },
    { id: 'knochen',   name: 'Leckerli-Knochen', text: '+10 XP', anteil: 0.25, xp: 10 },
    { id: 'stein',     name: 'Glänzender Stein', text: '+120 €', anteil: 0.10, geldCent: 12000 }
  ];
  // Paket 7: Hof-Dekoration (nur Optik, feste Plätze) & Fahrzeug-Lackierungen.
  var DEKO = {
    zaun:     { id: 'zaun',     name: 'Zaun um den Hof',        emoji: '🚧', preisCent: 80000 },
    blumen:   { id: 'blumen',   name: 'Blumenbeete',            emoji: '🌸', preisCent: 60000 },
    scheuche: { id: 'scheuche', name: 'Vogelscheuche',          emoji: '🎃', preisCent: 45000 },
    schild:   { id: 'schild',   name: 'Hofschild „Chantis Farm“', emoji: '🪧', preisCent: 120000 },
    brunnen:  { id: 'brunnen',  name: 'Brunnen',                emoji: '⛲', preisCent: 250000 },
    windrad:  { id: 'windrad',  name: 'Windrad',                emoji: '🌬️', preisCent: 400000 },
    gen1:     { id: 'gen1',     name: 'Goldene Windfahne (Gen. 1)',   emoji: '🚩', preisCent: 0, nurPrestige: true },
    gen2:     { id: 'gen2',     name: 'Silbernes Hofschild (Gen. 2)', emoji: '🪧', preisCent: 0, nurPrestige: true },
    gen3:     { id: 'gen3',     name: 'Goldener Brunnen-Kranz (Gen. 3)', emoji: '👑', preisCent: 0, nurPrestige: true },
    gen4:     { id: 'gen4',     name: 'Platin-Windrad (Gen. 4)',      emoji: '🌬️', preisCent: 0, nurPrestige: true },
    gen5:     { id: 'gen5',     name: 'Diamant-Hoftor (Gen. 5)',      emoji: '💎', preisCent: 0, nurPrestige: true }
  };
  var DEKO_IDS = ['zaun', 'blumen', 'scheuche', 'schild', 'brunnen', 'windrad', 'gen1', 'gen2', 'gen3', 'gen4', 'gen5'];
  var SKINS = {
    traktor: [
      { id: 'standard', name: 'Grün (Standard)', preisCent: 0, farbe: 0x3f9e4d },
      { id: 'rot',      name: 'Rot',             preisCent: 75000, farbe: 0xc23b2e },
      { id: 'blau',     name: 'Blau',            preisCent: 75000, farbe: 0x2e6fc2 },
      { id: 'gelb',     name: 'Gelb',            preisCent: 75000, farbe: 0xe3b505 },
      { id: 'camo',     name: 'Camouflage',      preisCent: 75000, farbe: 0x5a6b3c },
      { id: 'gold',     name: 'Gold (nur Hof-Pass Stufe 10)', preisCent: 0, nurPass: true, farbe: 0xd4af37 }
    ],
    drescher: [
      { id: 'standard', name: 'Gold (Standard)', preisCent: 0, farbe: 0xd9a441 },
      { id: 'rot',      name: 'Rot',             preisCent: 75000, farbe: 0xc23b2e }
    ]
  };
  var SKIN_PREIS_CENT = 75000; // je kaufbarer Lackierung (Stufe-5-Sonderlackierung bleibt ausgenommen)
  function skinDef(fahrzeug, skinId) {
    var liste = SKINS[fahrzeug] || [];
    for (var i = 0; i < liste.length; i++) if (liste[i].id === skinId) return liste[i];
    return null;
  }
  // Paket 8: Karl-Level (XP je Aktion, Lohn-Rabatt) & Helferin Lisa.
  var KARL_XP_SCHWELLEN = [10, 30, 70, 150]; // Aktionen für Level 2, 3, 4, 5
  var LISA_PREIS_CENT = 20000, LISA_LEVEL = 6; // Lisa: 200 € pro 30 Min., ab Spieler-Level 6
  var LISA_DAUER_MS = 30 * 60 * 1000, LISA_MAX_MS = 2 * 60 * 60 * 1000;
  // Paket 9: Wandernder Händler Kalle – mittwochs & samstags (Berlin).
  var KALLE_FESTPREIS_FAKTOR = 2.0; // kauft zum 200-%-Festpreis des Basispreises
  var KALLE_MAX_STUECK = 30; // Kauf-Limit pro Besuchstag
  var KALLE_KOMPOST_PREIS_CENT = 4000, KALLE_KOMPOST_MAX = 5; // 40 €/Stück, max. 5 pro Besuch
  var KALLE_WUNDER_PREIS_CENT = 6000, KALLE_WUNDER_MAX = 3; // Wunderdünger 60 €/Stück, max. 3 pro Besuch
  var WUNDER_GOLD_BONUS = 0.10; // Wunderdünger: +10 Prozentpunkte Gold-Chance
  // Paket 10: Ernte-Rennen – 1× pro Kalendertag, 10 Minuten Echtzeit.
  var RENNEN_DAUER_MS = 10 * 60 * 1000;
  // Paket 11: Hof-Pass – monatliche 10-Stufen-Leiter (Berlin-Kalendermonat).
  var PASS_STUFEN = [
    { schwelle: 15,  art: 'geld',     cent: 10000, text: '100 €' },
    { schwelle: 35,  art: 'geld',     cent: 15000, text: '150 €' },
    { schwelle: 60,  art: 'kompost',  menge: 1, text: '1× Kompost' },
    { schwelle: 90,  art: 'geld',     cent: 25000, text: '250 €' },
    { schwelle: 125, art: 'duengung', menge: 1, text: '1× Gratis-Düngung' },
    { schwelle: 165, art: 'geld',     cent: 40000, text: '400 €' },
    { schwelle: 210, art: 'kompost',  menge: 2, text: '2× Kompost' },
    { schwelle: 260, art: 'geld',     cent: 60000, text: '600 €' },
    { schwelle: 315, art: 'duengung', menge: 2, text: '2× Gratis-Düngung' },
    { schwelle: 375, art: 'goldlack', cent: 100000, text: '🥇 Gold-Lackierung für den Traktor (oder 1.000 €)' }
  ];
  var PASS_PUNKTE = { ernte: 1, auftrag: 5, verkauf: 2, riesen: 5 }; // Verkauf zählt nur über 100 €
  // Paket 12: Hof-Titel aus der Hof-Wertung (reine Anzeige, keine Boni).
  var HOF_TITEL = [
    { min: 0,   emoji: '🌱', name: 'Kleinbauer' },
    { min: 60,  emoji: '🚜', name: 'Bauer' },
    { min: 160, emoji: '🌾', name: 'Gutsbesitzer' },
    { min: 320, emoji: '🏰', name: 'Gutsherr' }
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
    { id: 'baum-1',        name: 'Obstbauer',            beschreibung: 'Pflanze deinen ersten Apfelbaum.',   pruefe: function (s) { return s.felder.some(function (f) { return !!f.baum; }); } },
    { id: 'riesenjaeger',  name: 'Riesenjäger',          beschreibung: 'Ernte deine erste Riesen-Ernte (🌟).', pruefe: function (s) { return (s.statistik.riesenErnten || 0) >= 1; } },
    // v14 (Paket 11): 5 Geheim-Erfolge – in der Liste nur „???“, bis sie fallen.
    { id: 'geheim-gold-markttag', name: 'Goldrausch', beschreibung: 'Verkaufe eine Gold-Ware an einem Markttag.', geheim: true, pruefe: function (s) { return !!(s.geheim && s.geheim['gold-markttag']); } },
    { id: 'geheim-riesen-pech', name: 'Glück im Unglück', beschreibung: 'Ernte eine Riesen-Ernte an einem Pech-Glückstag.', geheim: true, pruefe: function (s) { return !!(s.geheim && s.geheim['riesen-pech']); } },
    { id: 'geheim-mitternacht', name: 'Nachteule', beschreibung: 'Ernte ein Feld zwischen 0 und 1 Uhr nachts ab.', geheim: true, pruefe: function (s) { return !!(s.geheim && s.geheim['ernte-mitternacht']); } },
    { id: 'geheim-bello-serie', name: 'Bellos Glückssträhne', beschreibung: 'Bello bringt an 3 Tagen in Folge einen Fund.', geheim: true, pruefe: function (s) { return !!(s.geheim && s.geheim['bello-serie-3']); } },
    { id: 'geheim-tagesrekord', name: 'Tagesrekord', beschreibung: 'Verdiene an einem einzigen Tag 100.000 € durch Verkäufe.', geheim: true, pruefe: function (s) { return !!((s.geheim && s.geheim.besterTagesVerdienstCent) >= 10000000); } }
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

  // Stunde (0–23), wie sie in Europe/Berlin gerade gilt.
  function berlinStunde(jetzt) {
    try {
      var fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hour12: false });
      var teile = {};
      fmt.formatToParts(new Date(jetzt)).forEach(function (p) { teile[p.type] = p.value; });
      var h = parseInt(teile.hour, 10);
      return isNaN(h) ? new Date(jetzt).getHours() : (h % 24);
    } catch (e) {
      return new Date(jetzt).getHours();
    }
  }
  // Wochentag des Berliner Kalendertags (0 = Sonntag … 6 = Samstag), über das
  // UTC-Datum des Berliner Tages bestimmt (wie bei berlinMontagDatum).
  function berlinWochentag(jetzt) {
    var t = berlinTeile(jetzt);
    return new Date(Date.UTC(t.jahr, t.monat - 1, t.tag)).getUTCDay();
  }

  /* ---------- Runde 3, Paket 1: Glückstag (deterministisches Tagesglück) ---------- */

  // Das Tagesglück steht für den ganzen Berliner Kalendertag fest (Datums-Hash,
  // kein Neu-Würfeln beim Laden, offline-sicher). Verteilung: 15 % Top-Tag,
  // 35 % gut, 35 % normal, 15 % Pech. Pech kippt nur die Zufalls-Chancen.
  function tagesGlueck(jetzt) {
    var datum = berlinDatum(jetzt);
    var rng = samenRng('chantis-glueck-' + datum);
    var wurf = rng();
    var stufe = wurf < 0.15 ? 'top' : (wurf < 0.50 ? 'gut' : (wurf < 0.85 ? 'normal' : 'pech'));
    var def = GLUECK_STUFEN[stufe];
    var spruch = def.sprueche[Math.floor(rng() * def.sprueche.length)];
    return {
      stufe: stufe, datum: datum, name: def.name, emoji: def.emoji, spruch: spruch,
      fundChance: def.fundChance, schaedlingChance: def.schaedlingChance,
      marktFaktor: def.marktFaktor, qualitaetDelta: def.qualitaetDelta
    };
  }

  /* ---------- Runde 3, Paket 3: Regenbogen & Sternschnuppe (nur live) ---------- */

  function ueberraschungSicher(s) {
    if (!s.ueberraschung || typeof s.ueberraschung !== 'object')
      s.ueberraschung = { regenbogenSlot: null, schnuppeNacht: null };
    if (typeof s.ueberraschung.regenbogenSlot === 'undefined') s.ueberraschung.regenbogenSlot = null;
    if (typeof s.ueberraschung.schnuppeNacht === 'undefined') s.ueberraschung.schnuppeNacht = null;
    return s.ueberraschung;
  }

  // Regenbogen: Endet ein Regen-Wetterfenster, erscheint im Folge-Slot mit
  // 40 % Chance ein Regenbogen (deterministisch je Slot). Er bleibt für diesen
  // Slot (bis zum nächsten Wetterwechsel, max. ein Fenster) und ist 1× abholbar.
  function regenbogenInfo(jetzt) {
    var slot = Math.floor(jetzt / WETTER_SLOT_MS);
    if (wetterFuerSlot(slot - 1).id !== 'regen') return { aktiv: false };
    var rng = samenRng('regenbogen-' + slot);
    if (rng() >= 0.4) return { aktiv: false };
    var betragCent = (25 + Math.floor(rng() * 51)) * 100; // 25–75 €
    return { aktiv: true, slot: slot, betragCent: betragCent, endeAm: (slot + 1) * WETTER_SLOT_MS };
  }

  function regenbogenAbholen(s, jetzt) {
    var info = regenbogenInfo(jetzt);
    if (!info.aktiv) return { ok: false, fehler: 'Gerade ist kein Regenbogen über dem Hof.' };
    var u = ueberraschungSicher(s);
    if (u.regenbogenSlot === info.slot) return { ok: false, fehler: 'Den Schatz an diesem Regenbogen hast du schon geholt.' };
    u.regenbogenSlot = info.slot;
    s.geldCent += info.betragCent;
    return { ok: true, betragCent: info.betragCent };
  }

  // Schlüssel der laufenden Nacht (21–6 Uhr): Abends zählt das Datum von heute,
  // nach Mitternacht das von gestern – so gilt „1× pro Nacht“ über Mitternacht.
  function nachtSchluessel(jetzt) {
    return berlinStunde(jetzt) < 12 ? berlinDatum(jetzt - 6 * 60 * 60 * 1000) : berlinDatum(jetzt);
  }

  // Sternschnuppe: Nachts (21–6 Uhr Berlin) ist in manchen 5-Minuten-Slots eine
  // Sternschnuppe sichtbar (deterministisch je Slot). Antippen gibt +20 XP,
  // höchstens 1× pro Nacht. Läuft nur live – offline wird nichts nachgeholt.
  function sternschnuppeInfo(jetzt) {
    var stunde = berlinStunde(jetzt);
    if (!(stunde >= 21 || stunde < 6)) return { aktiv: false };
    var slot = Math.floor(jetzt / WETTER_SLOT_MS);
    var rng = samenRng('schnuppe-' + slot);
    return { aktiv: rng() < 0.3, slot: slot };
  }

  function sternschnuppeAbholen(s, jetzt) {
    var info = sternschnuppeInfo(jetzt);
    if (!info.aktiv) return { ok: false, fehler: 'Gerade ist keine Sternschnuppe zu sehen.' };
    var u = ueberraschungSicher(s);
    var schluessel = nachtSchluessel(jetzt);
    if (u.schnuppeNacht === schluessel) return { ok: false, fehler: 'Deinen Wunsch für diese Nacht hast du schon frei.' };
    u.schnuppeNacht = schluessel;
    s.xp += 20;
    return { ok: true, xp: 20 };
  }

  /* ---------- Neues Spiel ---------- */

  function neuesFeld(id) {
    return {
      id: id, zustand: 'brach', pflanze: null,
      fortschrittMs: 0, gesamtMs: 0,
      geduengt: false, bewaessert: false, nachwuchs: false, befall: false,
      duengerArt: null, // Runde 3: null | 'normal' | 'kompost' | 'wunder' (für Qualitäts-/Riesen-Chancen)
      riesig: false, // Runde 3: Riesen-Ernte (Ertrag ×3), wird beim Erntereif-Werden bestimmt
      baum: null, // Welle 3: { gepflanztAm, naechsteAm, reif } – dauerhaftes Apfelbaum-Feld
      reben: null, // Runde 2: { gepflanztAm, naechsteAm, reif } – dauerhaftes Weinreben-Feld
      gewaechshaus: false, // Welle 3: Gewächshaus-Upgrade (dauerhaft)
      boden: 1, // v14 (Paket 6): Bodenqualität Stufe 1–5 (+4 % Ertrag je Stufe über 1)
      automatik: { an: false, pflanze: null, pause: null }, // v14 (Paket 1): Feld-Automatik
      letztePflanze: null, // v14: zuletzt angebaute Pflanze (Standard für die Automatik)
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
    var lagerSilber = {}, lagerGold = {}, qualitaetRest = {};
    ROHWAREN_IDS.forEach(function (id) { lagerSilber[id] = 0; lagerGold[id] = 0; qualitaetRest[id] = { gold: 0, silber: 0 }; });
    var faktoren = {}, trends = {};
    ALLE_WAREN_IDS.forEach(function (id) { faktoren[id] = 1.0; trends[id] = 0; });
    return {
      version: 1,
      geldCent: STARTGELD_CENT,
      xp: 0,
      felderBesitz: 3,
      felder: felder,
      lager: lager,
      lagerSilber: lagerSilber, // Runde 3: Qualitäts-Bestände (nur Rohwaren)
      lagerGold: lagerGold,
      qualitaetRest: qualitaetRest, // Bruchteil-Übertrag der Qualitäts-Verteilung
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
      funde: { naechstesSaenGratis: false, naechsterVerkaufBonus: false, wunderduenger: 0 }, // Welle 3: aktive Fund-Boni; Runde 3: Wunderdünger-Vorrat (Händler Kalle)
      kompost: { gekauft: false, lager: 0, laeuftBis: 0, ware: null }, // Runde 2: Kompost-Tonne
      helfer: { aktivBis: 0, karlAktionen: 0, rolle: null }, // Runde 2: Erntehelfer Karl; Runde 3: Karl-XP; v14: Rolle (Paket 2)
      lisa: { aktivBis: 0, rolle: null }, // Runde 3: Helferin Lisa; v14: Rolle (Paket 2)
      tom: { aktivBis: 0 }, // v14 (Paket 2): Azubi Tom (nur Honig/Eier + Blattläuse)
      forschung: { ertrag: 0, tempo: 0, handel: 0, automatik: 0 }, // v14 (Paket 5): Hof-Labor
      geraete: { schneidwerk: false, frontlader: false, drillmaschine: false }, // v14 (Paket 8): Anbaugeräte
      offlineStufe: 1, // v14 (Paket 4): Offline-Cap-Stufe (1 = 8 Std., 2 = 12 Std., 3 = 24 Std.)
      autoVerkauf: {}, // v14 (Paket 3): wareId -> Schwellen-Faktor (0 = aus)
      betriebe: neueBetriebe(), // v15: Hof-Betriebe (Adventure-Capitalist-System, eigene Schicht)
      tagesVerdienst: { datum: null, cent: 0 }, // v14 (Paket 15): Verkäufe heute (Berliner Tag)
      meilensteine: { bezahlt: {} }, // v14 (Paket 11): ausgezahlte Meilensteine
      freischaltungen: null, // v14 (Paket 10): gemerkte Freischaltungen (null = Basis noch nicht übernommen)
      geheim: {}, // v14 (Paket 11): interne Zähler/Flags der Geheim-Erfolge
      prestige: { generation: 0 }, // v14 (Paket 12): Hof-Übergaben
      prestigeErfolge: {}, // v14 (Paket 12): über die Übergabe gerettete Erfolge
      bello: { gekauft: false, naechsterFundAm: 0, letzterFundTag: null, streicheln: 0 }, // Runde 3: Hofhund
      deko: { zaun: false, blumen: false, scheuche: false, schild: false, brunnen: false, windrad: false }, // Runde 3: nur Optik
      skins: { // Runde 3: Fahrzeug-Lackierungen (Stufe-5-Sonderlackierung hat immer Vorrang)
        traktor: { gekauft: { standard: true }, aktiv: 'standard' },
        drescher: { gekauft: { standard: true }, aktiv: 'standard' },
        goldFrei: false // Gold-Lackierung über den Hof-Pass (Stufe 10) freigeschaltet
      },
      kalle: { datum: null, ware: null, verkauft: 0, kompostGekauft: 0, wunderGekauft: 0 }, // Runde 3: Händler-Kontingente je Besuchstag
      rennen: { datum: null, aktiv: null, fortschritt: 0 }, // Runde 3: Ernte-Rennen (datum = Tag des letzten Versuchs)
      warteschlangen: { pfluegen: [], saeen: [] }, // v11: Sammel-Aktionen – pfluegen: [feldId], saeen: [{ feldId, pflanze }]
      hofpass: { monat: null, punkte: 0, stufen: {} }, // Runde 3: Monats-Leiter, stufen = { stufeNr: true } abgeholt
      ueberraschung: { regenbogenSlot: null, schnuppeNacht: null }, // Runde 3: abgeholte Live-Überraschungen
      rekorde: { // Runde 3: zählen erst ab v10 (ältere Daten haben keine Datums-Werte)
        groessteErnte: { wert: 0, datum: null },
        wertvollsterVerkauf: { wert: 0, datum: null },
        schnellsterAufstiegSek: null, schnellsterAufstiegDatum: null,
        meisteAuftraegeWoche: { wert: 0, woche: null },
        groessteRiesenErnte: { wert: 0, datum: null },
        letztesLevel: null, letzterAufstiegAm: 0, auftragWoche: { woche: null, anzahl: 0 }
      },
      geschenk: { tagIndex: 0, letztesAbholDatum: null, gratisDuengungen: 0 }, // Runde 2: Tagesgeschenk
      ziele: { woche: null, liste: [] }, // Runde 2: Wochen-Ziele (werden zeitgesteuert erzeugt)
      album: { gesammelt: {}, komplettBonus: false }, // Runde 2: Sammel-Album
      einstellungen: { ton: true, vibration: true, grafik: 'auto', animationenReduziert: false, autoNachsaat: { modus: 'gleiche', pflanze: null }, theme: 'nacht', zielLeiste: true, startkarte: true }, // Runde 2: Sound & Vibration; v12: Grafik-Modus + Animationen reduzieren; v13: Auto-Nachsaat-Auswahl; v14: Theme + Leisten-Schalter
      einfuehrung: { aktiv: true, schritt: 0, ohneBelohnung: false, abgeschlossen: false, willkommenGezeigt: false }, // v12: Onboarding – nur frische Spielstände starten aktiv
      marktAnsicht: { sortierung: 'standard', nurBestand: false }, // Runde 2: Markt-Komfort
      statistik: { ernten: 0, verdientGesamtCent: 0, groessterVerkaufCent: 0, spielzeitSek: 0, verkaeufe: 0, auftraegeErfuellt: 0, schaetze: 0, honigVerkauft: 0, erntenStueck: 0, verkauftStueck: 0, geerntetProWare: {}, riesenErnten: 0, belloFunde: 0, rennenGewonnen: 0, saeungen: 0, pfluegungen: 0 },
      erstelltAm: jetzt,
      zuletztAktualisiert: jetzt,
      zuletztGespeichert: jetzt
    };
  }

  /* ---------- Hilfen ---------- */

  function felderAnzahl(s) { return s.felderBesitz; }
  function siloKapazitaet(s) { return SILO_STUFEN[s.siloStufe - 1].kapazitaet; }

  /* ---------- Runde 3, Paket 2: Qualitäts-Bestände (Silber & Gold) ---------- */

  function qualitaetSicher(s) {
    if (!s.lagerSilber || typeof s.lagerSilber !== 'object') s.lagerSilber = {};
    if (!s.lagerGold || typeof s.lagerGold !== 'object') s.lagerGold = {};
    if (!s.qualitaetRest || typeof s.qualitaetRest !== 'object') s.qualitaetRest = {};
    ROHWAREN_IDS.forEach(function (id) {
      if (typeof s.lagerSilber[id] !== 'number') s.lagerSilber[id] = 0;
      if (typeof s.lagerGold[id] !== 'number') s.lagerGold[id] = 0;
      if (!s.qualitaetRest[id] || typeof s.qualitaetRest[id] !== 'object') s.qualitaetRest[id] = { gold: 0, silber: 0 };
      if (typeof s.qualitaetRest[id].gold !== 'number') s.qualitaetRest[id].gold = 0;
      if (typeof s.qualitaetRest[id].silber !== 'number') s.qualitaetRest[id].silber = 0;
    });
    return s;
  }
  function istRohware(wareId) { return ROHWAREN_IDS.indexOf(wareId) >= 0; }
  // Bestand einer Ware in einer Qualität ('normal' | 'silber' | 'gold').
  function qualitaetBestand(s, wareId, qualitaet) {
    qualitaetSicher(s);
    if (qualitaet === 'silber') return s.lagerSilber[wareId] || 0;
    if (qualitaet === 'gold') return s.lagerGold[wareId] || 0;
    return s.lager[wareId] || 0;
  }
  // Gesamtbestand einer Ware über alle Qualitäten (für Aufträge, Silo, Badges).
  function lagerGesamt(s, wareId) {
    return (s.lager[wareId] || 0) + qualitaetBestand(s, wareId, 'silber') + qualitaetBestand(s, wareId, 'gold');
  }
  // Zieht eine Menge von einer Ware ab – immer zuerst Normal, dann Silber,
  // dann Gold (Verarbeitung & Kompost vernichten so die Qualität ehrlich,
  // und Aufträge liefern die wertvollen Stücke erst, wenn es sein muss).
  function wareVerbrauchen(s, wareId, menge) {
    qualitaetSicher(s);
    var rest = menge, benutzt = { normal: 0, silber: 0, gold: 0 };
    var n = Math.min(rest, s.lager[wareId] || 0);
    s.lager[wareId] -= n; benutzt.normal = n; rest -= n;
    if (rest > 0 && istRohware(wareId)) {
      var si = Math.min(rest, s.lagerSilber[wareId] || 0);
      s.lagerSilber[wareId] -= si; benutzt.silber = si; rest -= si;
      if (rest > 0) {
        var go = Math.min(rest, s.lagerGold[wareId] || 0);
        s.lagerGold[wareId] -= go; benutzt.gold = go; rest -= go;
      }
    }
    return benutzt;
  }

  // Gold-Chance einer Ernte (0–1): 1 % + 1 % je Spieler-Level (Basis max. 11 %),
  // +5 Prozentpunkte gedüngt, +8 mit Kompost, +15 mit Wunderdünger (+5 Düngung
  // und +10 Wunder-Bonus), +2/+4 durch den Präzisions-Drescher Stufe 4/5 und
  // ±2 Prozentpunkte durch das Tagesglück. Für Baum-/Reben-Ernten (feld = null)
  // zählen nur Level und Tagesglück (kein Dünger, kein Drescher im Spiel).
  function goldChance(s, f, jetzt) {
    var chance = Math.min(0.11, 0.01 + 0.01 * levelFuerXp(s.xp).level);
    if (f) {
      if (f.duengerArt === 'kompost') chance += 0.08;
      else if (f.duengerArt === 'wunder') chance += 0.05 + WUNDER_GOLD_BONUS;
      else if (f.geduengt) chance += 0.05;
      var dstufe = s.maschinen.maehdrescher;
      if (dstufe === 4) chance += 0.02;
      else if (dstufe >= 5) chance += 0.04;
    }
    chance += tagesGlueck(jetzt).qualitaetDelta;
    return Math.max(0, chance);
  }
  // Silber-Chance = 3× Gold-Chance, gedeckelt auf 33 %.
  function silberChance(gold) { return Math.min(0.33, 3 * gold); }

  // Verteilt eine Erntemenge auf die Qualitäten. Bewusst KEIN Zufalls-Wurf pro
  // Stück, sondern eine faire Verteilung mit Bruchteil-Übertrag: Die Bruchteile
  // sammeln sich je Ware an (qualitaetRest), bis ein ganzes Silber-/Gold-Stück
  // zusammen ist. So gelten die Chancen im Erwartungswert exakt, kleine
  // Chancen zahlen sich regelmäßig aus – und kein Zufalls-Stub wird gestört.
  function qualitaetVerteilen(s, wareId, menge, goldCh, silberCh) {
    qualitaetSicher(s);
    var rest = s.qualitaetRest[wareId];
    var goldRoh = menge * goldCh + rest.gold;
    var gold = Math.floor(goldRoh);
    rest.gold = goldRoh - gold;
    var silberRoh = menge * silberCh + rest.silber;
    var silber = Math.floor(silberRoh);
    rest.silber = silberRoh - silber;
    if (gold + silber > menge) silber = Math.max(0, menge - gold); // Deckel: nie mehr Stücke als geerntet
    return { normal: menge - gold - silber, silber: silber, gold: gold };
  }

  function siloBestand(s) {
    var n = 0;
    ALLE_WAREN_IDS.forEach(function (id) { n += lagerGesamt(s, id); });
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
    basis *= bodenFaktor(f); // v14 (Paket 6): Bodenqualität +4 % je Stufe über 1
    basis *= ertragFaktor(s); // v14 (Paket 5): Forschung „Ertrag“ +5 % je Stufe
    if (f.riesig) basis *= RIESEN_FAKTOR; // Riesen-Ernte (Runde 3): Ertrag ×3
    return Math.max(1, Math.round(basis));
  }

  // Ernte-Vorschau (Paket 4): zerlegt den erwarteten Ertrag in seine Teile,
  // damit das Feld-Menü Basis, Boni/Mali und das Endergebnis zeigen kann.
  function ertragVorschau(s, f) {
    if (!f.pflanze) return null;
    var p = PFLANZEN[f.pflanze];
    var goldCh = goldChance(s, f, s.zuletztAktualisiert || 0);
    return {
      basisStueck: p.ertrag * (f.nachwuchs ? (p.nachwuchsFaktor || 1) : 1),
      geduengt: !!f.geduengt,
      befall: !!f.befall,
      verlustProzent: Math.round(drescherDaten(s).verlust * 100),
      bonusProzent: Math.round((drescherDaten(s).ertragBonus || 0) * 100),
      riesig: !!f.riesig, // Runde 3: Riesen-Ernte (Ertrag ×3) – Vorschau zeigt Chancen, nicht das Ergebnis
      bodenStufe: bodenStufe(f), // v14 (Paket 6): Boden-Stufe des Felds
      bodenProzent: Math.round((bodenFaktor(f) - 1) * 100), // v14: Boden-Bonus in %
      forschungProzent: Math.round((ertragFaktor(s) - 1) * 100), // v14 (Paket 5): Forschungs-Ertrag in %
      goldChanceProzent: Math.round(goldCh * 1000) / 10,
      silberChanceProzent: Math.round(silberChance(goldCh) * 1000) / 10,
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
    preis *= tagesGlueck(jetzt).marktFaktor; // Runde 3: am Top-Glückstag +5 % auf ALLE Marktpreise
    preis *= handelFaktor(s); // v14 (Paket 5): Forschung „Handel“ +3 % je Stufe
    preis *= generationFaktor(s); // v14 (Paket 12): Generationen-Bonus +2 % je Übergabe (max. +20 %)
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
    var menge = erwarteterErtrag(s, f); // enthält bei Riesen-Ernte schon den ×3-Faktor
    if (optionen.automatik && f.riesig) menge = Math.max(1, Math.round(menge / RIESEN_FAKTOR)); // v14: Automatik ohne Riesen-Bonus
    var warNachwuchs = f.nachwuchs;
    // v14 (Paket 1): Automatik-Ernten geben KEINE Riesen-Ernte (Handarbeit-Bonus)
    var warRiesig = !!f.riesig && !optionen.automatik;
    // v14 (Paket 11): Geheim-Erfolge aus echten Ernten ableiten
    if (optionen.automatik !== true) {
      if (warRiesig && tagesGlueck(zeitpunkt).stufe === 'pech') geheimSetzen(s, 'riesen-pech');
      if (berlinStunde(zeitpunkt) === 0) geheimSetzen(s, 'ernte-mitternacht');
    }
    f.befall = false; // Mit der Ernte ist der Befall vorbei (kein neuer Wurf für den Nachwuchs)
    f.riesig = false;
    s.xp += menge; // XP je Ernte = Ertrag des Felds
    s.statistik.ernten += 1;
    ernteZaehlen(s, pflanzeId, menge);
    // Zufalls-Fund (Welle 3, Paket 14): Chance je nach Tagesglück (Runde 3,
    // Paket 1) bei eigener Feld-Ernte – auch bei der Nachwuchs-Ernte. Bei
    // Äpfeln/Trauben gibt es keine Funde. WICHTIG: Der Fund-Wurf bleibt der
    // erste rng-Verbraucher hier (Tests steuern ihn gezielt).
    var fundGetroffen = false;
    if (optionen.mitFund && rng() < tagesGlueck(zeitpunkt).fundChance) fundGetroffen = true;
    // Qualitäts-Verteilung (Runde 3, Paket 2): faire Verteilung mit Übertrag,
    // ganz ohne rng – Karl erntet mit denselben Regeln (nur Funde bleiben ihm
    // verwehrt). Die Stücke landen getrennt in Normal/Silber/Gold.
    var verteilung = { normal: menge, silber: 0, gold: 0 };
    if (istRohware(pflanzeId)) {
      var goldCh = goldChance(s, f, zeitpunkt);
      verteilung = qualitaetVerteilen(s, pflanzeId, menge, goldCh, silberChance(goldCh));
    }
    s.lager[pflanzeId] = (s.lager[pflanzeId] || 0) + verteilung.normal;
    if (verteilung.silber) s.lagerSilber[pflanzeId] = (s.lagerSilber[pflanzeId] || 0) + verteilung.silber;
    if (verteilung.gold) s.lagerGold[pflanzeId] = (s.lagerGold[pflanzeId] || 0) + verteilung.gold;
    ereignisse.push({ typ: 'geerntet', feldId: f.id, pflanze: pflanzeId, menge: menge, helfer: !!optionen.helfer, qualitaet: verteilung, riesig: warRiesig });
    albumSammeln(s, pflanzeId, ereignisse); // Album zählt die Ware – egal in welcher Qualität
    passPunkteGeben(s, PASS_PUNKTE.ernte, zeitpunkt); // Hof-Pass: +1 je Ernte
    if (f.riesig && optionen.automatik) {
      // Automatik hat die Riesen-Pflanze normal geerntet – der ×3-Bonus und
      // die Riesen-Statistik gelten nicht (Leitplanke: Handarbeit bleibt wertvoller).
    } else if (warRiesig) {
      s.statistik.riesenErnten = (s.statistik.riesenErnten || 0) + 1;
      passPunkteGeben(s, PASS_PUNKTE.riesen, zeitpunkt); // Hof-Pass: +5 für die Riesen-Ernte
      rekordeSetzen(s, 'groessteRiesenErnte', menge, zeitpunkt);
      ereignisse.push({ typ: 'riesen-ernte', feldId: f.id, pflanze: pflanzeId, menge: menge });
    }
    rekordeSetzen(s, 'groessteErnte', menge, zeitpunkt);
    // Ernte-Rennen (Runde 3, Paket 10): zählen nur eigene Ernten (Handarbeit
    // und Sammel-Ernte) – Karl und Lisa zählen NICHT mit.
    if (!optionen.helfer) rennenErnteZaehlen(s, menge, zeitpunkt, ereignisse);
    if (fundGetroffen) {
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
      f.gesamtMs = Math.round(p.nachwuchsMs * tempoFaktor(s)); // v14 (Paket 5): Forschungs-Tempo
      f.geduengt = false;
      f.duengerArt = null;
      f.nachwuchs = true;
      return;
    }
    f.zustand = 'brach';
    f.pflanze = null;
    f.fortschrittMs = 0;
    f.gesamtMs = 0;
    f.geduengt = false;
    f.duengerArt = null;
    f.nachwuchs = false;
    // Auto-Nachsaat (Sämaschine ab Stufe 3): Standard ist „gleiche Pflanze
    // erneut säen, wenn bezahlbar" (bisheriges Verhalten). In den Einstellungen
    // kann stattdessen eine feste Wunsch-Pflanze gewählt werden (v13) – sie
    // wird dann unabhängig von der vorherigen Pflanze nachgesät. Ist die
    // Wunsch-Pflanze zum Auslöse-Zeitpunkt per Level (noch) gesperrt oder
    // nicht bezahlbar, fällt die Nachsaat ehrlich auf die bisherige Pflanze
    // zurück (mit Ereignis-Meldung); ist auch die nicht bezahlbar, gibt es
    // keine Nachsaat und das Feld bleibt brach – wie bisher. Die Wunsch-
    // Einstellung selbst bleibt gespeichert und gilt wieder, sobald
    // Level/Geld passen.
    // Die Präzisions-Saat (Stufe 5) macht auch die Nachsaat 25 % günstiger.
    if (saeDaten(s).autoNachsaat && pflanzeId && !optionen.automatik) {
      var wunsch = autoNachsaatInfo(s);
      var zielPflanze = pflanzeId;
      var fallbackGrund = null;
      if (wunsch.modus === 'fest' && wunsch.pflanze && wunsch.pflanze !== pflanzeId) {
        if (levelFuerXp(s.xp).level < PFLANZEN[wunsch.pflanze].level) fallbackGrund = 'level';
        else if (s.geldCent < saatKostenCent(s, wunsch.pflanze)) fallbackGrund = 'geld';
        else zielPflanze = wunsch.pflanze;
      }
      if (s.geldCent >= saatKostenCent(s, zielPflanze)) {
        s.geldCent -= saatKostenCent(s, zielPflanze);
        f.zustand = 'gepfluegt';
        f.aktion = { typ: 'saeen', start: zeitpunkt, ende: zeitpunkt + Math.round(saeDaten(s).saeenMs * tempoFaktor(s)), pflanze: zielPflanze };
        ereignisse.push({ typ: 'auto-nachsaat', feldId: f.id, pflanze: zielPflanze });
        if (fallbackGrund) {
          ereignisse.push({ typ: 'auto-nachsaat-fallback', feldId: f.id, wunsch: wunsch.pflanze, pflanze: zielPflanze, grund: fallbackGrund });
        }
      }
    }
  }

  function aktionAbschliessen(s, f, ereignisse, rng) {
    rng = rng || Math.random;
    var aktion = f.aktion;
    var ende = aktion.ende;
    f.aktion = null;
    if (aktion.typ === 'pfluegen') {
      f.zustand = 'gepfluegt';
      s.statistik.pfluegungen = (s.statistik.pfluegungen || 0) + 1; // v12: Onboarding-Zähler
      ereignisse.push({ typ: 'gepfluegt', feldId: f.id });
    } else if (aktion.typ === 'saeen') {
      f.zustand = 'wachsend';
      f.pflanze = aktion.pflanze;
      f.letztePflanze = aktion.pflanze; // v14: für die Feld-Automatik merken
      f.fortschrittMs = 0;
      f.gesamtMs = Math.round(PFLANZEN[aktion.pflanze].wachstumMs * tempoFaktor(s)); // v14 (Paket 5): Forschungs-Tempo
      f.geduengt = false;
      f.duengerArt = null;
      f.nachwuchs = false;
      // Schädlings-Ereignis: Beim Übergang in „wachsend“ (nach dem Säen) kann das
      // Feld von Blattläusen befallen werden (Ertrag −30 %, bis es behandelt wird).
      // Die Chance richtet sich nach dem Tagesglück (Runde 3, Paket 1).
      f.befall = rng() < tagesGlueck(ende).schaedlingChance;
      s.statistik.saeungen = (s.statistik.saeungen || 0) + 1; // v12: Onboarding-Zähler
      ereignisse.push({ typ: 'gesaet', feldId: f.id, pflanze: aktion.pflanze });
      if (f.befall) ereignisse.push({ typ: 'befall', feldId: f.id, pflanze: aktion.pflanze });
    } else if (aktion.typ === 'ernten') {
      // v14 (Paket 1): Automatik-Ernten lösen keine Funde aus und bekommen
      // keine Riesen-Ernte – das bleibt der Handarbeit vorbehalten.
      ernteAusfuehren(s, f, ereignisse, { mitFund: !aktion.automatik, automatik: !!aktion.automatik, rng: rng, zeitpunkt: ende });
    }
  }

  // Verarbeitet alle fälligen Aktionen (chronologisch) und lässt Pflanzen wachsen.
  // Offline-Zeit (dt > 10 Min.) wächst neutral (Wetterfaktor 1,0), gedeckelt durch den Aufrufer.
  function aktualisiere(s, jetzt, rng) {
    var ereignisse = [];
    rng = rng || Math.random;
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
      if (naechstes) {
        var endeZeit = naechstes.aktion.ende;
        aktionAbschliessen(s, naechstes, ereignisse, rng);
        // v11: Frei gewordene Maschinen-Plätze sofort aus den Warteschlangen
        // der Sammel-Aktionen füllen – Startzeit = Ende des Vorgängers, damit
        // sich die Kette auch offline zeitlich korrekt abarbeitet.
        warteschlangenVerarbeiten(s, endeZeit, ereignisse);
        laeuft = true;
      }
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
          // Riesen-Ernte (Runde 3, Paket 4): Beim Erntereif-Werden steht fest,
          // ob diese Ernte eine Riesen-Ernte wird (Ertrag ×3). Chance 1 %,
          // gedüngt 3 %, mit Kompost 4 %. Gilt nicht für den Tomaten-Nachwuchs
          // (der startet schon als „wachsend“ und läuft hier nicht durch).
          var riesenChance = f.duengerArt === 'kompost' ? RIESEN_CHANCE_KOMPOST
            : (f.geduengt ? RIESEN_CHANCE_GEDUENGT : RIESEN_CHANCE_NORMAL);
          f.riesig = rng() < riesenChance;
          ereignisse.push({ typ: 'erntereif', feldId: f.id, pflanze: f.pflanze });
          if (f.riesig) ereignisse.push({ typ: 'riesen-wuchs', feldId: f.id, pflanze: f.pflanze });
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

    // Helferin Lisa (Runde 3, Paket 8): gleiche Aktiv-Regel wie Karl – sie
    // sammelt nur Bienen/Hühner ein und holt fertige Verarbeitung ab.
    if (lisaSicher(s).aktivBis > startAktualisiert) lisaArbeiten(s, jetzt, ereignisse);

    // Azubi Tom (v14, Paket 2): gleiche Aktiv-Regel – nur Honig/Eier + Blattläuse.
    if (tomSicher(s).aktivBis > startAktualisiert) tomArbeiten(s, jetzt, ereignisse);

    // v14 Autoplay (Pakete 1+3): Feld-Automatik-Schleifen, Auto-Verkauf und
    // Auto-Verarbeitung laufen zeitstempelbasiert im selben Tick – also auch
    // im Offline-Nachholen (im Rahmen des Offline-Caps).
    automatikVerarbeiten(s, jetzt, ereignisse, rng);
    autoVerarbeitungPruefen(s, jetzt, ereignisse);
    autoVerkaufPruefen(s, jetzt, ereignisse);

    // v15: Hof-Betriebe – Zyklen abschließen und (mit Leiter) automatisch neu
    // starten. Läuft im selben Tick wie alles andere, also auch offline.
    betriebeVerarbeiten(s, jetzt, ereignisse);

    // Hofhund Bello (Runde 3, Paket 5): Fund-Prüfung (max. 1 Fund pro Tag).
    belloPruefen(s, jetzt, rng, ereignisse);

    // Ernte-Rennen (Runde 3, Paket 10): abgelaufenes Rennen ehrlich beenden.
    var renn = rennenSicher(s);
    if (renn.aktiv && jetzt - renn.aktiv.startAm > RENNEN_DAUER_MS) {
      ereignisse.push({ typ: 'rennen-vorbei', ziel: renn.aktiv.ziel });
      renn.aktiv = null;
    }

    // Rekord-Tafel (Runde 3, Paket 12): Level-Aufstiege für den Zeit-Rekord merken
    levelRekordPruefen(s, jetzt);

    // Aufträge pflegen: abgelaufene ersetzen, auf 2 aktive auffüllen (zeitgesteuert)
    auftraegePflegen(s, jetzt, rng);

    // Wochen-Ziele (Paket 12a): Wochenwechsel erkennen + erfüllte Ziele auszahlen
    var zielEreignisse = zieleAktualisieren(s, jetzt);
    for (var zi = 0; zi < zielEreignisse.length; zi++) ereignisse.push(zielEreignisse[zi]);

    // v11: Warteschlangen der Sammel-Aktionen auch ohne Aktions-Abschluss in
    // diesem Tick bedienen (z. B. nach dem Laden eines Spielstands, in dem
    // ein Platz frei ist, oder wenn ein Eintrag ungültig wurde).
    warteschlangenVerarbeiten(s, jetzt, ereignisse);

    aktualisiereMarkt(s, jetzt);
    s.zuletztAktualisiert = jetzt;
    return ereignisse;
  }

  // Offline-Fortschritt beim Öffnen: vergangene Zeit nachholen, Cap je nach
  // Offline-Stufe (v14, Paket 4): 8 / 12 / 24 Stunden.
  function offlineFortschritt(s, jetzt) {
    var cap = offlineCapMs(s);
    var vergangen = jetzt - (s.zuletztGespeichert || s.zuletztAktualisiert);
    if (vergangen < 60 * 1000) { aktualisiere(s, jetzt); return { ms: Math.max(0, vergangen), gedeckelt: false, ereignisse: [], bericht: offlineBerichtBauen([], Math.max(0, vergangen), false, 0, 0) }; }
    // v15: Leiter-Linien, die beim Schließen noch nicht angelaufen waren,
    // gelten als seit dem letzten Speichern laufend – der Leiter arbeitet
    // ja weiter. So holt die Zeitstempel-Kette die ganze Abwesenheit nach.
    betriebeSicher(s);
    BETRIEBE_IDS.forEach(function (bid) {
      var z = s.betriebe.linien[bid];
      if (z && z.leiter && z.anlagen > 0 && z.laeuftSeit <= 0) z.laeuftSeit = (s.zuletztGespeichert || s.zuletztAktualisiert);
    });
    var geldVorher = s.geldCent;
    var verdientVorher = s.statistik.verdientGesamtCent || 0;
    var gedeckelt = vergangen > cap;
    var ziel = gedeckelt ? (s.zuletztGespeichert + cap) : jetzt;
    // v15: Während des Offline-Nachholens gilt der Betriebs-Offline-Bonus
    // (Upgrade „Rund-um-die-Uhr-Hof“) – Flag nur für diesen einen Aufruf.
    betriebeOfflineBonusAktiv = true;
    var ereignisse = aktualisiere(s, ziel);
    betriebeOfflineBonusAktiv = false;
    if (gedeckelt) {
      // Restzeit verfällt ehrlich: Zeitstempel auf jetzt setzen, ohne Wachstum dafür
      s.zuletztAktualisiert = jetzt;
      s.felder.forEach(function (f) {
        if (f.aktion && f.aktion.start < ziel) { /* laufende Aktion läuft ab jetzt normal weiter */ }
      });
    }
    var ms = Math.min(vergangen, cap);
    return { ms: ms, gedeckelt: gedeckelt, ereignisse: ereignisse,
      bericht: offlineBerichtBauen(ereignisse, ms, gedeckelt, s.geldCent - geldVorher, (s.statistik.verdientGesamtCent || 0) - verdientVorher) };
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
    // Aufträge zählen die Gesamtmenge über alle Qualitäten (Runde 3, Paket 2).
    // Geliefert wird zuerst Normal, dann Silber, dann Gold (wareVerbrauchen).
    if (lagerGesamt(s, a.pflanze) < a.menge)
      return { ok: false, fehler: 'Nicht genug ' + PFLANZEN[a.pflanze].name + ' im Silo (du hast ' + lagerGesamt(s, a.pflanze) + ' von ' + a.menge + ').' };
    var b = auftragBelohnung(s, a, jetzt);
    wareVerbrauchen(s, a.pflanze, a.menge);
    s.geldCent += b.belohnungCent;
    s.xp += b.xp;
    s.statistik.auftraegeErfuellt = (s.statistik.auftraegeErfuellt || 0) + 1;
    passPunkteGeben(s, PASS_PUNKTE.auftrag, jetzt); // Hof-Pass: +5 je erfülltem Auftrag
    auftragWocheZaehlen(s, jetzt); // Rekord: meiste Aufträge in einer Woche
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
    produktionSchritt(s.bienen, dt, bienenIntervallMs(s), bienenMax(s));
    produktionSchritt(s.huehner, dt, huehnerIntervallMs(s), huehnerMax(s));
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
      s.funde = { naechstesSaenGratis: false, naechsterVerkaufBonus: false, wunderduenger: 0 };
    if (typeof s.funde.naechstesSaenGratis !== 'boolean') s.funde.naechstesSaenGratis = false;
    if (typeof s.funde.naechsterVerkaufBonus !== 'boolean') s.funde.naechsterVerkaufBonus = false;
    if (typeof s.funde.wunderduenger !== 'number') s.funde.wunderduenger = 0;
    return s.funde;
  }

  // Sound-/Vibrations-Einstellungen (Paket 5) – Standard: beides an.
  // v12: dazu Grafik-Modus ('auto' | '3d' | '2d') und „Animationen reduzieren“.
  // v13: dazu die Auto-Nachsaat-Auswahl { modus: 'gleiche' | 'fest', pflanze }.
  function einstellungenSicher(s) {
    if (!s.einstellungen || typeof s.einstellungen !== 'object')
      s.einstellungen = { ton: true, vibration: true, grafik: 'auto', animationenReduziert: false, autoNachsaat: { modus: 'gleiche', pflanze: null } };
    if (typeof s.einstellungen.ton !== 'boolean') s.einstellungen.ton = true;
    if (typeof s.einstellungen.vibration !== 'boolean') s.einstellungen.vibration = true;
    if (['auto', '3d', '2d'].indexOf(s.einstellungen.grafik) < 0) s.einstellungen.grafik = 'auto';
    if (typeof s.einstellungen.animationenReduziert !== 'boolean') s.einstellungen.animationenReduziert = false;
    if (['nacht', 'tag'].indexOf(s.einstellungen.theme) < 0) s.einstellungen.theme = 'nacht'; // v14 (Paket 15)
    if (typeof s.einstellungen.zielLeiste !== 'boolean') s.einstellungen.zielLeiste = true; // v14 (Paket 9)
    if (typeof s.einstellungen.startkarte !== 'boolean') s.einstellungen.startkarte = true; // v14 (Paket 15)
    autoNachsaatNormalisieren(s.einstellungen);
    return s.einstellungen;
  }

  // v13: Auto-Nachsaat-Auswahl normalisieren. Standard ist „gleiche" (die
  // bisherige Pflanze wird nachgesät). „fest" braucht eine gültige Pflanzen-ID –
  // ohne sie fällt der Modus ehrlich auf „gleiche" zurück.
  function autoNachsaatNormalisieren(ein) {
    var an = ein.autoNachsaat;
    if (!an || typeof an !== 'object') an = ein.autoNachsaat = { modus: 'gleiche', pflanze: null };
    if (an.modus !== 'gleiche' && an.modus !== 'fest') an.modus = 'gleiche';
    if (typeof an.pflanze !== 'string' || !PFLANZEN[an.pflanze]) an.pflanze = null;
    if (an.modus === 'fest' && !an.pflanze) an.modus = 'gleiche';
    return an;
  }

  // v13: Aktuelle Auto-Nachsaat-Auswahl lesen (immer gültig normalisiert).
  function autoNachsaatInfo(s) {
    var an = autoNachsaatNormalisieren(einstellungenSicher(s));
    return { modus: an.modus, pflanze: an.pflanze };
  }

  // v13: Auto-Nachsaat-Auswahl setzen. Modus „gleiche" verwirft die Wunsch-
  // Pflanze; Modus „fest" braucht eine der 10 Feldpflanzen. Level-Sperren
  // prüft die UI (gesperrte Pflanzen sind dort nicht wählbar) und zusätzlich
  // der ehrliche Fallback beim Auslösen in ernteAusfuehren – hier wird nur
  // die Form der Einstellung geprüft.
  function autoNachsaatSetzen(s, modus, pflanzeId) {
    var ein = einstellungenSicher(s);
    if (modus === 'gleiche') {
      ein.autoNachsaat = { modus: 'gleiche', pflanze: null };
      return { ok: true };
    }
    if (modus === 'fest') {
      if (!PFLANZEN[pflanzeId]) return { ok: false, fehler: 'Unbekannte Pflanze.' };
      ein.autoNachsaat = { modus: 'fest', pflanze: pflanzeId };
      return { ok: true };
    }
    return { ok: false, fehler: 'Unbekannter Modus.' };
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
      if (!v || typeof v !== 'object') s.verarbeitung[gid] = { gekauft: false, laeuftBis: 0, laeuftBis2: 0, stufe: 1, auto: false };
      else {
        if (typeof v.gekauft !== 'boolean') v.gekauft = false;
        if (typeof v.laeuftBis !== 'number') v.laeuftBis = 0;
        if (typeof v.laeuftBis2 !== 'number') v.laeuftBis2 = 0; // v14 (Paket 7): zweiter paralleler Lauf ab Stufe 3
        if (typeof v.stufe !== 'number' || isNaN(v.stufe)) v.stufe = 1; // v14 (Paket 7): Gebäude-Stufe 1–3
        v.stufe = Math.max(1, Math.min(3, Math.floor(v.stufe)));
        if (typeof v.auto !== 'boolean') v.auto = false; // v14 (Paket 3): Auto-Verarbeitung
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
  // v14 (Paket 7): Ab Stufe 3 sind zwei Läufe parallel möglich (laeuftBis +
  // laeuftBis2). 'fertig' gilt, sobald ein Lauf fertig ist; restMs zeigt auf
  // den frühesten noch laufenden Lauf.
  function verarbeitungStatus(s, gebaeudeId, jetzt) {
    var g = VERARBEITUNG[gebaeudeId];
    if (!g) return { zustand: 'unbekannt' };
    var v = verarbeitungSicher(s)[gebaeudeId];
    if (!v.gekauft) return { zustand: 'nicht-gekauft' };
    var slots = [v.laeuftBis || 0, v.laeuftBis2 || 0].filter(function (x) { return x > 0; });
    if (!slots.length) return { zustand: 'frei', laeufe: 0, fertigAnzahl: 0 };
    var fertigAnzahl = slots.filter(function (x) { return jetzt >= x; }).length;
    var laufend = slots.filter(function (x) { return jetzt < x; });
    if (fertigAnzahl > 0) return { zustand: 'fertig', laeufe: slots.length, fertigAnzahl: fertigAnzahl, restMs: laufend.length ? Math.min.apply(null, laufend) - jetzt : 0 };
    var ende = Math.min.apply(null, slots);
    return { zustand: 'laeuft', restMs: ende - jetzt, endeAm: ende, laeufe: slots.length, fertigAnzahl: 0 };
  }

  // Verarbeitung starten: verbraucht die Eingangs-Ware sofort. Nur eine
  // Verarbeitung je Gebäude; das Ergebnis muss absehbar ins Silo passen
  // (freier Platz nach Abzug der Eingangs-Ware ≥ Ergebnis-Menge).
  function verarbeitungStarten(s, gebaeudeId, jetzt) {
    var g = VERARBEITUNG[gebaeudeId];
    if (!g) return { ok: false, fehler: 'Unbekanntes Gebäude.' };
    var v = verarbeitungSicher(s)[gebaeudeId];
    if (!v.gekauft) return { ok: false, fehler: 'Du hast die ' + g.name + ' noch nicht gebaut.' };
    // v14 (Paket 7): freie Slots zählen – ab Stufe 3 zwei parallele Läufe.
    var belegteSlots = (v.laeuftBis ? 1 : 0) + (v.laeuftBis2 ? 1 : 0);
    var fertigeSlots = (v.laeuftBis && jetzt >= v.laeuftBis ? 1 : 0) + (v.laeuftBis2 && jetzt >= v.laeuftBis2 ? 1 : 0);
    if (fertigeSlots > 0) return { ok: false, fehler: 'Die Ware in der ' + g.name + ' ist fertig – hol sie erst ab.' };
    if (belegteSlots >= verarbeitungMaxLaeufe(s, gebaeudeId)) return { ok: false, fehler: 'Die ' + g.name + ' arbeitet noch.' };
    // Verarbeitung vernichtet Qualität (Runde 3, Paket 2): Der Verbrauch zählt
    // über alle Qualitäten und nimmt zuerst Normal, dann Silber, dann Gold –
    // das Ergebnis ist immer Normal-Ware. Das steht auch so in der Ansicht.
    if (lagerGesamt(s, g.von) < g.vonMenge)
      return { ok: false, fehler: 'Nicht genug ' + wareName(g.von) + ' im Silo (du hast ' + lagerGesamt(s, g.von) + ' von ' + g.vonMenge + ').' };
    if (siloFrei(s) + g.vonMenge < g.zuMenge)
      return { ok: false, fehler: 'Das Silo ist zu voll – das Ergebnis hätte keinen Platz. Erst verkaufen oder Silo ausbauen.' };
    wareVerbrauchen(s, g.von, g.vonMenge);
    var endeAm = jetzt + verarbeitungDauerMs(s, gebaeudeId); // v14: Stufen-/Tempo-Dauer
    if (!v.laeuftBis) v.laeuftBis = endeAm; else v.laeuftBis2 = endeAm;
    return { ok: true, endeAm: endeAm };
  }

  // Fertige Ware abholen: erst nach Ablauf des Timers, mit Silo-Kapazitätsprüfung.
  function verarbeitungAbholen(s, gebaeudeId, jetzt) {
    var g = VERARBEITUNG[gebaeudeId];
    if (!g) return { ok: false, fehler: 'Unbekanntes Gebäude.' };
    var v = verarbeitungSicher(s)[gebaeudeId];
    if (!v.gekauft) return { ok: false, fehler: 'Du hast die ' + g.name + ' noch nicht gebaut.' };
    if (!v.laeuftBis && !v.laeuftBis2) return { ok: false, fehler: 'In der ' + g.name + ' läuft gerade nichts.' };
    // v14 (Paket 7): den frühesten FERTIGEN Lauf abholen (einer pro Abholung)
    var slot = null;
    if (v.laeuftBis && jetzt >= v.laeuftBis) slot = 'laeuftBis';
    if (v.laeuftBis2 && jetzt >= v.laeuftBis2 && (!slot || v.laeuftBis2 < v.laeuftBis)) slot = 'laeuftBis2';
    if (!slot) return { ok: false, fehler: 'Noch nicht fertig – die ' + g.name + ' arbeitet noch.' };
    if (siloFrei(s) < g.zuMenge) return { ok: false, fehler: 'Silo zu voll – erst verkaufen oder Silo ausbauen.' };
    s.lager[g.zu] = (s.lager[g.zu] || 0) + g.zuMenge;
    v[slot] = 0;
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
    warteschlangeEntfernen(s, feldId); // v11: Baum-Feld steht in keiner Warteschlange mehr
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
    // Äpfel sind Rohware (Runde 3, Paket 2): Die Ernte verteilt sich auf
    // Normal/Silber/Gold – nur Level- und Tagesglück-Boni (kein Dünger/Drescher).
    var goldChA = goldChance(s, null, s.zuletztAktualisiert || 0);
    var vertA = qualitaetVerteilen(s, 'aepfel', menge, goldChA, silberChance(goldChA));
    s.lager.aepfel = (s.lager.aepfel || 0) + vertA.normal;
    if (vertA.silber) s.lagerSilber.aepfel = (s.lagerSilber.aepfel || 0) + vertA.silber;
    if (vertA.gold) s.lagerGold.aepfel = (s.lagerGold.aepfel || 0) + vertA.gold;
    f.baum.reif = 0;
    ernteZaehlen(s, 'aepfel', menge);
    passPunkteGeben(s, PASS_PUNKTE.ernte, s.zuletztAktualisiert || 0);
    rekordeSetzen(s, 'groessteErnte', menge, s.zuletztAktualisiert || 0);
    var albumA = albumSammeln(s, 'aepfel', null);
    return { ok: true, menge: menge, qualitaet: vertA, albumNeu: albumA.neu, albumBonusCent: albumA.bonusCent };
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
    if (bodenStufe(f) < 2) f.boden = 2; // v14 (Paket 6): Gewächshaus-Felder starten mit Boden-Stufe 2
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
    warteschlangeEntfernen(s, feldId); // v11: Reben-Feld steht in keiner Warteschlange mehr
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
    // Trauben sind Rohware (Runde 3, Paket 2): Qualitäts-Verteilung wie bei Äpfeln.
    var goldChT = goldChance(s, null, s.zuletztAktualisiert || 0);
    var vertT = qualitaetVerteilen(s, 'trauben', menge, goldChT, silberChance(goldChT));
    s.lager.trauben = (s.lager.trauben || 0) + vertT.normal;
    if (vertT.silber) s.lagerSilber.trauben = (s.lagerSilber.trauben || 0) + vertT.silber;
    if (vertT.gold) s.lagerGold.trauben = (s.lagerGold.trauben || 0) + vertT.gold;
    f.reben.reif = 0;
    ernteZaehlen(s, 'trauben', menge);
    passPunkteGeben(s, PASS_PUNKTE.ernte, s.zuletztAktualisiert || 0);
    rekordeSetzen(s, 'groessteErnte', menge, s.zuletztAktualisiert || 0);
    var albumT = albumSammeln(s, 'trauben', null);
    return { ok: true, menge: menge, qualitaet: vertT, albumNeu: albumT.neu, albumBonusCent: albumT.bonusCent };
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
    // Kompost-Erzeugung vernichtet Qualität wie die Verarbeitung (Runde 3,
    // Paket 2): Verbrauch über alle Qualitäten, zuerst Normal, dann Silber/Gold.
    if (lagerGesamt(s, wareId) < KOMPOST_EINGABE)
      return { ok: false, fehler: 'Nicht genug ' + wareName(wareId) + ' im Silo (du hast ' + lagerGesamt(s, wareId) + ' von ' + KOMPOST_EINGABE + ').' };
    wareVerbrauchen(s, wareId, KOMPOST_EINGABE);
    k.laeuftBis = jetzt + KOMPOST_DAUER_MS;
    k.ware = wareId;
    return { ok: true, endeAm: k.laeuftBis };
  }

  // Mit Kompost düngen: wirkt exakt wie die 15-€-Düngung (+50 % Ertrag), kostet
  // aber 1 Kompost statt Geld. Merkt sich die Dünger-Art (Runde 3: Kompost gibt
  // +8 Prozentpunkte Gold-Chance statt +5).
  function duengenMitKompost(s, feldId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.zustand !== 'wachsend' || f.aktion) return { ok: false, fehler: 'Düngen geht nur, während die Pflanze wächst.' };
    if (f.geduengt) return { ok: false, fehler: 'Dieses Feld ist schon gedüngt.' };
    var k = kompostSicher(s);
    if (k.lager <= 0) return { ok: false, fehler: 'Du hast keinen Kompost da.' };
    k.lager -= 1;
    f.geduengt = true;
    f.duengerArt = 'kompost';
    return { ok: true };
  }

  // Mit Wunderdünger düngen (Runde 3, Paket 9): wirkt wie die normale Düngung
  // (+50 % Ertrag) und gibt zusätzlich +10 Prozentpunkte Gold-Chance für diese
  // Ernte. Der Wunderdünger wird beim Düngen verbraucht (wie die Gratis-Düngung)
  // und stapelt nicht mit sich selbst – ein Feld kann nur einmal gedüngt sein.
  // VORRANG-REGEL (dokumentiert): Wunderdünger und Kompost haben eigene Knöpfe
  // im Feld-Blatt; der normale „Düngen“-Knopf nutzt zuerst die Gratis-Düngung
  // (Fund), sonst Geld – nie automatisch Wunderdünger oder Kompost.
  function duengenMitWunder(s, feldId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.zustand !== 'wachsend' || f.aktion) return { ok: false, fehler: 'Düngen geht nur, während die Pflanze wächst.' };
    if (f.geduengt) return { ok: false, fehler: 'Dieses Feld ist schon gedüngt.' };
    var fu = fundeSicher(s);
    if ((fu.wunderduenger || 0) <= 0) return { ok: false, fehler: 'Du hast keinen Wunderdünger da – Händler Kalle verkauft ihn mittwochs und samstags.' };
    fu.wunderduenger -= 1;
    f.geduengt = true;
    f.duengerArt = 'wunder';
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
      s.helfer = { aktivBis: 0, karlAktionen: 0, rolle: null };
    if (typeof s.helfer.karlAktionen !== 'number') s.helfer.karlAktionen = 0;
    if (typeof s.helfer.rolle === 'undefined') s.helfer.rolle = null;
    return s.helfer;
  }
  function helferAktiv(s, jetzt) { return helferSicher(s).aktivBis > jetzt; }

  // Runde 3, Paket 8: Karl sammelt XP pro erledigter Aktion (Ernte/Abholung)
  // und steigt in 5 Leveln auf. Je Level wird sein Lohn 5 % günstiger
  // (150 € → 142,50 € → 135 € → 127,50 € → 120 €). Ab Karl-Level 3 behandelt
  // er befallene Felder automatisch (10 €, nur wenn das Guthaben reicht).
  function karlLevelInfo(s) {
    var aktionen = helferSicher(s).karlAktionen;
    var level = 1;
    for (var i = 0; i < KARL_XP_SCHWELLEN.length; i++) if (aktionen >= KARL_XP_SCHWELLEN[i]) level = i + 2;
    if (level > 5) level = 5;
    var naechste = level < 5 ? KARL_XP_SCHWELLEN[level - 1] : null;
    return { level: level, aktionen: aktionen, naechsteSchwelle: naechste, preisCent: Math.round(HELFER_PREIS_CENT * (1 - 0.05 * (level - 1))) };
  }

  // Karl anheuern oder verlängern: Lohn je 30 Min. nach seinem Level (Runde 3).
  // Die Gesamt-Restzeit darf 2 Stunden nicht überschreiten.
  // v14 (Paket 2): Die Rolle wird beim Anheuern gewählt – ein Rollenwechsel
  // geht nur bei Neu-Anheuern (nicht beim Verlängern). Ohne Rollen-Angabe
  // bleibt die bisherige Rolle (Standard beim ersten Mal: 'allrounder').
  function helferAnheuern(s, jetzt, rolle) {
    var h = helferSicher(s);
    if (h.aktivBis <= jetzt && rolle && KARL_ROLLEN[rolle]) h.rolle = rolle;
    if (!h.rolle || !KARL_ROLLEN[h.rolle]) h.rolle = 'allrounder';
    var neuBis = Math.max(jetzt, h.aktivBis) + HELFER_DAUER_MS;
    if (neuBis - jetzt > HELFER_MAX_MS) return { ok: false, fehler: 'Karl kann höchstens 2 Stunden am Stück arbeiten – mehr geht nicht auf einmal.' };
    var preis = Math.round(karlLevelInfo(s).preisCent * helferKostenFaktor(s)); // v14: Forschung „Automatik“ senkt Helfer-Löhne
    if (s.geldCent < preis) return { ok: false, fehler: 'Nicht genug Geld für den Erntehelfer (' + euro(preis) + ').' };
    s.geldCent -= preis;
    h.aktivBis = neuBis;
    return { ok: true, preisCent: preis, aktivBis: neuBis };
  }

  // Ein Helfer-Durchlauf: erntet erntereife Felder, holt reife Äpfel/Trauben,
  // fertige Verarbeitung und Honig/Eier ins Silo – alles nur mit Silo-Platz.
  // Er pflügt/sät/düngt NICHT und löst KEINE Zufalls-Funde aus. Karl erntet
  // Qualität wie der Spieler (gleiche Regeln, Runde 3) und sammelt XP je
  // Aktion; ab Level 3 behandelt er Blattläuse automatisch.
  function helferArbeiten(s, jetzt, ereignisse) {
    var gearbeitet = 0;
    var h = helferSicher(s);
    // v14 (Paket 2): Rolle „Ernte-Chef“ – Karl startet pausierte Automatik-
    // Schleifen neu, sobald ihre Pause-Bedingung (Geld/Silo) weg ist.
    if (h.rolle === 'erntechef') {
      var vorherPausen = 0;
      s.felder.forEach(function (f) { if (f.automatik && f.automatik.an && f.automatik.pause) vorherPausen++; });
      automatikVerarbeiten(s, jetzt, ereignisse, Math.random);
      if (vorherPausen > 0) {
        var nochPausen = 0;
        s.felder.forEach(function (f) { if (f.automatik && f.automatik.an && f.automatik.pause) nochPausen++; });
        if (nochPausen < vorherPausen && ereignisse) ereignisse.push({ typ: 'karl-automatik-neustart', anzahl: vorherPausen - nochPausen });
      }
    }
    // Blattlaus-Auto-Behandlung (ab Karl-Level 3): kostet die üblichen 10 €,
    // nur wenn das Guthaben reicht – und wird gemeldet.
    if (karlLevelInfo(s).level >= 3) {
      s.felder.forEach(function (f) {
        if (f.id > s.felderBesitz || !f.befall) return;
        if (s.geldCent < SCHAEDLING_BEHANDLUNG_CENT) return;
        var rb = schaedlingBehandeln(s, f.id);
        if (rb.ok) ereignisse.push({ typ: 'karl-behandlung', feldId: f.id, pflanze: f.pflanze });
      });
    }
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
    h.karlAktionen += gearbeitet; // Karl-XP: +1 je erledigter Aktion
    return gearbeitet;
  }

  /* ---------- Runde 3, Paket 8: Helferin Lisa ---------- */

  function lisaSicher(s) {
    if (!s.lisa || typeof s.lisa !== 'object' || typeof s.lisa.aktivBis !== 'number')
      s.lisa = { aktivBis: 0, rolle: null };
    if (typeof s.lisa.rolle === 'undefined') s.lisa.rolle = null;
    return s.lisa;
  }
  function lisaAktiv(s, jetzt) { return lisaSicher(s).aktivBis > jetzt; }

  // Lisa anheuern oder verlängern: ab Spieler-Level 6, 200 € je 30 Min.,
  // Gesamt-Restzeit höchstens 2 Stunden (wie bei Karl).
  function lisaAnheuern(s, jetzt, rolle) {
    if (levelFuerXp(s.xp).level < LISA_LEVEL) return { ok: false, fehler: 'Helferin Lisa gibt es erst ab Level ' + LISA_LEVEL + '.' };
    var l = lisaSicher(s);
    // v14 (Paket 2): Rolle beim Anheuern wählen, Wechsel nur bei Neu-Anheuern.
    if (l.aktivBis <= jetzt && rolle && LISA_ROLLEN[rolle]) l.rolle = rolle;
    if (!l.rolle || !LISA_ROLLEN[l.rolle]) l.rolle = 'verarbeitung';
    var neuBis = Math.max(jetzt, l.aktivBis) + LISA_DAUER_MS;
    if (neuBis - jetzt > LISA_MAX_MS) return { ok: false, fehler: 'Lisa kann höchstens 2 Stunden am Stück arbeiten – mehr geht nicht auf einmal.' };
    var preis = Math.round(LISA_PREIS_CENT * helferKostenFaktor(s)); // v14: Forschung „Automatik“ senkt Helfer-Löhne
    if (s.geldCent < preis) return { ok: false, fehler: 'Nicht genug Geld für Helferin Lisa (' + euro(preis) + ').' };
    s.geldCent -= preis;
    l.aktivBis = neuBis;
    return { ok: true, preisCent: preis, aktivBis: neuBis };
  }

  // Lisas Durchlauf: Sie sammelt NUR Honig/Eier ein und holt fertige
  // Verarbeitung ab (alles mit Silo-Platz-Prüfung der jeweiligen Funktion).
  // Fertiger Kompost landet ohnehin automatisch im Kompost-Lager (Tick).
  // Sie erntet KEINE Felder, keine Äpfel und keine Trauben.
  function lisaArbeiten(s, jetzt, ereignisse) {
    var gearbeitet = 0;
    Object.keys(VERARBEITUNG).forEach(function (gid) {
      if (verarbeitungStatus(s, gid, jetzt).zustand === 'fertig') {
        var rv = verarbeitungAbholen(s, gid, jetzt);
        if (rv.ok) { gearbeitet++; ereignisse.push({ typ: 'lisa-abgeholt', gebaeude: gid, ware: rv.ware, menge: rv.menge }); }
      }
    });
    if (s.bienen && s.bienen.gekauft && s.bienen.menge > 0) {
      var rh = honigErnten(s);
      if (rh.ok) { gearbeitet++; ereignisse.push({ typ: 'lisa-abgeholt', ware: 'honig', menge: rh.menge }); }
    }
    if (s.huehner && s.huehner.gekauft && s.huehner.menge > 0) {
      var re = eierSammeln(s);
      if (re.ok) { gearbeitet++; ereignisse.push({ typ: 'lisa-abgeholt', ware: 'eier', menge: re.menge }); }
    }
    // v14 (Paket 2): Rolle „Verkaufs-Profi“ – Notverkauf-Schutz bei ≥ 95 % Silo.
    if (lisaSicher(s).rolle === 'verkauf') lisaNotverkauf(s, jetzt, ereignisse);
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
      if (a.ablaufAm > jetzt && lagerGesamt(s, a.pflanze) >= a.menge) auftraegeBadge++;
    });
    var verarbeitungBadge = 0;
    Object.keys(VERARBEITUNG).forEach(function (gid) {
      if (verarbeitungStatus(s, gid, jetzt).zustand === 'fertig') verarbeitungBadge++;
    });
    var upgradesBadge = 0;
    if (s.bienen && s.bienen.gekauft && s.bienen.menge >= 1) upgradesBadge++;
    if (s.huehner && s.huehner.gekauft && s.huehner.menge >= 1) upgradesBadge++;
    // v15: Betriebe-Badge = Linien mit Anlagen, die OHNE Leiter auf einen
    // manuellen Zyklus-Start warten (fertig gewordene Zyklen zahlen sich
    // automatisch aus – es gibt nichts „abzuholen“).
    var betriebeBadge = 0;
    var lvlBadge = levelFuerXp(s.xp).level;
    if (lvlBadge >= BETRIEBE_LEVEL) {
      BETRIEBE_IDS.forEach(function (bid) {
        var z = betriebZustand(s, bid);
        if (lvlBadge >= BETRIEBE[bid].level && z.anlagen > 0 && !z.leiter && !z.laeuftSeit) betriebeBadge++;
      });
    }
    return { felder: felderBadge, auftraege: auftraegeBadge, verarbeitung: verarbeitungBadge, upgrades: upgradesBadge, betriebe: betriebeBadge };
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
    if (s.bienen && s.bienen.gekauft && s.bienen.menge < bienenMax(s))
      dazu('Nächstes Glas Honig fertig', bienenIntervallMs(s) - (s.bienen.fortschrittMs || 0));
    if (s.huehner && s.huehner.gekauft && s.huehner.menge < huehnerMax(s))
      dazu('Nächstes Ei gelegt', huehnerIntervallMs(s) - (s.huehner.fortschrittMs || 0));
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

  /* ---------- v11: Sammel-Aktionen „Alles pflügen“ & „Alles säen“ (Warteschlangen) ----------
     Beide Aktionen nutzen exakt die Einzel-Funktionen pfluegenStarten /
     saeenStarten – inklusive Parallel-Limit, Kosten-Abbuchung beim Start,
     Vogelscheuchen-Gratis und Schädlings-Wurf beim Abschluss. Was die
     Maschine nicht sofort schafft, wartet in einer Warteschlange im
     Spielstand (übersteht Neuladen/Offline) und startet automatisch,
     sobald ein Platz frei wird (siehe warteschlangenVerarbeiten, das in
     aktualisiere() nach jedem Aktions-Abschluss und am Tick-Ende läuft). */

  function warteschlangenSicher(s) {
    if (!s.warteschlangen || typeof s.warteschlangen !== 'object')
      s.warteschlangen = { pfluegen: [], saeen: [] };
    if (!Array.isArray(s.warteschlangen.pfluegen)) s.warteschlangen.pfluegen = [];
    if (!Array.isArray(s.warteschlangen.saeen)) s.warteschlangen.saeen = [];
    // Ungültige Einträge ehrlich aussortieren (defekte/alte Spielstände)
    s.warteschlangen.pfluegen = s.warteschlangen.pfluegen.filter(function (id) { return typeof id === 'number'; });
    s.warteschlangen.saeen = s.warteschlangen.saeen.filter(function (e) {
      return e && typeof e.feldId === 'number' && !!PFLANZEN[e.pflanze];
    });
    return s.warteschlangen;
  }

  // In welcher Warteschlange steht ein Feld? → { typ: 'pfluegen' } |
  // { typ: 'saeen', pflanze } | null. Genutzt für Karten-Zeile und Feld-Menü.
  function feldInWarteschlange(s, feldId) {
    var w = warteschlangenSicher(s);
    if (w.pfluegen.indexOf(feldId) >= 0) return { typ: 'pfluegen' };
    for (var i = 0; i < w.saeen.length; i++)
      if (w.saeen[i].feldId === feldId) return { typ: 'saeen', pflanze: w.saeen[i].pflanze };
    return null;
  }

  // Ein Feld aus seiner Warteschlange nehmen (Feld-Menü-Knopf). Startet der
  // Spieler die Aktion stattdessen von Hand, räumen pfluegenStarten /
  // saeenStarten den Eintrag ebenfalls weg (kein veralteter Eintrag).
  function warteschlangeEntfernen(s, feldId) {
    var w = warteschlangenSicher(s);
    var i = w.pfluegen.indexOf(feldId);
    if (i >= 0) { w.pfluegen.splice(i, 1); return { ok: true, typ: 'pfluegen' }; }
    for (var j = 0; j < w.saeen.length; j++) {
      if (w.saeen[j].feldId === feldId) { w.saeen.splice(j, 1); return { ok: true, typ: 'saeen' }; }
    }
    return { ok: false, fehler: 'Dieses Feld steht in keiner Warteschlange.' };
  }

  // Startet wartende Aktionen, solange Maschinen-Plätze frei sind. Die
  // Startzeit ist der Zeitpunkt, zu dem der Platz frei wurde (Aktions-Ende
  // des Vorgängers bzw. der aktuelle Tick) – so arbeitet sich die Kette
  // auch beim Offline-Nachholen zeitlich korrekt der Reihe nach ab.
  // Ungültig gewordene Einträge (Feld verkauft/besetzt/umgewandelt) fallen
  // still heraus. Reicht beim Sä-Start das Geld nicht mehr, fliegt das Feld
  // mit dem Ereignis 'saeen-geld-fehlt' heraus (die App meldet es).
  function warteschlangenVerarbeiten(s, startZeit, ereignisse) {
    var w = warteschlangenSicher(s);
    var schutz = 0;
    while (w.pfluegen.length && aktiveAktionen(s, 'pfluegen') < traktorDaten(s).parallel && schutz++ < 200) {
      var fidP = w.pfluegen[0];
      var fP = feld(s, fidP);
      if (!fP || fidP > s.felderBesitz || fP.baum || fP.reben || fP.aktion || fP.zustand !== 'brach') { w.pfluegen.shift(); continue; }
      var rP = pfluegenStarten(s, fidP, startZeit);
      if (w.pfluegen[0] === fidP) w.pfluegen.shift(); // pfluegenStarten räumt den Eintrag ggf. selbst weg
      if (rP.ok && ereignisse) ereignisse.push({ typ: 'warteschlange-gestartet', aktion: 'pfluegen', feldId: fidP });
    }
    schutz = 0;
    while (w.saeen.length && aktiveAktionen(s, 'saeen') < 1 && schutz++ < 200) {
      var eintrag = w.saeen[0];
      var fS = feld(s, eintrag.feldId);
      if (!fS || eintrag.feldId > s.felderBesitz || fS.baum || fS.reben || fS.aktion || fS.zustand !== 'gepfluegt') { w.saeen.shift(); continue; }
      var rS = saeenStarten(s, eintrag.feldId, eintrag.pflanze, startZeit);
      if (w.saeen[0] === eintrag) w.saeen.shift(); // saeenStarten räumt den Eintrag ggf. selbst weg
      if (rS.ok) {
        if (ereignisse) ereignisse.push({ typ: 'warteschlange-gestartet', aktion: 'saeen', feldId: eintrag.feldId, pflanze: eintrag.pflanze, gratis: !!rS.gratis });
      } else if (rS.fehler && rS.fehler.indexOf('Nicht genug Geld') === 0) {
        if (ereignisse) ereignisse.push({ typ: 'saeen-geld-fehlt', feldId: eintrag.feldId, pflanze: eintrag.pflanze });
      }
      // Andere Fehler (z. B. Level nachträglich zu niedrig): Eintrag still verwerfen.
    }
  }

  // „Alles pflügen“: startet auf allen brachen, freien eigenen Feldern das
  // Pflügen (so viele, wie der Traktor parallel schafft) und reiht den Rest
  // in die Pflug-Warteschlange ein. Erneutes Tippen erzeugt keine Duplikate –
  // schon wartende Felder werden nur mitgezählt.
  function allesPfluegen(s, jetzt) {
    var w = warteschlangenSicher(s);
    var gestartet = 0, wartend = 0;
    s.felder.forEach(function (f) {
      if (f.id > s.felderBesitz || f.baum || f.reben || f.aktion || f.zustand !== 'brach') return;
      if (w.pfluegen.indexOf(f.id) >= 0) { wartend++; return; } // wartet schon – kein Duplikat
      if (aktiveAktionen(s, 'pfluegen') < traktorDaten(s).parallel) {
        var r = pfluegenStarten(s, f.id, jetzt);
        if (r.ok) { gestartet++; return; }
      }
      w.pfluegen.push(f.id);
      wartend++;
    });
    return { ok: true, gestartet: gestartet, wartend: wartend };
  }

  // Freie, gepflügte Felder, die für „Alles säen“ in Frage kommen (ohne die,
  // die schon in der Sä-Warteschlange stehen).
  function saeenKandidaten(s) {
    var w = warteschlangenSicher(s);
    return s.felder.filter(function (f) {
      if (f.id > s.felderBesitz || f.baum || f.reben || f.aktion || f.zustand !== 'gepfluegt') return false;
      return !w.saeen.some(function (e) { return e.feldId === f.id; });
    });
  }

  // Vorschau für die Bestätigungs-Ansicht von „Alles säen“: Wie viele Felder
  // würden besät, was kostet es (mit Präzisions-Saat-Rabatt), für wie viele
  // reicht das Geld ehrlich? Das erste gestartete Feld ist mit aktiver
  // Vogelscheuche gratis – das zählt bei „bezahlbar“ mit.
  function allesSaeenInfo(s, pflanzeId) {
    var p = PFLANZEN[pflanzeId];
    if (!p) return { ok: false, fehler: 'Unbekannte Pflanze.' };
    if (levelFuerXp(s.xp).level < p.level) return { ok: false, fehler: p.name + ' gibt es erst ab Level ' + p.level + '.' };
    var kandidaten = saeenKandidaten(s);
    var kosten = saatKostenCent(s, pflanzeId);
    var gratis = fundeSicher(s).naechstesSaenGratis;
    var bezahlbar = kandidaten.length;
    if (kosten > 0) {
      bezahlbar = Math.floor(s.geldCent / kosten) + (gratis ? 1 : 0);
      if (bezahlbar > kandidaten.length) bezahlbar = kandidaten.length;
    }
    var gesamtKosten = kosten * Math.max(0, bezahlbar - (gratis ? 1 : 0));
    // Sofort starten kann nur, was einen freien Sämaschinen-Platz bekommt –
    // schon wartende Felder (aus einer früheren Aktion) sind vorher dran.
    var freiePlaetze = Math.max(0, 1 - aktiveAktionen(s, 'saeen'));
    var vorherWartend = warteschlangenSicher(s).saeen.length;
    var startetSofort = Math.max(0, Math.min(bezahlbar, freiePlaetze - vorherWartend));
    return {
      ok: true, pflanze: pflanzeId, felderAnzahl: kandidaten.length,
      kostenProFeldCent: kosten, gratisAktiv: gratis, bezahlbar: bezahlbar,
      gesamtKostenCent: gesamtKosten, startetSofort: startetSofort,
      wartend: bezahlbar - startetSofort
    };
  }

  // „Alles säen“: reiht so viele Kandidaten-Felder mit der gewählten Pflanze
  // ein, wie das Geld ehrlich hergibt (siehe allesSaeenInfo), und startet
  // sofort, was die Sämaschine schafft. Abgebucht wird pro Feld erst beim
  // tatsächlichen Start (in saeenStarten) – nicht beim Einreihen.
  function allesSaeen(s, pflanzeId, jetzt) {
    var info = allesSaeenInfo(s, pflanzeId);
    if (!info.ok) return info;
    var w = warteschlangenSicher(s);
    var kandidaten = saeenKandidaten(s);
    var batch = [];
    for (var i = 0; i < kandidaten.length && batch.length < info.bezahlbar; i++) {
      w.saeen.push({ feldId: kandidaten[i].id, pflanze: pflanzeId });
      batch.push(kandidaten[i].id);
    }
    warteschlangenVerarbeiten(s, jetzt, null);
    var gestartet = 0, wartendBatch = 0;
    batch.forEach(function (fid) {
      var f = feld(s, fid);
      if (f && f.aktion && f.aktion.typ === 'saeen') gestartet++;
      else if (w.saeen.some(function (e) { return e.feldId === fid; })) wartendBatch++;
    });
    return {
      ok: true, pflanze: pflanzeId, eingereiht: batch.length, gestartet: gestartet,
      wartend: wartendBatch, nichtEingereiht: kandidaten.length - batch.length,
      kostenProFeldCent: info.kostenProFeldCent, gesamtKostenCent: info.gesamtKostenCent,
      gratisAktiv: info.gratisAktiv
    };
  }

  /* ---------- Spieler-Aktionen (geben {ok} oder {ok:false, fehler} zurück) ---------- */

  function pfluegenStarten(s, feldId, jetzt) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.aktion) return { ok: false, fehler: 'Hier läuft schon eine Aktion.' };
    if (f.zustand !== 'brach') return { ok: false, fehler: 'Nur brache Felder können gepflügt werden.' };
    if (aktiveAktionen(s, 'pfluegen') >= pfluegenParallel(s))
      return { ok: false, fehler: 'Dein Traktor ist ausgelastet (max. ' + pfluegenParallel(s) + ' Feld gleichzeitig).' };
    var dauer = Math.round(traktorDaten(s).pfluegenMs * tempoFaktor(s)); // v14 (Paket 5): Forschungs-Tempo
    f.aktion = { typ: 'pfluegen', start: jetzt, ende: jetzt + dauer };
    warteschlangeEntfernen(s, feldId); // v11: kein veralteter Warteschlangen-Eintrag
    return { ok: true };
  }

  // optionen.direktsaat (v14, Paket 8): Mit der Drillmaschine darf auf einem
  // BRACHEN Feld direkt gesät werden – ohne Pflügen, dafür +50 % Sä-Zeit.
  // Die Auto-Nachsaat und die Feld-Automatik nutzen keine Direktsaat.
  function saeenStarten(s, feldId, pflanzeId, jetzt, optionen) {
    optionen = optionen || {};
    var f = feld(s, feldId);
    var p = PFLANZEN[pflanzeId];
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (!p) return { ok: false, fehler: 'Unbekannte Pflanze.' };
    if (f.aktion) return { ok: false, fehler: 'Hier läuft schon eine Aktion.' };
    var direktsaat = !!optionen.direktsaat;
    if (direktsaat) {
      if (f.zustand !== 'brach') return { ok: false, fehler: 'Direktsaat geht nur auf einem brachen Feld.' };
      if (!geraeteSicher(s).drillmaschine) return { ok: false, fehler: 'Für die Direktsaat brauchst du die Drillmaschine.' };
      if (s.maschinen.saemaschine < 4) return { ok: false, fehler: 'Die Direktsaat gibt es erst ab Sämaschine Stufe 4.' };
    } else if (f.zustand !== 'gepfluegt') return { ok: false, fehler: 'Das Feld muss erst gepflügt sein.' };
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
    var saeDauer = saeDaten(s).saeenMs * tempoFaktor(s) * (direktsaat ? 1.5 : 1); // v14: Tempo-Forschung, Direktsaat +50 %
    f.aktion = { typ: 'saeen', start: jetzt, ende: jetzt + Math.round(saeDauer), pflanze: pflanzeId };
    warteschlangeEntfernen(s, feldId); // v11: kein veralteter Warteschlangen-Eintrag
    return { ok: true, gratis: gratis, kostenCent: kosten, direktsaat: direktsaat };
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
      f.duengerArt = 'normal';
      return { ok: true, gratis: true };
    }
    if (s.geldCent < DUENGER_KOSTEN_CENT) return { ok: false, fehler: 'Nicht genug Geld für Dünger (15 €).' };
    s.geldCent -= DUENGER_KOSTEN_CENT;
    f.geduengt = true;
    f.duengerArt = 'normal';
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
    if (aktiveAktionen(s, 'ernten') >= erntenParallel(s)) return { ok: false, fehler: 'Der Mähdrescher ist gerade unterwegs.' };
    var menge = erwarteterErtrag(s, f);
    if (siloFrei(s) < menge) return { ok: false, fehler: 'Silo zu voll – erst verkaufen oder Silo ausbauen.' };
    f.aktion = { typ: 'ernten', start: jetzt, ende: jetzt + Math.round(drescherDaten(s).erntenMs * tempoFaktor(s)) }; // v14: Forschungs-Tempo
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

  // Verkaufen: optional mit Qualität ('normal' | 'silber' | 'gold', nur bei
  // Rohwaren sinnvoll). Ohne Qualitäts-Angabe verkauft die Funktion wie bisher
  // den Normal-Bestand – und bei menge 'alles' ALLE Qualitäten zusammen.
  // Silber bringt ×1,5, Gold ×2,0 auf den effektiven Marktpreis.
  // optionen.ohneKlee (v14, Paket 3): Auto-Verkauf & Lisas Notverkauf
  // verbrauchen den Glücksklee-Bonus NICHT. optionen.auto markiert
  // Automatik-Verkäufe (zählen für den Tages-Verdienst wie Handverkäufe).
  function verkaufen(s, wareId, menge, jetzt, qualitaet, optionen) {
    optionen = optionen || {};
    var p = PFLANZEN[wareId] || WAREN[wareId];
    if (!p) return { ok: false, fehler: 'Unbekannte Ware.' };
    qualitaetSicher(s);
    var preisBasis = marktPreisCent(s, wareId, jetzt);
    var umsatz = 0, verkauftGesamt = 0;
    var verkauftProQualitaet = { normal: 0, silber: 0, gold: 0 };
    function teilVerkauf(q, n) {
      if (n <= 0) return;
      var faktor = QUALITAET_FAKTOREN[q] || 1;
      var preisQ = Math.max(1, Math.round(preisBasis * faktor));
      umsatz += preisQ * n;
      verkauftGesamt += n;
      verkauftProQualitaet[q] = n;
      if (q === 'silber') s.lagerSilber[wareId] -= n;
      else if (q === 'gold') s.lagerGold[wareId] -= n;
      else s.lager[wareId] -= n;
    }
    if (qualitaet === 'silber' || qualitaet === 'gold') {
      var bestandQ = qualitaetBestand(s, wareId, qualitaet);
      var mQ = menge === 'alles' ? bestandQ : Math.floor(menge);
      if (!mQ || mQ <= 0) return { ok: false, fehler: 'Nichts zu verkaufen da.' };
      if (mQ > bestandQ) return { ok: false, fehler: 'So viel ist nicht im Silo.' };
      teilVerkauf(qualitaet, mQ);
    } else if (menge === 'alles') {
      teilVerkauf('normal', s.lager[wareId] || 0);
      if (istRohware(wareId)) { teilVerkauf('silber', s.lagerSilber[wareId] || 0); teilVerkauf('gold', s.lagerGold[wareId] || 0); }
      if (verkauftGesamt <= 0) return { ok: false, fehler: 'Nichts zu verkaufen da.' };
    } else {
      var bestand = s.lager[wareId] || 0;
      var m = Math.floor(menge);
      if (!m || m <= 0) return { ok: false, fehler: 'Nichts zu verkaufen da.' };
      if (m > bestand) return { ok: false, fehler: 'So viel ist nicht im Silo.' };
      teilVerkauf('normal', m);
    }
    menge = verkauftGesamt;
    var preis = preisBasis;
    // Fund-Bonus „Glücksklee": der nächste Verkauf bringt +10 % (wird verbraucht).
    var fundBonusCent = 0;
    if (fundeSicher(s).naechsterVerkaufBonus && !optionen.ohneKlee) {
      fundBonusCent = Math.round(umsatz * FUND_VERKAUF_BONUS);
      umsatz += fundBonusCent;
      s.funde.naechsterVerkaufBonus = false;
    }
    s.geldCent += umsatz;
    s.xp += Math.floor(umsatz / 1000); // XP je Verkauf = Umsatz ÷ 10 (in €)
    s.statistik.verdientGesamtCent += umsatz;
    s.statistik.verkaeufe += 1;
    s.statistik.verkauftStueck = (s.statistik.verkauftStueck || 0) + menge;
    if (wareId === 'honig') s.statistik.honigVerkauft = (s.statistik.honigVerkauft || 0) + menge;
    if (umsatz > s.statistik.groessterVerkaufCent) s.statistik.groessterVerkaufCent = umsatz;
    rekordeSetzen(s, 'wertvollsterVerkauf', umsatz, jetzt); // Runde 3: Rekord-Tafel
    if (umsatz > 10000) passPunkteGeben(s, PASS_PUNKTE.verkauf, jetzt); // Hof-Pass: Verkauf über 100 € = +2
    tagesVerdienstGeben(s, umsatz, jetzt); // v14 (Paket 15): Tages-Verdienst für die Startkarte
    if (verkauftProQualitaet.gold > 0 && markttagAktiv(jetzt)) geheimSetzen(s, 'gold-markttag'); // v14: Geheim-Erfolg
    return { ok: true, umsatzCent: umsatz, preisCent: preis, menge: menge, fundBonusCent: fundBonusCent, qualitaeten: verkauftProQualitaet };
  }

  function erfolgePruefen(s) {
    return ERFOLGE.map(function (e) {
      // v14 (Paket 12): Über eine Hof-Übergabe gerettete Erfolge bleiben erreicht.
      var erreicht = !!e.pruefe(s) || !!(s.prestigeErfolge && s.prestigeErfolge[e.id]);
      // v14 (Paket 11): Geheim-Erfolge zeigen bis zum Erreichen nur „???“.
      if (e.geheim && !erreicht) return { id: e.id, name: '???', beschreibung: 'Ein geheimer Erfolg – finde ihn selbst heraus!', erreicht: false, geheim: true };
      return { id: e.id, name: e.name, beschreibung: e.beschreibung, erreicht: erreicht, geheim: !!e.geheim };
    });
  }

  /* ---------- Runde 3, Paket 12: Rekorde & Hof-Titel ---------- */

  function rekordeSicher(s) {
    if (!s.rekorde || typeof s.rekorde !== 'object') s.rekorde = {};
    var r = s.rekorde;
    ['groessteErnte', 'wertvollsterVerkauf', 'groessteRiesenErnte'].forEach(function (k) {
      if (!r[k] || typeof r[k] !== 'object' || typeof r[k].wert !== 'number') r[k] = { wert: 0, datum: null };
    });
    if (!r.meisteAuftraegeWoche || typeof r.meisteAuftraegeWoche !== 'object') r.meisteAuftraegeWoche = { wert: 0, woche: null };
    if (typeof r.schnellsterAufstiegSek === 'undefined') r.schnellsterAufstiegSek = null;
    if (typeof r.schnellsterAufstiegDatum === 'undefined') r.schnellsterAufstiegDatum = null;
    if (typeof r.letztesLevel === 'undefined') r.letztesLevel = null;
    if (typeof r.letzterAufstiegAm !== 'number') r.letzterAufstiegAm = 0;
    if (!r.auftragWoche || typeof r.auftragWoche !== 'object') r.auftragWoche = { woche: null, anzahl: 0 };
    return r;
  }
  // Setzt einen „größter Wert"-Rekord (mit Berliner Datum). Rekorde zählen erst
  // ab diesem Update (v10) – ältere Spielstände starten ehrlich bei null.
  function rekordeSetzen(s, schluessel, wert, jetzt) {
    var r = rekordeSicher(s);
    if (r[schluessel] && wert > r[schluessel].wert) {
      r[schluessel] = { wert: wert, datum: berlinDatum(jetzt) };
      return true;
    }
    return false;
  }
  function auftragWocheZaehlen(s, jetzt) {
    var r = rekordeSicher(s);
    var woche = wochenSchluessel(jetzt);
    if (r.auftragWoche.woche !== woche) r.auftragWoche = { woche: woche, anzahl: 0 };
    r.auftragWoche.anzahl += 1;
    if (r.auftragWoche.anzahl > r.meisteAuftraegeWoche.wert)
      r.meisteAuftraegeWoche = { wert: r.auftragWoche.anzahl, woche: woche };
  }
  // Schnellster Level-Aufstieg: misst die Zeit zwischen zwei Level-Ups.
  // Läuft in aktualisiere() mit; der Startpunkt ist der erste Tick nach dem
  // Update (ältere Zeiten sind nicht bekannt und werden nicht erfunden).
  function levelRekordPruefen(s, jetzt) {
    var r = rekordeSicher(s);
    var lvl = levelFuerXp(s.xp).level;
    if (r.letztesLevel === null) { r.letztesLevel = lvl; r.letzterAufstiegAm = jetzt; return; }
    if (lvl > r.letztesLevel) {
      var dauerSek = Math.max(0, Math.round((jetzt - r.letzterAufstiegAm) / 1000));
      if (dauerSek > 0 && (r.schnellsterAufstiegSek === null || dauerSek < r.schnellsterAufstiegSek)) {
        r.schnellsterAufstiegSek = dauerSek;
        r.schnellsterAufstiegDatum = berlinDatum(jetzt);
      }
      r.letztesLevel = lvl;
      r.letzterAufstiegAm = jetzt;
    }
  }
  // Hof-Titel: reine Anzeige-Wertung aus Hof-Ausbau (keine Boni).
  // Felder 10 P., Gebäude 15 P., Bienen/Hühner je 10 P., Kompost-Tonne 8 P.,
  // Maschinen-Stufen je 5 P., Deko je 6 P., Album-Waren je 2 P.
  function hofWertung(s) {
    var punkte = s.felderBesitz * 10;
    var v = verarbeitungSicher(s);
    Object.keys(VERARBEITUNG).forEach(function (gid) { if (v[gid].gekauft) punkte += 15; });
    if (s.bienen && s.bienen.gekauft) punkte += 10;
    if (s.huehner && s.huehner.gekauft) punkte += 10;
    if (kompostSicher(s).gekauft) punkte += 8;
    punkte += (s.maschinen.traktor + s.maschinen.saemaschine + s.maschinen.maehdrescher) * 5;
    var d = dekoSicher(s);
    Object.keys(DEKO).forEach(function (id) { if (d[id]) punkte += 6; });
    punkte += albumFortschritt(s).anzahl * 2;
    var titel = HOF_TITEL[0];
    HOF_TITEL.forEach(function (t) { if (punkte >= t.min) titel = t; });
    return { punkte: punkte, titel: titel.name, emoji: titel.emoji };
  }

  /* ---------- Runde 3, Paket 11: Hof-Pass (Monats-Leiter) ---------- */

  function passSicher(s, jetzt) {
    if (!s.hofpass || typeof s.hofpass !== 'object') s.hofpass = { monat: null, punkte: 0, stufen: {} };
    var monat = berlinTeile(jetzt);
    var schluessel = monat.jahr + '-' + String(monat.monat).padStart(2, '0');
    if (s.hofpass.monat !== schluessel) {
      // Neuer Monat = neue Leiter; nicht abgeholte Belohnungen verfallen.
      s.hofpass = { monat: schluessel, punkte: 0, stufen: {} };
    }
    if (typeof s.hofpass.punkte !== 'number') s.hofpass.punkte = 0;
    if (!s.hofpass.stufen || typeof s.hofpass.stufen !== 'object') s.hofpass.stufen = {};
    return s.hofpass;
  }
  function passPunkteGeben(s, punkte, jetzt) {
    if (!punkte) return;
    passSicher(s, jetzt).punkte += punkte;
  }
  function passInfo(s, jetzt) {
    var p = passSicher(s, jetzt);
    var stufen = PASS_STUFEN.map(function (st, i) {
      return {
        nr: i + 1, punkte: st.schwelle, art: st.art,
        menge: st.art === 'geld' || st.art === 'goldlack' ? st.cent : st.menge,
        text: st.text,
        erreicht: p.punkte >= st.schwelle,
        abgeholt: !!p.stufen[i + 1]
      };
    });
    return { monat: p.monat, punkte: p.punkte, stufen: stufen };
  }
  function passAbholen(s, stufeNr, jetzt) {
    var p = passSicher(s, jetzt);
    var st = PASS_STUFEN[stufeNr - 1];
    if (!st) return { ok: false, fehler: 'Diese Stufe gibt es nicht.' };
    if (p.punkte < st.schwelle) return { ok: false, fehler: 'Für Stufe ' + stufeNr + ' fehlen noch Punkte.' };
    if (p.stufen[stufeNr]) return { ok: false, fehler: 'Diese Belohnung hast du schon abgeholt.' };
    p.stufen[stufeNr] = true;
    if (st.art === 'geld') { s.geldCent += st.cent; return { ok: true, art: 'geld', menge: st.cent }; }
    if (st.art === 'kompost') { kompostSicher(s).lager += st.menge; return { ok: true, art: 'kompost', menge: st.menge }; }
    if (st.art === 'duengung') { geschenkSicher(s).gratisDuengungen += st.menge; return { ok: true, art: 'duengung', menge: st.menge }; }
    if (st.art === 'goldlack') {
      var sk = skinsSicher(s);
      if (sk.goldFrei) { s.geldCent += st.cent; return { ok: true, art: 'geld', menge: st.cent, ersatz: true }; }
      sk.goldFrei = true;
      return { ok: true, art: 'goldlack', menge: 1 };
    }
    return { ok: false, fehler: 'Unbekannte Belohnung.' };
  }

  /* ---------- Runde 3, Paket 10: Ernte-Rennen ---------- */

  function rennenSicher(s) {
    if (!s.rennen || typeof s.rennen !== 'object') s.rennen = { datum: null, aktiv: null, fortschritt: 0 };
    if (typeof s.rennen.fortschritt !== 'number') s.rennen.fortschritt = 0;
    return s.rennen;
  }
  function rennenZiel(s) { return Math.min(60, 15 + 5 * levelFuerXp(s.xp).level); }
  function rennenBelohnungCent(s) { return Math.min(50000, 15000 + 2500 * levelFuerXp(s.xp).level); }
  function rennenInfo(s, jetzt) {
    var r = rennenSicher(s);
    var aktiv = !!r.aktiv;
    return {
      ziel: rennenZiel(s),
      belohnungCent: rennenBelohnungCent(s),
      xp: 20 + 5 * levelFuerXp(s.xp).level,
      aktiv: aktiv,
      fortschritt: aktiv ? r.fortschritt : 0,
      restMs: aktiv ? Math.max(0, r.aktiv.startAm + RENNEN_DAUER_MS - jetzt) : 0,
      heuteVersucht: r.datum === berlinDatum(jetzt)
    };
  }
  // Das Rennen läuft in Echtzeit weiter, auch wenn die App geschlossen ist
  // (10 Minuten sind kurz) – der Versuch zählt für den Tag, sobald er startet.
  function rennenStarten(s, jetzt) {
    var r = rennenSicher(s);
    if (r.aktiv) {
      if (jetzt - r.aktiv.startAm <= RENNEN_DAUER_MS) return { ok: false, fehler: 'Dein Ernte-Rennen läuft schon.' };
      r.aktiv = null; // abgelaufen – der Tages-Versuch bleibt verbraucht
    }
    if (r.datum === berlinDatum(jetzt)) return { ok: false, fehler: 'Das Ernte-Rennen hast du heute schon versucht – morgen wieder.' };
    r.datum = berlinDatum(jetzt);
    r.aktiv = { startAm: jetzt, ziel: rennenZiel(s) };
    r.fortschritt = 0;
    return { ok: true, ziel: r.aktiv.ziel, belohnungCent: rennenBelohnungCent(s) };
  }
  // Zählen nur eigene Feld-Ernten (Handarbeit und Sammel-Ernte) – Karl und
  // Lisa zählen NICHT mit. Wird aus ernteAusfuehren nur ohne helfer-Flag gerufen.
  function rennenErnteZaehlen(s, menge, jetzt, ereignisse) {
    var r = rennenSicher(s);
    if (!r.aktiv) return;
    if (jetzt - r.aktiv.startAm > RENNEN_DAUER_MS) {
      var zielVorbei = r.aktiv.ziel;
      r.aktiv = null;
      ereignisse.push({ typ: 'rennen-vorbei', ziel: zielVorbei });
      return;
    }
    r.fortschritt += menge;
    if (r.fortschritt >= r.aktiv.ziel) {
      var belohnung = rennenBelohnungCent(s);
      var xp = 20 + 5 * levelFuerXp(s.xp).level;
      s.geldCent += belohnung;
      s.xp += xp;
      s.statistik.rennenGewonnen = (s.statistik.rennenGewonnen || 0) + 1;
      ereignisse.push({ typ: 'rennen-geschafft', belohnungCent: belohnung, xp: xp, fortschritt: r.fortschritt, ziel: r.aktiv.ziel });
      r.aktiv = null;
    }
  }

  /* ---------- Runde 3, Paket 5: Hofhund Bello ---------- */

  function belloSicher(s) {
    if (!s.bello || typeof s.bello !== 'object')
      s.bello = { gekauft: false, naechsterFundAm: 0, letzterFundTag: null, streicheln: 0 };
    if (typeof s.bello.gekauft !== 'boolean') s.bello.gekauft = false;
    if (typeof s.bello.naechsterFundAm !== 'number') s.bello.naechsterFundAm = 0;
    if (typeof s.bello.streicheln !== 'number') s.bello.streicheln = 0;
    return s.bello;
  }
  function belloKaufen(s) {
    var b = belloSicher(s);
    if (b.gekauft) return { ok: false, fehler: 'Bello gehört schon zu deinem Hof.' };
    if (levelFuerXp(s.xp).level < BELLO_LEVEL) return { ok: false, fehler: 'Bello gibt es erst ab Level ' + BELLO_LEVEL + '.' };
    if (s.geldCent < BELLO_PREIS_CENT) return { ok: false, fehler: 'Nicht genug Geld für Bello (2.000 €).' };
    s.geldCent -= BELLO_PREIS_CENT;
    b.gekauft = true;
    b.naechsterFundAm = 0; // erster Fund-Timer startet beim nächsten Tick
    return { ok: true, preisCent: BELLO_PREIS_CENT };
  }
  function belloStreicheln(s) {
    var b = belloSicher(s);
    if (!b.gekauft) return { ok: false, fehler: 'Du hast noch keinen Hofhund.' };
    b.streicheln += 1;
    return { ok: true, streicheln: b.streicheln };
  }
  // Bellos Fund-Prüfung läuft in aktualisiere() mit: Alle 2–4 Std. würfelt er
  // mit 50 % Chance einen Fund – höchstens 1 Fund pro Kalendertag. Offline-Zeit
  // zählt mit (der Timer ist ein Zeitstempel), aber nie mehr als 1 pro Tag.
  function belloPruefen(s, jetzt, rng, ereignisse) {
    var b = belloSicher(s);
    if (!b.gekauft) return;
    var heute = berlinDatum(jetzt);
    if (b.letzterFundTag === heute) return;
    if (!b.naechsterFundAm) { b.naechsterFundAm = jetzt + BELLO_MIN_MS + rng() * (BELLO_MAX_MS - BELLO_MIN_MS); return; }
    if (jetzt < b.naechsterFundAm) return;
    if (rng() < 0.5) {
      var wurf = rng();
      var fund = BELLO_FUNDE[BELLO_FUNDE.length - 1], kumuliert = 0;
      for (var i = 0; i < BELLO_FUNDE.length; i++) {
        kumuliert += BELLO_FUNDE[i].anteil;
        if (wurf < kumuliert) { fund = BELLO_FUNDE[i]; break; }
      }
      if (fund.geldCent) s.geldCent += fund.geldCent;
      if (fund.xp) s.xp += fund.xp;
      b.letzterFundTag = heute;
      // v14 (Paket 11): Geheim-Erfolg – Fund-Serie über aufeinanderfolgende Tage
      var gB = geheimSicher(s);
      var gestern = berlinDatum(jetzt - 24 * 60 * 60 * 1000);
      gB.belloSerie.serie = (gB.belloSerie.letzterTag === gestern) ? (gB.belloSerie.serie || 0) + 1 : 1;
      gB.belloSerie.letzterTag = heute;
      if (gB.belloSerie.serie >= 3) gB['bello-serie-3'] = true;
      s.statistik.belloFunde = (s.statistik.belloFunde || 0) + 1;
      ereignisse.push({ typ: 'bello-fund', fundId: fund.id, name: fund.name, text: fund.text, geldCent: fund.geldCent || 0, xp: fund.xp || 0 });
    }
    b.naechsterFundAm = jetzt + BELLO_MIN_MS + rng() * (BELLO_MAX_MS - BELLO_MIN_MS);
  }

  /* ---------- Runde 3, Paket 9: Wandernder Händler Kalle ---------- */

  function kalleSicher(s, jetzt) {
    if (!s.kalle || typeof s.kalle !== 'object')
      s.kalle = { datum: null, ware: null, verkauft: 0, kompostGekauft: 0, wunderGekauft: 0 };
    var heute = berlinDatum(jetzt);
    if (s.kalle.datum !== heute) {
      var rng = samenRng('kalle-' + heute);
      s.kalle = {
        datum: heute,
        ware: ROHWAREN_IDS[Math.floor(rng() * ROHWAREN_IDS.length)],
        verkauft: 0, kompostGekauft: 0, wunderGekauft: 0
      };
    }
    return s.kalle;
  }
  // Kalle steht mittwochs und samstags (Berlin) am Hof.
  function kalleInfo(s, jetzt) {
    var wd = berlinWochentag(jetzt);
    var da = wd === 3 || wd === 6;
    var k = kalleSicher(s, jetzt);
    var basis = (PFLANZEN[k.ware] || WAREN[k.ware]).basisCent;
    return {
      da: da,
      ware: k.ware,
      preisCent: Math.round(basis * 2), // Festpreis: 200 % des Basispreises
      maxStueck: KALLE_MAX_STUECK,
      verkauft: k.verkauft,
      restVerkauf: Math.max(0, KALLE_MAX_STUECK - k.verkauft),
      kompostPreisCent: KALLE_KOMPOST_PREIS_CENT, kompostRest: Math.max(0, KALLE_KOMPOST_MAX - k.kompostGekauft),
      wunderPreisCent: KALLE_WUNDER_PREIS_CENT, wunderRest: Math.max(0, KALLE_WUNDER_MAX - k.wunderGekauft)
    };
  }
  function kalleVerkaufen(s, menge, jetzt) {
    var info = kalleInfo(s, jetzt);
    if (!info.da) return { ok: false, fehler: 'Kalle ist heute nicht am Hof – er kommt mittwochs und samstags.' };
    var k = kalleSicher(s, jetzt);
    menge = Math.floor(menge);
    if (!menge || menge <= 0) return { ok: false, fehler: 'Nichts zu verkaufen da.' };
    if (menge > info.restVerkauf) return { ok: false, fehler: 'Kalle kauft heute höchstens noch ' + info.restVerkauf + ' Stück.' };
    if (lagerGesamt(s, k.ware) < menge) return { ok: false, fehler: 'So viel ' + wareName(k.ware) + ' ist nicht im Silo.' };
    wareVerbrauchen(s, k.ware, menge); // nimmt zuerst Normal, dann Silber, dann Gold
    var umsatz = info.preisCent * menge;
    k.verkauft += menge;
    s.geldCent += umsatz;
    s.xp += Math.floor(umsatz / 1000);
    s.statistik.verdientGesamtCent += umsatz;
    s.statistik.verkaeufe += 1;
    s.statistik.verkauftStueck = (s.statistik.verkauftStueck || 0) + menge;
    if (umsatz > s.statistik.groessterVerkaufCent) s.statistik.groessterVerkaufCent = umsatz;
    rekordeSetzen(s, 'wertvollsterVerkauf', umsatz, jetzt);
    if (umsatz > 10000) passPunkteGeben(s, PASS_PUNKTE.verkauf, jetzt);
    tagesVerdienstGeben(s, umsatz, jetzt); // v14: auch Kalle-Verkäufe zählen zum Tages-Verdienst
    return { ok: true, umsatzCent: umsatz, preisCent: info.preisCent, menge: menge, ware: k.ware };
  }
  function kalleKompostKaufen(s, menge, jetzt) {
    var info = kalleInfo(s, jetzt);
    if (!info.da) return { ok: false, fehler: 'Kalle ist heute nicht am Hof – er kommt mittwochs und samstags.' };
    menge = Math.floor(menge);
    if (!menge || menge <= 0) return { ok: false, fehler: 'Bitte eine Menge wählen.' };
    if (menge > info.kompostRest) return { ok: false, fehler: 'Kalle hat heute höchstens noch ' + info.kompostRest + ' Kompost.' };
    var kosten = KALLE_KOMPOST_PREIS_CENT * menge;
    if (s.geldCent < kosten) return { ok: false, fehler: 'Nicht genug Geld für den Kompost.' };
    s.geldCent -= kosten;
    kalleSicher(s, jetzt).kompostGekauft += menge;
    kompostSicher(s).lager += menge; // Kompost ist ein Verbrauchs-Gut – auch ohne Tonne lagerbar
    return { ok: true, menge: menge, kostenCent: kosten };
  }
  function kalleWunderKaufen(s, menge, jetzt) {
    var info = kalleInfo(s, jetzt);
    if (!info.da) return { ok: false, fehler: 'Kalle ist heute nicht am Hof – er kommt mittwochs und samstags.' };
    menge = Math.floor(menge);
    if (!menge || menge <= 0) return { ok: false, fehler: 'Bitte eine Menge wählen.' };
    if (menge > info.wunderRest) return { ok: false, fehler: 'Kalle hat heute höchstens noch ' + info.wunderRest + ' Wunderdünger.' };
    var kosten = KALLE_WUNDER_PREIS_CENT * menge;
    if (s.geldCent < kosten) return { ok: false, fehler: 'Nicht genug Geld für den Wunderdünger.' };
    s.geldCent -= kosten;
    kalleSicher(s, jetzt).wunderGekauft += menge;
    fundeSicher(s).wunderduenger = (fundeSicher(s).wunderduenger || 0) + menge;
    return { ok: true, menge: menge, kostenCent: kosten };
  }

  /* ---------- Runde 3, Paket 7: Hof-Dekoration & Fahrzeug-Skins ---------- */

  function dekoSicher(s) {
    if (!s.deko || typeof s.deko !== 'object') s.deko = {};
    Object.keys(DEKO).forEach(function (id) { if (typeof s.deko[id] !== 'boolean') s.deko[id] = false; });
    return s.deko;
  }
  function dekoKaufen(s, dekoId) {
    var def = DEKO[dekoId];
    if (!def) return { ok: false, fehler: 'Diese Dekoration gibt es nicht.' };
    if (def.nurPrestige) return { ok: false, fehler: 'Diese Dekoration gibt es nur über die Hof-Übergabe (Prestige).' };
    var d = dekoSicher(s);
    if (d[dekoId]) return { ok: false, fehler: 'Die ' + def.name + ' steht schon auf deinem Hof.' };
    if (s.geldCent < def.preisCent) return { ok: false, fehler: 'Nicht genug Geld für die ' + def.name + ' (' + euro(def.preisCent) + ').' };
    s.geldCent -= def.preisCent;
    d[dekoId] = true;
    return { ok: true, preisCent: def.preisCent };
  }
  function skinsSicher(s) {
    if (!s.skins || typeof s.skins !== 'object') s.skins = {};
    ['traktor', 'drescher'].forEach(function (fz) {
      if (!s.skins[fz] || typeof s.skins[fz] !== 'object') s.skins[fz] = { gekauft: { standard: true }, aktiv: 'standard' };
      if (!s.skins[fz].gekauft || typeof s.skins[fz].gekauft !== 'object') s.skins[fz].gekauft = { standard: true };
      s.skins[fz].gekauft.standard = true;
      if (!skinDef(fz, s.skins[fz].aktiv)) s.skins[fz].aktiv = 'standard';
    });
    if (typeof s.skins.goldFrei !== 'boolean') s.skins.goldFrei = false;
    return s.skins;
  }
  function skinKaufen(s, fahrzeug, skinId) {
    var def = skinDef(fahrzeug, skinId);
    if (!def) return { ok: false, fehler: 'Diese Lackierung gibt es nicht.' };
    if (def.nurPass) return { ok: false, fehler: 'Die Gold-Lackierung gibt es nur über den Hof-Pass (Stufe 10).' };
    var sk = skinsSicher(s);
    if (sk[fahrzeug].gekauft[skinId]) return { ok: false, fehler: 'Diese Lackierung hast du schon.' };
    if (s.geldCent < def.preisCent) return { ok: false, fehler: 'Nicht genug Geld für die Lackierung (' + euro(def.preisCent) + ').' };
    s.geldCent -= def.preisCent;
    sk[fahrzeug].gekauft[skinId] = true;
    sk[fahrzeug].aktiv = skinId;
    return { ok: true, preisCent: def.preisCent };
  }
  function skinWaehlen(s, fahrzeug, skinId) {
    var def = skinDef(fahrzeug, skinId);
    if (!def) return { ok: false, fehler: 'Diese Lackierung gibt es nicht.' };
    var sk = skinsSicher(s);
    var frei = sk[fahrzeug].gekauft[skinId] || (skinId === 'gold' && sk.goldFrei);
    if (!frei) return { ok: false, fehler: 'Diese Lackierung hast du noch nicht.' };
    sk[fahrzeug].aktiv = skinId;
    return { ok: true };
  }
  // Effektive Lack-Farbe für die Ansicht: Die Stufe-5-Sonderlackierung bleibt
  // den Stufe-5-Fahrzeugen vorbehalten und wird von Skins NIE überschrieben.
  // „Standard“ heißt: kein Skin – es gilt die Lackierung der Maschinen-Stufe
  // (Rückgabe null). Sonst liefert die Funktion die Skin-Farbe als Hex-Zahl.
  function skinFarbe(s, fahrzeug) {
    var sk = skinsSicher(s);
    var stufe = fahrzeug === 'traktor' ? s.maschinen.traktor : s.maschinen.maehdrescher;
    if (stufe >= 5) return fahrzeug === 'traktor' ? 0x1e5631 : 0x2b2b2b;
    if (sk[fahrzeug].aktiv === 'standard') return null;
    var def = skinDef(fahrzeug, sk[fahrzeug].aktiv) || skinDef(fahrzeug, 'standard');
    return def.farbe;
  }

  /* ---------- v12: Onboarding (Einführung für neue Spieler) ----------
     Geführte erste Schritte über der Felder-Ansicht. Die Schritte prüfen
     kumulative Statistik-Zähler – so zählt auch, was der Spieler schon vor
     Erreichen eines Schritts getan hat; die Schritte schließen der Reihe
     nach ab. Jeder Schritt gibt 25 €, der Abschluss zusätzlich 100 €.
     Nur frische Spielstände (neuesSpiel) starten aktiv; ältere Stände ohne
     das Feld bekommen per Migration „abgeschlossen“ – keine Einführung.
     Über die Einstellungen lässt sie sich erneut starten, dann ehrlich
     OHNE erneute Belohnungen (ohneBelohnung). */

  var EINFUEHRUNG_SCHRITT_CENT = 2500; // 25 € je Schritt
  var EINFUEHRUNG_ABSCHLUSS_CENT = 10000; // +100 € beim Abschluss
  var EINFUEHRUNG_SCHRITTE = [
    { id: 'ernten',    text: 'Ernte dein Weizenfeld ab, sobald es gold und reif ist (Feld antippen → Ernten).', pruefe: function (s) { return (s.statistik.ernten || 0) >= 1; } },
    { id: 'saeen',     text: 'Säe eine Pflanze auf dem gepflügten Feld (Feld antippen → Pflanze wählen).',      pruefe: function (s) { return (s.statistik.saeungen || 0) >= 1; } },
    { id: 'verkaufen', text: 'Verkaufe deine erste Ware im Markt (unten auf „Markt“ tippen).',                  pruefe: function (s) { return (s.statistik.verkaeufe || 0) >= 1; } },
    { id: 'pfluegen',  text: 'Pflüge das brache Feld (Feld antippen → Pflügen).',                                pruefe: function (s) { return (s.statistik.pfluegungen || 0) >= 1; } }
  ];

  function einfuehrungSicher(s) {
    if (!s.einfuehrung || typeof s.einfuehrung !== 'object') {
      // Älterer Spielstand ohne Einführungs-Feld: KEINE Einführung starten.
      s.einfuehrung = { aktiv: false, schritt: EINFUEHRUNG_SCHRITTE.length, ohneBelohnung: false, abgeschlossen: true, willkommenGezeigt: true };
      return s.einfuehrung;
    }
    var e = s.einfuehrung;
    if (typeof e.aktiv !== 'boolean') e.aktiv = false;
    if (typeof e.schritt !== 'number' || isNaN(e.schritt)) e.schritt = 0;
    e.schritt = Math.max(0, Math.min(EINFUEHRUNG_SCHRITTE.length, Math.floor(e.schritt)));
    if (typeof e.ohneBelohnung !== 'boolean') e.ohneBelohnung = false;
    if (typeof e.abgeschlossen !== 'boolean') e.abgeschlossen = e.schritt >= EINFUEHRUNG_SCHRITTE.length;
    if (typeof e.willkommenGezeigt !== 'boolean') e.willkommenGezeigt = true;
    return e;
  }

  function einfuehrungInfo(s) {
    var e = einfuehrungSicher(s);
    var aktuell = e.aktiv && e.schritt < EINFUEHRUNG_SCHRITTE.length ? EINFUEHRUNG_SCHRITTE[e.schritt] : null;
    return {
      aktiv: e.aktiv,
      abgeschlossen: e.abgeschlossen,
      schrittNr: Math.min(e.schritt + 1, EINFUEHRUNG_SCHRITTE.length), // 1-basiert für die Anzeige
      gesamt: EINFUEHRUNG_SCHRITTE.length,
      erledigt: e.schritt,
      text: aktuell ? aktuell.text : null,
      schrittId: aktuell ? aktuell.id : null,
      ohneBelohnung: e.ohneBelohnung,
      willkommenGezeigt: e.willkommenGezeigt
    };
  }

  // Prüft die Schritte der Reihe nach und zahlt fällige Belohnungen aus.
  // Gibt die neu abgeschlossenen Schritte zurück (für Meldungen in der App).
  function einfuehrungPruefen(s) {
    var e = einfuehrungSicher(s);
    var neu = [];
    if (!e.aktiv) return neu;
    while (e.schritt < EINFUEHRUNG_SCHRITTE.length) {
      var def = EINFUEHRUNG_SCHRITTE[e.schritt];
      if (!def.pruefe(s)) break;
      var belohnung = e.ohneBelohnung ? 0 : EINFUEHRUNG_SCHRITT_CENT;
      e.schritt += 1;
      var abgeschlossen = false;
      if (e.schritt >= EINFUEHRUNG_SCHRITTE.length) {
        e.aktiv = false;
        e.abgeschlossen = true;
        abgeschlossen = true;
        if (!e.ohneBelohnung) belohnung += EINFUEHRUNG_ABSCHLUSS_CENT;
      }
      if (belohnung > 0) s.geldCent += belohnung;
      neu.push({ id: def.id, schrittNr: e.schritt, belohnungCent: belohnung, abgeschlossen: abgeschlossen });
    }
    return neu;
  }

  function einfuehrungUeberspringen(s) {
    var e = einfuehrungSicher(s);
    e.aktiv = false;
    e.abgeschlossen = true;
    e.willkommenGezeigt = true;
    return { ok: true };
  }

  // Erneut starten (Einstellungen): läuft ohne Belohnungen – die gab es nur
  // beim ersten Durchlauf.
  function einfuehrungNeustarten(s) {
    var e = einfuehrungSicher(s);
    e.aktiv = true;
    e.schritt = 0;
    e.ohneBelohnung = true;
    e.abgeschlossen = false;
    e.willkommenGezeigt = true;
    return { ok: true };
  }

  /* ---------- v12: Hof teilen (Text-Zusammenfassung, Web Share / Kopieren) ---------- */

  function hofTeilenText(s, jetzt) {
    var wertung = hofWertung(s);
    var lvl = levelFuerXp(s.xp).level;
    var albumF = albumFortschritt(s);
    var erfolgeZahl = erfolgePruefen(s).filter(function (e) { return e.erreicht; }).length;
    var rk = rekordeSicher(s);
    var maschinenSumme = s.maschinen.traktor + s.maschinen.saemaschine + s.maschinen.maehdrescher;
    function datumText(d) { return d ? ' (' + String(d).split('-').reverse().join('.') + ')' : ''; }
    var zeilen = [
      '🌾 Mein Hof in „Chantis Farm“',
      wertung.emoji + ' Hof-Titel: ' + wertung.titel + ' · ⭐ Level ' + lvl,
      '💰 Verdient gesamt: ' + formatGeld(s.statistik.verdientGesamtCent),
      '🚜 Felder: ' + s.felderBesitz + ' von ' + MAX_FELDER + ' · Maschinen-Stufen gesamt: ' + maschinenSumme + ' von 15'
    ];
    if (rk.groessteErnte && rk.groessteErnte.wert > 0)
      zeilen.push('🌾 Größte Ernte: ' + rk.groessteErnte.wert + ' Stück' + datumText(rk.groessteErnte.datum));
    if (rk.wertvollsterVerkauf && rk.wertvollsterVerkauf.wert > 0)
      zeilen.push('💸 Wertvollster Verkauf: ' + formatGeld(rk.wertvollsterVerkauf.wert) + datumText(rk.wertvollsterVerkauf.datum));
    zeilen.push('📖 Sammel-Album: ' + albumF.anzahl + ' von ' + albumF.gesamt + ' Waren · 🏆 Erfolge: ' + erfolgeZahl + ' von ' + ERFOLGE.length);
    zeilen.push('Dein Hof. Deine Regeln.');
    return zeilen.join('\n');
  }


  /* ==================================================================
     Runde 4 – Tycoon (v14): Autoplay, Forschung, Boden, Gebäude-Stufen,
     Anbaugeräte, Freischalt-Ziele, Meilensteine, Geheim-Erfolge, Prestige.
     Balance-Leitplanke: Automatik druckt kein Geld – jede Automatik-Aktion
     kostet Betriebskosten, Silo voll pausiert, Qualität/Funde/Riesen-Ernte
     bleiben Handarbeit vorbehalten oder reduziert.
     ================================================================== */

  /* ---------- Paket 1: Feld-Automatik ---------- */
  var AUTOMATIK_KOSTEN_CENT = 200; // 2 € Betriebskosten je Automatik-Aktion (Pflügen/Säen/Ernten)
  var AUTOMATIK_LEVEL = 5; // ab Spieler-Level 5 …
  var AUTOMATIK_SAE_STUFE = 3; // … und Sämaschine Stufe ≥ 3

  function automatikSicherFeld(f) {
    if (!f.automatik || typeof f.automatik !== 'object') f.automatik = { an: false, pflanze: null, pause: null };
    if (typeof f.automatik.an !== 'boolean') f.automatik.an = false;
    if (typeof f.automatik.pflanze !== 'string' || !PFLANZEN[f.automatik.pflanze]) f.automatik.pflanze = null;
    if (['silo', 'geld', null].indexOf(f.automatik.pause) < 0) f.automatik.pause = null;
    return f.automatik;
  }
  // Betriebskosten je Automatik-Aktion – Forschungs-Zweig „Automatik“ senkt sie.
  function automatikKostenCent(s) {
    return Math.max(0, Math.round(AUTOMATIK_KOSTEN_CENT * Math.pow(0.9, forschungSicher(s).automatik)));
  }
  // Helfer-Löhne sinken ebenfalls mit dem Forschungs-Zweig „Automatik“
  // (−10 % je Stufe, laut Forschungs-Datei) – gilt für Karl, Lisa und Tom.
  function helferKostenFaktor(s) { return Math.pow(0.9, forschungSicher(s).automatik); }

  function automatikFreigeschaltet(s) {
    return levelFuerXp(s.xp).level >= AUTOMATIK_LEVEL && s.maschinen.saemaschine >= AUTOMATIK_SAE_STUFE;
  }
  // Anzahl gleichzeitiger Automatik-Felder nach Level (Brief): L5–6: 2,
  // L7–8: 4, L9–10: 6, ab L11: alle 12. Forschung Automatik Stufe 4: +1.
  function automatikLimit(s) {
    if (!automatikFreigeschaltet(s)) return 0;
    var lvl = levelFuerXp(s.xp).level;
    var basis = lvl >= 11 ? MAX_FELDER : (lvl >= 9 ? 6 : (lvl >= 7 ? 4 : 2));
    if (forschungSicher(s).automatik >= 4) basis += 1;
    return Math.min(MAX_FELDER, basis);
  }
  function automatikAnzahl(s) {
    var n = 0;
    s.felder.forEach(function (f) { if (f.id <= s.felderBesitz && automatikSicherFeld(f).an) n++; });
    return n;
  }
  function automatikPflanze(s, f) {
    var a = automatikSicherFeld(f);
    return a.pflanze || f.letztePflanze || f.pflanze || 'weizen';
  }
  function automatikSetzen(s, feldId, an, pflanzeId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.baum || f.reben) return { ok: false, fehler: 'Baum- und Reben-Felder haben keine Feld-Automatik.' };
    var a = automatikSicherFeld(f);
    if (an) {
      if (!automatikFreigeschaltet(s)) return { ok: false, fehler: 'Die Feld-Automatik gibt es ab Level ' + AUTOMATIK_LEVEL + ' und Sämaschine Stufe ' + AUTOMATIK_SAE_STUFE + '.' };
      if (!a.an && automatikAnzahl(s) >= automatikLimit(s)) return { ok: false, fehler: 'Du hast schon ' + automatikLimit(s) + ' Automatik-Felder (Limit für dein Level).' };
      if (pflanzeId) {
        if (!PFLANZEN[pflanzeId]) return { ok: false, fehler: 'Unbekannte Pflanze.' };
        a.pflanze = pflanzeId;
      }
      a.an = true;
      a.pause = null;
    } else {
      a.an = false;
      a.pause = null;
    }
    return { ok: true };
  }

  // Die Endlosschleife eines Automatik-Felds (ein Schritt je Tick):
  // erntereif → ernten → brach → pflügen → gepflügt → säen → wachsend …
  // Kosten: Betriebskosten je gestarteter Aktion + normale Saat-Kosten.
  // Geld nie unter 0: reicht es nicht, pausiert das Feld (pause='geld').
  // Silo voll pausiert bei der Ernte (pause='silo'). KEINE Funde, KEINE
  // Riesen-Ernte (ernteAusfuehren mit automatik-Flag), Schädlinge bleiben.
  function automatikVerarbeiten(s, jetzt, ereignisse, rng) {
    var limit = automatikLimit(s);
    if (limit <= 0) return;
    var aktiv = 0;
    s.felder.forEach(function (f) { if (f.id <= s.felderBesitz && automatikSicherFeld(f).an) aktiv++; });
    if (aktiv > limit) return; // ehrlich: über dem Limit startet nichts Neues
    var kosten = automatikKostenCent(s);
    s.felder.forEach(function (f) {
      if (f.id > s.felderBesitz || f.baum || f.reben) return;
      var a = automatikSicherFeld(f);
      if (!a.an || f.aktion) return;
      function pauseSetzen(grund) {
        if (a.pause !== grund) {
          a.pause = grund;
          if (ereignisse) ereignisse.push({ typ: 'automatik-pause', feldId: f.id, grund: grund });
        }
      }
      if (f.zustand === 'erntereif') {
        var menge = erwarteterErtrag(s, f);
        if (siloFrei(s) < menge) { pauseSetzen('silo'); return; }
        if (s.geldCent < kosten) { pauseSetzen('geld'); return; }
        if (aktiveAktionen(s, 'ernten') >= erntenParallel(s)) return; // Drescher busy – nächster Tick
        s.geldCent -= kosten;
        f.aktion = { typ: 'ernten', start: jetzt, ende: jetzt + drescherDaten(s).erntenMs * tempoFaktor(s), automatik: true };
        a.pause = null;
        if (ereignisse) ereignisse.push({ typ: 'automatik-aktion', feldId: f.id, aktion: 'ernten', kostenCent: kosten });
      } else if (f.zustand === 'brach') {
        if (aktiveAktionen(s, 'pfluegen') >= pfluegenParallel(s)) return;
        if (s.geldCent < kosten) { pauseSetzen('geld'); return; }
        s.geldCent -= kosten;
        f.aktion = { typ: 'pfluegen', start: jetzt, ende: jetzt + traktorDaten(s).pfluegenMs * tempoFaktor(s), automatik: true };
        a.pause = null;
        if (ereignisse) ereignisse.push({ typ: 'automatik-aktion', feldId: f.id, aktion: 'pfluegen', kostenCent: kosten });
      } else if (f.zustand === 'gepfluegt') {
        if (aktiveAktionen(s, 'saeen') >= 1) return;
        var ziel = automatikPflanze(s, f);
        if (levelFuerXp(s.xp).level < PFLANZEN[ziel].level) ziel = 'weizen';
        var saat = saatKostenCent(s, ziel);
        if (s.geldCent < kosten + saat) { pauseSetzen('geld'); return; }
        s.geldCent -= kosten + saat;
        f.aktion = { typ: 'saeen', start: jetzt, ende: jetzt + saeDaten(s).saeenMs * tempoFaktor(s), pflanze: ziel, automatik: true };
        a.pause = null;
        if (ereignisse) ereignisse.push({ typ: 'automatik-aktion', feldId: f.id, aktion: 'saeen', kostenCent: kosten, pflanze: ziel });
      } else {
        if (a.pause) a.pause = null; // wachsend: nichts zu tun, Pause hinfällig
      }
    });
  }

  /* ---------- Paket 8: Anbaugeräte & Parallel-Werte ---------- */
  var GERAETE = {
    schneidwerk:  { id: 'schneidwerk',  name: 'Breites Schneidwerk', emoji: '🌾', preisCent: 1200000, text: 'Der Mähdrescher erntet +1 Feld parallel.' },
    frontlader:   { id: 'frontlader',   name: 'Frontlader',          emoji: '🏗️', preisCent: 900000,  text: 'Der Traktor pflügt +1 Feld parallel – und trägt in der 3D-Ansicht einen Frontlader-Arm.' },
    drillmaschine:{ id: 'drillmaschine', name: 'Drillmaschine',      emoji: '🌱', preisCent: 1800000, text: 'Direktsaat: Auf brachen Feldern direkt säen – ohne Pflügen, dafür +50 % Sä-Zeit. (Ab Sämaschine Stufe 4.)' }
  };
  function geraeteSicher(s) {
    if (!s.geraete || typeof s.geraete !== 'object') s.geraete = { schneidwerk: false, frontlader: false, drillmaschine: false };
    Object.keys(GERAETE).forEach(function (id) { if (typeof s.geraete[id] !== 'boolean') s.geraete[id] = false; });
    return s.geraete;
  }
  function geraetBedingung(s, id) {
    if (id === 'schneidwerk') return s.maschinen.maehdrescher >= 3 ? null : 'Erst ab Mähdrescher Stufe 3.';
    if (id === 'drillmaschine') return s.maschinen.saemaschine >= 4 ? null : 'Erst ab Sämaschine Stufe 4.';
    return null;
  }
  function geraetKaufen(s, id) {
    var def = GERAETE[id];
    if (!def) return { ok: false, fehler: 'Unbekanntes Gerät.' };
    var g = geraeteSicher(s);
    if (g[id]) return { ok: false, fehler: 'Du hast das Gerät schon.' };
    var sperre = geraetBedingung(s, id);
    if (sperre) return { ok: false, fehler: sperre };
    if (s.geldCent < def.preisCent) return { ok: false, fehler: 'Nicht genug Geld für ' + def.name + ' (' + formatGeld(def.preisCent) + ').' };
    s.geldCent -= def.preisCent;
    g[id] = true;
    return { ok: true, preisCent: def.preisCent };
  }
  // Zentrale Parallel-Werte: Maschinen-Stufe + Anbaugeräte.
  function pfluegenParallel(s) { return traktorDaten(s).parallel + (geraeteSicher(s).frontlader ? 1 : 0); }
  function erntenParallel(s) { return 1 + (geraeteSicher(s).schneidwerk ? 1 : 0); }

  /* ---------- Paket 5: Forschungs-Baum „Hof-Labor“ ---------- */
  var FORSCHUNG_PREISE_CENT = [150000, 500000, 1500000, 4500000]; // je Zweig: Stufe 1–4
  var FORSCHUNG = {
    ertrag:   { id: 'ertrag',   name: 'Ertrag',   emoji: '🌾', text: '+5 % Ertrag je Stufe (max. +20 %)' },
    tempo:    { id: 'tempo',    name: 'Tempo',    emoji: '⚡', text: '−8 % auf alle Aktions- und Wachstums-Dauern je Stufe (max. −32 %)' },
    handel:   { id: 'handel',   name: 'Handel',   emoji: '💰', text: '+3 % auf alle Verkaufspreise je Stufe (max. +12 %)' },
    automatik:{ id: 'automatik', name: 'Automatik', emoji: '🤖', text: '−10 % Automatik-Betriebskosten und Helfer-Löhne je Stufe; Stufe 4: +1 Automatik-Feld' }
  };
  var FORSCHUNG_IDS = ['ertrag', 'tempo', 'handel', 'automatik'];
  function forschungSicher(s) {
    if (!s.forschung || typeof s.forschung !== 'object') s.forschung = { ertrag: 0, tempo: 0, handel: 0, automatik: 0 };
    FORSCHUNG_IDS.forEach(function (id) {
      var w = s.forschung[id];
      if (typeof w !== 'number' || isNaN(w)) w = 0;
      s.forschung[id] = Math.max(0, Math.min(4, Math.floor(w)));
    });
    return s.forschung;
  }
  function forschungKaufen(s, zweig) {
    var def = FORSCHUNG[zweig];
    if (!def) return { ok: false, fehler: 'Unbekannter Forschungs-Zweig.' };
    var f = forschungSicher(s);
    if (f[zweig] >= 4) return { ok: false, fehler: 'Dieser Zweig ist schon voll erforscht.' };
    var preis = FORSCHUNG_PREISE_CENT[f[zweig]];
    if (s.geldCent < preis) return { ok: false, fehler: 'Nicht genug Geld für die Forschung (' + formatGeld(preis) + ').' };
    s.geldCent -= preis;
    f[zweig] += 1;
    return { ok: true, preisCent: preis, stufe: f[zweig] };
  }
  // Zentrale Faktoren (wirken überall konsistent):
  function ertragFaktor(s) { return Math.pow(1.05, forschungSicher(s).ertrag); }       // +5 % je Stufe, multiplikativ
  function tempoFaktor(s) { return Math.pow(0.92, forschungSicher(s).tempo); }          // −8 % je Stufe auf alle Dauern
  function handelFaktor(s) { return 1 + 0.03 * forschungSicher(s).handel; }             // +3 % je Stufe auf Verkaufspreise
  function generationFaktor(s) { return 1 + Math.min(0.20, 0.02 * prestigeSicher(s).generation); } // Prestige: +2 % je Übergabe, max. +20 %

  /* ---------- Paket 6: Bodenqualität je Feld ---------- */
  var BODEN_PREISE_CENT = [40000, 120000, 350000, 900000]; // Ausbau auf Stufe 2, 3, 4, 5
  function bodenStufe(f) {
    var w = f && f.boden;
    if (typeof w !== 'number' || isNaN(w)) return 1;
    return Math.max(1, Math.min(5, Math.floor(w)));
  }
  function bodenFaktor(f) { return 1 + 0.04 * (bodenStufe(f) - 1); } // +4 % Ertrag je Stufe über 1 (max. +16 %)
  function bodenKaufen(s, feldId) {
    var f = feld(s, feldId);
    if (!f || feldId > s.felderBesitz) return { ok: false, fehler: 'Feld gehört dir nicht.' };
    if (f.baum || f.reben) return { ok: false, fehler: 'Für Baum- und Reben-Felder gibt es keinen Boden-Ausbau.' };
    var stufe = bodenStufe(f);
    if (stufe >= 5) return { ok: false, fehler: 'Der Boden ist schon auf Stufe 5 – besser geht es nicht.' };
    var preis = BODEN_PREISE_CENT[stufe - 1];
    if (s.geldCent < preis) return { ok: false, fehler: 'Nicht genug Geld für den Boden-Ausbau (' + formatGeld(preis) + ').' };
    s.geldCent -= preis;
    f.boden = stufe + 1;
    return { ok: true, preisCent: preis, stufe: stufe + 1 };
  }

  /* ---------- Paket 7: Gebäude-Stufen ---------- */
  // Ausbau-Preise: Stufe 2 = 60 %, Stufe 3 = 150 % des Kaufpreises,
  // gerundet auf volle 10 € (1.000 Cent).
  function rund10Euro(cent) { return Math.round(cent / 1000) * 1000; }
  function gebaeudeAusbauPreis(basisCent, zielStufe) {
    if (zielStufe === 2) return rund10Euro(basisCent * 0.6);
    if (zielStufe === 3) return rund10Euro(basisCent * 1.5);
    return null;
  }
  function verarbeitungStufe(s, gid) {
    var v = verarbeitungSicher(s)[gid];
    var w = v && v.stufe;
    if (typeof w !== 'number' || isNaN(w)) return 1;
    return Math.max(1, Math.min(3, Math.floor(w)));
  }
  // Laufzeit eines Verarbeitungs-Gebäudes: Basis × Stufe-2-Bonus (−30 % ab
  // Stufe 2) × Forschungs-Tempo. Stufe 3 erlaubt einen zweiten parallelen Lauf.
  function verarbeitungDauerMs(s, gid) {
    var g = VERARBEITUNG[gid];
    if (!g) return 0;
    var faktor = verarbeitungStufe(s, gid) >= 2 ? 0.7 : 1;
    return Math.round(g.dauerMs * faktor * tempoFaktor(s));
  }
  function verarbeitungMaxLaeufe(s, gid) { return verarbeitungStufe(s, gid) >= 3 ? 2 : 1; }
  function gebaeudeAusbauen(s, gid) {
    var g = VERARBEITUNG[gid];
    if (!g) return { ok: false, fehler: 'Unbekanntes Gebäude.' };
    var v = verarbeitungSicher(s)[gid];
    if (!v.gekauft) return { ok: false, fehler: 'Du hast die ' + g.name + ' noch nicht gebaut.' };
    var stufe = verarbeitungStufe(s, gid);
    if (stufe >= 3) return { ok: false, fehler: 'Die ' + g.name + ' ist schon auf Stufe 3 – maximal ausgebaut.' };
    var preis = gebaeudeAusbauPreis(g.preisCent, stufe + 1);
    if (s.geldCent < preis) return { ok: false, fehler: 'Nicht genug Geld für den Ausbau (' + formatGeld(preis) + ').' };
    s.geldCent -= preis;
    v.stufe = stufe + 1;
    return { ok: true, preisCent: preis, stufe: stufe + 1 };
  }
  // Bienen/Hühner-Stufen (Brief-Werte): Stufe 2 = Lager 12 bzw. 24,
  // Stufe 3 = Produktion alle 7 Min. (Honig) bzw. 3,5 Min. (Eier).
  function tiereStufe(s, art) {
    var p = s[art];
    var w = p && p.stufe;
    if (typeof w !== 'number' || isNaN(w)) return 1;
    return Math.max(1, Math.min(3, Math.floor(w)));
  }
  function bienenMax(s) { return tiereStufe(s, 'bienen') >= 2 ? 12 : BIENEN_MAX; }
  function bienenIntervallMs(s) { return tiereStufe(s, 'bienen') >= 3 ? 7 * 60 * 1000 : BIENEN_INTERVALL_MS; }
  function huehnerMax(s) { return tiereStufe(s, 'huehner') >= 2 ? 24 : HUEHNER_MAX; }
  function huehnerIntervallMs(s) { return tiereStufe(s, 'huehner') >= 3 ? 3.5 * 60 * 1000 : HUEHNER_INTERVALL_MS; }
  function tiereAusbauen(s, art) {
    var istBienen = art === 'bienen';
    var p = s[art];
    if (!p || !p.gekauft) return { ok: false, fehler: 'Du hast den ' + (istBienen ? 'Bienenstock' : 'Hühnerstall') + ' noch nicht.' };
    var stufe = tiereStufe(s, art);
    if (stufe >= 3) return { ok: false, fehler: 'Schon auf Stufe 3 – maximal ausgebaut.' };
    var basis = istBienen ? BIENEN_PREIS_CENT : HUEHNER_PREIS_CENT;
    var preis = gebaeudeAusbauPreis(basis, stufe + 1);
    if (s.geldCent < preis) return { ok: false, fehler: 'Nicht genug Geld für den Ausbau (' + formatGeld(preis) + ').' };
    s.geldCent -= preis;
    p.stufe = stufe + 1;
    return { ok: true, preisCent: preis, stufe: stufe + 1 };
  }

  /* ---------- Paket 4: Offline-Stufen ---------- */
  var OFFLINE_STUFEN = [
    { stufe: 1, stunden: 8,  preisCent: 0,       level: 1 },
    { stufe: 2, stunden: 12, preisCent: 600000,  level: 7 },
    { stufe: 3, stunden: 24, preisCent: 2500000, level: 10 }
  ];
  function offlineStufeSicher(s) {
    var w = s.offlineStufe;
    if (typeof w !== 'number' || isNaN(w)) w = 1;
    s.offlineStufe = Math.max(1, Math.min(3, Math.floor(w)));
    return s.offlineStufe;
  }
  function offlineCapMs(s) { return OFFLINE_STUFEN[offlineStufeSicher(s) - 1].stunden * 60 * 60 * 1000; }
  function offlineKaufen(s) {
    var stufe = offlineStufeSicher(s);
    if (stufe >= 3) return { ok: false, fehler: 'Dein Offline-Ausbau ist schon auf Stufe 3 (24 Std.).' };
    var ziel = OFFLINE_STUFEN[stufe];
    if (levelFuerXp(s.xp).level < ziel.level) return { ok: false, fehler: 'Offline-Stufe ' + ziel.stufe + ' gibt es erst ab Level ' + ziel.level + '.' };
    if (s.geldCent < ziel.preisCent) return { ok: false, fehler: 'Nicht genug Geld für den Offline-Ausbau (' + formatGeld(ziel.preisCent) + ').' };
    s.geldCent -= ziel.preisCent;
    s.offlineStufe = ziel.stufe;
    return { ok: true, preisCent: ziel.preisCent, stufe: ziel.stufe, stunden: ziel.stunden };
  }
  // Strukturierter „Willkommen zurück“-Bericht aus den Offline-Ereignissen.
  function offlineBerichtBauen(ereignisse, dauerMs, gedeckelt, geldDeltaCent, verdientDeltaCent) {
    var bericht = {
      dauerMs: dauerMs, gedeckelt: gedeckelt,
      geldDeltaCent: geldDeltaCent, verdientCent: Math.max(0, verdientDeltaCent),
      geerntet: {}, produziert: {}, belloFunde: [], automatikAktionen: 0,
      autoVerkaufCent: 0, auftraegeAbgelaufen: 0, besonderheiten: [],
      betriebeCent: 0, betriebeZyklen: 0 // v15: Verdienst der Hof-Betriebe in der Abwesenheit
    };
    (ereignisse || []).forEach(function (e) {
      if (e.typ === 'geerntet') bericht.geerntet[e.pflanze] = (bericht.geerntet[e.pflanze] || 0) + e.menge;
      else if (e.typ === 'helfer-abgeholt' || e.typ === 'lisa-abgeholt' || e.typ === 'tom-abgeholt') bericht.produziert[e.ware] = (bericht.produziert[e.ware] || 0) + (e.menge || 0);
      else if (e.typ === 'bello-fund') bericht.belloFunde.push({ name: e.name, text: e.text });
      else if (e.typ === 'automatik-aktion') bericht.automatikAktionen++;
      else if (e.typ === 'auto-verkauf') bericht.autoVerkaufCent += e.umsatzCent || 0;
      else if (e.typ === 'betrieb-auszahlung') { bericht.betriebeCent += e.betragCent || 0; bericht.betriebeZyklen += e.zyklen || 0; }
      else if (e.typ === 'automatik-pause' && e.grund === 'silo') bericht.besonderheiten.push('Ein Automatik-Feld pausiert: Silo voll.');
      else if (e.typ === 'automatik-pause' && e.grund === 'geld') bericht.besonderheiten.push('Ein Automatik-Feld pausiert: Geld reicht nicht für die Betriebskosten.');
      else if (e.typ === 'saeen-geld-fehlt') bericht.besonderheiten.push('Für ein Feld aus der Sä-Warteschlange hat das Geld nicht gereicht.');
      else if (e.typ === 'ziel-erfuellt') bericht.besonderheiten.push('Wochen-Ziel erfüllt: ' + e.text + ' (+' + formatGeld(e.belohnungCent) + ')');
    });
    return bericht;
  }

  /* ---------- Paket 3: Auto-Verkauf & Auto-Verarbeitung ---------- */
  var AUTO_VERKAUF_SCHWELLEN = [1.1, 1.3, 1.5]; // 110 % / 130 % / 150 % des Basispreises
  var AUTO_VERARBEITUNG_STROM_CENT = 100; // 1 € Strom je automatisch gestartetem Lauf
  function autoVerkaufSicher(s) {
    if (!s.autoVerkauf || typeof s.autoVerkauf !== 'object') s.autoVerkauf = {};
    ALLE_WAREN_IDS.forEach(function (id) {
      var w = s.autoVerkauf[id];
      if (AUTO_VERKAUF_SCHWELLEN.indexOf(w) < 0) s.autoVerkauf[id] = 0;
    });
    return s.autoVerkauf;
  }
  function autoVerkaufSetzen(s, wareId, faktor) {
    if (!wareInfo(wareId)) return { ok: false, fehler: 'Unbekannte Ware.' };
    var av = autoVerkaufSicher(s);
    if (faktor === 0 || faktor === null) { av[wareId] = 0; return { ok: true }; }
    if (AUTO_VERKAUF_SCHWELLEN.indexOf(faktor) < 0) return { ok: false, fehler: 'Unbekannte Schwelle.' };
    av[wareId] = faktor;
    return { ok: true };
  }
  // Effektiver Preisfaktor einer Ware = aktueller Verkaufspreis ÷ Basispreis
  // (inkl. aller Boni und Forschungs-/Generationen-Faktoren).
  function preisFaktor(s, wareId, jetzt) {
    var w = wareInfo(wareId);
    if (!w) return 0;
    return marktPreisCent(s, wareId, jetzt) / w.basisCent;
  }
  // Verkauft den kompletten NORMAL-Bestand einer Ware, sobald ihr effektiver
  // Preisfaktor die Schwelle erreicht. Nie Silber/Gold, nie unter der
  // Schwelle – und der Glücksklee-Bonus wird NICHT verbraucht.
  function autoVerkaufPruefen(s, jetzt, ereignisse) {
    var av = autoVerkaufSicher(s);
    var summe = 0;
    ALLE_WAREN_IDS.forEach(function (wareId) {
      var schwelle = av[wareId] || 0;
      if (!schwelle) return;
      var bestandNormal = s.lager[wareId] || 0;
      if (bestandNormal <= 0) return;
      if (preisFaktor(s, wareId, jetzt) < schwelle) return;
      var r = verkaufen(s, wareId, bestandNormal, jetzt, null, { ohneKlee: true, auto: true });
      if (r.ok) {
        summe += r.umsatzCent;
        if (ereignisse) ereignisse.push({ typ: 'auto-verkauf', ware: wareId, menge: r.menge, umsatzCent: r.umsatzCent, schwelle: schwelle });
      }
    });
    return summe;
  }
  function verarbeitungAutoSetzen(s, gid, an) {
    if (!VERARBEITUNG[gid]) return { ok: false, fehler: 'Unbekanntes Gebäude.' };
    var v = verarbeitungSicher(s)[gid];
    if (!v.gekauft) return { ok: false, fehler: 'Du hast dieses Gebäude noch nicht gebaut.' };
    v.auto = !!an;
    return { ok: true };
  }
  // Auto-Verarbeitung: startet einen neuen Lauf, sobald das Gebäude frei ist
  // (vorheriger Lauf abgeholt) und genug Eingangs-Ware da ist (Verbrauch wie
  // immer: Normal zuerst). Kostet 1 € Strom je Lauf. Abholen bleibt manuell
  // bzw. Lisas Aufgabe (Verarbeitungs-Chefin).
  function autoVerarbeitungPruefen(s, jetzt, ereignisse) {
    var v = verarbeitungSicher(s);
    Object.keys(VERARBEITUNG).forEach(function (gid) {
      var eintrag = v[gid];
      if (!eintrag.gekauft || !eintrag.auto) return;
      var st = verarbeitungStatus(s, gid, jetzt);
      if (st.zustand !== 'frei') return;
      if (s.geldCent < AUTO_VERARBEITUNG_STROM_CENT) return;
      var r = verarbeitungStarten(s, gid, jetzt);
      if (r.ok) {
        s.geldCent -= AUTO_VERARBEITUNG_STROM_CENT;
        if (ereignisse) ereignisse.push({ typ: 'auto-verarbeitung', gebaeude: gid, stromCent: AUTO_VERARBEITUNG_STROM_CENT });
      }
    });
  }

  /* ---------- Paket 2: Hof-Manager-Rollen & Azubi Tom ---------- */
  var KARL_ROLLEN = {
    erntechef:  { id: 'erntechef',  name: 'Ernte-Chef',  text: 'Wie bisher – und startet pausierte Automatik-Schleifen neu, sobald Geld/Silo wieder passen.' },
    allrounder: { id: 'allrounder', name: 'Allrounder',  text: 'Das bisherige Verhalten: ernten, abholen, einsammeln – ohne Rollen-Bonus.' }
  };
  var LISA_ROLLEN = {
    verarbeitung: { id: 'verarbeitung', name: 'Verarbeitungs-Chefin', text: 'Wie bisher: holt fertige Verarbeitung ab und sammelt Honig & Eier ein.' },
    verkauf:      { id: 'verkauf',      name: 'Verkaufs-Profi',       text: 'Zusätzlich Notverkauf-Schutz: Ist das Silo zu ≥ 95 % voll, verkauft sie die billigste Normal-Ware zum aktuellen Marktpreis.' }
  };
  var TOM_PREIS_CENT = 8000, TOM_LEVEL = 8; // Azubi Tom: 80 € / 30 Min., ab Level 8
  var TOM_DAUER_MS = 30 * 60 * 1000, TOM_MAX_MS = 2 * 60 * 60 * 1000;

  function tomSicher(s) {
    if (!s.tom || typeof s.tom !== 'object' || typeof s.tom.aktivBis !== 'number') s.tom = { aktivBis: 0 };
    return s.tom;
  }
  function tomAktiv(s, jetzt) { return tomSicher(s).aktivBis > jetzt; }
  function tomAnheuern(s, jetzt) {
    if (levelFuerXp(s.xp).level < TOM_LEVEL) return { ok: false, fehler: 'Azubi Tom gibt es erst ab Level ' + TOM_LEVEL + '.' };
    var t = tomSicher(s);
    var neuBis = Math.max(jetzt, t.aktivBis) + TOM_DAUER_MS;
    if (neuBis - jetzt > TOM_MAX_MS) return { ok: false, fehler: 'Tom kann höchstens 2 Stunden am Stück arbeiten.' };
    var preis = Math.round(TOM_PREIS_CENT * helferKostenFaktor(s));
    if (s.geldCent < preis) return { ok: false, fehler: 'Nicht genug Geld für Azubi Tom (' + euro(preis) + ').' };
    s.geldCent -= preis;
    t.aktivBis = neuBis;
    return { ok: true, preisCent: preis, aktivBis: neuBis };
  }
  // Toms Durchlauf: NUR Honig/Eier einsammeln und Blattläuse behandeln
  // (10 € wie üblich, nur bei Guthaben). Keine Feld-Ernte, keine Verarbeitung.
  function tomArbeiten(s, jetzt, ereignisse) {
    var gearbeitet = 0;
    s.felder.forEach(function (f) {
      if (f.id > s.felderBesitz || !f.befall) return;
      if (s.geldCent < SCHAEDLING_BEHANDLUNG_CENT) return;
      var rb = schaedlingBehandeln(s, f.id);
      if (rb.ok) { gearbeitet++; if (ereignisse) ereignisse.push({ typ: 'tom-behandlung', feldId: f.id, pflanze: f.pflanze }); }
    });
    if (s.bienen && s.bienen.gekauft && s.bienen.menge > 0) {
      var rh = honigErnten(s);
      if (rh.ok) { gearbeitet++; if (ereignisse) ereignisse.push({ typ: 'tom-abgeholt', ware: 'honig', menge: rh.menge }); }
    }
    if (s.huehner && s.huehner.gekauft && s.huehner.menge > 0) {
      var re = eierSammeln(s);
      if (re.ok) { gearbeitet++; if (ereignisse) ereignisse.push({ typ: 'tom-abgeholt', ware: 'eier', menge: re.menge }); }
    }
    return gearbeitet;
  }
  // Lisas Notverkauf (Rolle „Verkaufs-Profi“): Silo ≥ 95 % voll → billigste
  // Normal-Ware komplett zum aktuellen Marktpreis verkaufen (Glücksklee
  // bleibt unangetastet – es ist ein Schutz, kein Timing-Verkauf).
  function lisaNotverkauf(s, jetzt, ereignisse) {
    var kap = siloKapazitaet(s);
    if (kap <= 0 || siloBestand(s) / kap < 0.95) return 0;
    var billigste = null, billigsterPreis = Infinity;
    ALLE_WAREN_IDS.forEach(function (id) {
      if ((s.lager[id] || 0) <= 0) return;
      var basis = wareInfo(id).basisCent;
      if (basis < billigsterPreis) { billigsterPreis = basis; billigste = id; }
    });
    if (!billigste) return 0;
    var r = verkaufen(s, billigste, s.lager[billigste], jetzt, null, { ohneKlee: true, auto: true });
    if (r.ok && ereignisse) ereignisse.push({ typ: 'lisa-notverkauf', ware: billigste, menge: r.menge, umsatzCent: r.umsatzCent });
    return r.ok ? r.umsatzCent : 0;
  }

  /* ---------- Tages-Verdienst (Paket 15: Startkarte) ---------- */
  function tagesVerdienstSicher(s, jetzt) {
    if (!s.tagesVerdienst || typeof s.tagesVerdienst !== 'object') s.tagesVerdienst = { datum: null, cent: 0 };
    var heute = berlinDatum(jetzt || Date.now());
    if (s.tagesVerdienst.datum !== heute) s.tagesVerdienst = { datum: heute, cent: 0 };
    if (typeof s.tagesVerdienst.cent !== 'number') s.tagesVerdienst.cent = 0;
    return s.tagesVerdienst;
  }
  function tagesVerdienstGeben(s, cent, jetzt) {
    if (!cent) return;
    tagesVerdienstSicher(s, jetzt).cent += cent;
    // Geheim-Erfolg-Zähler: Tages-Verdienst-Rekord merken
    var g = geheimSicher(s);
    if (s.tagesVerdienst.cent > (g.besterTagesVerdienstCent || 0)) g.besterTagesVerdienstCent = s.tagesVerdienst.cent;
  }

  /* ---------- Geheim-Erfolge: interne Zähler/Flags (Paket 11) ---------- */
  function geheimSicher(s) {
    if (!s.geheim || typeof s.geheim !== 'object') s.geheim = {};
    var g = s.geheim;
    if (typeof g.besterTagesVerdienstCent !== 'number') g.besterTagesVerdienstCent = 0;
    if (!g.belloSerie || typeof g.belloSerie !== 'object') g.belloSerie = { letzterTag: null, serie: 0 };
    return g;
  }
  function geheimSetzen(s, id) { geheimSicher(s)[id] = true; }

  /* ---------- Paket 11: Meilenstein-Leiter (30 Stufen) ---------- */
  function msWert(s, art) {
    switch (art) {
      case 'verdient': return s.statistik.verdientGesamtCent || 0;
      case 'ernten': return s.statistik.ernten || 0;
      case 'erntenStueck': return s.statistik.erntenStueck || 0;
      case 'auftraege': return s.statistik.auftraegeErfuellt || 0;
      case 'verkaeufe': return s.statistik.verkaeufe || 0;
      case 'level': return levelFuerXp(s.xp).level;
      case 'album': return albumFortschritt(s).anzahl;
      case 'felder': return s.felderBesitz || 0;
    }
    return 0;
  }
  var MEILENSTEINE = [
    { art: 'verdient', ziel: 100000,    text: '1.000 € Gesamtverdienst' },
    { art: 'ernten', ziel: 25,          text: '25 Felder geerntet' },
    { art: 'level', ziel: 3,            text: 'Level 3 erreicht' },
    { art: 'album', ziel: 6,            text: '6 Waren im Sammel-Album' },
    { art: 'auftraege', ziel: 5,        text: '5 Aufträge erfüllt' },
    { art: 'verdient', ziel: 500000,    text: '5.000 € Gesamtverdienst' },
    { art: 'erntenStueck', ziel: 1000,  text: '1.000 Stück geerntet' },
    { art: 'felder', ziel: 6,           text: '6 Felder besitzen' },
    { art: 'ernten', ziel: 100,         text: '100 Felder geerntet' },
    { art: 'level', ziel: 5,            text: 'Level 5 erreicht' },
    { art: 'verkaeufe', ziel: 50,       text: '50 Verkäufe' },
    { art: 'verdient', ziel: 1000000,   text: '10.000 € Gesamtverdienst' },
    { art: 'auftraege', ziel: 25,       text: '25 Aufträge erfüllt' },
    { art: 'album', ziel: 12,           text: '12 Waren im Sammel-Album' },
    { art: 'ernten', ziel: 250,         text: '250 Felder geerntet' },
    { art: 'level', ziel: 7,            text: 'Level 7 erreicht' },
    { art: 'erntenStueck', ziel: 5000,  text: '5.000 Stück geerntet' },
    { art: 'felder', ziel: 9,           text: '9 Felder besitzen' },
    { art: 'verdient', ziel: 2500000,   text: '25.000 € Gesamtverdienst' },
    { art: 'auftraege', ziel: 50,       text: '50 Aufträge erfüllt' },
    { art: 'ernten', ziel: 500,         text: '500 Felder geerntet' },
    { art: 'level', ziel: 10,           text: 'Level 10 erreicht' },
    { art: 'verkaeufe', ziel: 250,      text: '250 Verkäufe' },
    { art: 'album', ziel: 18,           text: 'Sammel-Album komplett (18 Waren)' },
    { art: 'verdient', ziel: 5000000,   text: '50.000 € Gesamtverdienst' },
    { art: 'erntenStueck', ziel: 20000, text: '20.000 Stück geerntet' },
    { art: 'felder', ziel: 12,          text: 'Alle 12 Felder besitzen' },
    { art: 'auftraege', ziel: 100,      text: '100 Aufträge erfüllt' },
    { art: 'ernten', ziel: 1000,        text: '1.000 Felder geerntet' },
    { art: 'level', ziel: 12,           text: 'Level 12 erreicht' }
  ].map(function (m, i) {
    // Mini-Belohnungen: 50 € → 500 € gleichmäßig ansteigend (auf 1 € gerundet)
    m.id = 'ms-' + (i + 1);
    m.belohnungCent = Math.round((5000 + (50000 - 5000) * i / 29) / 100) * 100;
    return m;
  });
  function meilensteineSicher(s) {
    if (!s.meilensteine || typeof s.meilensteine !== 'object') s.meilensteine = { bezahlt: {} };
    if (!s.meilensteine.bezahlt || typeof s.meilensteine.bezahlt !== 'object') s.meilensteine.bezahlt = {};
    return s.meilensteine;
  }
  function meilensteinInfo(s) {
    var bezahlt = meilensteineSicher(s).bezahlt;
    return MEILENSTEINE.map(function (m) {
      var wert = msWert(s, m.art);
      return {
        id: m.id, text: m.text, ziel: m.ziel, wert: wert,
        einheit: m.art === 'verdient' ? 'cent' : 'stueck',
        belohnungCent: m.belohnungCent,
        erreicht: wert >= m.ziel, bezahlt: !!bezahlt[m.id]
      };
    });
  }
  // Prüft die Leiter und zahlt frisch erreichte Stufen EINMALIG aus.
  // Wird von der App (Tick/nachAktion/Start) gerufen – nicht in
  // aktualisiere(), damit Offline-/Simulations-Pfade unverändert bleiben.
  function meilensteinePruefen(s) {
    var m = meilensteineSicher(s);
    var neu = [];
    MEILENSTEINE.forEach(function (def) {
      if (m.bezahlt[def.id]) return;
      if (msWert(s, def.art) >= def.ziel) {
        m.bezahlt[def.id] = true;
        s.geldCent += def.belohnungCent;
        neu.push({ id: def.id, text: def.text, belohnungCent: def.belohnungCent });
      }
    });
    return neu;
  }

  /* ---------- Pakete 9+10: Ziel-Katalog, Freischalt-Ketten ---------- */
  // Ketten-Definition: was ein Kauf / eine Stufe danach freischaltet.
  var FREISCHALT_KETTEN = {
    muehle: 'Schaltet danach frei: Bäckerei (ab Level 7) und Mühlen-Stufen 2–3',
    presse: 'Schaltet danach frei: Ölpressen-Stufen 2–3',
    baeckerei: 'Schaltet danach frei: Bäckerei-Stufen 2–3',
    kocher: 'Schaltet danach frei: Marmeladen-Kocher-Stufen 2–3',
    bienen: 'Schaltet danach frei: Bienenstock-Stufen 2–3 (mehr Lager, schneller)',
    huehner: 'Schaltet danach frei: Hühnerstall-Stufen 2–3 (mehr Lager, schneller)',
    saemaschine3: 'Schaltet danach frei: Auto-Nachsaat und (ab Level 5) die Feld-Automatik 🤖',
    saemaschine4: 'Schaltet danach frei: Drillmaschine (Direktsaat ohne Pflügen)',
    maehdrescher3: 'Schaltet danach frei: Breites Schneidwerk (+1 Ernte-Feld parallel)',
    gebaeude: 'Schaltet danach frei: Gebäude-Stufen 2–3',
    offline1: 'Schaltet danach frei: Offline-Stufe 3 (24 Std., ab Level 10)',
    betriebe: 'Schaltet danach frei: Betriebs-Leiter (Automatik), Meilensteine und Premium-Upgrades je Linie',
    forschung: 'Jede Forschungs-Stufe macht die nächste zum Ziel'
  };
  function kettenText(id) { return FREISCHALT_KETTEN[id] || null; }

  // Ziel-Katalog für die „Nächste Freischaltung“-Leiste und die Startkarte:
  // jedes noch nicht erreichte, erreichbare Ziel mit Fertig-Prozent.
  // Geld-Ziele: Prozent des Preises. Level-Tore: als XP-Ziel (Prozent der
  // XP-Schwelle des nötigen Levels).
  function zielKatalog(s, jetzt) {
    var geld = s.geldCent;
    var lvl = levelFuerXp(s.xp).level;
    var liste = [];
    function geldZiel(id, text, preisCent, ansicht) {
      if (!preisCent || preisCent <= 0) return;
      liste.push({ id: id, text: text, prozent: Math.min(100, Math.floor(geld / preisCent * 100)), ansicht: ansicht, preisCent: preisCent, art: 'geld' });
    }
    function levelZiel(id, text, zielLevel, ansicht) {
      if (lvl >= zielLevel) return;
      var schwelle = xpSchwelle(zielLevel);
      liste.push({ id: id, text: text, prozent: schwelle > 0 ? Math.min(99, Math.floor(s.xp / schwelle * 100)) : 0, ansicht: ansicht, zielLevel: zielLevel, art: 'level' });
    }
    // Level-Fortschritt selbst ist immer ein Ziel
    var li = levelFuerXp(s.xp);
    liste.push({ id: 'level-next', text: 'Noch ' + (li.schritt - li.imLevel) + ' XP bis Level ' + (li.level + 1), prozent: li.prozent, ansicht: 'felder', art: 'level' });
    // Maschinen-Stufen
    Object.keys(MASCHINEN).forEach(function (mid) {
      var m = MASCHINEN[mid];
      var stufe = s.maschinen[mid];
      if (stufe >= m.stufen.length) return;
      var zielStufe = stufe + 1;
      var noetig = MASCHINEN_LEVEL[zielStufe - 1];
      var kosten = maschinenKosten(s, mid);
      if (lvl >= noetig) geldZiel('maschine-' + mid, 'Noch ' + formatGeld(Math.max(0, kosten - geld)) + ' bis ' + m.name + ' Stufe ' + zielStufe, kosten, 'maschinen');
      else levelZiel('maschine-' + mid, m.name + ' Stufe ' + zielStufe + ' ab Level ' + noetig, noetig, 'maschinen');
    });
    // Nächstes Feld & Silo
    var feldPreis = naechsterFeldPreis(s);
    if (feldPreis) geldZiel('feld', 'Noch ' + formatGeld(Math.max(0, feldPreis - geld)) + ' bis Feld ' + (s.felderBesitz + 1), feldPreis, 'felder');
    if (s.siloStufe < SILO_STUFEN.length) {
      var siloPreis = SILO_STUFEN[s.siloStufe].preisCent;
      geldZiel('silo', 'Noch ' + formatGeld(Math.max(0, siloPreis - geld)) + ' bis Silo-Ausbau (' + SILO_STUFEN[s.siloStufe].kapazitaet + ' Stück)', siloPreis, 'upgrades');
    }
    // Forschung (nächste Stufe je Zweig)
    var forschung = forschungSicher(s);
    FORSCHUNG_IDS.forEach(function (zid) {
      if (forschung[zid] >= 4) return;
      var preis = FORSCHUNG_PREISE_CENT[forschung[zid]];
      geldZiel('forschung-' + zid, 'Noch ' + formatGeld(Math.max(0, preis - geld)) + ' bis Forschung ' + FORSCHUNG[zid].name + ' Stufe ' + (forschung[zid] + 1), preis, 'upgrades');
    });
    // Verarbeitungs-Gebäude: Kauf oder Ausbau
    var v = verarbeitungSicher(s);
    Object.keys(VERARBEITUNG).forEach(function (gid) {
      var g = VERARBEITUNG[gid];
      if (!v[gid].gekauft) {
        if (lvl >= g.level) geldZiel('gebaeude-' + gid, 'Noch ' + formatGeld(Math.max(0, g.preisCent - geld)) + ' bis ' + g.name, g.preisCent, 'verarbeitung');
        else levelZiel('gebaeude-' + gid, g.name + ' ab Level ' + g.level, g.level, 'verarbeitung');
      } else if (verarbeitungStufe(s, gid) < 3) {
        var preisA = gebaeudeAusbauPreis(g.preisCent, verarbeitungStufe(s, gid) + 1);
        geldZiel('ausbau-' + gid, 'Noch ' + formatGeld(Math.max(0, preisA - geld)) + ' bis ' + g.name + ' Stufe ' + (verarbeitungStufe(s, gid) + 1), preisA, 'verarbeitung');
      }
    });
    // Bienen/Hühner: Kauf oder Ausbau
    [['bienen', BIENEN_PREIS_CENT, BIENEN_LEVEL, 'Bienenstock'], ['huehner', HUEHNER_PREIS_CENT, HUEHNER_LEVEL, 'Hühnerstall']].forEach(function (t) {
      var art = t[0];
      if (!s[art].gekauft) {
        if (lvl >= t[2]) geldZiel('tier-' + art, 'Noch ' + formatGeld(Math.max(0, t[1] - geld)) + ' bis ' + t[3], t[1], 'upgrades');
        else levelZiel('tier-' + art, t[3] + ' ab Level ' + t[2], t[2], 'upgrades');
      } else if (tiereStufe(s, art) < 3) {
        var preisT = gebaeudeAusbauPreis(t[1], tiereStufe(s, art) + 1);
        geldZiel('tierausbau-' + art, 'Noch ' + formatGeld(Math.max(0, preisT - geld)) + ' bis ' + t[3] + ' Stufe ' + (tiereStufe(s, art) + 1), preisT, 'upgrades');
      }
    });
    // Offline-Stufen
    var offStufe = offlineStufeSicher(s);
    if (offStufe < 3) {
      var offZiel = OFFLINE_STUFEN[offStufe];
      if (lvl >= offZiel.level) geldZiel('offline', 'Noch ' + formatGeld(Math.max(0, offZiel.preisCent - geld)) + ' bis Offline-Ausbau (' + offZiel.stunden + ' Std.)', offZiel.preisCent, 'upgrades');
      else levelZiel('offline', 'Offline-Ausbau (' + offZiel.stunden + ' Std.) ab Level ' + offZiel.level, offZiel.level, 'upgrades');
    }
    // Anbaugeräte
    var ger = geraeteSicher(s);
    Object.keys(GERAETE).forEach(function (gid) {
      if (ger[gid]) return;
      if (geraetBedingung(s, gid)) return; // Maschinen-Tor fehlt → das Maschinen-Ziel führt dorthin
      geldZiel('geraet-' + gid, 'Noch ' + formatGeld(Math.max(0, GERAETE[gid].preisCent - geld)) + ' bis ' + GERAETE[gid].name, GERAETE[gid].preisCent, 'maschinen');
    });
    // Kompost-Tonne & Bello
    if (!kompostSicher(s).gekauft) {
      if (lvl >= KOMPOST_LEVEL) geldZiel('kompost', 'Noch ' + formatGeld(Math.max(0, KOMPOST_PREIS_CENT - geld)) + ' bis Kompost-Tonne', KOMPOST_PREIS_CENT, 'upgrades');
      else levelZiel('kompost', 'Kompost-Tonne ab Level ' + KOMPOST_LEVEL, KOMPOST_LEVEL, 'upgrades');
    }
    if (!belloSicher(s).gekauft) {
      if (lvl >= BELLO_LEVEL) geldZiel('bello', 'Noch ' + formatGeld(Math.max(0, BELLO_PREIS_CENT - geld)) + ' bis Hofhund Bello', BELLO_PREIS_CENT, 'upgrades');
      else levelZiel('bello', 'Hofhund Bello ab Level ' + BELLO_LEVEL, BELLO_LEVEL, 'upgrades');
    }
    // Feld-Automatik als Ziel, sobald sie fast frei ist
    if (!automatikFreigeschaltet(s)) {
      if (lvl >= AUTOMATIK_LEVEL && s.maschinen.saemaschine < AUTOMATIK_SAE_STUFE) {
        // Sämaschinen-Ziel oben führt dorthin – kein eigenes Ziel nötig
      } else if (s.maschinen.saemaschine >= AUTOMATIK_SAE_STUFE) {
        levelZiel('automatik', 'Feld-Automatik 🤖 ab Level ' + AUTOMATIK_LEVEL, AUTOMATIK_LEVEL, 'felder');
      }
    }
    // v15: Hof-Betriebe – je Linie höchstens EIN Ziel: erste Anlage, sonst der
    // Leiter (Automatik), sonst die nächste Anlage auf dem Weg zum Meilenstein.
    if (lvl >= BETRIEBE_LEVEL) {
      BETRIEBE_IDS.forEach(function (bid) {
        var b = BETRIEBE[bid];
        if (lvl < b.level) return;
        var z = betriebZustand(s, bid);
        if (z.anlagen <= 0) {
          geldZiel('betrieb-' + bid, 'Noch ' + formatGeld(Math.max(0, b.basisPreisCent - geld)) + ' bis erste Anlage: ' + b.name, b.basisPreisCent, 'betriebe');
        } else if (!z.leiter) {
          var lp = betriebLeiterPreisCent(bid);
          geldZiel('betrieb-leiter-' + bid, 'Noch ' + formatGeld(Math.max(0, lp - geld)) + ' bis ' + b.leiterName + ' für ' + b.name + ' (läuft dann automatisch)', lp, 'betriebe');
        } else {
          var ms = betriebNaechsterMeilenstein(z.anlagen);
          if (ms) {
            var np = betriebPreisFuer(s, bid, z.anlagen);
            geldZiel('betrieb-ms-' + bid, 'Noch ' + formatGeld(Math.max(0, np - geld)) + ' bis Anlage ' + (z.anlagen + 1) + ' für ' + b.name + ' (Meilenstein bei ' + ms.schwelle + ': ' + (ms.art === 'ertrag' ? 'Ertrag ×2' : 'Tempo ×2') + ')', np, 'betriebe');
          }
        }
      });
    }
    return liste;
  }
  // Das Ziel mit dem höchsten Fertig-Prozent („87 %-Gefühl“).
  function naechstesZiel(s, jetzt) {
    var liste = zielKatalog(s, jetzt);
    if (!liste.length) return null;
    liste.sort(function (a, b) { return b.prozent - a.prozent || (a.preisCent || 0) - (b.preisCent || 0); });
    return liste[0];
  }
  function topZiele(s, jetzt, anzahl) {
    var liste = zielKatalog(s, jetzt);
    liste.sort(function (a, b) { return b.prozent - a.prozent || (a.preisCent || 0) - (b.preisCent || 0); });
    return liste.slice(0, anzahl || 3);
  }

  /* ---------- Paket 10: Freischaltungen merken & einmalig feiern ---------- */
  var FREISCHALTUNGEN = [
    { id: 'kompost', name: 'Kompost-Tonne', ok: function (s) { return levelFuerXp(s.xp).level >= KOMPOST_LEVEL; } },
    { id: 'bello', name: 'Hofhund Bello', ok: function (s) { return levelFuerXp(s.xp).level >= BELLO_LEVEL; } },
    { id: 'bienen', name: 'Bienenstock', ok: function (s) { return levelFuerXp(s.xp).level >= BIENEN_LEVEL; } },
    { id: 'muehle', name: 'Mühle', ok: function (s) { return levelFuerXp(s.xp).level >= VERARBEITUNG.muehle.level; } },
    { id: 'huehner', name: 'Hühnerstall', ok: function (s) { return levelFuerXp(s.xp).level >= HUEHNER_LEVEL; } },
    { id: 'presse', name: 'Ölpresse', ok: function (s) { return levelFuerXp(s.xp).level >= VERARBEITUNG.presse.level; } },
    { id: 'kocher', name: 'Marmeladen-Kocher', ok: function (s) { return levelFuerXp(s.xp).level >= VERARBEITUNG.kocher.level; } },
    { id: 'lisa', name: 'Helferin Lisa', ok: function (s) { return levelFuerXp(s.xp).level >= LISA_LEVEL; } },
    { id: 'betriebe', name: 'Hof-Betriebe 🏭', ok: function (s) { return levelFuerXp(s.xp).level >= BETRIEBE_LEVEL; } },
    { id: 'baeckerei', name: 'Bäckerei', ok: function (s) { return levelFuerXp(s.xp).level >= VERARBEITUNG.baeckerei.level; } },
    { id: 'offline2', name: 'Offline-Ausbau 12 Std.', ok: function (s) { return levelFuerXp(s.xp).level >= 7; } },
    { id: 'tom', name: 'Azubi Tom', ok: function (s) { return levelFuerXp(s.xp).level >= TOM_LEVEL; } },
    { id: 'offline3', name: 'Offline-Ausbau 24 Std.', ok: function (s) { return levelFuerXp(s.xp).level >= 10; } },
    { id: 'automatik', name: 'Feld-Automatik 🤖', ok: function (s) { return automatikFreigeschaltet(s); } },
    { id: 'drillmaschine', name: 'Drillmaschine (Direktsaat)', ok: function (s) { return s.maschinen.saemaschine >= 4; } },
    { id: 'schneidwerk', name: 'Breites Schneidwerk', ok: function (s) { return s.maschinen.maehdrescher >= 3; } },
    { id: 'gebaeude-stufen', name: 'Gebäude-Stufen 2–3', ok: function (s) { var v = verarbeitungSicher(s); return Object.keys(VERARBEITUNG).some(function (g) { return v[g].gekauft; }) || !!(s.bienen && s.bienen.gekauft) || !!(s.huehner && s.huehner.gekauft); } }
  ];
  // Gibt die seit dem letzten Prüfen NEU freigeschalteten Dinge zurück und
  // merkt sie sich. Beim allerersten Prüfen (freischaltungen === null) wird
  // still der Ist-Stand als Basis übernommen – keine Karten-Flut für alte
  // Spielstände.
  function freischaltungenPruefen(s) {
    if (!s.freischaltungen || typeof s.freischaltungen !== 'object') {
      s.freischaltungen = {};
      FREISCHALTUNGEN.forEach(function (f) { if (f.ok(s)) s.freischaltungen[f.id] = true; });
      return [];
    }
    var neu = [];
    FREISCHALTUNGEN.forEach(function (f) {
      if (f.ok(s) && !s.freischaltungen[f.id]) {
        s.freischaltungen[f.id] = true;
        neu.push({ id: f.id, name: f.name });
      }
    });
    return neu;
  }

  /* ---------- Paket 12: Prestige light „Hof übergeben“ ---------- */
  var PRESTIGE_LEVEL = 12, PRESTIGE_VERDIENST_CENT = 25000000; // ab Level 12 UND 250.000 € Lebenszeit-Verdienst
  var GEN_DEKO_NAMEN = ['Goldene Windfahne (Gen. 1)', 'Silbernes Hofschild (Gen. 2)', 'Goldener Brunnen-Kranz (Gen. 3)', 'Platin-Windrad (Gen. 4)', 'Diamant-Hoftor (Gen. 5)'];
  function prestigeSicher(s) {
    if (!s.prestige || typeof s.prestige !== 'object') s.prestige = { generation: 0 };
    if (typeof s.prestige.generation !== 'number' || isNaN(s.prestige.generation)) s.prestige.generation = 0;
    return s.prestige;
  }
  function prestigeInfo(s) {
    var p = prestigeSicher(s);
    var lvl = levelFuerXp(s.xp).level;
    return {
      sichtbar: lvl >= 10,
      moeglich: lvl >= PRESTIGE_LEVEL && (s.statistik.verdientGesamtCent || 0) >= PRESTIGE_VERDIENST_CENT,
      generation: p.generation,
      bonusProzent: Math.min(20, p.generation * 2),
      levelOk: lvl >= PRESTIGE_LEVEL, level: lvl,
      verdienstOk: (s.statistik.verdientGesamtCent || 0) >= PRESTIGE_VERDIENST_CENT,
      verdienstCent: s.statistik.verdientGesamtCent || 0,
      naechsteDeko: p.generation < GEN_DEKO_NAMEN.length ? GEN_DEKO_NAMEN[p.generation] : null
    };
  }
  // Führt die Übergabe aus (mutiert den Spielstand an Ort und Stelle, damit
  // die App-Referenz gültig bleibt). Vorher legt die APP ein Backup an.
  function prestigeAusfuehren(s, jetzt) {
    var info = prestigeInfo(s);
    if (!info.moeglich) return { ok: false, fehler: 'Für die Hof-Übergabe brauchst du Level ' + PRESTIGE_LEVEL + ' und ' + formatGeld(PRESTIGE_VERDIENST_CENT) + ' Lebenszeit-Verdienst.' };
    var neuGen = info.generation + 1;
    // --- Behalten ---
    var behalten = {
      erfolge: {}, album: JSON.parse(JSON.stringify(albumSicher(s))),
      rekorde: JSON.parse(JSON.stringify(rekordeSicher(s))),
      skins: JSON.parse(JSON.stringify(skinsSicher(s))),
      deko: JSON.parse(JSON.stringify(dekoSicher(s))),
      forschung: JSON.parse(JSON.stringify(forschungSicher(s))),
      geheim: JSON.parse(JSON.stringify(geheimSicher(s))),
      meilensteine: JSON.parse(JSON.stringify(meilensteineSicher(s))),
      freischaltungen: (s.freischaltungen && typeof s.freischaltungen === 'object') ? JSON.parse(JSON.stringify(s.freischaltungen)) : {},
      einstellungen: JSON.parse(JSON.stringify(einstellungenSicher(s)))
    };
    erfolgePruefen(s).forEach(function (e) { if (e.erreicht) behalten.erfolge[e.id] = true; });
    var neu = neuesSpiel(jetzt);
    // --- Zurücksetzen ist der Standard von neuesSpiel; Behaltenes einspielen ---
    neu.prestige = { generation: neuGen };
    neu.album = behalten.album;
    neu.rekorde = behalten.rekorde;
    neu.skins = behalten.skins;
    neu.deko = behalten.deko;
    neu.forschung = behalten.forschung;
    neu.geheim = behalten.geheim;
    neu.meilensteine = behalten.meilensteine;
    neu.freischaltungen = behalten.freischaltungen;
    neu.einstellungen = behalten.einstellungen;
    neu.prestigeErfolge = behalten.erfolge;
    neu.einfuehrung = { aktiv: false, schritt: EINFUEHRUNG_SCHRITTE.length, ohneBelohnung: false, abgeschlossen: true, willkommenGezeigt: true };
    // Generationen-Deko (bis Gen. 5), danach 5.000 € Geld-Ersatz
    var dekoName = null, ersatzCent = 0;
    if (neuGen <= GEN_DEKO_NAMEN.length) {
      dekoName = GEN_DEKO_NAMEN[neuGen - 1];
      neu.deko['gen' + neuGen] = true;
    } else {
      ersatzCent = 500000;
      neu.geldCent += ersatzCent;
    }
    Object.keys(s).forEach(function (k) { delete s[k]; });
    Object.keys(neu).forEach(function (k) { s[k] = neu[k]; });
    return { ok: true, generation: neuGen, dekoName: dekoName, ersatzCent: ersatzCent, bonusProzent: Math.min(20, neuGen * 2) };
  }

  /* ---------- v15: Hof-Betriebe (Adventure Capitalist als Bauern-Spiel) ----------
     Eine ZUSÄTZLICHE Schicht über dem Hof-Spiel: 8 Betriebs-Linien produzieren
     in Zyklen DIREKT Geld (Direktverkauf an die Genossenschaft) – bewusst KEINE
     Waren ins Silo, damit Markt/Felder das Waren-Spiel bleiben. Ohne Leiter
     startet jeder Zyklus per Tipp; mit Leiter läuft die Linie endlos (auch
     offline, im Rahmen des Offline-Caps). Meilensteine (10/25/50/100 Anlagen)
     verdoppeln abwechselnd Ertrag und Tempo. Der Forschungs-Zweig „Handel“
     wirkt NICHT auf Betriebe; Generationen-Bonus (Prestige) und der Top-
     Glückstag (+5 %) wirken. Betriebs-Auszahlungen geben Geld und zählen für
     Tages-Verdienst und Meilensteine (Gesamtverdienst = verdientGesamtCent),
     aber KEINE XP und keinen Hof-Pass-Punkt (beides bleibt dem aktiven
     Hof-Spiel vorbehalten) und keinen Verkaufs-Rekord. */

  var BETRIEBE_LEVEL = 6; // Die Betriebe-Ansicht schaltet ab Spieler-Level 6 frei

  // Linien-Staffel nach Spieler-Level: Weizen/Mais 6, Kartoffeln/Tomaten 7,
  // Sonnenblumen/Imkerei/Eier 8, Kürbis 9 (die Betriebe starten bewusst später
  // als die gleichnamigen Pflanzen – sie sind die Automatik-Schicht darüber).
  // ÖKONOMIE (per Simulation gegen das Basis-Spiel geprüft, Abweichungen vom
  // ersten Entwurf begründet):
  //  - Preis-Faktoren 1,30–1,40 statt 1,55–1,75: Mit Faktor 1,70 kosteten
  //    25 Weizen-Anlagen ~206 Mio. € (Lebenszeit-Verdienst für Prestige:
  //    250.000 €) – Meilensteine 25/50/100 und die Premium-Upgrades wären
  //    unerreichbar. Jetzt ist Meilenstein 10 ein Mid-Game-Ziel (~17.000 €
  //    für Weizen), 25 ein Late-/Prestige-Ziel, 50/100 echte Fernziele.
  //  - Basis-Erträge etwa halbiert (Weizen 2 € statt 4 € usw.): Bei 4 €/30 s
  //    brächte eine Leiter-Linie mit 10 Anlagen 9.600 €/Std. passiv – mehr
  //    als aktives Feld-Spiel (~2.000–3.000 €/Std.). Jetzt: ~4.800 €/Std. in
  //    dieser Ausbaustufe, und Betriebe geben weiter KEINE XP – Leveln (und
  //    damit alle Freischaltungen) bleibt ans aktive Spiel gebunden.
  //  - Amortisation der 1. Anlage (reine Zykluszeit) steigt mit der Stufe:
  //    ~1 Std. (Weizen) bis ~33 Std. (Kürbis) – spätere Linien zahlen sich
  //    langsamer ab, bringen absolut aber mehr.
  var BETRIEBE = {
    weizen:       { id: 'weizen',       name: 'Weizen-Betrieb',       emoji: '🌾', level: 6, basisPreisCent: 25000,   faktor: 1.40, basisErtragCent: 200,  zyklusMs: 30 * 1000,       leiterName: 'Leiterin Anna',  leiterEmoji: '👩‍🌾' },
    mais:         { id: 'mais',         name: 'Mais-Betrieb',         emoji: '🌽', level: 6, basisPreisCent: 60000,   faktor: 1.38, basisErtragCent: 500,  zyklusMs: 60 * 1000,       leiterName: 'Leiter Ben',     leiterEmoji: '👨‍🌾' },
    kartoffeln:   { id: 'kartoffeln',   name: 'Kartoffel-Betrieb',    emoji: '🥔', level: 7, basisPreisCent: 140000,  faktor: 1.36, basisErtragCent: 800,  zyklusMs: 90 * 1000,       leiterName: 'Leiter Cem',     leiterEmoji: '👨‍🌾' },
    tomaten:      { id: 'tomaten',      name: 'Tomaten-Betrieb',      emoji: '🍅', level: 7, basisPreisCent: 320000,  faktor: 1.34, basisErtragCent: 1200, zyklusMs: 2 * 60 * 1000,   leiterName: 'Leiterin Dora',  leiterEmoji: '👩‍🌾' },
    sonnenblumen: { id: 'sonnenblumen', name: 'Sonnenblumen-Betrieb', emoji: '🌻', level: 8, basisPreisCent: 750000,  faktor: 1.32, basisErtragCent: 2200, zyklusMs: 3 * 60 * 1000,   leiterName: 'Leiter Emil',    leiterEmoji: '👨‍🌾' },
    kuerbis:      { id: 'kuerbis',      name: 'Kürbis-Betrieb',       emoji: '🎃', level: 9, basisPreisCent: 1800000, faktor: 1.30, basisErtragCent: 4500, zyklusMs: 5 * 60 * 1000,   leiterName: 'Leiterin Frieda', leiterEmoji: '👩‍🌾' },
    imkerei:      { id: 'imkerei',      name: 'Imkerei',              emoji: '🐝', level: 8, basisPreisCent: 500000,  faktor: 1.33, basisErtragCent: 4000, zyklusMs: 10 * 60 * 1000,  leiterName: 'Leiter Gustav',  leiterEmoji: '👨‍🌾' },
    eier:         { id: 'eier',         name: 'Eier-Betrieb',         emoji: '🐔', level: 8, basisPreisCent: 280000,  faktor: 1.33, basisErtragCent: 1500, zyklusMs: 5 * 60 * 1000,   leiterName: 'Leiterin Hanna', leiterEmoji: '👩‍🌾' }
  };
  var BETRIEBE_IDS = ['weizen', 'mais', 'kartoffeln', 'tomaten', 'sonnenblumen', 'kuerbis', 'imkerei', 'eier'];
  // Meilensteine je Linie (AdCap-Prinzip): bei 10/25/50/100 Anlagen verdoppelt
  // sich abwechselnd ERTRAG und TEMPO – kumulativ (bei 100: Ertrag ×4, Tempo ×4).
  var BETRIEB_MEILENSTEINE = [
    { schwelle: 10, art: 'ertrag' },
    { schwelle: 25, art: 'tempo' },
    { schwelle: 50, art: 'ertrag' },
    { schwelle: 100, art: 'tempo' }
  ];
  var BETRIEB_LEITER_FAKTOR = 40; // Leiter-Preis = Basis-Preis × 40 …
  var BETRIEB_LEITER_MAX_CENT = 25000000; // … aber höchstens 250.000 €
  var BETRIEB_OFFLINE_BONUS = 1.5; // Upgrade „Rund-um-die-Uhr-Hof“: Offline-Verdienst +50 %

  function neueBetriebe() {
    var linien = {}, premium = {};
    BETRIEBE_IDS.forEach(function (id) {
      linien[id] = { anlagen: 0, leiter: false, laeuftSeit: 0 };
      premium[id] = false;
    });
    return {
      linien: linien,
      upgrades: { genossenschaft: false, flotte: false, rundum: false, premium: premium },
      kaufMenge: 1 // Kauf-Mengen-Umschalter der Ansicht: 1 | 10 | 'max'
    };
  }
  function betriebeSicher(s) {
    if (!s.betriebe || typeof s.betriebe !== 'object') s.betriebe = neueBetriebe();
    var b = s.betriebe;
    if (!b.linien || typeof b.linien !== 'object') b.linien = {};
    BETRIEBE_IDS.forEach(function (id) {
      var z = b.linien[id];
      if (!z || typeof z !== 'object') z = b.linien[id] = { anlagen: 0, leiter: false, laeuftSeit: 0 };
      if (typeof z.anlagen !== 'number' || isNaN(z.anlagen) || z.anlagen < 0) z.anlagen = 0;
      z.anlagen = Math.floor(z.anlagen);
      z.leiter = !!z.leiter;
      if (typeof z.laeuftSeit !== 'number' || isNaN(z.laeuftSeit) || z.laeuftSeit < 0) z.laeuftSeit = 0;
    });
    if (!b.upgrades || typeof b.upgrades !== 'object') b.upgrades = { genossenschaft: false, flotte: false, rundum: false, premium: {} };
    ['genossenschaft', 'flotte', 'rundum'].forEach(function (uid) { b.upgrades[uid] = !!b.upgrades[uid]; });
    if (!b.upgrades.premium || typeof b.upgrades.premium !== 'object') b.upgrades.premium = {};
    BETRIEBE_IDS.forEach(function (id) { b.upgrades.premium[id] = !!b.upgrades.premium[id]; });
    if (b.kaufMenge !== 1 && b.kaufMenge !== 10 && b.kaufMenge !== 'max') b.kaufMenge = 1;
    return b;
  }
  function betriebZustand(s, linieId) {
    betriebeSicher(s);
    return s.betriebe.linien[linieId] || null;
  }
  function betriebeFreigeschaltet(s) { return levelFuerXp(s.xp).level >= BETRIEBE_LEVEL; }
  function betriebLinieFrei(s, linieId) {
    var def = BETRIEBE[linieId];
    return !!def && levelFuerXp(s.xp).level >= def.level;
  }
  // Preis der NÄCHSTEN Anlage, wenn man schon `anzahl` Anlagen besitzt:
  // exponentiell wie in AdCap (Basis × Faktor^Anzahl), auf Cent gerundet.
  function betriebPreisFuer(s, linieId, anzahl) {
    var def = BETRIEBE[linieId];
    if (!def) return 0;
    return Math.round(def.basisPreisCent * Math.pow(def.faktor, Math.max(0, Math.floor(anzahl))));
  }
  // Gesamtpreis für `anzahl` weitere Anlagen ab dem aktuellen Bestand.
  function betriebKaufPreis(s, linieId, anzahl) {
    var z = betriebZustand(s, linieId);
    if (!z) return 0;
    var summe = 0;
    for (var i = 0; i < anzahl; i++) summe += betriebPreisFuer(s, linieId, z.anlagen + i);
    return summe;
  }
  // Wie viele Anlagen sind mit dem aktuellen Geld höchstens kaufbar?
  function betriebMaxKauf(s, linieId) {
    var z = betriebZustand(s, linieId);
    if (!z) return { anzahl: 0, kostenCent: 0 };
    var anzahl = 0, kosten = 0;
    while (anzahl < 500) {
      var p = betriebPreisFuer(s, linieId, z.anlagen + anzahl);
      if (kosten + p > s.geldCent) break;
      kosten += p; anzahl++;
    }
    return { anzahl: anzahl, kostenCent: kosten };
  }
  function betriebKaufMengeSetzen(s, menge) {
    var b = betriebeSicher(s);
    if (menge !== 1 && menge !== 10 && menge !== 'max') return { ok: false, fehler: 'Unbekannte Kauf-Menge.' };
    b.kaufMenge = menge;
    return { ok: true, kaufMenge: menge };
  }
  // Anlagen kaufen. menge: 1 | 10 | 'max' (ohne Angabe gilt der gespeicherte
  // Umschalter-Wert). Bei ×10 wird gekauft, was vom Wunsch erschwinglich ist –
  // mindestens 1 Anlage, sonst ehrlich abgelehnt.
  function betriebKaufen(s, linieId, menge) {
    var def = BETRIEBE[linieId];
    if (!def) return { ok: false, fehler: 'Unbekannter Betrieb.' };
    if (!betriebLinieFrei(s, linieId)) return { ok: false, fehler: def.name + ' ist erst ab Level ' + def.level + ' freigeschaltet.' };
    var b = betriebeSicher(s);
    var wunsch = (menge === undefined || menge === null) ? b.kaufMenge : menge;
    var z = b.linien[linieId];
    var anzahl;
    if (wunsch === 'max') {
      anzahl = betriebMaxKauf(s, linieId).anzahl;
      if (anzahl < 1) return { ok: false, fehler: 'Nicht genug Geld für eine Anlage (' + formatGeld(betriebPreisFuer(s, linieId, z.anlagen)) + ' nötig).' };
    } else {
      // 1, 10 oder eine beliebige exakte Anzahl – gekauft wird, was davon
      // erschwinglich ist (mindestens 1, sonst ehrlich abgelehnt).
      anzahl = (typeof wunsch === 'number' && wunsch > 1) ? Math.floor(wunsch) : 1;
      var maxKauf = betriebMaxKauf(s, linieId).anzahl;
      if (maxKauf < 1) return { ok: false, fehler: 'Nicht genug Geld für eine Anlage (' + formatGeld(betriebPreisFuer(s, linieId, z.anlagen)) + ' nötig).' };
      anzahl = Math.min(anzahl, maxKauf);
    }
    var kosten = betriebKaufPreis(s, linieId, anzahl);
    if (kosten > s.geldCent) return { ok: false, fehler: 'Nicht genug Geld.' };
    s.geldCent -= kosten;
    z.anlagen += anzahl;
    return { ok: true, gekauft: anzahl, kostenCent: kosten, anlagen: z.anlagen };
  }
  // Meilenstein-Faktoren aus der Anlagen-Anzahl (kumulativ).
  function betriebMeilensteinFaktoren(anzahl) {
    var ertrag = 1, tempo = 1;
    BETRIEB_MEILENSTEINE.forEach(function (m) {
      if (anzahl >= m.schwelle) { if (m.art === 'ertrag') ertrag *= 2; else tempo *= 2; }
    });
    return { ertrag: ertrag, tempo: tempo };
  }
  function betriebNaechsterMeilenstein(anzahl) {
    for (var i = 0; i < BETRIEB_MEILENSTEINE.length; i++) {
      if (anzahl < BETRIEB_MEILENSTEINE[i].schwelle) {
        var m = BETRIEB_MEILENSTEINE[i];
        return { schwelle: m.schwelle, art: m.art, fehlt: m.schwelle - anzahl };
      }
    }
    return null;
  }
  // Reine Linien-Multiplikatoren (ohne Zeit-abhängige Boni): Meilensteine,
  // Genossenschafts-Vertrag (×2), Premium-Upgrade der Linie (×3).
  function betriebErtragFaktor(s, linieId) {
    var b = betriebeSicher(s);
    var z = b.linien[linieId];
    var f = betriebMeilensteinFaktoren(z ? z.anlagen : 0).ertrag;
    if (b.upgrades.genossenschaft) f *= 2;
    if (b.upgrades.premium[linieId]) f *= 3;
    return f;
  }
  // Ertrag EINES Zyklus in Cent: Anlagen × Basis-Ertrag × alle Multiplikatoren
  // (inkl. Generationen-Bonus und Top-Glückstag +5 %). Der Forschungs-Zweig
  // „Handel“ wirkt hier bewusst NICHT (saubere Trennung der Systeme).
  function betriebErtragProZyklusCent(s, linieId, jetzt) {
    var def = BETRIEBE[linieId];
    var z = betriebZustand(s, linieId);
    if (!def || !z || z.anlagen <= 0) return 0;
    var betrag = z.anlagen * def.basisErtragCent * betriebErtragFaktor(s, linieId);
    betrag *= generationFaktor(s);
    if (typeof jetzt === 'number') betrag *= tagesGlueck(jetzt).marktFaktor;
    return Math.round(betrag);
  }
  // Effektive Zyklus-Dauer: Basis ÷ Meilenstein-Tempo ÷ Flotte-Maschinen (×2).
  function betriebDauerMs(s, linieId) {
    var def = BETRIEBE[linieId];
    var b = betriebeSicher(s);
    var z = b.linien[linieId];
    if (!def || !z) return 0;
    var tempo = betriebMeilensteinFaktoren(z.anlagen).tempo;
    if (b.upgrades.flotte) tempo *= 2;
    return Math.round(def.zyklusMs / tempo);
  }
  function betriebLeiterPreisCent(linieId) {
    var def = BETRIEBE[linieId];
    if (!def) return 0;
    return Math.min(BETRIEB_LEITER_MAX_CENT, def.basisPreisCent * BETRIEB_LEITER_FAKTOR);
  }
  function betriebLeiterKaufen(s, linieId) {
    var def = BETRIEBE[linieId];
    if (!def) return { ok: false, fehler: 'Unbekannter Betrieb.' };
    if (!betriebLinieFrei(s, linieId)) return { ok: false, fehler: def.name + ' ist erst ab Level ' + def.level + ' freigeschaltet.' };
    var z = betriebZustand(s, linieId);
    if (z.leiter) return { ok: false, fehler: def.leiterName + ' leitet diesen Betrieb schon.' };
    var preis = betriebLeiterPreisCent(linieId);
    if (s.geldCent < preis) return { ok: false, fehler: 'Nicht genug Geld (' + formatGeld(preis) + ' nötig).' };
    s.geldCent -= preis;
    z.leiter = true;
    return { ok: true, preisCent: preis };
  }
  // Zyklus von Hand starten (nur ohne Leiter – mit Leiter läuft alles von selbst).
  function betriebStarten(s, linieId, jetzt) {
    var def = BETRIEBE[linieId];
    if (!def) return { ok: false, fehler: 'Unbekannter Betrieb.' };
    if (!betriebLinieFrei(s, linieId)) return { ok: false, fehler: def.name + ' ist erst ab Level ' + def.level + ' freigeschaltet.' };
    var z = betriebZustand(s, linieId);
    if (z.anlagen <= 0) return { ok: false, fehler: 'Kaufe erst eine Anlage, dann kann der Betrieb arbeiten.' };
    if (z.leiter) return { ok: false, fehler: def.leiterName + ' startet die Zyklen automatisch.' };
    if (z.laeuftSeit > 0) return { ok: false, fehler: 'Der Zyklus läuft schon.' };
    z.laeuftSeit = jetzt;
    return { ok: true };
  }
  // Die 11 Betriebs-Upgrades: 2 globale, 8 Linien-Premium, 1 Offline-Upgrade.
  function betriebUpgradeListe() {
    var defs = [
      { id: 'genossenschaft', name: 'Genossenschafts-Vertrag', emoji: '🤝', text: 'Alle Betriebe: Ertrag ×2', preisCent: 2500000, level: 8 },
      { id: 'flotte', name: 'Flotte Maschinen', emoji: '🚛', text: 'Alle Betriebe: Tempo ×2 (Zyklen dauern halb so lang)', preisCent: 6000000, level: 9 },
      { id: 'rundum', name: 'Rund-um-die-Uhr-Hof', emoji: '🌙', text: 'Offline-Betriebs-Verdienst +50 % (gilt beim Nachholen deiner Abwesenheit)', preisCent: 4000000, level: 10 }
    ];
    BETRIEBE_IDS.forEach(function (id) {
      var b = BETRIEBE[id];
      defs.push({ id: 'premium-' + id, name: 'Premium-' + b.name, emoji: '⭐', text: b.name + ': Ertrag ×3', preisCent: b.basisPreisCent * 25, linie: id, anlagenMin: 25 });
    });
    return defs;
  }
  function betriebUpgradeGekauft(s, upgradeId) {
    var b = betriebeSicher(s);
    if (upgradeId.indexOf('premium-') === 0) return !!b.upgrades.premium[upgradeId.slice(8)];
    return !!b.upgrades[upgradeId];
  }
  function betriebUpgradeKaufen(s, upgradeId) {
    var def = null;
    betriebUpgradeListe().forEach(function (d) { if (d.id === upgradeId) def = d; });
    if (!def) return { ok: false, fehler: 'Unbekanntes Upgrade.' };
    if (!betriebeFreigeschaltet(s)) return { ok: false, fehler: 'Die Hof-Betriebe sind erst ab Level ' + BETRIEBE_LEVEL + ' freigeschaltet.' };
    if (betriebUpgradeGekauft(s, upgradeId)) return { ok: false, fehler: 'Dieses Upgrade gehört dir schon.' };
    if (def.level && levelFuerXp(s.xp).level < def.level) return { ok: false, fehler: 'Erst ab Level ' + def.level + ' verfügbar.' };
    if (def.linie) {
      var z = betriebZustand(s, def.linie);
      if (!z || z.anlagen < def.anlagenMin) return { ok: false, fehler: 'Dafür brauchst du ' + def.anlagenMin + ' Anlagen im ' + BETRIEBE[def.linie].name + ' (aktuell: ' + (z ? z.anlagen : 0) + ').' };
    }
    if (s.geldCent < def.preisCent) return { ok: false, fehler: 'Nicht genug Geld (' + formatGeld(def.preisCent) + ' nötig).' };
    s.geldCent -= def.preisCent;
    var b = betriebeSicher(s);
    if (def.linie) b.upgrades.premium[def.linie] = true; else b.upgrades[def.id] = true;
    return { ok: true, preisCent: def.preisCent };
  }
  // Alles, was die Ansicht über eine Linie wissen muss (Anzeige-Werte).
  function betriebInfo(s, linieId, jetzt) {
    var def = BETRIEBE[linieId];
    var z = betriebZustand(s, linieId);
    if (!def || !z) return null;
    var dauer = betriebDauerMs(s, linieId);
    var laeuft = z.laeuftSeit > 0 && z.anlagen > 0;
    var vergangen = laeuft ? Math.max(0, jetzt - z.laeuftSeit) : 0;
    var maxKauf = betriebMaxKauf(s, linieId);
    return {
      id: linieId, def: def, frei: betriebLinieFrei(s, linieId),
      anlagen: z.anlagen, leiter: z.leiter, laeuftSeit: z.laeuftSeit, laeuft: laeuft,
      dauerMs: dauer,
      fortschrittProzent: laeuft && dauer > 0 ? Math.min(100, Math.floor(vergangen / dauer * 100)) : 0,
      restMs: laeuft ? Math.max(0, dauer - vergangen) : 0,
      ertragProZyklusCent: betriebErtragProZyklusCent(s, linieId, jetzt),
      ertragFaktor: betriebErtragFaktor(s, linieId),
      meilensteinErtrag: betriebMeilensteinFaktoren(z.anlagen).ertrag,
      meilensteinTempo: betriebMeilensteinFaktoren(z.anlagen).tempo,
      naechsterMeilenstein: betriebNaechsterMeilenstein(z.anlagen),
      naechsterPreisCent: betriebPreisFuer(s, linieId, z.anlagen),
      preis10Cent: betriebKaufPreis(s, linieId, 10),
      maxAnzahl: maxKauf.anzahl, maxPreisCent: maxKauf.kostenCent,
      leiterPreisCent: betriebLeiterPreisCent(linieId)
    };
  }
  // Transient (wird NICHT gespeichert): nur während des Offline-Nachholens
  // true – dann gilt für Betriebs-Auszahlungen der Offline-Bonus des
  // Upgrades „Rund-um-die-Uhr-Hof“.
  var betriebeOfflineBonusAktiv = false;
  // Zyklen abschließen: Auszahlung bei Ablauf; mit Leiter startet der nächste
  // Zyklus sofort (Zeitstempel-Kette, auch für lange Offline-Zeiten). Ohne
  // Leiter wartet die Linie nach der Auszahlung auf den nächsten Tipp.
  // Auszahlungen je Linie und Tick werden zu EINEM Ereignis gebündelt.
  function betriebeVerarbeiten(s, jetzt, ereignisse) {
    var b = betriebeSicher(s);
    var offlineBonus = betriebeOfflineBonusAktiv && b.upgrades.rundum;
    BETRIEBE_IDS.forEach(function (id) {
      var z = b.linien[id];
      if (!z || z.anlagen <= 0) return;
      var dauer = betriebDauerMs(s, id);
      if (dauer <= 0) return;
      if (z.laeuftSeit > jetzt) z.laeuftSeit = jetzt; // Uhr-Korrektur ehrlich kappen
      if (z.leiter && z.laeuftSeit <= 0) z.laeuftSeit = jetzt; // Leiter startet von selbst
      if (z.laeuftSeit <= 0) return;
      var summeCent = 0, zyklen = 0;
      while (z.laeuftSeit + dauer <= jetzt) {
        var ende = z.laeuftSeit + dauer;
        var betrag = betriebErtragProZyklusCent(s, id, ende);
        if (offlineBonus) betrag = Math.round(betrag * BETRIEB_OFFLINE_BONUS);
        summeCent += betrag;
        zyklen++;
        if (z.leiter) z.laeuftSeit = ende;
        else { z.laeuftSeit = 0; break; }
      }
      if (zyklen > 0) {
        s.geldCent += summeCent;
        s.statistik.verdientGesamtCent = (s.statistik.verdientGesamtCent || 0) + summeCent;
        tagesVerdienstGeben(s, summeCent, jetzt);
        if (ereignisse) ereignisse.push({ typ: 'betrieb-auszahlung', linie: id, betragCent: summeCent, zyklen: zyklen });
      }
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
      // v12: Onboarding-Zähler + Einführungs-Zustand (alte Stände: inaktiv).
      if (typeof s.statistik.saeungen !== 'number') s.statistik.saeungen = 0;
      if (typeof s.statistik.pfluegungen !== 'number') s.statistik.pfluegungen = 0;
      einfuehrungSicher(s);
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
      // v10 (Runde 3): Qualitäts-Lager, Tagesglück-Zustände und alle neuen
      // Spielstand-Teile mit Standardwerten auffüllen. Bestehende Lager-Bestände
      // bleiben komplett „Normal“ – Silber/Gold starten bei 0 (Verlust-frei).
      qualitaetSicher(s);
      // v11: Warteschlangen der Sammel-Aktionen (ältere Stände haben keine).
      warteschlangenSicher(s);
      belloSicher(s);
      dekoSicher(s);
      skinsSicher(s);
      lisaSicher(s);
      rennenSicher(s);
      rekordeSicher(s);
      ueberraschungSicher(s);
      fundeSicher(s);
      s.felder.forEach(function (f) {
        if (typeof f.duengerArt === 'undefined') f.duengerArt = f.geduengt ? 'normal' : null;
        if (typeof f.riesig !== 'boolean') f.riesig = false;
      });
      if (typeof s.statistik.riesenErnten !== 'number') s.statistik.riesenErnten = 0;
      if (typeof s.statistik.belloFunde !== 'number') s.statistik.belloFunde = 0;
      if (typeof s.statistik.rennenGewonnen !== 'number') s.statistik.rennenGewonnen = 0;
      // v14 (Runde 4): alle neuen Spielstand-Teile additiv auffüllen –
      // bestehende Werte (Geld, Lager, Felder, Käufe) bleiben unangetastet.
      forschungSicher(s);
      geraeteSicher(s);
      offlineStufeSicher(s);
      autoVerkaufSicher(s);
      tomSicher(s);
      // v15: Hof-Betriebe additiv auffüllen (Anlagen/Leiter/Upgrades bleiben,
      // wie sie sind – fehlende Linien starten bei 0).
      betriebeSicher(s);
      meilensteineSicher(s);
      geheimSicher(s);
      prestigeSicher(s);
      tagesVerdienstSicher(s, jetzt);
      if (!s.prestigeErfolge || typeof s.prestigeErfolge !== 'object') s.prestigeErfolge = {};
      if (typeof s.freischaltungen === 'undefined') s.freischaltungen = null;
      s.felder.forEach(function (f) {
        if (typeof f.boden !== 'number' || isNaN(f.boden)) f.boden = 1;
        f.boden = Math.max(1, Math.min(5, Math.floor(f.boden)));
        automatikSicherFeld(f);
        if (typeof f.letztePflanze === 'undefined') f.letztePflanze = f.pflanze || null;
      });
      ['bienen', 'huehner'].forEach(function (art) {
        if (typeof s[art].stufe !== 'number' || isNaN(s[art].stufe)) s[art].stufe = 1;
        s[art].stufe = Math.max(1, Math.min(3, Math.floor(s[art].stufe)));
      });
      // Hof-Pass/Kalle setzen sich über ihre Sicher-Funktionen beim ersten
      // Zugriff mit Zeitstempel selbst auf (Monats-/Tages-Schlüssel).
      passSicher(s, Date.now());
      kalleSicher(s, Date.now());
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
    // v11: Sammel-Aktionen „Alles pflügen“ & „Alles säen“ mit Warteschlangen
    allesPfluegen: allesPfluegen, allesSaeenInfo: allesSaeenInfo, allesSaeen: allesSaeen,
    feldInWarteschlange: feldInWarteschlange, warteschlangeEntfernen: warteschlangeEntfernen,
    warteschlangenVerarbeiten: warteschlangenVerarbeiten, warteschlangenSicher: warteschlangenSicher,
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
    formatGeld: formatGeld, formatDauer: formatDauer,
    // Runde 3 (v10)
    GLUECK_STUFEN: GLUECK_STUFEN, ROHWAREN_IDS: ROHWAREN_IDS,
    QUALITAET_FAKTOREN: QUALITAET_FAKTOREN,
    RIESEN_CHANCE_BASIS: RIESEN_CHANCE_NORMAL, RIESEN_CHANCE_GEDUENGT: RIESEN_CHANCE_GEDUENGT,
    RIESEN_CHANCE_KOMPOST: RIESEN_CHANCE_KOMPOST, RIESEN_FAKTOR: RIESEN_FAKTOR,
    BELLO_PREIS_CENT: BELLO_PREIS_CENT, BELLO_LEVEL: BELLO_LEVEL, BELLO_FUNDE: BELLO_FUNDE,
    DEKO: DEKO, SKINS: SKINS, SKIN_PREIS_CENT: SKIN_PREIS_CENT,
    KARL_XP_SCHWELLEN: KARL_XP_SCHWELLEN,
    LISA_PREIS_CENT: LISA_PREIS_CENT, LISA_LEVEL: LISA_LEVEL, LISA_DAUER_MS: LISA_DAUER_MS, LISA_MAX_MS: LISA_MAX_MS,
    KALLE_MAX_STUECK: KALLE_MAX_STUECK, KALLE_KOMPOST_PREIS_CENT: KALLE_KOMPOST_PREIS_CENT,
    KALLE_WUNDER_PREIS_CENT: KALLE_WUNDER_PREIS_CENT, KALLE_KOMPOST_MAX: KALLE_KOMPOST_MAX, KALLE_WUNDER_MAX: KALLE_WUNDER_MAX,
    WUNDER_GOLD_BONUS: WUNDER_GOLD_BONUS,
    RENNEN_DAUER_MS: RENNEN_DAUER_MS, PASS_STUFEN: PASS_STUFEN, PASS_PUNKTE: PASS_PUNKTE,
    HOF_TITEL: HOF_TITEL,
    tagesGlueck: tagesGlueck, berlinStunde: berlinStunde, berlinWochentag: berlinWochentag, nachtSchluessel: nachtSchluessel,
    regenbogenInfo: regenbogenInfo, regenbogenAbholen: regenbogenAbholen,
    sternschnuppeInfo: sternschnuppeInfo, sternschnuppeAbholen: sternschnuppeAbholen,
    lagerGesamt: lagerGesamt, qualitaetBestand: qualitaetBestand, istRohware: istRohware,
    goldChance: goldChance, silberChance: silberChance,
    duengenMitWunder: duengenMitWunder,
    belloKaufen: belloKaufen, belloStreicheln: belloStreicheln,
    dekoKaufen: dekoKaufen, skinKaufen: skinKaufen, skinWaehlen: skinWaehlen, skinFarbe: skinFarbe,
    karlLevelInfo: karlLevelInfo, lisaAktiv: lisaAktiv, lisaAnheuern: lisaAnheuern,
    kalleInfo: kalleInfo, kalleVerkaufen: kalleVerkaufen,
    kalleKompostKaufen: kalleKompostKaufen, kalleWunderKaufen: kalleWunderKaufen,
    rennenInfo: rennenInfo, rennenStarten: rennenStarten,
    passInfo: passInfo, passAbholen: passAbholen, hofWertung: hofWertung,
    // v12: Onboarding, erweiterte Einstellungen, Hof teilen
    EINFUEHRUNG_SCHRITTE: EINFUEHRUNG_SCHRITTE,
    EINFUEHRUNG_SCHRITT_CENT: EINFUEHRUNG_SCHRITT_CENT, EINFUEHRUNG_ABSCHLUSS_CENT: EINFUEHRUNG_ABSCHLUSS_CENT,
    einfuehrungInfo: einfuehrungInfo, einfuehrungPruefen: einfuehrungPruefen,
    einfuehrungUeberspringen: einfuehrungUeberspringen, einfuehrungNeustarten: einfuehrungNeustarten,
    einfuehrungSicher: einfuehrungSicher, einstellungenSicher: einstellungenSicher,
    hofTeilenText: hofTeilenText,
    // v13: Auto-Nachsaat-Auswahl (gleiche Pflanze oder feste Wunsch-Pflanze)
    autoNachsaatInfo: autoNachsaatInfo, autoNachsaatSetzen: autoNachsaatSetzen,
    // v14 (Runde 4 – Tycoon): Pakete 1–15
    AUTOMATIK_KOSTEN_CENT: AUTOMATIK_KOSTEN_CENT, AUTOMATIK_LEVEL: AUTOMATIK_LEVEL, AUTOMATIK_SAE_STUFE: AUTOMATIK_SAE_STUFE,
    automatikSetzen: automatikSetzen, automatikLimit: automatikLimit, automatikAnzahl: automatikAnzahl,
    automatikFreigeschaltet: automatikFreigeschaltet, automatikKostenCent: automatikKostenCent, automatikPflanze: automatikPflanze,
    automatikVerarbeiten: automatikVerarbeiten,
    KARL_ROLLEN: KARL_ROLLEN, LISA_ROLLEN: LISA_ROLLEN,
    TOM_PREIS_CENT: TOM_PREIS_CENT, TOM_LEVEL: TOM_LEVEL, TOM_DAUER_MS: TOM_DAUER_MS, TOM_MAX_MS: TOM_MAX_MS,
    tomAktiv: tomAktiv, tomAnheuern: tomAnheuern, tomArbeiten: tomArbeiten, lisaNotverkauf: lisaNotverkauf,
    AUTO_VERKAUF_SCHWELLEN: AUTO_VERKAUF_SCHWELLEN, AUTO_VERARBEITUNG_STROM_CENT: AUTO_VERARBEITUNG_STROM_CENT,
    autoVerkaufSetzen: autoVerkaufSetzen, autoVerkaufPruefen: autoVerkaufPruefen, preisFaktor: preisFaktor,
    verarbeitungAutoSetzen: verarbeitungAutoSetzen, autoVerarbeitungPruefen: autoVerarbeitungPruefen,
    OFFLINE_STUFEN: OFFLINE_STUFEN, offlineCapMs: offlineCapMs, offlineKaufen: offlineKaufen,
    // v15: Hof-Betriebe
    BETRIEBE_LEVEL: BETRIEBE_LEVEL, BETRIEBE: BETRIEBE, BETRIEBE_IDS: BETRIEBE_IDS,
    BETRIEB_MEILENSTEINE: BETRIEB_MEILENSTEINE,
    betriebeSicher: betriebeSicher, betriebZustand: betriebZustand,
    betriebeFreigeschaltet: betriebeFreigeschaltet, betriebLinieFrei: betriebLinieFrei,
    betriebPreisFuer: betriebPreisFuer, betriebKaufPreis: betriebKaufPreis, betriebMaxKauf: betriebMaxKauf,
    betriebKaufMengeSetzen: betriebKaufMengeSetzen, betriebKaufen: betriebKaufen,
    betriebMeilensteinFaktoren: betriebMeilensteinFaktoren, betriebNaechsterMeilenstein: betriebNaechsterMeilenstein,
    betriebErtragFaktor: betriebErtragFaktor, betriebErtragProZyklusCent: betriebErtragProZyklusCent,
    betriebDauerMs: betriebDauerMs,
    betriebLeiterPreisCent: betriebLeiterPreisCent, betriebLeiterKaufen: betriebLeiterKaufen,
    betriebStarten: betriebStarten,
    betriebUpgradeListe: betriebUpgradeListe, betriebUpgradeGekauft: betriebUpgradeGekauft, betriebUpgradeKaufen: betriebUpgradeKaufen,
    betriebInfo: betriebInfo, betriebeVerarbeiten: betriebeVerarbeiten,
    FORSCHUNG: FORSCHUNG, FORSCHUNG_IDS: FORSCHUNG_IDS, FORSCHUNG_PREISE_CENT: FORSCHUNG_PREISE_CENT,
    forschungKaufen: forschungKaufen, ertragFaktor: ertragFaktor, tempoFaktor: tempoFaktor,
    handelFaktor: handelFaktor, generationFaktor: generationFaktor, helferKostenFaktor: helferKostenFaktor,
    BODEN_PREISE_CENT: BODEN_PREISE_CENT, bodenStufe: bodenStufe, bodenFaktor: bodenFaktor, bodenKaufen: bodenKaufen,
    gebaeudeAusbauen: gebaeudeAusbauen, gebaeudeAusbauPreis: gebaeudeAusbauPreis,
    verarbeitungStufe: verarbeitungStufe, verarbeitungDauerMs: verarbeitungDauerMs, verarbeitungMaxLaeufe: verarbeitungMaxLaeufe,
    tiereAusbauen: tiereAusbauen, tiereStufe: tiereStufe,
    bienenMax: bienenMax, bienenIntervallMs: bienenIntervallMs, huehnerMax: huehnerMax, huehnerIntervallMs: huehnerIntervallMs,
    GERAETE: GERAETE, geraetKaufen: geraetKaufen, geraetBedingung: geraetBedingung,
    pfluegenParallel: pfluegenParallel, erntenParallel: erntenParallel,
    FREISCHALT_KETTEN: FREISCHALT_KETTEN, kettenText: kettenText,
    zielKatalog: zielKatalog, naechstesZiel: naechstesZiel, topZiele: topZiele,
    freischaltungenPruefen: freischaltungenPruefen, FREISCHALTUNGEN: FREISCHALTUNGEN,
    MEILENSTEINE: MEILENSTEINE, meilensteinInfo: meilensteinInfo, meilensteinePruefen: meilensteinePruefen,
    PRESTIGE_LEVEL: PRESTIGE_LEVEL, PRESTIGE_VERDIENST_CENT: PRESTIGE_VERDIENST_CENT, GEN_DEKO_NAMEN: GEN_DEKO_NAMEN,
    prestigeInfo: prestigeInfo, prestigeAusfuehren: prestigeAusfuehren,
    tagesVerdienstSicher: tagesVerdienstSicher
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  global.FarmLogik = API;
})(typeof window !== 'undefined' ? window : globalThis);
