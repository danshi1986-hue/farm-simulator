/* 3D-Test für Chantis Farm – szene3d.js mit echtem Three.js (ohne WebGL:
   nur der Szenen-Graph wird aufgebaut und geprüft, kein Renderer).
   Prüft u. a.:
   - Serpentinen-Mathematik (bahnPosition / bahnDeckung): Weg wächst monoton
   - Traktor existiert bei laufender Pflug-Aktion, Position folgt dem
     Aktions-Fortschritt (zwei Zeitpunkte → weiter gefahren, Räder gedreht)
   - Mähdrescher mit Haspel beim Ernten; Pflanzen schwinden bahnweise
   - wachsend (grün) vs. erntereif (gold) farblich unterscheidbar
   - Gewächshaus-Glas transparent, Apfelbaum mit Stamm/Krone/Äpfeln
   - 12 Treffer-Flächen fürs Raycasting; starte() fällt ohne WebGL auf null zurück
   Ausführen: node tests/test-3d.js */
'use strict';
const path = require('path');

const THREE = require(path.join(__dirname, '..', 'three.min.js'));
const Farm3D = require(path.join(__dirname, '..', 'szene3d.js'));
const L = require(path.join(__dirname, '..', 'logik.js'));

let checks = 0, fehler = 0;
function ok(bedingung, name) {
  checks++;
  if (!bedingung) { fehler++; console.log('FEHLER: ' + name); }
}
function ungefaehr(a, b, tol) { return Math.abs(a - b) <= tol; }

function findeMesh(wurzel, praedikat) {
  let gefunden = null;
  wurzel.traverse(function (o) { if (!gefunden && o.isMesh && praedikat(o)) gefunden = o; });
  return gefunden;
}

/* ---------- API & reine Fahr-Mathematik ---------- */
ok(typeof Farm3D.bahnPosition === 'function' && typeof Farm3D.baueSzene === 'function' && typeof Farm3D.starte === 'function',
  'Farm3D-API vorhanden (bahnPosition, baueSzene, starte)');
ok(Farm3D.BAHNEN === 5, '5 Fahrbahnen wie in der 2D-Ansicht');

const p0 = Farm3D.bahnPosition(0);
ok(p0.bahn === 0 && p0.richtung === 1 && ungefaehr(p0.x01, 0, 0.001), 'Anteil 0: Start in Bahn 0, Richtung +x');
const p03 = Farm3D.bahnPosition(0.3);
ok(p03.bahn === 1 && p03.richtung === -1, 'Anteil 0,3: Bahn 1, Rückwärts-Richtung (Serpentine)');
const pEnde = Farm3D.bahnPosition(0.999);
ok(pEnde.bahn === 4, 'Anteil ~1: letzte Bahn (4) erreicht');

// Weglänge in normierten Feld-Koordinaten wächst streng monoton mit dem Anteil
// (Manhattan-Summe: 5 Bahnen à 1,0 in x + 4 Wenden à 0,2 in z = 5,8)
let wegGesamt = 0, vorher = Farm3D.bahnPosition(0), monoton = true;
for (let a = 0.02; a <= 1.0001; a += 0.02) {
  const p = Farm3D.bahnPosition(Math.min(a, 0.9999));
  const schritt = Math.abs(p.x01 - vorher.x01) + Math.abs(p.z01 - vorher.z01);
  if (schritt <= 0) monoton = false;
  wegGesamt += schritt;
  vorher = p;
}
ok(monoton, 'Serpentinen-Weg wächst monoton mit dem Fortschritt');
ok(wegGesamt > 5.6 && wegGesamt < 5.85, 'Gesamtweg ≈ 5 Bahnen + 4 Wenden (war: ' + wegGesamt.toFixed(2) + ')');

ok(Farm3D.bahnDeckung(0.5, 0) === 1 && Farm3D.bahnDeckung(0.5, 2) === 0.5 && Farm3D.bahnDeckung(0.5, 4) === 0,
  'bahnDeckung: volle / halbe / leere Bahn korrekt');

/* ---------- Szene: Traktor beim Pflügen ---------- */
const jetzt0 = Date.now();
const spiel = L.neuesSpiel(jetzt0);
spiel.felder[0].aktion = { typ: 'pfluegen', start: jetzt0 - 5000, ende: jetzt0 + 25000 }; // Anteil 1/6
const bau = Farm3D.baueSzene(THREE, L);
ok(bau.aktualisiere(spiel, jetzt0) === true, 'Erster Abgleich meldet Änderung');
// v12: Regenbogen/Sternschnuppe legen (zeitabhängig) eigene Treffer-Flächen in
// dieselbe Liste – gezählt werden hier nur die 12 Feld-Parzellen.
const feldTreffer = bau.trefferMeshes.filter(function (m) { return typeof m.userData.feldId === 'number'; });
ok(feldTreffer.length === 12, '12 Feld-Treffer-Flächen fürs Raycasting (waren: ' + feldTreffer.length + ')');
ok(feldTreffer.every(function (m, i) { return m.userData.feldId === i + 1; }), 'Feld-Treffer-Flächen tragen die Feld-IDs 1–12');

const e1 = bau.felder[1];
ok(!!e1.fahrzeug && e1.fahrzeug.typ === 'traktor', 'Feld 1: Traktor steht auf dem Feld');
ok(e1.fahrzeug.raeder.length === 4, 'Traktor hat 4 Räder');
ok(!!findeMesh(e1.fahrzeug.gruppe, function (m) {
  return m.material && m.material.transparent && m.material.opacity > 0.5 && m.material.opacity < 0.8;
}), 'Traktor-Kabine hat Glas (halbtransparent)');
ok(ungefaehr(e1.fahrzeugPos.anteil, 1 / 6, 0.01), 'Fahrzeug-Fortschritt = Aktions-Anteil 1/6 (war: ' + e1.fahrzeugPos.anteil.toFixed(3) + ')');
ok(e1.fahrzeugPos.bahn === 0, 'Fahrzeug ist in Bahn 0');
ok(e1.dynamik && e1.dynamik.bahnTeile[0].scale.x > 7, 'Pflügen: Bahn 0 schon großteils gefurcht (Breite ' + e1.dynamik.bahnTeile[0].scale.x.toFixed(1) + ')');
ok(e1.dynamik && e1.dynamik.bahnTeile[1].scale.x < 0.1, 'Pflügen: Bahn 1 noch unberührt');

const posA = { x: e1.fahrzeug.gruppe.position.x, z: e1.fahrzeug.gruppe.position.z };
const winkelA = e1.fahrzeug.raeder[0].rotation.z;
ok(winkelA < 0, 'Räder haben sich schon gedreht (Winkel ' + winkelA.toFixed(2) + ')');

// Zweiter Zeitpunkt: fast fertig → weiter gefahren, Räder weiter gedreht
bau.aktualisiere(spiel, jetzt0 + 24000); // Anteil 29/30
const posB = { x: e1.fahrzeug.gruppe.position.x, z: e1.fahrzeug.gruppe.position.z };
const winkelB = e1.fahrzeug.raeder[0].rotation.z;
ok(e1.fahrzeugPos.bahn === 4, 'Später: Fahrzeug in der letzten Bahn (4)');
ok(Math.hypot(posB.x - posA.x, posB.z - posA.z) > 3, 'Fahrzeug ist sichtbar weitergefahren');
ok(winkelB < winkelA, 'Räder haben sich weiter gedreht (' + winkelA.toFixed(1) + ' → ' + winkelB.toFixed(1) + ')');
ok(e1.dynamik.bahnTeile[0].scale.x > 9.5, 'Pflügen: Bahn 0 am Ende voll gefurcht');

// Erwartete Position aus der reinen Mathematik gegenprüfen
const soll = Farm3D.bahnPosition(29 / 30);
const nutzHalb = Farm3D.FELD_B / 2 - e1.fahrzeug.halbLaenge - 0.2;
ok(ungefaehr(posB.x, -nutzHalb + soll.x01 * 2 * nutzHalb, 0.01), 'Fahrzeug-x folgt exakt der Serpentinen-Formel');
ok(ungefaehr(posB.z, (soll.z01 - 0.5) * Farm3D.FELD_T, 0.01), 'Fahrzeug-z folgt exakt der Serpentinen-Formel');

// Aktion vorbei → Fahrzeug verschwindet, Feld ist gepflügt
spiel.felder[0].aktion = null;
spiel.felder[0].zustand = 'gepfluegt';
bau.aktualisiere(spiel, jetzt0 + 30000);
ok(e1.fahrzeug === null, 'Nach der Aktion steht kein Fahrzeug mehr auf dem Feld');

/* ---------- Szene: Mähdrescher beim Ernten ---------- */
const spiel2 = L.neuesSpiel(jetzt0);
spiel2.felder[2].zustand = 'erntereif';
spiel2.felder[2].fortschrittMs = spiel2.felder[2].gesamtMs;
spiel2.felder[2].aktion = { typ: 'ernten', start: jetzt0 - 15000, ende: jetzt0 + 15000, pflanze: 'weizen' }; // Anteil 0,5
const bau2 = Farm3D.baueSzene(THREE, L);
bau2.aktualisiere(spiel2, jetzt0);
const e3 = bau2.felder[3];
ok(!!e3.fahrzeug && e3.fahrzeug.typ === 'maehdrescher', 'Feld 3: Mähdrescher fährt beim Ernten');
ok(!!e3.fahrzeug.haspel, 'Mähdrescher hat eine Haspel (Schneidwerk)');
ok(e3.fahrzeug.haspel.rotation.z !== 0, 'Haspel dreht sich beim Fahren');
ok(e3.dynamik && e3.dynamik.pflanzenBahnen[0].count === 0, 'Ernten bei 50 %: Bahn 0 ist leer geerntet');
ok(e3.dynamik && e3.dynamik.pflanzenBahnen[2].count === 4, 'Ernten bei 50 %: Bahn 2 ist halb geerntet (4 von 8 Pflanzen)');
ok(e3.dynamik && e3.dynamik.pflanzenBahnen[4].count === 8, 'Ernten bei 50 %: Bahn 4 steht noch voll');

/* ---------- Wachsend (grün) vs. erntereif (gold) unterscheidbar ---------- */
const spiel3 = L.neuesSpiel(jetzt0);
spiel3.felder[0].zustand = 'wachsend';
spiel3.felder[0].pflanze = 'weizen';
spiel3.felder[0].gesamtMs = L.PFLANZEN.weizen.wachstumMs;
spiel3.felder[0].fortschrittMs = spiel3.felder[0].gesamtMs * 0.5;
const bau3 = Farm3D.baueSzene(THREE, L);
bau3.aktualisiere(spiel3, jetzt0);
const ew = bau3.felder[1];
ok(!!ew.pflanzen, 'Wachsendes Feld hat ein Pflanzen-Objekt in der Szene');
ok(ew.pflanzen.material.color.getHex() === 0x7fae4c, 'Wachsender Weizen ist grün (#7fae4c)');
spiel3.felder[0].zustand = 'erntereif';
spiel3.felder[0].fortschrittMs = spiel3.felder[0].gesamtMs;
bau3.aktualisiere(spiel3, jetzt0);
ok(ew.pflanzen.material.color.getHex() === 0xd9a92c, 'Erntereifer Weizen ist golden (#d9a92c)');

/* ---------- Gewächshaus, Apfelbaum, kaufbares Feld ---------- */
const spiel4 = L.neuesSpiel(jetzt0);
spiel4.geldCent = 10000000;
spiel4.felder[1].zustand = 'wachsend';
spiel4.felder[1].pflanze = 'weizen';
spiel4.felder[1].gesamtMs = L.PFLANZEN.weizen.wachstumMs;
spiel4.felder[1].fortschrittMs = 30000;
spiel4.felder[1].gewaechshaus = true;
ok(L.baumPflanzen(spiel4, 1, jetzt0 - 60 * 60 * 1000).ok, 'Apfelbaum pflanzen klappt im Teststand');
spiel4.felder[0].baum.reif = 6;
const bau4 = Farm3D.baueSzene(THREE, L);
bau4.aktualisiere(spiel4, jetzt0);
const eg = bau4.felder[2];
ok(!!findeMesh(eg.inhalt, function (m) {
  return m.material && m.material.transparent && ungefaehr(m.material.opacity, 0.30, 0.01);
}), 'Gewächshaus: halbtransparentes Glas über dem Feld');
const eb = bau4.felder[1];
ok(!!findeMesh(eb.inhalt, function (m) { return m.material && m.material.color && m.material.color.getHex() === 0x6d4c33; }),
  'Apfelbaum: brauner Stamm in der Szene');
ok(!!findeMesh(eb.inhalt, function (m) { return m.material && m.material.color && m.material.color.getHex() === 0xd23c2a; }),
  'Apfelbaum: rote Äpfel in der Krone (erntereif)');
ok(!!bau4.felder[12], 'Auch Feld 12 (kaufbar) hat einen Szenen-Eintrag');

/* ---------- v9: Fahrzeug-Optik wächst mit der Maschinen-Stufe ---------- */
function meshMitFarbe(wurzel, hex) {
  return findeMesh(wurzel, function (m) {
    return m.material && m.material.color && m.material.color.getHex() === hex;
  });
}

// Stufe 1 (Basis): 4 Räder, keine Warnleuchte, keine Skalierung
const spielS1 = L.neuesSpiel(jetzt0);
spielS1.felder[0].aktion = { typ: 'pfluegen', start: jetzt0 - 5000, ende: jetzt0 + 25000 };
const bauS1 = Farm3D.baueSzene(THREE, L);
bauS1.aktualisiere(spielS1, jetzt0);
const eS1 = bauS1.felder[1];
ok(eS1.fahrzeug && eS1.fahrzeug.stufe === 1, 'Stufe 1: Traktor trägt Stufe 1');
ok(eS1.fahrzeug.raeder.length === 4, 'Stufe 1: Traktor hat 4 Räder');
ok(eS1.fahrzeug.leuchte === null, 'Stufe 1: keine Warnleuchte');
ok(ungefaehr(eS1.fahrzeug.halbLaenge, 1.45, 0.001), 'Stufe 1: Basis-Halblänge 1,45');
ok(ungefaehr(eS1.fahrzeug.gruppe.scale.x, 1, 0.001), 'Stufe 1: keine Modell-Skalierung');

// Stufe 2: größere Räder (Radius wächst), Frontgewicht dazu
const spielS2 = L.neuesSpiel(jetzt0);
spielS2.maschinen.traktor = 2;
spielS2.felder[0].aktion = { typ: 'pfluegen', start: jetzt0 - 5000, ende: jetzt0 + 25000 };
const bauS2 = Farm3D.baueSzene(THREE, L);
bauS2.aktualisiere(spielS2, jetzt0);
const eS2 = bauS2.felder[1];
ok(eS2.fahrzeug.raeder[0].userData.radius > eS1.fahrzeug.raeder[0].userData.radius,
  'Stufe 2: Hinterräder sind größer als auf Stufe 1 (' + eS1.fahrzeug.raeder[0].userData.radius.toFixed(2) + ' → ' + eS2.fahrzeug.raeder[0].userData.radius.toFixed(2) + ')');
ok(eS2.fahrzeug.gruppe.children.length > eS1.fahrzeug.gruppe.children.length,
  'Stufe 2: mehr Modell-Teile als Stufe 1 (Frontgewicht)');

// Stufe 3: Warnleuchte vorhanden und blinkt im 450-ms-Takt
const spielS3 = L.neuesSpiel(jetzt0);
spielS3.maschinen.traktor = 3;
spielS3.felder[0].aktion = { typ: 'pfluegen', start: jetzt0 - 5000, ende: jetzt0 + 25000 };
const bauS3 = Farm3D.baueSzene(THREE, L);
bauS3.aktualisiere(spielS3, jetzt0);
const eS3 = bauS3.felder[1];
ok(!!eS3.fahrzeug.leuchte, 'Stufe 3: Warnleuchte auf der Kabine');
const intensA = eS3.fahrzeug.leuchte.mat.emissiveIntensity;
bauS3.aktualisiere(spielS3, jetzt0 + 450);
ok(eS3.fahrzeug.leuchte.mat.emissiveIntensity !== intensA, 'Stufe 3: Warnleuchte blinkt (Intensität wechselt)');
ok(!!meshMitFarbe(eS3.fahrzeug.gruppe, 0x33691e), 'Stufe 3: dunklere, kräftigere Lackierung');

// Stufe 4: Zwillingsräder (6 Räder), Chrom-Naben, größeres Modell;
// Stufenwechsel an einem laufenden Fahrzeug baut das Modell um
spielS3.maschinen.traktor = 4;
bauS3.aktualisiere(spielS3, jetzt0 + 500);
const eS4 = bauS3.felder[1];
ok(eS4.fahrzeug.stufe === 4, 'Stufenwechsel 3 → 4: Modell wird neu gebaut');
ok(eS4.fahrzeug.raeder.length === 6, 'Stufe 4: Zwillingsräder hinten → 6 Räder');
ok(eS4.fahrzeug.gruppe.scale.x > 1, 'Stufe 4: Modell ist vergrößert (Skala ' + eS4.fahrzeug.gruppe.scale.x.toFixed(2) + ')');
ok(eS4.fahrzeug.halbLaenge > 1.45, 'Stufe 4: Halblänge wächst mit der Skalierung');

// Stufe 5: Sonderlackierung Dunkelgrün-Gold + rotierende Rundumleuchte
const spielS5 = L.neuesSpiel(jetzt0);
spielS5.maschinen.traktor = 5;
spielS5.felder[0].aktion = { typ: 'pfluegen', start: jetzt0 - 5000, ende: jetzt0 + 25000 };
const bauS5 = Farm3D.baueSzene(THREE, L);
bauS5.aktualisiere(spielS5, jetzt0);
const eS5 = bauS5.felder[1];
ok(!!meshMitFarbe(eS5.fahrzeug.gruppe, 0x14401c), 'Stufe 5: Traktor in dunklem Sonder-Grün');
ok(!!meshMitFarbe(eS5.fahrzeug.gruppe, 0xe3b341), 'Stufe 5: Traktor mit Gold-Akzenten');
ok(!!eS5.fahrzeug.leuchte, 'Stufe 5: Rundumleuchte vorhanden');
const spinnerA = eS5.fahrzeug.leuchte.spinner.rotation.y;
bauS5.aktualisiere(spielS5, jetzt0 + 130);
ok(eS5.fahrzeug.leuchte.spinner.rotation.y !== spinnerA, 'Stufe 5: Rundumleuchte rotiert');

// Mähdrescher Stufe 2: breiteres Schneidwerk; Stufe 5: Schwarz-Gold
const spielD2 = L.neuesSpiel(jetzt0);
spielD2.maschinen.maehdrescher = 2;
spielD2.felder[2].zustand = 'erntereif';
spielD2.felder[2].fortschrittMs = spielD2.felder[2].gesamtMs;
spielD2.felder[2].aktion = { typ: 'ernten', start: jetzt0 - 15000, ende: jetzt0 + 15000, pflanze: 'weizen' };
const bauD2 = Farm3D.baueSzene(THREE, L);
bauD2.aktualisiere(spielD2, jetzt0);
const eD2 = bauD2.felder[3];
let schnittS1 = 0, schnittS2 = 0;
e3.fahrzeug.gruppe.traverse(function (o) { if (o.isMesh && o.geometry && o.scale.z > schnittS1 && o.position.x > 1.8 && o.position.y < 0.6) schnittS1 = o.scale.z; });
eD2.fahrzeug.gruppe.traverse(function (o) { if (o.isMesh && o.scale.z > schnittS2 && o.position.x > 1.8 && o.position.y < 0.6) schnittS2 = o.scale.z; });
ok(schnittS2 > schnittS1, 'Drescher Stufe 2: Schneidwerk breiter als Stufe 1 (' + schnittS1.toFixed(2) + ' → ' + schnittS2.toFixed(2) + ')');

const spielD5 = L.neuesSpiel(jetzt0);
spielD5.maschinen.maehdrescher = 5;
spielD5.felder[2].zustand = 'erntereif';
spielD5.felder[2].fortschrittMs = spielD5.felder[2].gesamtMs;
spielD5.felder[2].aktion = { typ: 'ernten', start: jetzt0 - 15000, ende: jetzt0 + 15000, pflanze: 'weizen' };
const bauD5 = Farm3D.baueSzene(THREE, L);
bauD5.aktualisiere(spielD5, jetzt0);
const eD5 = bauD5.felder[3];
ok(!!meshMitFarbe(eD5.fahrzeug.gruppe, 0x212121), 'Drescher Stufe 5: schwarzer Körper (Sonderlackierung)');
ok(!!meshMitFarbe(eD5.fahrzeug.gruppe, 0xe3b341), 'Drescher Stufe 5: Gold-Akzente (Korntank/Naben)');
ok(!!eD5.fahrzeug.leuchte, 'Drescher Stufe 5: Rundumleuchte vorhanden');
ok(eD5.fahrzeug.halbLaenge > e3.fahrzeug.halbLaenge, 'Drescher Stufe 5: Modell größer als Stufe 1');

/* ---------- Runde 3: Tag/Nacht, Bello, Regenbogen, Deko, Skins, Riesen ---------- */
// Feste Berlin-Zeiten (August = MESZ, UTC+2): Mittag 12 Uhr = 10 UTC,
// 7 Uhr = 5 UTC, 19:30 = 17:30 UTC, 23 Uhr = 21 UTC.
const T_MITTAG = Date.UTC(2026, 7, 23, 10, 0);
const T_MORGEN = Date.UTC(2026, 7, 23, 5, 0);
const T_ABEND = Date.UTC(2026, 7, 23, 17, 30);
const T_NACHT = Date.UTC(2026, 7, 23, 21, 0);

ok(Farm3D.stimmungFuerStunde(5).name === 'nacht' && Farm3D.stimmungFuerStunde(6).name === 'morgen' &&
   Farm3D.stimmungFuerStunde(9).name === 'tag' && Farm3D.stimmungFuerStunde(17).name === 'tag' &&
   Farm3D.stimmungFuerStunde(18).name === 'abend' && Farm3D.stimmungFuerStunde(21).name === 'nacht' &&
   Farm3D.stimmungFuerStunde(0).name === 'nacht',
   'Stimmungen: 5 Nacht, 6 Morgen, 9–17 Tag, 18 Abend, 21/0 Nacht');
ok(Farm3D.stimmungFuerStunde(23).nacht === true && Farm3D.stimmungFuerStunde(12).nacht === false,
   'Stimmung: Nacht-Flag nur nachts gesetzt');

{
  const sTag = L.neuesSpiel(T_MITTAG);
  const bTag = Farm3D.baueSzene(THREE, L);
  bTag.aktualisiere(sTag, T_MITTAG);
  ok(bTag.stimmung().name === 'tag', 'Szene mittags: Stimmung „tag"');
  ok(bTag.sterneGruppe.visible === false && bTag.gluehGruppe.visible === false && bTag.schmetterlingGruppe.visible === true,
    'Szene mittags: keine Sterne/Glühwürmchen, Schmetterlinge flattern');
  const sNacht = L.neuesSpiel(T_NACHT);
  const bNacht = Farm3D.baueSzene(THREE, L);
  bNacht.aktualisiere(sNacht, T_NACHT);
  ok(bNacht.stimmung().name === 'nacht' && bNacht.stimmung().nacht === true, 'Szene 23 Uhr: Stimmung „nacht"');
  ok(bNacht.sterneGruppe.visible === true && bNacht.gluehGruppe.visible === true && bNacht.schmetterlingGruppe.visible === false,
    'Szene nachts: Sterne + Glühwürmchen an, Schmetterlinge aus');
  const bMorgen = Farm3D.baueSzene(THREE, L);
  bMorgen.aktualisiere(L.neuesSpiel(T_MORGEN), T_MORGEN);
  ok(bMorgen.stimmung().name === 'morgen', 'Szene 7 Uhr: Stimmung „morgen" (Morgen-Gold)');
  const bAbend = Farm3D.baueSzene(THREE, L);
  bAbend.aktualisiere(L.neuesSpiel(T_ABEND), T_ABEND);
  ok(bAbend.stimmung().name === 'abend', 'Szene 19:30 Uhr: Stimmung „abend" (Abendrot)');
  // Paket 6 ist reine Optik: Die Szene darf den Spielstand nicht verändern.
  const vorher = JSON.stringify(sNacht);
  bNacht.aktualisiere(sNacht, T_NACHT + 60000);
  bNacht.aktualisiere(sNacht, T_MITTAG);
  ok(JSON.stringify(sNacht) === vorher, 'Tag/Nacht + Szene ändern NICHTS am Spielstand (nur Optik)');
}

{
  // Bello: ohne Kauf kein Hund; mit Kauf Gruppe + Treffer-Fläche + Bewegung
  const sOhne = L.neuesSpiel(T_MITTAG);
  const bOhne = Farm3D.baueSzene(THREE, L);
  bOhne.aktualisiere(sOhne, T_MITTAG);
  ok(!bOhne.belloGruppe(), 'Ohne Kauf: kein Bello in der 3D-Szene');
  ok(bOhne.trefferMeshes.filter(function (m) { return typeof m.userData.feldId === 'number'; }).length === 12, 'Ohne Bello: weiterhin 12 Feld-Treffer-Flächen');
  const sMit = L.neuesSpiel(T_MITTAG);
  sMit.bello.gekauft = true;
  const bMit = Farm3D.baueSzene(THREE, L);
  bMit.aktualisiere(sMit, T_MITTAG);
  ok(!!bMit.belloGruppe(), 'Mit Kauf: Bello-Gruppe in der 3D-Szene');
  ok(bMit.trefferMeshes.some(function (m) { return m.userData.feldId === 'bello'; }),
    'Bello hat eine eigene Treffer-Fläche (Antippen = Streicheln)');
  const posSet = {};
  for (let dt = 0; dt <= 60000; dt += 6000) {
    bMit.aktualisiere(sMit, T_MITTAG + dt);
    const p = bMit.belloGruppe().position;
    posSet[p.x.toFixed(2) + '/' + p.z.toFixed(2)] = true;
  }
  ok(Object.keys(posSet).length >= 2, 'Bello läuft zwischen den Feldern (Position wechselt über die Zeit)');
}

{
  // Regenbogen: ein aktives Zeitfenster suchen und in der Szene prüfen
  let tBogen = 0;
  for (let t = Date.UTC(2026, 7, 23, 8, 0); t < Date.UTC(2026, 7, 25, 8, 0) && !tBogen; t += 60000) {
    if (L.regenbogenInfo(t).aktiv) tBogen = t;
  }
  ok(tBogen > 0, 'Regenbogen-Fenster in 2 Tagen gefunden (40 %-Regel nach Regen)');
  const sB = L.neuesSpiel(tBogen);
  const bB = Farm3D.baueSzene(THREE, L);
  bB.aktualisiere(sB, tBogen);
  ok(bB.regenbogenGruppe.visible === true, 'Regenbogen in der 3D-Szene sichtbar, solange aktiv');
  ok(bB.trefferMeshes.some(function (m) { return m.userData.feldId === 'regenbogen'; }),
    'Regenbogen hat eine Treffer-Fläche (Antippen = Schatz)');
  sB.ueberraschung.regenbogenSlot = L.regenbogenInfo(tBogen).slot;
  bB.aktualisiere(sB, tBogen + 1000);
  ok(bB.regenbogenGruppe.visible === false, 'Regenbogen verschwindet nach dem Abholen');
  // Sternschnuppe: Nachtfenster suchen
  let tSchnuppe = 0;
  for (let t = Date.UTC(2026, 7, 23, 21, 0); t < Date.UTC(2026, 7, 24, 5, 0) && !tSchnuppe; t += 60000) {
    if (L.sternschnuppeInfo(t).aktiv) tSchnuppe = t;
  }
  ok(tSchnuppe > 0, 'Sternschnuppen-Fenster in der Nacht gefunden');
  const sS = L.neuesSpiel(tSchnuppe);
  const bS = Farm3D.baueSzene(THREE, L);
  bS.aktualisiere(sS, tSchnuppe);
  ok(bS.schnuppeGruppe.visible === true, 'Sternschnuppe nachts in der 3D-Szene sichtbar');
  ok(bS.trefferMeshes.some(function (m) { return m.userData.feldId === 'schnuppe'; }),
    'Sternschnuppe hat eine Treffer-Fläche (Antippen = +20 XP)');
}

{
  // Deko: gekaufte Deko erscheint in der Szene, vorher ist die Gruppe leer
  const sLeer = L.neuesSpiel(T_MITTAG);
  const bLeer = Farm3D.baueSzene(THREE, L);
  bLeer.aktualisiere(sLeer, T_MITTAG);
  ok(bLeer.dekoGruppe.children.length === 0, 'Ohne Deko-Kauf: Deko-Gruppe leer');
  const sDeko = L.neuesSpiel(T_MITTAG);
  sDeko.deko.zaun = true; sDeko.deko.brunnen = true; sDeko.deko.windrad = true;
  const bDeko = Farm3D.baueSzene(THREE, L);
  bDeko.aktualisiere(sDeko, T_MITTAG);
  ok(bDeko.dekoGruppe.children.length >= 3, 'Gekaufte Deko (Zaun/Brunnen/Windrad) steht in der 3D-Szene');
}

{
  // Riesen-Ernte: Pflanzen-Matrix deutlich größer als normal
  function pflanzenSkalaY(riesig) {
    const s = L.neuesSpiel(T_MITTAG);
    const f = s.felder[2];
    f.zustand = 'erntereif'; f.pflanze = 'weizen'; f.fortschrittMs = f.gesamtMs; f.riesig = riesig;
    const b = Farm3D.baueSzene(THREE, L);
    b.aktualisiere(s, T_MITTAG);
    return b.felder[3].pflanzen.instanceMatrix.array[5];
  }
  const skalaNormal = pflanzenSkalaY(false), skalaRiesig = pflanzenSkalaY(true);
  ok(skalaRiesig > skalaNormal * 1.8, 'Riesen-Pflanze in 3D ~1,9× so groß wie normal (' +
    skalaNormal.toFixed(2) + ' → ' + skalaRiesig.toFixed(2) + ')');
}

{
  // Skins: gekaufte Lackierung färbt den Traktor; Stufe 5 behält Sonderlack
  function traktorMitAktion(maschinenStufe, skinAktiv) {
    const s = L.neuesSpiel(T_MITTAG);
    s.maschinen.traktor = maschinenStufe;
    if (skinAktiv) { s.skins.traktor.gekauft[skinAktiv] = true; s.skins.traktor.aktiv = skinAktiv; }
    s.felder[0].aktion = { typ: 'pfluegen', start: T_MITTAG - 5000, ende: T_MITTAG + 25000 };
    const b = Farm3D.baueSzene(THREE, L);
    b.aktualisiere(s, T_MITTAG);
    return b.felder[1].fahrzeug.gruppe;
  }
  ok(!!meshMitFarbe(traktorMitAktion(2, 'rot'), 0xc23b2e), 'Skin Rot: Traktor Stufe 2 fährt in Rot');
  ok(!!meshMitFarbe(traktorMitAktion(5, 'rot'), 0x14401c), 'Stufe 5 + Skin Rot: Sonderlack bleibt (Skin überschreibt NICHT)');
  ok(!meshMitFarbe(traktorMitAktion(2, null), 0xc23b2e), 'Ohne Skin: kein Rot am Traktor');
}

/* ---------- v11: Warteschlange – nur das gestartete Feld hat ein Fahrzeug ---------- */
{
  const spielQ = L.neuesSpiel(jetzt0);
  spielQ.geldCent = 10000000;
  L.feldKaufen(spielQ); // Feld 4 brach
  const rq = L.allesPfluegen(spielQ, jetzt0); // Traktor Stufe 1: Feld 1 startet, Feld 4 wartet
  ok(rq.gestartet === 1 && rq.wartend === 1, 'v11: Alles pflügen startet 1 Feld, 1 wartet');
  const bauQ = Farm3D.baueSzene(THREE, L);
  bauQ.aktualisiere(spielQ, jetzt0);
  ok(!!bauQ.felder[1].fahrzeug, 'v11: Gestartetes Feld 1 hat einen Traktor in der 3D-Szene');
  ok(bauQ.felder[4].fahrzeug === null, 'v11: Wartendes Feld 4 hat (noch) kein Fahrzeug in der 3D-Szene');
}

/* ---------- v12: Ernte-Partikel (Spielgefühl, reine Optik) ---------- */
{
  const sP = L.neuesSpiel(T_MITTAG);
  const bP = Farm3D.baueSzene(THREE, L);
  bP.aktualisiere(sP, T_MITTAG);
  ok(typeof bP.erntePartikel === 'function' && typeof bP.partikelAktiv === 'function', 'v12: Partikel-API vorhanden');
  ok(bP.partikelAktiv() === false && bP.partikelGruppe.children.length === 0, 'v12: Ohne Ernte keine Partikel');
  const standVorher = JSON.stringify(sP);
  bP.erntePartikel(3, 'weizen', T_MITTAG);
  ok(bP.partikelAktiv() === true, 'v12: Nach erntePartikel() sind Partikel aktiv');
  ok(bP.partikelGruppe.children.length === 14, 'v12: 14 Partikel über der Parzelle (waren: ' + bP.partikelGruppe.children.length + ')');
  const posVorher = bP.partikelGruppe.children[0].position.y;
  bP.aktualisiere(sP, T_MITTAG + 120);
  ok(bP.partikelGruppe.children.length === 14, 'v12: Partikel leben nach 120 ms noch');
  ok(bP.partikelGruppe.children[0].position.y !== posVorher, 'v12: Partikel bewegen sich (Physik läuft)');
  bP.aktualisiere(sP, T_MITTAG + 2500);
  ok(bP.partikelAktiv() === false && bP.partikelGruppe.children.length === 0, 'v12: Partikel räumen sich nach ~1 Sek. selbst weg');
  ok(JSON.stringify(sP) === standVorher, 'v12: Partikel verändern den Spielstand nicht (nur Optik)');
}

/* ---------- Rückfall: starte() ohne WebGL/Canvas ---------- */
ok(Farm3D.starte(null, L) === null, 'starte(null) → null (Rückfall auf 2D)');
ok(Farm3D.starte({}, L) === null, 'starte(Attrappe ohne WebGL) → null (Rückfall auf 2D)');

console.log('---');
console.log(checks + ' Checks, ' + fehler + ' Fehler');
process.exit(fehler ? 1 : 0);
