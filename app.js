/* Chantis Farm – Oberfläche. Spiellogik liegt in logik.js (FarmLogik). */
'use strict';

/* ---------- v12: Globaler Fehler-Fang ----------
   Bei unerwarteten Fehlern zeigt die App eine freundliche Meldung statt
   einer weißen Seite und läuft weiter. Der Ladebildschirm wird in dem
   Fall sicherheitshalber ausgeblendet. */
var fehlerSchonGezeigt = false;
function fehlerMelden() {
  if (fehlerSchonGezeigt) return;
  fehlerSchonGezeigt = true;
  try {
    var el = document.getElementById('fehlerHinweis');
    if (el) el.classList.remove('versteckt');
    var lb = document.getElementById('ladebildschirm');
    if (lb) lb.classList.add('versteckt');
  } catch (e) { /* selbst hier darf nichts mehr schiefgehen */ }
}
window.addEventListener('error', fehlerMelden);
window.addEventListener('unhandledrejection', fehlerMelden);

var L = window.FarmLogik;
var SCHLUESSEL = 'chantis-farm-v1';
var BACKUP_SCHLUESSEL = 'chantis-farm-backups-v1'; // v12: rotierende Spielstand-Sicherungen
var INSTALL_FLAG = 'chantis-farm-install-weg'; // v12: Installations-Hinweis wurde weggeklickt

var zustand = null;
var aktiveAnsicht = 'felder';
var offenesFeld = null;
var allesSaeenModus = null; // v11: „Alles säen“-Blatt { schritt: 'wahl' } | { schritt: 'bestaetigung', pflanze }
var letzteSignatur = '';

/* ---------- 3D-Feldansicht (Three.js) ----------
   Ein gemeinsames WebGL-Canvas zeigt alle Felder als 3D-Parzellen.
   Startet sie nicht (kein THREE/WebGL), bleibt modus3D aus und die
   bisherige 2D-Canvas-Ansicht in den Feld-Karten ist der Rückfall. */
var modus3D = false;
var szene3d = null;

/* ---------- Laden / Speichern / Sicherungen (v12) ---------- */

function backupsLesen() {
  try {
    var liste = JSON.parse(localStorage.getItem(BACKUP_SCHLUESSEL) || '[]');
    if (!Array.isArray(liste)) return [];
    return liste.filter(function (b) { return b && typeof b.zeit === 'number' && typeof b.daten === 'string'; });
  } catch (e) { return []; }
}
function backupsSchreiben(liste) {
  try { localStorage.setItem(BACKUP_SCHLUESSEL, JSON.stringify(liste.slice(-3))); } catch (e) { /* Speicher voll o. ä. – Spiel läuft weiter */ }
}
// Legt eine Sicherung des aktuellen Stands an (die letzten 3 bleiben).
// Ohne „erzwingen“ wird höchstens alle 5 Minuten eine neue Sicherung
// geschrieben, damit die Rotation nicht bei jedem Autosave durchrauscht.
var letztesBackupAm = 0;
function backupErstellen(erzwingen) {
  if (!zustand) return;
  var jetzt = Date.now();
  if (!erzwingen && jetzt - letztesBackupAm < 5 * 60 * 1000 && backupsLesen().length > 0) return;
  letztesBackupAm = jetzt;
  var liste = backupsLesen();
  liste.push({ zeit: jetzt, daten: JSON.stringify(zustand) });
  backupsSchreiben(liste);
}

function laden() {
  var roh = null;
  try { roh = localStorage.getItem(SCHLUESSEL); } catch (e) { /* kein Zugriff */ }
  if (roh) {
    var s = null;
    try { s = L.importieren(roh); } catch (e) { s = null; }
    if (s) return { zustand: s, wiederhergestelltAm: 0 };
    // Haupt-Spielstand ist beschädigt: jüngste intakte Sicherung nehmen,
    // statt bei null anzufangen.
    var liste = backupsLesen();
    for (var i = liste.length - 1; i >= 0; i--) {
      var b = null;
      try { b = L.importieren(liste[i].daten); } catch (e) { b = null; }
      if (b) return { zustand: b, wiederhergestelltAm: liste[i].zeit };
    }
    return { zustand: L.neuesSpiel(Date.now()), wiederhergestelltAm: 0, kaputt: true };
  }
  return { zustand: L.neuesSpiel(Date.now()), wiederhergestelltAm: 0 };
}

function speichern() {
  zustand.zuletztGespeichert = Date.now();
  try { localStorage.setItem(SCHLUESSEL, JSON.stringify(zustand)); } catch (e) { /* ignorieren */ }
  backupErstellen(false);
}

/* ---------- Format ---------- */

function esc(t) {
  return String(t).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function sekundenText(ms) {
  var sek = Math.max(0, Math.ceil(ms / 1000));
  if (sek < 60) return sek + ' Sek.';
  var min = Math.floor(sek / 60);
  return min + ':' + String(sek % 60).padStart(2, '0') + ' Min.';
}

/* ---------- Toast ---------- */

var toastTimer = null;
function toast(text, istFehler) {
  var el = document.getElementById('toast');
  el.textContent = text;
  el.classList.toggle('fehler', !!istFehler);
  el.classList.remove('versteckt');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.add('versteckt'); }, 2600);
}
function ergebnisAnzeigen(r) {
  if (!r.ok) { toast(r.fehler, true); soundSpielen('fehler'); }
  return r.ok;
}

/* ---------- Sound & Vibration (Paket 5) ----------
   Kleine Web-Audio-Töne ohne Dateien. Der AudioContext entsteht erst nach
   der ersten Nutzer-Interaktion (Browser-Autoplay-Regel); vorher bleibt es
   still. Beide Effekte sind in der Statistik abschaltbar (Standard: an). */

var audioCtx = null;
function audioBereit() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
    return audioCtx;
  } catch (e) { return null; }
}
function tonAbspielen(freq, versatz, dauer, typ, laut) {
  var ctx = audioBereit();
  if (!ctx) return;
  var t0 = ctx.currentTime + (versatz || 0);
  var osc = ctx.createOscillator();
  var gain = ctx.createGain();
  osc.type = typ || 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(laut || 0.07, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dauer);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dauer + 0.05);
}
function soundSpielen(name) {
  if (!zustand || !zustand.einstellungen || !zustand.einstellungen.ton) return;
  if (!audioCtx) return; // erst nach erster Berührung (Autoplay-Regel)
  try {
    if (name === 'klick') tonAbspielen(520, 0, 0.07, 'triangle', 0.045);
    else if (name === 'ernte') { tonAbspielen(300, 0, 0.12, 'triangle', 0.07); tonAbspielen(430, 0.07, 0.12, 'triangle', 0.07); }
    else if (name === 'muenze') { tonAbspielen(1318, 0, 0.09, 'sine', 0.08); tonAbspielen(1760, 0.08, 0.15, 'sine', 0.08); }
    else if (name === 'fanfare') { [523, 659, 784, 1046].forEach(function (f, i) { tonAbspielen(f, i * 0.09, 0.16, 'triangle', 0.08); }); }
    else if (name === 'bellen') { tonAbspielen(190, 0, 0.09, 'square', 0.06); tonAbspielen(150, 0.12, 0.11, 'square', 0.06); } // Bello bellt (Runde 3)
    else if (name === 'funkeln') { tonAbspielen(1568, 0, 0.12, 'sine', 0.06); tonAbspielen(2093, 0.1, 0.18, 'sine', 0.06); } // Sternschnuppe / Regenbogen
    else if (name === 'fehler') tonAbspielen(160, 0, 0.18, 'sawtooth', 0.035);
  } catch (e) { /* Ton ist Beiwerk – nie die App stören */ }
}
function vibrieren() {
  if (!zustand || !zustand.einstellungen || !zustand.einstellungen.vibration) return;
  try { if (navigator.vibrate) navigator.vibrate(30); } catch (e) { /* optional */ }
}

/* ---------- v12: Spielgefühl (Juice) ----------
   Kurze Effekte im Moment des Ereignisses – keine Dauer-Animationen.
   Alle Effekte respektieren „Animationen reduzieren“ in den Einstellungen
   und die System-Einstellung prefers-reduced-motion. */

function animationenAktiv() {
  if (zustand && zustand.einstellungen && zustand.einstellungen.animationenReduziert) return false;
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  } catch (e) { /* ohne matchMedia einfach weiter */ }
  return true;
}
function animationsEinstellungAnwenden() {
  var reduziert = !!(zustand && zustand.einstellungen && zustand.einstellungen.animationenReduziert);
  document.body.classList.toggle('anim-reduziert', reduziert);
}

var feierTimer = null;
function feierKarteZeigen(symbol, titel, text) {
  var karte = document.getElementById('feierKarte');
  if (!karte) return;
  document.getElementById('feierSymbol').textContent = symbol;
  document.getElementById('feierTitel').textContent = titel;
  document.getElementById('feierText').textContent = text;
  karte.classList.remove('versteckt');
  clearTimeout(feierTimer);
  feierTimer = setTimeout(function () { karte.classList.add('versteckt'); }, 5200);
}
function feierKarteSchliessen() {
  var karte = document.getElementById('feierKarte');
  if (karte) karte.classList.add('versteckt');
  clearTimeout(feierTimer);
}

function konfetti() {
  if (!animationenAktiv()) return;
  var ebene = document.getElementById('konfettiEbene');
  if (!ebene) return;
  var farben = ['#7ed957', '#f2b84b', '#9be15d', '#e8c51a', '#8ec9e8', '#f0665e'];
  for (var i = 0; i < 36; i++) {
    var stueck = document.createElement('div');
    stueck.className = 'konfetti-stueck';
    stueck.style.left = (Math.random() * 100) + 'vw';
    stueck.style.background = farben[i % farben.length];
    stueck.style.animationDuration = (1.6 + Math.random() * 1.1) + 's';
    stueck.style.animationDelay = (Math.random() * 0.25) + 's';
    stueck.style.transform = 'rotate(' + Math.floor(Math.random() * 360) + 'deg)';
    ebene.appendChild(stueck);
  }
  setTimeout(function () { ebene.innerHTML = ''; }, 3200);
}

// „+12 🌾“-Einblendung über einer Feld-Karte (2D-Ansicht; in 3D übernimmt
// die Partikel-Wolke in der Szene).
function schwebeTextZeigen(feldId, text) {
  if (!animationenAktiv()) return;
  var karte = document.querySelector('[data-feld="' + feldId + '"]');
  if (!karte) return;
  var el = document.createElement('span');
  el.className = 'schwebe-text';
  el.textContent = text;
  karte.appendChild(el);
  setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1400);
}

/* Geld-Anzeige: Bei Einnahmen zählt der Betrag kurz hoch und die
   Geld-Kachel leuchtet golden auf. Ausgaben werden sofort gesetzt. */
var geldAnzeigeWert = null; // zuletzt angezeigter Stand (Cent)
var geldAnimation = null; // { von, nach, start } während einer Zähl-Animation
function geldAnzeigeSetzen() {
  var anzeige = document.getElementById('geldAnzeige');
  var ziel = zustand.geldCent;
  if (geldAnzeigeWert === null) {
    geldAnzeigeWert = ziel;
    anzeige.textContent = L.formatGeld(ziel);
    return;
  }
  if (ziel === geldAnzeigeWert) { geldAnimation = null; anzeige.textContent = L.formatGeld(ziel); return; }
  if (ziel < geldAnzeigeWert || !animationenAktiv()) {
    geldAnimation = null;
    geldAnzeigeWert = ziel;
    anzeige.textContent = L.formatGeld(ziel);
    return;
  }
  // Einnahme: hochzählen + Glühen
  var wertEl = document.getElementById('geldWert');
  if (wertEl) {
    wertEl.classList.add('geld-plus');
    setTimeout(function () { wertEl.classList.remove('geld-plus'); }, 750);
  }
  geldAnimation = { von: geldAnzeigeWert, nach: ziel, start: Date.now() };
  var schritt = function () {
    if (!geldAnimation) return;
    var anteil = Math.min(1, (Date.now() - geldAnimation.start) / 450);
    var wert = Math.round(geldAnimation.von + (geldAnimation.nach - geldAnimation.von) * anteil);
    geldAnzeigeWert = wert;
    anzeige.textContent = L.formatGeld(wert);
    if (anteil < 1) requestAnimationFrame(schritt);
    else { geldAnzeigeWert = geldAnimation.nach; geldAnimation = null; }
  };
  requestAnimationFrame(schritt);
}

/* Level-Aufstieg feiern (wird aus kopfAktualisieren erkannt) */
var letztesBekanntesLevel = null;
function levelFeierPruefen() {
  if (letztesBekanntesLevel === null) return;
  var lvl = L.levelFuerXp(zustand.xp).level;
  if (lvl > letztesBekanntesLevel) {
    letztesBekanntesLevel = lvl;
    feierKarteZeigen('🎉', 'Level ' + lvl + ' erreicht!', 'Starke Arbeit! Neue Pflanzen, Maschinen-Stufen oder Gebäude könnten jetzt freigeschaltet sein – schau dich im Markt und bei den Upgrades um.');
    konfetti();
    soundSpielen('fanfare');
    vibrieren();
  }
}

/* Erfolge: neu freigeschaltete Erfolge mit der Feier-Karte melden.
   Die bekannte Menge wird beim Start still übernommen (kein Karten-Regen
   für alte Spielstände), danach zählt nur, was live dazukommt. */
var bekannteErfolge = null;
function erfolgeFeierInit() {
  bekannteErfolge = {};
  L.erfolgePruefen(zustand).forEach(function (e) { if (e.erreicht) bekannteErfolge[e.id] = true; });
}
function erfolgeFeierPruefen() {
  if (!bekannteErfolge) return;
  L.erfolgePruefen(zustand).forEach(function (e) {
    if (e.erreicht && !bekannteErfolge[e.id]) {
      bekannteErfolge[e.id] = true;
      feierKarteZeigen('🏆', 'Erfolg freigeschaltet: ' + e.name, e.beschreibung);
      soundSpielen('fanfare');
    }
  });
}

/* ---------- v12: Onboarding-UI ---------- */

function einfuehrungRendern() {
  var banner = document.getElementById('einfuehrungBanner');
  if (!banner || !zustand) return;
  var info = L.einfuehrungInfo(zustand);
  if (!info.aktiv || aktiveAnsicht !== 'felder') {
    banner.classList.add('versteckt');
    banner.dataset.sig = '';
    return;
  }
  var sig = info.schrittNr + '|' + info.erledigt + '|' + info.ohneBelohnung;
  if (banner.dataset.sig === sig && !banner.classList.contains('versteckt')) return;
  banner.dataset.sig = sig;
  var punkte = '';
  for (var i = 0; i < info.gesamt; i++) punkte += i < info.erledigt ? '●' : '○';
  banner.innerHTML =
    '<span class="einfuehrung-text">🧭 <strong>Einführung · Schritt ' + info.schrittNr + ' von ' + info.gesamt + ':</strong> ' +
    esc(info.text || '') +
    (info.ohneBelohnung ? '' : ' <span class="waren-details">(+25 € Belohnung)</span>') +
    '</span><span class="einfuehrung-punkte" aria-hidden="true">' + punkte + '</span>' +
    '<button class="knopf sekundaer" id="einfuehrungSkipKnopf">Überspringen</button>';
  banner.classList.remove('versteckt');
}

// Prüft die Einführung und meldet abgeschlossene Schritte (Toast bzw.
// Feier-Karte beim Abschluss). Läuft im Tick und nach jeder Aktion.
function einfuehrungPruefenUndMelden() {
  if (!zustand) return;
  var neu = L.einfuehrungPruefen(zustand);
  if (!neu.length) { einfuehrungRendern(); return; }
  neu.forEach(function (n) {
    if (n.abgeschlossen) {
      feierKarteZeigen('🎓', 'Einführung geschafft!', n.belohnungCent > 0
        ? 'Du kennst jetzt alle Grundlagen. Abschluss-Bonus: +' + L.formatGeld(n.belohnungCent) + ' – viel Spaß auf deiner Farm!'
        : 'Du kennst jetzt alle Grundlagen – viel Spaß auf deiner Farm!');
      konfetti();
      soundSpielen('fanfare');
    } else if (n.belohnungCent > 0) {
      toast('🧭 Einführung: Schritt geschafft! +' + L.formatGeld(n.belohnungCent));
      soundSpielen('muenze');
    } else {
      toast('🧭 Einführung: Schritt geschafft!');
    }
  });
  speichern();
  kopfAktualisieren();
  einfuehrungRendern();
}

function willkommenPruefen() {
  var info = L.einfuehrungInfo(zustand);
  var ruecken = document.getElementById('willkommenRuecken');
  if (!ruecken) return;
  if (info.aktiv && !info.willkommenGezeigt) ruecken.classList.remove('versteckt');
  else ruecken.classList.add('versteckt');
}
function willkommenFertig(ueberspringen) {
  if (ueberspringen) L.einfuehrungUeberspringen(zustand);
  else if (zustand.einfuehrung) zustand.einfuehrung.willkommenGezeigt = true;
  document.getElementById('willkommenRuecken').classList.add('versteckt');
  speichern();
  einfuehrungRendern();
}

/* ---------- Kopfzeile ---------- */

function kopfAktualisieren() {
  var jetzt = Date.now();
  geldAnzeigeSetzen(); // v12: zählt bei Einnahmen kurz hoch + Glühen
  levelFeierPruefen(); // v12: Level-Aufstieg feiern
  var lvl = L.levelFuerXp(zustand.xp);
  document.getElementById('levelAnzeige').textContent = lvl.level;
  // Hof-Titel (Runde 3, Paket 12): reine Anzeige-Wertung neben dem Level
  var wertung = L.hofWertung(zustand);
  var titelEl = document.getElementById('hofTitel');
  if (titelEl) titelEl.textContent = wertung.emoji + ' ' + wertung.titel;
  // Tagesglück (Runde 3, Paket 1): Stufe + Wahrsager-Spruch in der Kopfzeile
  var glueck = L.tagesGlueck(jetzt);
  var glueckEl = document.getElementById('glueckAnzeige');
  if (glueckEl) {
    var glueckText = glueck.emoji + ' <strong>' + esc(glueck.name) + '</strong> · „' + esc(glueck.spruch) + '“' +
      ' <span class="glueck-effekte">Funde ' + Math.round(glueck.fundChance * 1000) / 10 + ' % · Blattläuse ' + Math.round(glueck.schaedlingChance * 100) + ' %' +
      (glueck.marktFaktor > 1 ? ' · Marktpreise +5 %' : '') + '</span>';
    if (glueckEl.dataset.inhalt !== glueckText) { glueckEl.innerHTML = glueckText; glueckEl.dataset.inhalt = glueckText; }
  }
  // Tag/Nacht-Anzeige (Runde 3, Paket 6): Sonne/Mond nach Berliner Uhrzeit
  var stunde = L.berlinStunde(jetzt);
  var tagNacht = (stunde >= 6 && stunde < 21) ? '☀️' : '🌙';
  document.getElementById('xpFuellung').style.width = lvl.prozent + '%';
  document.getElementById('xpText').textContent = lvl.imLevel + ' / ' + lvl.schritt + ' XP';
  var bestand = L.siloBestand(zustand);
  var kap = L.siloKapazitaet(zustand);
  document.getElementById('siloAnzeige').textContent = bestand + ' / ' + kap;
  var fuell = document.getElementById('siloFuellung');
  fuell.style.width = Math.min(100, bestand / kap * 100) + '%';
  fuell.classList.toggle('voll', bestand >= kap);
  var w = L.wetterJetzt(jetzt);
  var wText = w.emoji + ' ' + w.name;
  if (w.id === 'regen') wText += ' (+20 %)';
  if (w.id === 'duerre') wText += ' (−20 %)';
  var wn = L.wetterNaechstes(jetzt);
  var uhrzeit = new Date(wn.abMs).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  document.getElementById('wetterAnzeige').innerHTML = tagNacht + ' ' + esc(wText) +
    '<span class="wetter-vorschau">Als Nächstes: ' + wn.wetter.emoji + ' ' + esc(wn.wetter.name) + ' ab ' + uhrzeit + ' Uhr</span>';
  // Markttag-Banner mit Countdown (nur sichtbar, solange der Markttag läuft)
  var mt = L.markttagInfo(jetzt);
  var banner = document.getElementById('markttagBanner');
  if (mt.aktiv) {
    banner.textContent = '🏪 Markttag! Alle Preise +25 % – noch ' + sekundenText(mt.restMs);
    banner.classList.remove('versteckt');
  } else {
    banner.classList.add('versteckt');
  }
  // Erntefest-Banner (Paket 12c): eine Woche im Monat +100 % Auftrags-Bonus
  var festBanner = document.getElementById('erntefestBanner');
  if (L.erntefestAktiv(jetzt)) {
    festBanner.textContent = '🎉 Erntefest-Woche! Dorf-Aufträge geben diese Woche +100 % Bonus statt +50 %.';
    festBanner.classList.remove('versteckt');
  } else {
    festBanner.classList.add('versteckt');
  }
  // Tagesgeschenk-Banner (Paket 3): sichtbar, solange das heutige Geschenk wartet
  var gInfo = L.geschenkInfo(zustand, jetzt);
  var gBanner = document.getElementById('geschenkBanner');
  if (gInfo.verfuegbar) {
    var gInhalt = '🎁 <span><strong>Tagesgeschenk (Tag ' + gInfo.tag + '):</strong> ' + L.formatGeld(gInfo.geldCent) +
      (gInfo.duengung ? ' + 1× Gratis-Düngung' : '') + '</span>' +
      '<button class="knopf" id="geschenkAbholenKnopf">Abholen</button>';
    if (gBanner.dataset.inhalt !== gInhalt) { gBanner.innerHTML = gInhalt; gBanner.dataset.inhalt = gInhalt; }
    gBanner.classList.remove('versteckt');
  } else {
    gBanner.classList.add('versteckt');
  }
  badgesAktualisieren();
  naechsteZeileAktualisieren();
  zielLeisteAktualisieren(); // v14 (Paket 9)
  startKarteAktualisieren(); // v14 (Paket 15)
}

/* ---------- v14 (Paket 9): „Nächste Freischaltung“-Leiste ---------- */
var letzteZielLeisteSignatur = '';
function zielLeisteAktualisieren() {
  var el = document.getElementById('zielLeiste');
  if (!el) return;
  var ein = zustand.einstellungen || {};
  if (ein.zielLeiste === false) { el.classList.add('versteckt'); letzteZielLeisteSignatur = 'aus'; return; }
  var ziel = L.naechstesZiel(zustand, Date.now());
  if (!ziel) { el.classList.add('versteckt'); letzteZielLeisteSignatur = 'leer'; return; }
  var sig = ziel.id + '|' + ziel.prozent + '|' + ziel.text;
  if (sig === letzteZielLeisteSignatur) return;
  letzteZielLeisteSignatur = sig;
  el.innerHTML = '<span class="ziel-text">🎯 ' + esc(ziel.text) + ' · ' + ziel.prozent + ' %</span>' +
    '<span class="ziel-balken"><span style="width:' + ziel.prozent + '%"></span></span>';
  el.dataset.ansicht = ziel.ansicht || 'felder';
  el.classList.remove('versteckt');
}

/* ---------- v14 (Paket 15): Startkarte „Dein Hof auf einen Blick“ ---------- */
var letzteStartKarteSignatur = '';
function startKarteHtml() {
  var jetzt = Date.now();
  var w = L.wetterJetzt(jetzt);
  var glueck = L.tagesGlueck(jetzt);
  var naechste = L.naechsteFertigeSache(zustand, jetzt);
  var tv = L.tagesVerdienstSicher(zustand, jetzt);
  var ziele = L.topZiele(zustand, jetzt, 3);
  var html = '<div class="karte start-karte"><div class="karte-titel">🏡 Dein Hof auf einen Blick</div>' +
    '<p>' + w.emoji + ' <strong>' + esc(w.name) + '</strong>' +
    (w.id === 'regen' ? ' (+20 % Wachstum)' : w.id === 'duerre' ? ' (−20 % Wachstum)' : '') +
    ' · ' + glueck.emoji + ' <strong>' + esc(glueck.name) + '</strong>' +
    '<br>⏭️ Als Nächstes fertig: <strong>' + esc(naechste.text) + '</strong> (in ' + sekundenText(naechste.inMs) + ')' +
    '<br>💰 <strong>Tages-Verdienst: ' + L.formatGeld(tv.cent) + '</strong> (Verkäufe heute)</p>';
  if (ziele.length) {
    html += '<div class="knopf-reihe">' + ziele.map(function (z) {
      return '<button class="knopf sekundaer" data-ziel-ansicht="' + z.ansicht + '">🎯 ' + esc(z.text) + ' · ' + z.prozent + ' %</button>';
    }).join('') + '</div>';
  }
  html += '</div>';
  return html;
}
function startKarteRendern() {
  var el = document.getElementById('startKarte');
  if (!el) return;
  var ein = zustand.einstellungen || {};
  if (ein.startkarte === false) { el.innerHTML = ''; letzteStartKarteSignatur = 'aus'; return; }
  el.innerHTML = startKarteHtml();
  letzteStartKarteSignatur = startKarteSignatur();
}
function startKarteSignatur() {
  var ziele = L.topZiele(zustand, Date.now(), 3);
  return [L.tagesVerdienstSicher(zustand, Date.now()).cent,
    ziele.map(function (z) { return z.id + z.prozent; }).join(','),
    L.naechsteFertigeSache(zustand, Date.now()).text].join('|');
}
function startKarteAktualisieren() {
  var el = document.getElementById('startKarte');
  if (!el || aktiveAnsicht !== 'felder') return;
  var ein = zustand.einstellungen || {};
  if (ein.startkarte === false) { if (letzteStartKarteSignatur !== 'aus') startKarteRendern(); return; }
  if (!el.innerHTML) { startKarteRendern(); return; }
  if (startKarteSignatur() !== letzteStartKarteSignatur) startKarteRendern();
}

/* ---------- v14 (Pakete 10+11): Freischalt- & Meilenstein-Feiern ---------- */
function freischaltPruefenUndMelden() {
  var neu = L.freischaltungenPruefen(zustand);
  neu.forEach(function (f, i) {
    if (i === 0) { feierKarteZeigen('🔓', 'Neu freigeschaltet: ' + f.name, 'Ab jetzt verfügbar – schau es dir in der passenden Ansicht an!'); soundSpielen('fanfare'); }
    else toast('🔓 Neu freigeschaltet: ' + f.name);
  });
  if (neu.length) speichern();
}
function meilensteinePruefenUndMelden() {
  var neu = L.meilensteinePruefen(zustand);
  neu.forEach(function (m, i) {
    if (i === 0) { feierKarteZeigen('🏅', 'Meilenstein erreicht: ' + m.text, 'Belohnung: +' + L.formatGeld(m.belohnungCent) + ' – automatisch gutgeschrieben.'); soundSpielen('fanfare'); }
    else toast('🏅 Meilenstein: ' + m.text + ' · +' + L.formatGeld(m.belohnungCent));
  });
  if (neu.length) speichern();
}

/* ---------- v14 (Paket 15): Theme anwenden ---------- */
function themeAnwenden() {
  var ein = zustand.einstellungen || {};
  document.body.classList.toggle('theme-tag', ein.theme === 'tag');
}

/* ---------- Bereit-Badges an der Navigation (Paket 1) ---------- */

function badgesAktualisieren() {
  var b = L.badgesZaehlen(zustand, Date.now());
  var werte = { felder: b.felder, auftraege: b.auftraege, verarbeitung: b.verarbeitung, upgrades: b.upgrades, betriebe: b.betriebe || 0 };
  document.querySelectorAll('.navi-knopf').forEach(function (el) {
    var n = werte[el.dataset.ansicht] || 0;
    var badge = el.querySelector('.navi-badge');
    if (n > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'navi-badge';
        el.appendChild(badge);
      }
      if (badge.textContent !== String(n)) badge.textContent = n;
    } else if (badge) {
      badge.remove();
    }
  });
}

/* ---------- „Als Nächstes fertig“ + Sammel-Ernte-Knopf (Pakete 4 & 2) ---------- */

function naechsteZeileAktualisieren() {
  var zeile = document.getElementById('naechsteZeile');
  if (zeile) {
    var naechste = L.naechsteFertigeSache(zustand, Date.now());
    var text = naechste ? '⏱ Als Nächstes fertig: ' + naechste.text + ' in ' + sekundenText(naechste.inMs) : '';
    if (zeile.textContent !== text) zeile.textContent = text;
    zeile.classList.toggle('versteckt', !naechste);
  }
  var knopf = document.getElementById('alleErntenKnopf');
  if (knopf) {
    var bereit = L.badgesZaehlen(zustand, Date.now()).felder;
    knopf.disabled = bereit <= 0;
    var knopfText = '🧺 Alle ernten' + (bereit > 0 ? ' (' + bereit + ')' : '');
    if (knopf.textContent !== knopfText) knopf.textContent = knopfText;
  }
  // v11: „Alles pflügen“ / „Alles säen“ – aktiv, solange es passende freie Felder gibt
  var pfluegenKnopf = document.getElementById('allePfluegenKnopf');
  if (pfluegenKnopf) {
    var pfluegbar = zustand.felder.filter(function (f) {
      return f.id <= zustand.felderBesitz && !f.baum && !f.reben && !f.aktion && f.zustand === 'brach';
    }).length;
    pfluegenKnopf.disabled = pfluegbar <= 0;
    var pText = '🚜 Alles pflügen' + (pfluegbar > 0 ? ' (' + pfluegbar + ')' : '');
    if (pfluegenKnopf.textContent !== pText) pfluegenKnopf.textContent = pText;
  }
  var saeenKnopf = document.getElementById('alleSaeenKnopf');
  if (saeenKnopf) {
    var saebar = zustand.felder.filter(function (f) {
      return f.id <= zustand.felderBesitz && !f.baum && !f.reben && !f.aktion && f.zustand === 'gepfluegt';
    }).length;
    saeenKnopf.disabled = saebar <= 0;
    var sText = '🌱 Alles säen' + (saebar > 0 ? ' (' + saebar + ')' : '');
    if (saeenKnopf.textContent !== sText) saeenKnopf.textContent = sText;
  }
}

/* ---------- Felder-Ansicht ---------- */

function feldSignatur() {
  var jetzt = Date.now();
  return zustand.felder.map(function (f) {
    var baumTeil = '';
    if (f.baum) baumTeil = 'B' + f.baum.reif + (L.baumGewachsen(f, jetzt) ? 'g' : 'w');
    if (f.reben) baumTeil = 'R' + f.reben.reif + (L.rebenGewachsen(f, jetzt) ? 'g' : 'w');
    return [f.zustand, f.pflanze || '', f.aktion ? f.aktion.typ : '', f.geduengt ? 1 : 0, f.bewaessert ? 1 : 0, f.nachwuchs ? 1 : 0, f.befall ? 1 : 0, f.gewaechshaus ? 1 : 0, f.riesig ? 1 : 0, baumTeil,
      // v14: Automatik (an/Pause/Pflanze) + Boden-Stufe lösen Karten-Neuaufbau aus
      (f.automatik ? (f.automatik.an ? 'A' : '') + (f.automatik.pause || '') + (f.automatik.pflanze || '') : ''), f.boden || 1].join(',');
  }).join('|') + '#' + zustand.felderBesitz +
  // Wetter-Slot in die Signatur: bei Wetterwechsel Karten neu zeichnen (Regen-Boost-Hinweis)
  '@' + Math.floor(Date.now() / L.WETTER_SLOT_MS) +
  // v11: Warteschlangen in die Signatur – startet/fällt ein Feld heraus,
  // werden die Karten (⏳-Zeile) und Meldungen sofort neu gezeichnet.
  '§' + (zustand.warteschlangen
    ? (zustand.warteschlangen.pfluegen || []).join(',') + '/' +
      (zustand.warteschlangen.saeen || []).map(function (e) { return e.feldId + ':' + e.pflanze; }).join(',')
    : '');
}

function feldKarteHtml(f) {
  var jetzt = Date.now();
  if (f.id > zustand.felderBesitz) {
    var preis = L.FELDPREISE_CENT[f.id - 4];
    return '<button class="feld feld-kaufbar" data-kaufen="' + f.id + '">' +
      '<div class="feld-emoji">➕</div>' +
      '<div class="feld-name">Feld kaufen</div>' +
      '<div class="feld-status">' + L.formatGeld(preis) + '</div></button>';
  }
  var leinwand = modus3D ? '' : '<canvas class="feld-leinwand" data-leinwand="' + f.id + '" width="264" height="176"></canvas>';
  var klasse = 'feld', name = 'Feld ' + f.id, status = '', balken = '';
  if (f.baum) {
    klasse += ' feld-baum';
    name = '🌳 Apfelbaum';
    var gewachsenAb = f.baum.gepflanztAm + L.BAUM_WACHSEN_MS;
    if (jetzt < gewachsenAb) {
      var baumProzent = Math.min(100, Math.floor((jetzt - f.baum.gepflanztAm) / L.BAUM_WACHSEN_MS * 100));
      status = 'Baum wächst · ' + baumProzent + ' % · noch <span data-zeit="' + f.id + '">' + sekundenText(gewachsenAb - jetzt) + '</span>';
      balken = '<div class="fortschritt"><div data-balken="' + f.id + '" style="width:' + baumProzent + '%"></div></div>';
    } else if (f.baum.reif > 0) {
      status = '🍎 <strong>' + f.baum.reif + ' Äpfel reif!</strong> Antippen zum Ernten';
    } else {
      var reifRest = Math.max(0, f.baum.naechsteAm - jetzt);
      var reifProzent = Math.min(100, Math.floor((1 - reifRest / L.BAUM_REIFEN_MS) * 100));
      status = 'Äpfel reifen · nächste in <span data-zeit="' + f.id + '">' + sekundenText(reifRest) + '</span>';
      balken = '<div class="fortschritt"><div data-balken="' + f.id + '" style="width:' + reifProzent + '%"></div></div>';
    }
    return '<button class="' + klasse + '" data-feld="' + f.id + '">' +
      leinwand +
      '<div class="feld-name">' + esc(name) + '</div>' +
      '<div class="feld-status">' + status + '</div>' + balken + '</button>';
  }
  if (f.reben) {
    klasse += ' feld-reben';
    name = '🍇 Weinreben';
    var gewachsenAbR = f.reben.gepflanztAm + L.REBEN_WACHSEN_MS;
    if (jetzt < gewachsenAbR) {
      var rebenProzent = Math.min(100, Math.floor((jetzt - f.reben.gepflanztAm) / L.REBEN_WACHSEN_MS * 100));
      status = 'Reben wachsen · ' + rebenProzent + ' % · noch <span data-zeit="' + f.id + '">' + sekundenText(gewachsenAbR - jetzt) + '</span>';
      balken = '<div class="fortschritt"><div data-balken="' + f.id + '" style="width:' + rebenProzent + '%"></div></div>';
    } else if (f.reben.reif > 0) {
      status = '🍇 <strong>' + f.reben.reif + ' Trauben reif!</strong> Antippen zum Ernten';
    } else {
      var traubenRest = Math.max(0, f.reben.naechsteAm - jetzt);
      var traubenProzent = Math.min(100, Math.floor((1 - traubenRest / L.REBEN_REIFEN_MS) * 100));
      status = 'Trauben reifen · nächste in <span data-zeit="' + f.id + '">' + sekundenText(traubenRest) + '</span>';
      balken = '<div class="fortschritt"><div data-balken="' + f.id + '" style="width:' + traubenProzent + '%"></div></div>';
    }
    return '<button class="' + klasse + '" data-feld="' + f.id + '">' +
      leinwand +
      '<div class="feld-name">' + esc(name) + '</div>' +
      '<div class="feld-status">' + status + '</div>' + balken + '</button>';
  }
  var wqKarte = L.feldInWarteschlange(zustand, f.id); // v11: ⏳-Zeile für wartende Felder
  if (f.aktion) {
    klasse += ' feld-aktion';
    var aktionName = { pfluegen: 'Pflügen', saeen: 'Säen', ernten: 'Ernten' }[f.aktion.typ];
    name = aktionName + ' …';
    var gesamt = f.aktion.ende - f.aktion.start;
    var anteil = gesamt > 0 ? Math.min(100, (jetzt - f.aktion.start) / gesamt * 100) : 100;
    status = '<span data-zeit="' + f.id + '">' + sekundenText(f.aktion.ende - jetzt) + '</span>';
    balken = '<div class="fortschritt"><div data-balken="' + f.id + '" style="width:' + anteil + '%"></div></div>';
  } else if (f.zustand === 'brach') {
    klasse += ' feld-brach'; status = 'Brach – pflügen';
    if (wqKarte && wqKarte.typ === 'pfluegen') status += '<br>⏳ Wartet aufs Pflügen';
  } else if (f.zustand === 'gepfluegt') {
    klasse += ' feld-gepfluegt'; status = 'Gepflügt – säen';
    if (wqKarte && wqKarte.typ === 'saeen') status += '<br>⏳ Wartet aufs Säen (' + L.PFLANZEN[wqKarte.pflanze].name + ')';
  } else if (f.zustand === 'wachsend') {
    klasse += ' feld-wachsend';
    var p = L.PFLANZEN[f.pflanze];
    name = p.name + (f.nachwuchs ? ' (2. Ernte)' : '');
    var prozent = Math.floor(f.fortschrittMs / f.gesamtMs * 100);
    var rest = f.gesamtMs - f.fortschrittMs;
    status = prozent + ' % · noch <span data-zeit="' + f.id + '">' + sekundenText(rest) + '</span>' +
      (f.geduengt ? '<br>🧪 gedüngt' : '') + (f.bewaessert ? ' · 💧' : '') + (f.gewaechshaus ? ' · 🏠 Gewächshaus' : '') +
      (f.befall ? '<br>🐛 Blattläuse! Ertrag −30 %' : '');
    if (f.gewaechshaus) {
      status += '<br>🏠 Gewächshaus: +30 % Wachstum, Wetter egal';
    } else {
      var wetterId = L.wetterJetzt(jetzt).id;
      if (wetterId === 'regen') status += '<br>🌧️ Regen-Boost: +20 % Wachstum';
      else if (wetterId === 'duerre') status += '<br>🌡️ Dürre: −20 % Wachstum';
    }
    balken = '<div class="fortschritt"><div data-balken="' + f.id + '" style="width:' + prozent + '%"></div></div>';
  } else if (f.zustand === 'erntereif') {
    klasse += ' feld-erntereif';
    var p2 = L.PFLANZEN[f.pflanze];
    name = p2.name;
    status = 'Erntereif! Ertrag: ' + L.erwarteterErtrag(zustand, f) + ' Stück' +
      (f.riesig ? '<br>🌟 <strong>RIESEN-Ernte! Ertrag ×3</strong>' : '') +
      (f.befall ? '<br>🐛 Blattläuse! Ertrag −30 %' : '');
  }
  // v14: Automatik-Marke + Boden-Stufe kompakt auf der Feld-Karte
  var autoZeile = '';
  if (f.automatik && f.automatik.an) {
    autoZeile = '<div class="feld-status">🤖 Automatik: ' + L.PFLANZEN[L.automatikPflanze(zustand, f)].name +
      (f.automatik.pause === 'silo' ? ' · ⏸️ Silo voll' : f.automatik.pause === 'geld' ? ' · ⏸️ Geld fehlt' : ' · läuft') + '</div>';
  }
  var bodenZeile = '<div class="feld-status">Boden ' + '★'.repeat(L.bodenStufe(f)) + '☆'.repeat(5 - L.bodenStufe(f)) + '</div>';
  return '<button class="' + klasse + '" data-feld="' + f.id + '">' +
    leinwand +
    '<div class="feld-name">' + esc(name) + '</div>' +
    '<div class="feld-status">' + status + '</div>' + balken + autoZeile + bodenZeile + '</button>';
}

function felderRendern() {
  startKarteRendern(); // v14 (Paket 15): „Dein Hof auf einen Blick“
  var html = '';
  zustand.felder.forEach(function (f) { html += feldKarteHtml(f); });
  document.getElementById('feldRaster').innerHTML = html;
  letzteSignatur = feldSignatur();
  einfuehrungRendern(); // v12: Onboarding-Banner über dem Raster
  hofExtrasRendern();
  alleFelderZeichnen();
  traktorSchleifePruefen();
  szene3dAktualisieren(true);
  szene3dSchleifePruefen();
}

/* ---------- Runde 3: Hof-Extras über dem Feld-Raster ----------
   Regenbogen/Sternschnuppe (Paket 3), Ernte-Rennen (Paket 10), Bello-Karte
   (Paket 5, im 2D-Rückfall und als Schnellzugriff), Deko-Symbole (Paket 7)
   und Kalles Anwesenheit (Paket 9). */
var letzteExtrasSignatur = '';

function extrasSignatur() {
  var jetzt = Date.now();
  var rb = L.regenbogenInfo(jetzt);
  var sn = L.sternschnuppeInfo(jetzt);
  var ri = L.rennenInfo(zustand, jetzt);
  var kalle = L.kalleInfo(zustand, jetzt);
  return [
    rb.aktiv ? 'rb' + rb.slot : '', sn.aktiv ? 'sn' : '',
    zustand.ueberraschung ? (zustand.ueberraschung.regenbogenSlot || '') + '/' + (zustand.ueberraschung.schnuppeNacht || '') : '',
    ri.aktiv ? 'rennen' + ri.fortschritt : (ri.heuteVersucht ? 'versucht' : 'frei'), ri.ziel,
    zustand.bello && zustand.bello.gekauft ? 'bello' : '',
    zustand.deko ? Object.keys(zustand.deko).filter(function (k) { return zustand.deko[k]; }).join(',') : '',
    kalle.da ? 'kalle:' + kalle.ware : ''
  ].join('|');
}

function hofExtrasRendern() {
  var el = document.getElementById('hofExtras');
  if (!el) return;
  var jetzt = Date.now();
  var html = '';
  // Paket 3: Regenbogen / Sternschnuppe (Antippen holt die Belohnung)
  var rb = L.regenbogenInfo(jetzt);
  if (rb.aktiv && (!zustand.ueberraschung || zustand.ueberraschung.regenbogenSlot !== rb.slot)) {
    html += '<button class="hinweis regenbogen" data-ueberraschung="regenbogen">🌈 <span>Ein <strong>Regenbogen</strong> steht über deinem Hof! Tippe ihn an – am Ende wartet ein Schatz (' + L.formatGeld(rb.betragCent) + ').</span></button>';
  }
  var sn = L.sternschnuppeInfo(jetzt);
  if (sn.aktiv && (!zustand.ueberraschung || zustand.ueberraschung.schnuppeNacht !== L.nachtSchluessel(jetzt))) {
    html += '<button class="hinweis schnuppe" data-ueberraschung="schnuppe">🌠 <span>Eine <strong>Sternschnuppe</strong>! Tippe sie an und wünsch dir was (+20 XP).</span></button>';
  }
  // Paket 10: Ernte-Rennen
  var ri = L.rennenInfo(zustand, jetzt);
  html += '<div class="karte rennen-karte"><div class="karte-titel">🏁 Ernte-Rennen</div>';
  if (ri.aktiv) {
    var proz = Math.min(100, Math.floor(ri.fortschritt / ri.ziel * 100));
    html += '<p>Ernte <strong>' + ri.ziel + ' Stück</strong> Feldfrüchte in 10 Minuten! Aktuell: <strong>' + ri.fortschritt + ' / ' + ri.ziel + '</strong> · noch <span data-rennen-zeit>' + sekundenText(ri.restMs) + '</span></p>' +
      '<div class="fortschritt"><div data-rennen-balken style="width:' + proz + '%"></div></div>' +
      '<p class="fussnote">Es zählen nur deine eigenen Ernten (auch „Alle ernten“) – Karl und Lisa zählen nicht. Belohnung: ' + L.formatGeld(ri.belohnungCent) + ' + ' + ri.xp + ' XP. Das Rennen läuft in Echtzeit weiter, auch wenn die App zu ist.</p>';
  } else if (ri.heuteVersucht) {
    html += '<p>Für heute ist das Rennen schon versucht – morgen gibt es eine neue Chance. Ziel wären <strong>' + ri.ziel + ' Stück</strong> in 10 Minuten, Belohnung ' + L.formatGeld(ri.belohnungCent) + ' + ' + ri.xp + ' XP.</p>';
  } else {
    html += '<p>Ernte in <strong>10 Minuten</strong> <strong>' + ri.ziel + ' Stück</strong> Feldfrüchte und gewinne <strong>' + L.formatGeld(ri.belohnungCent) + ' + ' + ri.xp + ' XP</strong>! Es zählen nur deine eigenen Ernten (auch „Alle ernten“) – Karl und Lisa zählen nicht. Scheitern kostet nichts, aber der Versuch zählt für heute.</p>' +
      '<button class="knopf gross" data-rennen-starten="1">🏁 Rennen starten</button>';
  }
  html += '</div>';
  // Paket 5: Bello-Karte (Streicheln geht hier wie in der 3D-Ansicht)
  if (zustand.bello && zustand.bello.gekauft) {
    html += '<div class="karte bello-karte"><div class="karte-titel">🐕 Bello, dein Hofhund</div>' +
      '<p>Bello läuft über den Hof und bringt dir bis zu <strong>1 Fund pro Tag</strong> (Münze, Knochen, Stein …). In der 3D-Ansicht kannst du ihn direkt antippen.</p>' +
      '<button class="knopf sekundaer" data-bello-streicheln="1">🐾 Bello streicheln</button>' +
      (zustand.statistik.belloFunde ? ' <span class="waren-details">Funde bisher: ' + zustand.statistik.belloFunde + ' · Gestreichelt: ' + (zustand.bello.streicheln || 0) + '×</span>' : '') +
      '</div>';
  }
  // Paket 9: Kalle ist da
  var kalle = L.kalleInfo(zustand, jetzt);
  if (kalle.da) {
    html += '<div class="hinweis kalle">🧙 <span><strong>Händler Kalle ist heute am Hof!</strong> Er kauft ' + L.wareName(kalle.ware) + ' für ' + L.formatGeld(kalle.preisCent) + ' pro Stück (Festpreis 200 %) – seine Karte steht im Markt.</span></div>';
  }
  // Paket 7: gekaufte Deko als Symbole (2D-Rückfall-Anzeige)
  var dekoAktiv = zustand.deko ? Object.keys(L.DEKO).filter(function (id) { return zustand.deko[id]; }) : [];
  if (dekoAktiv.length) {
    html += '<div class="deko-zeile" title="Deine Hof-Dekoration (nur Deko – kein Spielvorteil)">' +
      dekoAktiv.map(function (id) { return '<span class="deko-symbol">' + L.DEKO[id].emoji + '</span>'; }).join('') +
      '<span class="waren-details">Deine Hof-Deko – in der 3D-Ansicht steht sie auf dem Hof.</span></div>';
  }
  if (el.innerHTML !== html) el.innerHTML = html;
  letzteExtrasSignatur = extrasSignatur();
}

// Jede Sekunde: Countdown im laufenden Rennen nachziehen, Extras bei Änderung neu bauen
function hofExtrasAktualisieren() {
  var ri = L.rennenInfo(zustand, Date.now());
  if (ri.aktiv) {
    var zeitEl = document.querySelector('[data-rennen-zeit]');
    if (zeitEl) zeitEl.textContent = sekundenText(ri.restMs);
    var balkenEl = document.querySelector('[data-rennen-balken]');
    if (balkenEl) balkenEl.style.width = Math.min(100, Math.floor(ri.fortschritt / ri.ziel * 100)) + '%';
  }
  if (extrasSignatur() !== letzteExtrasSignatur) hofExtrasRendern();
}

// Nur Fortschrittsbalken + Restzeiten nachziehen (kein Neuaufbau → keine verlorenen Taps)
function felderFortschrittAktualisieren() {
  var jetzt = Date.now();
  zustand.felder.forEach(function (f) {
    var balken = document.querySelector('[data-balken="' + f.id + '"]');
    var zeit = document.querySelector('[data-zeit="' + f.id + '"]');
    if (f.aktion) {
      var gesamt = f.aktion.ende - f.aktion.start;
      if (balken && gesamt > 0) balken.style.width = Math.min(100, (jetzt - f.aktion.start) / gesamt * 100) + '%';
      if (zeit) zeit.textContent = sekundenText(f.aktion.ende - jetzt);
    } else if (f.zustand === 'wachsend') {
      if (balken) balken.style.width = Math.floor(f.fortschrittMs / f.gesamtMs * 100) + '%';
      if (zeit) zeit.textContent = sekundenText(f.gesamtMs - f.fortschrittMs);
      feldLeinwandZeichnen(f); // Wachstumsstufe auf der 2D-Parzelle nachziehen
    } else if (f.baum) {
      var gewachsenAb2 = f.baum.gepflanztAm + L.BAUM_WACHSEN_MS;
      if (jetzt < gewachsenAb2) {
        if (balken) balken.style.width = Math.min(100, Math.floor((jetzt - f.baum.gepflanztAm) / L.BAUM_WACHSEN_MS * 100)) + '%';
        if (zeit) zeit.textContent = sekundenText(gewachsenAb2 - jetzt);
      } else if (f.baum.reif <= 0) {
        var reifRest2 = Math.max(0, f.baum.naechsteAm - jetzt);
        if (balken) balken.style.width = Math.min(100, Math.floor((1 - reifRest2 / L.BAUM_REIFEN_MS) * 100)) + '%';
        if (zeit) zeit.textContent = sekundenText(reifRest2);
      }
      feldLeinwandZeichnen(f); // Baum-Krone wächst auf der 2D-Parzelle mit
    } else if (f.reben) {
      var gewachsenAbR2 = f.reben.gepflanztAm + L.REBEN_WACHSEN_MS;
      if (jetzt < gewachsenAbR2) {
        if (balken) balken.style.width = Math.min(100, Math.floor((jetzt - f.reben.gepflanztAm) / L.REBEN_WACHSEN_MS * 100)) + '%';
        if (zeit) zeit.textContent = sekundenText(gewachsenAbR2 - jetzt);
      } else if (f.reben.reif <= 0) {
        var traubenRest2 = Math.max(0, f.reben.naechsteAm - jetzt);
        if (balken) balken.style.width = Math.min(100, Math.floor((1 - traubenRest2 / L.REBEN_REIFEN_MS) * 100)) + '%';
        if (zeit) zeit.textContent = sekundenText(traubenRest2);
      }
      feldLeinwandZeichnen(f); // Reben wachsen auf der 2D-Parzelle mit
    }
  });
  // Blatt-Fortschritt mitziehen
  if (offenesFeld) {
    var b = document.querySelector('#blattInhalt [data-balken]');
    var f2 = zustand.felder[offenesFeld - 1];
    if (b && f2) {
      if (f2.aktion) {
        var g = f2.aktion.ende - f2.aktion.start;
        if (g > 0) b.style.width = Math.min(100, (Date.now() - f2.aktion.start) / g * 100) + '%';
      } else if (f2.zustand === 'wachsend') {
        b.style.width = Math.floor(f2.fortschrittMs / f2.gesamtMs * 100) + '%';
      } else if (f2.baum && Date.now() < f2.baum.gepflanztAm + L.BAUM_WACHSEN_MS) {
        b.style.width = Math.min(100, Math.floor((Date.now() - f2.baum.gepflanztAm) / L.BAUM_WACHSEN_MS * 100)) + '%';
      } else if (f2.reben && Date.now() < f2.reben.gepflanztAm + L.REBEN_WACHSEN_MS) {
        b.style.width = Math.min(100, Math.floor((Date.now() - f2.reben.gepflanztAm) / L.REBEN_WACHSEN_MS * 100)) + '%';
      }
    }
  }
  szene3dAktualisieren(true); // 3D-Szene zieht Wachstumsstufen/Fahrzeuge nach
}

/* ---------- 2D-Feldansicht (Canvas, Draufsicht) ----------
   Reine Darstellung: gelesen werden nur Zustand + Zeitstempel aus logik.js.
   Der Traktor fährt in Serpentinen (Bahn für Bahn), seine Position und die
   bereits bearbeitete Fläche folgen exakt dem Aktions-Fortschritt 0–100 %. */

var BAHNEN = 5;          // Fahrbahnen / Pflanzenreihen pro Feld
var PFLANZEN_PRO_BAHN = 8;

// Deterministischer Zufall je Feld, damit Texturen nicht flackern
function feldZufall(samen) {
  var a = (samen * 2654435761) >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

var PFLANZEN_FARBEN = {
  weizen:       { blatt: '#7fae4c', blattDunkel: '#5d8a36', reif: '#d9a92c' },
  mais:         { blatt: '#3e7d32', blattDunkel: '#2c5c24', reif: '#c9971f' },
  zuckerrueben: { blatt: '#5d9242', blattDunkel: '#47702f', reif: '#6d9c4a', frucht: '#c9a3d6' },
  kartoffeln:   { blatt: '#5d9242', blattDunkel: '#47702f', reif: '#6d9c4a' },
  raps:         { blatt: '#5d9242', blattDunkel: '#47702f', reif: '#e8c51a', frucht: '#f7d038' },
  tomaten:      { blatt: '#4e8d3a', blattDunkel: '#3a6d2b', reif: '#4e8d3a', frucht: '#d23c2a' },
  gurken:       { blatt: '#4e8d3a', blattDunkel: '#3a6d2b', reif: '#4e8d3a', frucht: '#33691e' },
  erdbeeren:    { blatt: '#4e8d3a', blattDunkel: '#3a6d2b', reif: '#4e8d3a', frucht: '#d23c2a' },
  sonnenblumen: { blatt: '#5d9242', blattDunkel: '#47702f', reif: '#5d9242', frucht: '#f2c618' },
  kuerbis:      { blatt: '#4e7d32', blattDunkel: '#3a5f24', reif: '#4e7d32', frucht: '#e07b24' }
};

function rr(ctx, x, y, b, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, b, h, r); return; }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + b, y, x + b, y + h, r);
  ctx.arcTo(x + b, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + b, y, r);
  ctx.closePath();
}

// Weicher Vertikal-Verlauf (oben → unten). Gibt null zurück, wenn die
// Umgebung keine Verläufe kann – dann malt der Aufrufer flach weiter.
function weicherVerlauf(ctx, h, oben, unten) {
  if (!ctx.createLinearGradient) return null;
  var g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, oben);
  g.addColorStop(1, unten);
  return g;
}

/* --- Boden-Texturen --- */

function bodenBrach(ctx, b, h, samen) {
  var bodenVerlauf = weicherVerlauf(ctx, h, '#9a7c58', '#7a5f3e');
  ctx.fillStyle = bodenVerlauf || '#8a6d46';
  ctx.fillRect(0, 0, b, h);
  var rng = feldZufall(samen);
  var i, x, y;
  for (i = 0; i < 90; i++) { // Erd-Tupfer hell/dunkel
    x = rng() * b; y = rng() * h;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,240,200,0.08)';
    ctx.beginPath(); ctx.arc(x, y, 2 + rng() * 4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(96,124,52,0.55)'; // wilde Grasbüschel
  ctx.lineWidth = 1.4;
  for (i = 0; i < 26; i++) {
    x = rng() * b; y = rng() * h;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x - 2, y - 4 - rng() * 3);
    ctx.moveTo(x, y); ctx.lineTo(x + 2, y - 3 - rng() * 3);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(160,160,160,0.5)'; // Steine
  for (i = 0; i < 7; i++) {
    x = rng() * b; y = rng() * h;
    ctx.beginPath(); ctx.arc(x, y, 1.6 + rng() * 1.6, 0, Math.PI * 2); ctx.fill();
  }
}

// Ein Furchen-Streifen (eine Bahn). y = Oberkante, lh = Bahnhöhe.
function furchenStreifen(ctx, b, y, lh, hell) {
  ctx.fillStyle = hell ? '#6d4c33' : '#63452c';
  ctx.fillRect(0, y, b, lh);
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; // Furche (weiche dunkle Rinne oben)
  ctx.fillRect(0, y, b, 3);
  ctx.fillStyle = 'rgba(255,225,170,0.16)'; // Damm-Lichtkante
  ctx.fillRect(0, y + lh * 0.52, b, 2);
  ctx.fillStyle = 'rgba(0,0,0,0.13)'; // weiche Schattenlinie unter dem Damm
  ctx.fillRect(0, y + lh - 2, b, 2);
}

function bodenFurchen(ctx, b, h, hell) {
  var lh = h / BAHNEN;
  for (var i = 0; i < BAHNEN; i++) furchenStreifen(ctx, b, i * lh, lh, hell);
}

/* --- Pflanzen --- */

// Wachstumsstufe 0–3 aus dem echten Fortschritt (Zeitstempel-basiert)
function wachstumsStufe(f) {
  var p = f.gesamtMs > 0 ? f.fortschrittMs / f.gesamtMs : 0;
  if (p < 0.25) return 0;
  if (p < 0.55) return 1;
  if (p < 0.85) return 2;
  return 3;
}

function zeichnePflanze(ctx, x, y, stufe, farben, reif, pflanzeId) {
  var blattFarbe = reif && farben.reif ? farben.reif : farben.blatt;
  if (stufe === 0) { // Keimling: zwei winzige Blätter
    ctx.strokeStyle = blattFarbe; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x - 3, y - 3);
    ctx.moveTo(x, y); ctx.lineTo(x + 3, y - 3);
    ctx.stroke();
    return;
  }
  var r = [0, 4.5, 7.5, 10.5][stufe];
  if (pflanzeId === 'mais') r *= 1.25; // Mais wächst höher/breiter
  // weicher Bodenschatten unter der Pflanze
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.beginPath(); ctx.ellipse(x, y + r * 0.28, r * 0.85, r * 0.36, 0, 0, Math.PI * 2); ctx.fill();
  // 5 Blatt-Ellipsen sternförmig aus der Mitte
  ctx.fillStyle = blattFarbe;
  for (var k = 0; k < 5; k++) {
    var winkel = (k / 5) * Math.PI * 2 + 0.5;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(winkel);
    ctx.beginPath(); ctx.ellipse(r * 0.55, 0, r * 0.62, r * 0.30, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = farben.blattDunkel; // Herz
  ctx.beginPath(); ctx.arc(x, y, r * 0.34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; // dezentes Licht-Highlight
  ctx.beginPath(); ctx.ellipse(x - r * 0.22, y - r * 0.30, r * 0.30, r * 0.16, -0.6, 0, Math.PI * 2); ctx.fill();
  if (reif && farben.frucht) { // Früchte / Blütenköpfe
    if (pflanzeId === 'sonnenblumen') {
      ctx.fillStyle = farben.frucht;
      ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5d4037';
      ctx.beginPath(); ctx.arc(x, y, r * 0.28, 0, Math.PI * 2); ctx.fill();
    } else if (pflanzeId === 'kuerbis') {
      ctx.fillStyle = farben.frucht;
      ctx.beginPath(); ctx.arc(x + r * 0.5, y + r * 0.45, r * 0.48, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x - r * 0.55, y + r * 0.3, r * 0.36, 0, Math.PI * 2); ctx.fill();
    } else if (pflanzeId === 'gurken') {
      // Gurken: längliche dunkelgrüne Früchte an der Pflanze
      ctx.fillStyle = farben.frucht;
      ctx.save(); ctx.translate(x - r * 0.35, y + r * 0.25); ctx.rotate(0.6);
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.52, r * 0.20, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      ctx.save(); ctx.translate(x + r * 0.4, y - r * 0.1); ctx.rotate(-0.5);
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.44, r * 0.18, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    } else { // Tomaten & Erdbeeren: rote Punkte · Raps: gelbe Blüten · Zuckerrüben: helle Köpfe
      ctx.fillStyle = farben.frucht;
      ctx.beginPath(); ctx.arc(x - r * 0.4, y - r * 0.2, r * 0.26, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + r * 0.35, y + r * 0.3, r * 0.26, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + r * 0.1, y - r * 0.5, r * 0.22, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function pflanzenFeld(ctx, b, h, f, stufe, reif) {
  var farben = PFLANZEN_FARBEN[f.pflanze] || PFLANZEN_FARBEN.weizen;
  var rng = feldZufall(f.id * 7 + 3);
  var lh = h / BAHNEN;
  for (var bahn = 0; bahn < BAHNEN; bahn++) {
    for (var spalte = 0; spalte < PFLANZEN_PRO_BAHN; spalte++) {
      var x = (spalte + 0.5) * (b / PFLANZEN_PRO_BAHN) + (rng() - 0.5) * 7;
      var y = (bahn + 0.58) * lh + (rng() - 0.5) * 4;
      zeichnePflanze(ctx, x, y, stufe, farben, reif, f.pflanze);
    }
  }
}

// Sä-Gut / Keimlinge auf der schon befahrenen Fläche
function saatFeld(ctx, b, h, f) {
  var rng = feldZufall(f.id * 13 + 5);
  var lh = h / BAHNEN;
  for (var bahn = 0; bahn < BAHNEN; bahn++) {
    for (var spalte = 0; spalte < PFLANZEN_PRO_BAHN; spalte++) {
      var x = (spalte + 0.5) * (b / PFLANZEN_PRO_BAHN) + (rng() - 0.5) * 7;
      var y = (bahn + 0.58) * lh + (rng() - 0.5) * 4;
      ctx.fillStyle = '#2e1f14'; // Saatkorn
      ctx.beginPath(); ctx.arc(x, y, 1.7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8bc34a'; // erster grüner Punkt
      ctx.beginPath(); ctx.arc(x, y - 2, 1.3, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// Stoppel-Streifen nach der Ernte (eine Bahn)
function stoppelStreifen(ctx, b, y, lh, samen) {
  furchenStreifen(ctx, b, y, lh, true);
  var rng = feldZufall(samen + Math.round(y));
  ctx.strokeStyle = 'rgba(196,164,110,0.8)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (var x = 5; x < b; x += 8) {
    var yy = y + lh * (0.3 + rng() * 0.5);
    ctx.moveTo(x, yy); ctx.lineTo(x, yy - 3.5);
  }
  ctx.stroke();
}

/* --- Traktor / Mähdrescher (Draufsicht, Fahrtrichtung = +x) --- */

function zeichneFahrzeug(ctx, x, y, richtung, istDrescher) {
  var laenge = istDrescher ? 56 : 48;
  var breite = istDrescher ? 34 : 27;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(richtung, 1);
  // weicher Schlagschatten unter dem Fahrzeug
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(1, breite * 0.30, laenge * 0.58, breite * 0.62, 0, 0, Math.PI * 2); ctx.fill();
  // Räder (dunkel, mit Nabe) – hinten größer
  function rad(rx, ry, rl, rb) {
    ctx.fillStyle = '#263238';
    rr(ctx, rx - rl / 2, ry - rb / 2, rl, rb, 3); ctx.fill();
    ctx.fillStyle = '#90a4ae';
    rr(ctx, rx - rl / 5, ry - rb / 5, rl / 2.5, rb / 2.5, 2); ctx.fill();
  }
  rad(-laenge * 0.30, -breite * 0.52, 13, 8);
  rad(-laenge * 0.30, breite * 0.52, 13, 8);
  rad(laenge * 0.34, -breite * 0.50, 9, 6.5);
  rad(laenge * 0.34, breite * 0.50, 9, 6.5);
  if (istDrescher) {
    // Schneidwerk vorne (breiter als der Körper)
    ctx.fillStyle = '#78909c';
    rr(ctx, laenge * 0.44, -breite * 0.72, 7, breite * 1.44, 2); ctx.fill();
    ctx.strokeStyle = '#455a64'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (var z = -breite * 0.66; z <= breite * 0.66; z += 5) {
      ctx.moveTo(laenge * 0.44 + 7, z); ctx.lineTo(laenge * 0.44 + 11, z + 2.5);
    }
    ctx.stroke();
    // Körper goldgelb
    ctx.fillStyle = '#e3b341';
    rr(ctx, -laenge / 2, -breite / 2, laenge, breite, 5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.13)'; // Lichtkante oben
    rr(ctx, -laenge / 2 + 2, -breite / 2 + 2, laenge - 4, breite * 0.30, 4); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.14)'; // Schattenkante unten
    rr(ctx, -laenge / 2 + 2, breite * 0.22, laenge - 4, breite * 0.24, 4); ctx.fill();
    ctx.fillStyle = '#c9971f'; // Heckteil
    rr(ctx, -laenge / 2, -breite / 2, laenge * 0.34, breite, 5); ctx.fill();
    // Kabine vorne
    ctx.fillStyle = '#37474f';
    rr(ctx, laenge * 0.08, -breite * 0.32, laenge * 0.30, breite * 0.64, 4); ctx.fill();
    ctx.fillStyle = 'rgba(179,229,252,0.75)';
    rr(ctx, laenge * 0.24, -breite * 0.32, laenge * 0.14, breite * 0.64, 3); ctx.fill();
  } else {
    // Traktor-Körper grün
    ctx.fillStyle = '#558b2f';
    rr(ctx, -laenge / 2, -breite / 2, laenge, breite, 5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.13)'; // Lichtkante oben
    rr(ctx, -laenge / 2 + 2, -breite / 2 + 2, laenge - 4, breite * 0.30, 4); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.14)'; // Schattenkante unten
    rr(ctx, -laenge / 2 + 2, breite * 0.22, laenge - 4, breite * 0.24, 4); ctx.fill();
    ctx.fillStyle = '#689f38'; // Motorhaube vorne
    rr(ctx, laenge * 0.10, -breite * 0.36, laenge * 0.40, breite * 0.72, 4); ctx.fill();
    // Kabine hinten
    ctx.fillStyle = '#37474f';
    rr(ctx, -laenge * 0.34, -breite * 0.34, laenge * 0.36, breite * 0.68, 4); ctx.fill();
    ctx.fillStyle = 'rgba(179,229,252,0.75)';
    rr(ctx, -laenge * 0.30, -breite * 0.34, laenge * 0.16, breite * 0.68, 3); ctx.fill();
    // Auspuff
    ctx.fillStyle = '#263238';
    ctx.beginPath(); ctx.arc(laenge * 0.16, -breite * 0.30, 2.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/* --- Aktions-Fortschritt → Serpentinen-Position & Bahn-Deckung --- */

function aktionsAnteil(f, jetzt) {
  var gesamt = f.aktion.ende - f.aktion.start;
  if (gesamt <= 0) return 1;
  return Math.max(0, Math.min(1, (jetzt - f.aktion.start) / gesamt));
}
// Anteil (0–1), der von einer Bahn schon abgefahren ist
function bahnDeckung(anteil, bahn) {
  var pos = anteil * BAHNEN;
  if (bahn < Math.floor(pos)) return 1;
  if (bahn > Math.floor(pos)) return 0;
  return pos - Math.floor(pos);
}
function bahnRichtung(bahn) { return bahn % 2 === 0 ? 1 : -1; }

function traktorPosition(anteil, b, h) {
  var pos = Math.min(anteil, 0.9999) * BAHNEN;
  var bahn = Math.floor(pos);
  var bruch = pos - bahn;
  var lh = h / BAHNEN;
  var x = bahnRichtung(bahn) === 1 ? bruch * b : (1 - bruch) * b;
  x = Math.max(30, Math.min(b - 30, x)); // Fahrzeug bleibt ganz im Feld
  return { x: x, y: (bahn + 0.5) * lh, richtung: bahnRichtung(bahn) };
}

// Bearbeiteten Teil einer Bahn einzeichnen (Clip auf den abgefahrenen Bereich)
function bahnClip(ctx, b, h, bahn, deckung, malen) {
  if (deckung <= 0) return;
  var lh = h / BAHNEN;
  var breite = b * deckung;
  var x0 = bahnRichtung(bahn) === 1 ? 0 : b - breite;
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, bahn * lh, breite, lh); ctx.clip();
  malen(bahn);
  ctx.restore();
}

/* --- Blattlaus-Befall: dunkle Punkte auf den Pflanzen + Käfer-Markierung --- */

function befallZeichnen(ctx, b, h, f) {
  var rng = feldZufall(f.id * 29 + 11);
  ctx.fillStyle = 'rgba(26,18,8,0.85)'; // Blattläuse als dunkle Punkte
  for (var i = 0; i < 16; i++) {
    var x = 8 + rng() * (b - 16);
    var y = 8 + rng() * (h - 16);
    ctx.beginPath(); ctx.arc(x, y, 1.6 + rng() * 1.4, 0, Math.PI * 2); ctx.fill();
  }
  // Käfer-Markierung oben rechts: dunkler Körper mit Beinen
  var kx = b - 20, ky = 16;
  ctx.strokeStyle = '#1a1208'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(kx - 6, ky - 5); ctx.lineTo(kx - 10, ky - 8);
  ctx.moveTo(kx - 6, ky + 5); ctx.lineTo(kx - 10, ky + 8);
  ctx.moveTo(kx + 6, ky - 5); ctx.lineTo(kx + 10, ky - 8);
  ctx.moveTo(kx + 6, ky + 5); ctx.lineTo(kx + 10, ky + 8);
  ctx.stroke();
  ctx.fillStyle = '#1a1208';
  ctx.beginPath(); ctx.ellipse(kx, ky, 7, 5.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(240,230,200,0.7)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(kx - 7, ky); ctx.lineTo(kx + 7, ky); ctx.stroke();
}

/* --- Apfelbaum (Welle 3): Wiese, Stamm, Krone – wächst mit dem Fortschritt --- */

function baumZeichnen(ctx, b, h, f, jetzt) {
  // Wiese als Untergrund (weicher Verlauf)
  var wiesenVerlauf = weicherVerlauf(ctx, h, '#688a42', '#4f6d2e');
  ctx.fillStyle = wiesenVerlauf || '#5d7d38';
  ctx.fillRect(0, 0, b, h);
  var rng = feldZufall(f.id * 41 + 7);
  var i, x, y;
  for (i = 0; i < 60; i++) { // Gras-Tupfer
    x = rng() * b; y = rng() * h;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(220,255,170,0.08)';
    ctx.beginPath(); ctx.arc(x, y, 2 + rng() * 3.5, 0, Math.PI * 2); ctx.fill();
  }
  var fortschritt = Math.min(1, Math.max(0, (jetzt - f.baum.gepflanztAm) / L.BAUM_WACHSEN_MS));
  var cx = b / 2, bodenY = h * 0.88;
  var kronenR = 13 + 30 * fortschritt; // Krone wächst von klein auf volle Größe
  var stammH = kronenR * 0.95 + 8;
  // Schatten
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath(); ctx.ellipse(cx + 6, bodenY + 3, kronenR * 0.85, 6, 0, 0, Math.PI * 2); ctx.fill();
  // Stamm
  ctx.fillStyle = '#6d4c33';
  ctx.fillRect(cx - 4.5, bodenY - stammH, 9, stammH);
  ctx.fillStyle = '#7d5a3c';
  ctx.fillRect(cx - 4.5, bodenY - stammH, 3.5, stammH);
  // Krone: drei überlappende Kreise
  var kronenY = bodenY - stammH - kronenR * 0.35;
  ctx.fillStyle = '#4e7d32';
  ctx.beginPath(); ctx.arc(cx, kronenY, kronenR, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx - kronenR * 0.62, kronenY + kronenR * 0.28, kronenR * 0.68, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + kronenR * 0.62, kronenY + kronenR * 0.28, kronenR * 0.68, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5d9242'; // helleres Herz
  ctx.beginPath(); ctx.arc(cx - kronenR * 0.18, kronenY - kronenR * 0.22, kronenR * 0.55, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.10)'; // weiche Schattierung unten in der Krone
  ctx.beginPath(); ctx.ellipse(cx, kronenY + kronenR * 0.62, kronenR * 0.82, kronenR * 0.34, 0, 0, Math.PI); ctx.fill();
  // Rote Äpfel, sobald ein Satz reif hängt (feste Positionen in der Krone)
  if (f.baum.reif > 0) {
    var apfelPos = [[-0.45, -0.25], [0.35, -0.45], [0.05, 0.05], [-0.15, -0.65], [0.55, 0.15], [-0.6, 0.3]];
    ctx.fillStyle = '#d23c2a';
    for (i = 0; i < apfelPos.length; i++) {
      ctx.beginPath();
      ctx.arc(cx + apfelPos[i][0] * kronenR, kronenY + apfelPos[i][1] * kronenR, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; // Glanzpunkte
    for (i = 0; i < apfelPos.length; i++) {
      ctx.beginPath();
      ctx.arc(cx + apfelPos[i][0] * kronenR - 1.4, kronenY + apfelPos[i][1] * kronenR - 1.4, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/* --- Weinreben (Runde 2): Reihen an Pfählen mit Drähten, lila Trauben wenn reif --- */

function rebenZeichnen(ctx, b, h, f, jetzt) {
  bodenFurchen(ctx, b, h, false); // dunkler Ackerboden als Grund
  var fortschritt = Math.min(1, Math.max(0, (jetzt - f.reben.gepflanztAm) / L.REBEN_WACHSEN_MS));
  var zeilen = 3;
  for (var z = 0; z < zeilen; z++) {
    var y = (z + 0.5) * (h / zeilen);
    // Spanndraht zwischen den Pfählen
    ctx.strokeStyle = 'rgba(70,50,35,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(6, y - 13); ctx.lineTo(b - 6, y - 13); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(6, y - 4); ctx.lineTo(b - 6, y - 4); ctx.stroke();
    for (var x = 18; x < b - 6; x += 36) {
      // Pfahl
      ctx.fillStyle = '#5d4037';
      ctx.fillRect(x - 2.5, y - 19, 5, 34);
      ctx.fillStyle = '#7d5a3c';
      ctx.fillRect(x - 2.5, y - 19, 2, 34);
      // Reben-Laub am Pfahl (wächst mit dem Fortschritt)
      var r = 5 + 9 * fortschritt;
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.beginPath(); ctx.ellipse(x + 9, y + 8, r * 0.9, r * 0.35, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4e7d32';
      ctx.beginPath(); ctx.arc(x + 9, y - 5, r, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 9 - r * 0.55, y + 1, r * 0.7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5d9242';
      ctx.beginPath(); ctx.arc(x + 9 - r * 0.25, y - 5 - r * 0.35, r * 0.55, 0, Math.PI * 2); ctx.fill();
      if (f.reben.reif > 0) {
        // Lila Trauben-Büschel unter dem Laub
        ctx.fillStyle = '#7b1fa2';
        var traubenPos = [[0, 0], [-4, 3], [4, 3], [-2, 7], [2, 7], [0, 11]];
        for (var ti = 0; ti < traubenPos.length; ti++) {
          ctx.beginPath();
          ctx.arc(x + 9 + traubenPos[ti][0], y + 2 + traubenPos[ti][1], 3.1, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(255,255,255,0.45)'; // Glanzpunkte
        ctx.beginPath(); ctx.arc(x + 8, y + 1, 1.1, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x + 12, y + 5, 1.1, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}

/* --- Gewächshaus (Welle 3): halbtransparentes Glasdach mit Rahmen --- */

function gewaechshausZeichnen(ctx, b, h) {
  ctx.fillStyle = 'rgba(179,229,252,0.20)'; // Glas-Tönung über dem Feld
  ctx.fillRect(0, 0, b, h);
  ctx.fillStyle = 'rgba(255,255,255,0.07)'; // diagonales Glanzband (moderne Glas-Reflexion)
  ctx.beginPath();
  ctx.moveTo(b * 0.06, h); ctx.lineTo(b * 0.36, 0);
  ctx.lineTo(b * 0.54, 0); ctx.lineTo(b * 0.24, h);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(230,247,255,0.60)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(5, 5, b - 10, h - 10); // Außenrahmen
  ctx.lineWidth = 1.6;
  ctx.beginPath(); // Längs-Streben
  ctx.moveTo(b / 3, 5); ctx.lineTo(b / 3, h - 5);
  ctx.moveTo(2 * b / 3, 5); ctx.lineTo(2 * b / 3, h - 5);
  ctx.moveTo(5, h / 2); ctx.lineTo(b - 5, h / 2); // Quer-Strebe
  ctx.stroke();
  ctx.strokeStyle = 'rgba(230,247,255,0.35)'; // Dach-Diagonalen (First)
  ctx.beginPath();
  ctx.moveTo(5, 5); ctx.lineTo(b / 2, h * 0.30);
  ctx.lineTo(b - 5, 5);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.20)'; // Lichtreflex oben links
  ctx.beginPath(); ctx.ellipse(b * 0.26, h * 0.22, b * 0.16, h * 0.07, -0.5, 0, Math.PI * 2); ctx.fill();
}

/* --- Haupt-Zeichenfunktion je Feld --- */

function zeichneFeld2D(ctx, b, h, f, jetzt) {
  ctx.clearRect(0, 0, b, h);
  if (f.baum) {
    baumZeichnen(ctx, b, h, f, jetzt);
    if (f.baum.reif > 0) { // warmer Schimmer, wenn Äpfel reif hängen
      ctx.fillStyle = 'rgba(242,184,75,0.08)';
      ctx.fillRect(0, 0, b, h);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, b - 2, h - 2);
    return;
  }
  if (f.reben) {
    rebenZeichnen(ctx, b, h, f, jetzt);
    if (f.reben.reif > 0) { // warmer Schimmer, wenn Trauben reif hängen
      ctx.fillStyle = 'rgba(242,184,75,0.08)';
      ctx.fillRect(0, 0, b, h);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, b - 2, h - 2);
    return;
  }
  if (f.aktion) {
    var anteil = aktionsAnteil(f, jetzt);
    var lh = h / BAHNEN;
    if (f.aktion.typ === 'pfluegen') {
      bodenBrach(ctx, b, h, f.id);
      for (var i1 = 0; i1 < BAHNEN; i1++) {
        (function (bahn) {
          bahnClip(ctx, b, h, bahn, bahnDeckung(anteil, bahn), function () {
            furchenStreifen(ctx, b, bahn * lh, lh, false);
          });
        })(i1);
      }
    } else if (f.aktion.typ === 'saeen') {
      bodenFurchen(ctx, b, h, false);
      for (var i2 = 0; i2 < BAHNEN; i2++) {
        (function (bahn) {
          bahnClip(ctx, b, h, bahn, bahnDeckung(anteil, bahn), function () {
            saatFeld(ctx, b, h, f);
          });
        })(i2);
      }
    } else if (f.aktion.typ === 'ernten') {
      bodenFurchen(ctx, b, h, false);
      pflanzenFeld(ctx, b, h, f, 3, true);
      for (var i3 = 0; i3 < BAHNEN; i3++) {
        (function (bahn) {
          bahnClip(ctx, b, h, bahn, bahnDeckung(anteil, bahn), function () {
            stoppelStreifen(ctx, b, bahn * lh, lh, f.id * 31);
          });
        })(i3);
      }
    }
    var pos = traktorPosition(anteil, b, h);
    zeichneFahrzeug(ctx, pos.x, pos.y, pos.richtung, f.aktion.typ === 'ernten');
  } else if (f.zustand === 'brach') {
    bodenBrach(ctx, b, h, f.id);
  } else if (f.zustand === 'gepfluegt') {
    bodenFurchen(ctx, b, h, false);
  } else if (f.zustand === 'wachsend') {
    bodenFurchen(ctx, b, h, false);
    pflanzenFeld(ctx, b, h, f, wachstumsStufe(f), false);
    if (f.befall) befallZeichnen(ctx, b, h, f);
  } else if (f.zustand === 'erntereif') {
    bodenFurchen(ctx, b, h, false);
    pflanzenFeld(ctx, b, h, f, 3, true);
    if (f.befall) befallZeichnen(ctx, b, h, f);
  }
  if (f.gewaechshaus) gewaechshausZeichnen(ctx, b, h); // Glasdach über allem
  if (!f.aktion && f.zustand === 'erntereif') { // weicher Gold-Glow statt hartem Blinken
    ctx.fillStyle = 'rgba(242,184,75,0.10)';
    ctx.fillRect(0, 0, b, h);
  }
  var vignette = weicherVerlauf(ctx, h, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.13)');
  if (vignette) { ctx.fillStyle = vignette; ctx.fillRect(0, 0, b, h); }
  // dezenter Innenrahmen: dunkle Tiefe + feine Lichtkante
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, b - 2, h - 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.strokeRect(3, 3, b - 6, h - 6);
}

function feldLeinwandZeichnen(f) {
  if (modus3D) return; // 3D-Ansicht aktiv → keine 2D-Leinwände in den Karten
  if (f.id > zustand.felderBesitz) return;
  var leinwand = document.querySelector('[data-leinwand="' + f.id + '"]');
  if (!leinwand || !leinwand.getContext) return;
  var ctx = leinwand.getContext('2d');
  if (!ctx) return; // kein Canvas-Support → Kachel bleibt ohne Bild nutzbar
  zeichneFeld2D(ctx, leinwand.width, leinwand.height, f, Date.now());
}

function alleFelderZeichnen() {
  zustand.felder.forEach(function (f) { feldLeinwandZeichnen(f); });
}

/* --- Animationsschleife: läuft nur, solange eine Aktion aktiv ist --- */

var traktorSchleifeAktiv = false;
var letzterTraktorRahmen = 0;

function traktorSchleifePruefen() {
  if (traktorSchleifeAktiv || !zustand) return;
  if (aktiveAnsicht !== 'felder') return;
  var hatAktion = zustand.felder.some(function (f) { return !!f.aktion; });
  if (!hatAktion) return;
  traktorSchleifeAktiv = true;
  letzterTraktorRahmen = 0;
  requestAnimationFrame(traktorRahmen);
}

function traktorRahmen(zeitstempel) {
  if (aktiveAnsicht !== 'felder' || !zustand) { traktorSchleifeAktiv = false; return; }
  if (zeitstempel - letzterTraktorRahmen >= 33) { // auf ~30 Bilder/Sek. gedrosselt
    letzterTraktorRahmen = zeitstempel;
    var nochAktiv = false;
    zustand.felder.forEach(function (f) {
      if (f.aktion) { nochAktiv = true; feldLeinwandZeichnen(f); }
    });
    if (!nochAktiv) { traktorSchleifeAktiv = false; alleFelderZeichnen(); return; }
  }
  requestAnimationFrame(traktorRahmen);
}

/* ---------- 3D-Ansicht: Start, Abgleich, Animationsschleife ---------- */

function grafikModus() {
  var e = zustand && zustand.einstellungen;
  return (e && e.grafik) || 'auto';
}

function szene3dStarten() {
  if (grafikModus() === '2d') return; // v12: Spieler hat 2D gewählt
  if (typeof window.Farm3D === 'undefined' || typeof window.THREE === 'undefined') return;
  var wrap = document.getElementById('szene3dWrap');
  var leinwand = document.getElementById('szene3dLeinwand');
  if (!wrap || !leinwand) return;
  if (szene3d) { // Szene existiert schon (Modus wurde umgeschaltet): wieder zeigen
    wrap.classList.remove('versteckt');
    modus3D = true;
    return;
  }
  wrap.classList.remove('versteckt'); // erst sichtbar machen, damit die Größe stimmt
  try { szene3d = window.Farm3D.starte(leinwand, L); } catch (e) { szene3d = null; }
  if (!szene3d) { // kein WebGL → Rückfall auf die 2D-Ansicht
    wrap.classList.add('versteckt');
    szene3d = null;
    return;
  }
  modus3D = true;
}

// v12: Grafik-Modus aus den Einstellungen anwenden (live umschaltbar)
function grafikAnwenden() {
  var wrap = document.getElementById('szene3dWrap');
  if (grafikModus() === '2d') {
    modus3D = false;
    if (wrap) wrap.classList.add('versteckt');
  } else {
    szene3dStarten();
    if (!modus3D && grafikModus() === '3d') {
      toast('3D ist auf diesem Gerät nicht verfügbar – die 2D-Ansicht bleibt aktiv.', true);
    }
  }
  if (aktiveAnsicht === 'felder') felderRendern();
}

// Szene mit dem Spielstand abgleichen; rendert nur, wenn sich etwas geändert hat
// (oder ein Fahrzeug fährt). Ohne 3D-Modus ein No-Op.
function szene3dAktualisieren(rendern) {
  if (!modus3D || !szene3d || !zustand) return;
  var geaendert = szene3d.aktualisiere(zustand, Date.now());
  if (rendern && geaendert) szene3d.rendern();
}

var szene3dSchleifeAktiv = false;
var szene3dLetzterRahmen = 0;

// Läuft in der Szene gerade „Leben“? Fahrzeuge, Bello, Regenbogen,
// Sternschnuppe oder das Windrad halten die Animationsschleife am Laufen.
function szeneLebenAktiv() {
  if (!zustand) return false;
  if (szene3d && szene3d.partikelAktiv && szene3d.partikelAktiv()) return true; // v12: Ernte-Partikel
  if (zustand.felder.some(function (f) { return !!f.aktion; })) return true;
  if (zustand.bello && zustand.bello.gekauft) return true;
  if (zustand.deko && zustand.deko.windrad) return true;
  var jetzt = Date.now();
  if (L.regenbogenInfo(jetzt).aktiv) return true;
  if (L.sternschnuppeInfo(jetzt).aktiv) return true;
  return false;
}

function szene3dSchleifePruefen() {
  if (szene3dSchleifeAktiv || !modus3D || !szene3d || !zustand) return;
  if (aktiveAnsicht !== 'felder') return;
  if (!szeneLebenAktiv()) return;
  szene3dSchleifeAktiv = true;
  szene3dLetzterRahmen = 0;
  requestAnimationFrame(szene3dRahmen);
}

function szene3dRahmen(zeitstempel) {
  if (aktiveAnsicht !== 'felder' || !modus3D || !zustand) { szene3dSchleifeAktiv = false; return; }
  if (zeitstempel - szene3dLetzterRahmen >= 33) { // auf ~30 Bilder/Sek. gedrosselt
    szene3dLetzterRahmen = zeitstempel;
    szene3dAktualisieren(true);
    if (!szeneLebenAktiv()) {
      szene3dSchleifeAktiv = false;
      szene3dAktualisieren(true); // Endstand (Fahrzeug weg, Feld fertig) einmal sauber zeichnen
      return;
    }
  }
  requestAnimationFrame(szene3dRahmen);
}

/* ---------- Feld-Aktionsblatt ---------- */

function blattOeffnen(feldId) {
  offenesFeld = feldId;
  allesSaeenModus = null;
  blattRendern();
  document.getElementById('blattRuecken').classList.remove('versteckt');
}
function blattSchliessen() {
  offenesFeld = null;
  allesSaeenModus = null;
  document.getElementById('blattRuecken').classList.add('versteckt');
}

function blattRendern() {
  if (!offenesFeld) return;
  var f = zustand.felder[offenesFeld - 1];
  var jetzt = Date.now();
  document.getElementById('blattTitel').textContent = 'Feld ' + f.id;
  var html = '';
  var aktionLaeuft = !!f.aktion;

  if (f.baum) {
    // Apfelbaum-Feld: dauerhaft – kein Pflügen/Säen, keine Maschinen-Aktionen.
    document.getElementById('blattTitel').textContent = 'Feld ' + f.id + ' · 🌳 Apfelbaum';
    var gewachsenAbB = f.baum.gepflanztAm + L.BAUM_WACHSEN_MS;
    html += '<p>🌳 Auf diesem Feld steht ein <strong>Apfelbaum</strong> – <strong>dauerhaft</strong>. Er kann nicht entfernt oder zurückgewandelt werden, und das Feld kann nicht mehr gepflügt oder besät werden.</p>';
    if (jetzt < gewachsenAbB) {
      var baumProz = Math.min(100, Math.floor((jetzt - f.baum.gepflanztAm) / L.BAUM_WACHSEN_MS * 100));
      html += '<p style="margin-top:10px">Der Baum wächst noch: ' + baumProz + ' %</p>' +
        '<div class="fortschritt" style="margin:12px 0"><div data-balken style="width:' + baumProz + '%"></div></div>' +
        '<p class="fussnote">Ausgewachsen in ' + sekundenText(gewachsenAbB - jetzt) + ' – danach reifen alle 15 Min. 6 Äpfel.</p>';
    } else if (f.baum.reif > 0) {
      var freiB = L.siloFrei(zustand);
      html += '<p style="margin-top:10px">🍎 <strong>' + f.baum.reif + ' Äpfel sind reif!</strong></p>' +
        '<p class="fussnote">Freier Platz im Silo: ' + freiB + ' Stück · Äpfel verkaufen sich im Markt für ' + L.formatGeld(L.WAREN.aepfel.basisCent) + ' pro Stück (Basispreis).</p>';
      if (freiB < f.baum.reif) {
        html += '<p style="color:var(--rot)">⚠️ Das Silo ist zu voll für die Äpfel. Verkaufe erst Ware oder baue das Silo aus.</p>';
      } else {
        html += '<button class="knopf gross" data-aktion="aepfel-ernten">🍎 Äpfel ernten (' + f.baum.reif + ' Stück ins Silo)</button>';
      }
    } else {
      var reifRestB = Math.max(0, f.baum.naechsteAm - jetzt);
      html += '<p style="margin-top:10px">Der Baum ist ausgewachsen. Die nächsten Äpfel sind in ' + sekundenText(reifRestB) + ' reif (immer 6 Stück, sie warten am Baum auf dich – kein Verderben).</p>';
    }
    document.getElementById('blattInhalt').innerHTML = html;
    return;
  }

  if (f.reben) {
    // Weinberg-Feld: dauerhaft – kein Pflügen/Säen, keine Maschinen-Aktionen.
    document.getElementById('blattTitel').textContent = 'Feld ' + f.id + ' · 🍇 Weinreben';
    var gewachsenAbR = f.reben.gepflanztAm + L.REBEN_WACHSEN_MS;
    html += '<p>🍇 Auf diesem Feld wachsen <strong>Weinreben</strong> – <strong>dauerhaft</strong>. Sie können nicht entfernt oder zurückgewandelt werden, und das Feld kann nicht mehr gepflügt oder besät werden.</p>';
    if (jetzt < gewachsenAbR) {
      var rebenProz = Math.min(100, Math.floor((jetzt - f.reben.gepflanztAm) / L.REBEN_WACHSEN_MS * 100));
      html += '<p style="margin-top:10px">Die Reben wachsen noch: ' + rebenProz + ' %</p>' +
        '<div class="fortschritt" style="margin:12px 0"><div data-balken style="width:' + rebenProz + '%"></div></div>' +
        '<p class="fussnote">Ausgewachsen in ' + sekundenText(gewachsenAbR - jetzt) + ' – danach reifen alle 20 Min. 5 Trauben.</p>';
    } else if (f.reben.reif > 0) {
      var freiR = L.siloFrei(zustand);
      html += '<p style="margin-top:10px">🍇 <strong>' + f.reben.reif + ' Trauben sind reif!</strong></p>' +
        '<p class="fussnote">Freier Platz im Silo: ' + freiR + ' Stück · Trauben verkaufen sich im Markt für ' + L.formatGeld(L.WAREN.trauben.basisCent) + ' pro Stück (Basispreis).</p>';
      if (freiR < f.reben.reif) {
        html += '<p style="color:var(--rot)">⚠️ Das Silo ist zu voll für die Trauben. Verkaufe erst Ware oder baue das Silo aus.</p>';
      } else {
        html += '<button class="knopf gross" data-aktion="trauben-ernten">🍇 Trauben ernten (' + f.reben.reif + ' Stück ins Silo)</button>';
      }
    } else {
      var traubenRestB = Math.max(0, f.reben.naechsteAm - jetzt);
      html += '<p style="margin-top:10px">Die Reben sind ausgewachsen. Die nächsten Trauben sind in ' + sekundenText(traubenRestB) + ' reif (immer 5 Stück, sie warten an den Reben auf dich – kein Verderben).</p>';
    }
    document.getElementById('blattInhalt').innerHTML = html;
    return;
  }

  if (aktionLaeuft) {
    var aktionName = { pfluegen: 'Der Traktor pflügt …', saeen: 'Die Sämaschine sät …', ernten: 'Der Mähdrescher erntet …' }[f.aktion.typ];
    var gesamt = f.aktion.ende - f.aktion.start;
    var anteil = gesamt > 0 ? Math.min(100, (jetzt - f.aktion.start) / gesamt * 100) : 100;
    html += '<p>' + aktionName + '</p>' +
      '<div class="fortschritt" style="margin:12px 0"><div data-balken style="width:' + anteil + '%"></div></div>' +
      '<p class="fussnote">Fertig in ' + sekundenText(f.aktion.ende - jetzt) + '</p>';
  } else if (f.zustand === 'brach') {
    html += '<p>Dieses Feld ist brach. Pflüge es, damit du säen kannst.</p>' +
      '<button class="knopf gross" data-aktion="pfluegen">🚜 Pflügen (' + sekundenText(L.MASCHINEN.traktor.stufen[zustand.maschinen.traktor - 1].pfluegenMs) + ')</button>';
    // v14 (Paket 8): Direktsaat mit der Drillmaschine – ohne Pflügen, +50 % Sä-Zeit
    if (zustand.geraete && zustand.geraete.drillmaschine && zustand.maschinen.saemaschine >= 4) {
      html += '<p style="margin-top:10px">🌱 <strong>Direktsaat (Drillmaschine):</strong> Du kannst auch direkt auf das brache Feld säen – ohne Pflügen, dafür dauert das Säen 50 % länger:</p><div class="pflanzen-liste" style="margin-top:10px">';
      var lvlD = L.levelFuerXp(zustand.xp).level;
      L.PFLANZEN_IDS.forEach(function (pid) {
        var pD = L.PFLANZEN[pid];
        var gesperrtD = lvlD < pD.level;
        var kostenD = L.saatKostenCent(zustand, pid);
        html += '<button class="pflanze-knopf" data-saat-direkt="' + pid + '"' + (gesperrtD || zustand.geldCent < kostenD ? ' disabled' : '') + '>' +
          '<span class="waren-emoji">' + pD.emoji + '</span>' +
          '<span class="waren-info"><span class="waren-name">' + pD.name + ' (Direktsaat)</span><br>' +
          '<span class="waren-details">Saat ' + L.formatGeld(kostenD) + ' · wächst ' + L.formatDauer(pD.wachstumMs) + ' · Ertrag ' + pD.ertrag + ' Stück</span></span>' +
          '<span class="waren-details">' + (gesperrtD ? 'ab Level ' + pD.level : '') + '</span></button>';
      });
      html += '</div>';
    }
  } else if (f.zustand === 'gepfluegt') {
    html += '<p>Das Feld ist gepflügt. Wähle eine Pflanze zum Säen:</p>';
    if (zustand.funde && zustand.funde.naechstesSaenGratis) {
      html += '<p style="margin-top:8px">✨ <strong>Vogelscheuche aktiv:</strong> Dein nächstes Säen ist <strong>gratis</strong> (Fund-Bonus)!</p>';
    }
    html += '<div class="pflanzen-liste" style="margin-top:10px">';
    var lvl = L.levelFuerXp(zustand.xp).level;
    var wochenPflanze = L.pflanzeDerWoche(jetzt);
    L.PFLANZEN_IDS.forEach(function (pid) {
      var p = L.PFLANZEN[pid];
      var gesperrt = lvl < p.level;
      var saatKosten = L.saatKostenCent(zustand, pid); // Sämaschine Stufe 5: −25 % Präzisions-Saat
      var zuTeuer = zustand.geldCent < saatKosten;
      var gewinn = p.ertrag * p.basisCent - saatKosten;
      var rabattAktiv = saatKosten < p.saatCent;
      html += '<button class="pflanze-knopf" data-saat="' + pid + '"' + (gesperrt || zuTeuer ? ' disabled' : '') + '>' +
        '<span class="waren-emoji">' + p.emoji + '</span>' +
        '<span class="waren-info"><span class="waren-name">' + p.name + (pid === wochenPflanze ? ' ⭐' : '') + '</span><br>' +
        '<span class="waren-details">Saat ' + L.formatGeld(saatKosten) + (rabattAktiv ? ' (−25 % Präzisions-Saat)' : '') + ' · wächst ' + L.formatDauer(p.wachstumMs) + ' · Ertrag ' + p.ertrag + ' Stück' +
        (p.nachwuchsMs ? ' · 2. Ernte möglich' : '') + (pid === wochenPflanze ? ' · ⭐ Pflanze der Woche (+30 % Preis)' : '') + '</span></span>' +
        '<span class="waren-details">' + (gesperrt ? 'ab Level ' + p.level : '≈ +' + L.formatGeld(gewinn)) + '</span></button>';
    });
    html += '</div>';
  } else if (f.zustand === 'wachsend') {
    var pw = L.PFLANZEN[f.pflanze];
    var prozent = Math.floor(f.fortschrittMs / f.gesamtMs * 100);
    var vorschau = L.ertragVorschau(zustand, f);
    var vorschauText = 'Basis ' + vorschau.basisStueck + ' Stück' +
      (vorschau.geduengt ? ' · 🧪 Dünger +50 %' : '') +
      (vorschau.bodenProzent > 0 ? ' · 🌱 Boden-Stufe ' + vorschau.bodenStufe + ' +' + vorschau.bodenProzent + ' %' : '') +
      (vorschau.forschungProzent > 0 ? ' · 🔬 Forschung +' + vorschau.forschungProzent + ' %' : '') +
      (vorschau.befall ? ' · 🐛 Blattläuse −30 %' : '') +
      (vorschau.verlustProzent > 0 ? ' · Mähdrescher-Verlust −' + vorschau.verlustProzent + ' %' : ' · kein Ernteverlust') +
      (vorschau.bonusProzent > 0 ? ' · 🎯 Präzisions-Ernte +' + vorschau.bonusProzent + ' %' : '') +
      ' → <strong>≈ ' + vorschau.endMenge + ' Stück</strong>' +
      '<br>Qualität dieser Ernte: 🥈 Silber-Chance ' + vorschau.silberChanceProzent + ' % · 🥇 Gold-Chance ' + vorschau.goldChanceProzent + ' % (Silber verkauft sich für ×1,5, Gold für ×2,0)';
    html += '<p>' + pw.emoji + ' <strong>' + pw.name + '</strong>' + (f.nachwuchs ? ' (Nachwuchs – 2. Ernte)' : '') + ' wächst: ' + prozent + ' %</p>' +
      '<div class="fortschritt" style="margin:12px 0"><div data-balken style="width:' + prozent + '%"></div></div>' +
      '<p class="fussnote">Noch etwa ' + sekundenText(f.gesamtMs - f.fortschrittMs) + ' · Ernte-Vorschau: ' + vorschauText + '</p>';
    if (f.gewaechshaus) {
      html += '<p class="fussnote">🏠 <strong>Gewächshaus:</strong> Dieses Feld wächst immer <strong>+30 % schneller</strong> – Regen und Dürre haben hier keinen Effekt, das Klima im Haus ist konstant.</p>';
    } else {
      var wAkt = L.wetterJetzt(jetzt);
      var wNae = L.wetterNaechstes(jetzt);
      var wUhr = new Date(wNae.abMs).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      html += '<p class="fussnote">' + wAkt.emoji + ' Wetter jetzt: <strong>' + wAkt.name + '</strong>' +
        (wAkt.id === 'regen' ? ' – Regen-Boost: dieses Feld wächst gerade <strong>+20 % schneller</strong>.' : wAkt.id === 'duerre' ? ' – Dürre: dieses Feld wächst gerade <strong>−20 % langsamer</strong>.' : ' – normales Wachstum.') +
        '<br>Als Nächstes: ' + wNae.wetter.emoji + ' ' + wNae.wetter.name + ' ab ' + wUhr + ' Uhr.</p>';
    }
    if (f.befall) {
      html += '<p style="color:var(--rot)">🐛 <strong>Blattlaus-Befall!</strong> Ohne Behandlung gibt es 30 % weniger Ertrag.</p>' +
        '<button class="knopf gross" data-aktion="behandeln">🐛 Blattläuse behandeln – ' + L.formatGeld(L.SCHAEDLING_BEHANDLUNG_CENT) + ' (wieder voller Ertrag)</button>';
    }
    if (!f.geduengt) {
      html += '<button class="knopf gross" data-aktion="duengen">🧪 Düngen – ' + L.formatGeld(L.DUENGER_KOSTEN_CENT) + ' (+50 % Ertrag)</button>';
      if (zustand.kompost && zustand.kompost.lager > 0) {
        html += '<button class="knopf sekundaer gross" data-aktion="kompost-duengen">♻️ Mit Kompost düngen – gratis (noch ' + zustand.kompost.lager + ' Kompost, +50 % Ertrag, +8 % Gold-Chance)</button>';
      }
      if (zustand.funde && zustand.funde.wunderduenger > 0) {
        html += '<button class="knopf sekundaer gross" data-aktion="wunder-duengen">✨ Mit Wunderdünger düngen – gratis (noch ' + zustand.funde.wunderduenger + '×, +50 % Ertrag, +10 % Gold-Chance)</button>';
      }
      if (zustand.geschenk && zustand.geschenk.gratisDuengungen > 0) {
        html += '<p class="fussnote">🎁 Du hast ' + zustand.geschenk.gratisDuengungen + '× Gratis-Düngung (Tagesgeschenk) – der Düngen-Knopf nutzt sie automatisch zuerst.</p>';
      }
    } else {
      html += '<p>🧪 Dieses Feld ist gedüngt.</p>';
    }
  } else if (f.zustand === 'erntereif') {
    var pe = L.PFLANZEN[f.pflanze];
    var menge = L.erwarteterErtrag(zustand, f);
    var frei = L.siloFrei(zustand);
    var vorschauE = L.ertragVorschau(zustand, f);
    html += '<p>' + pe.emoji + ' <strong>' + pe.name + '</strong> ist erntereif!</p>' +
      (f.riesig ? '<p>🌟 <strong>RIESEN-Ernte!</strong> Diese Pflanze ist riesig geworden – der Ertrag ist <strong>verdreifacht</strong>!</p>' : '') +
      '<p class="fussnote">Ernte-Vorschau: Basis ' + vorschauE.basisStueck + ' Stück' +
      (vorschauE.geduengt ? ' · 🧪 Dünger +50 %' : '') +
      (vorschauE.bodenProzent > 0 ? ' · 🌱 Boden-Stufe ' + vorschauE.bodenStufe + ' +' + vorschauE.bodenProzent + ' %' : '') +
      (vorschauE.forschungProzent > 0 ? ' · 🔬 Forschung +' + vorschauE.forschungProzent + ' %' : '') +
      (vorschauE.befall ? ' · 🐛 Blattläuse −30 %' : '') +
      (vorschauE.verlustProzent > 0 ? ' · Mähdrescher-Verlust −' + vorschauE.verlustProzent + ' %' : ' · kein Ernteverlust') +
      (vorschauE.bonusProzent > 0 ? ' · 🎯 Präzisions-Ernte +' + vorschauE.bonusProzent + ' %' : '') +
      (vorschauE.riesig ? ' · 🌟 Riesen-Ernte ×3' : '') +
      ' → <strong>' + menge + ' Stück</strong> · Freier Platz im Silo: ' + frei + ' Stück' +
      '<br>Qualität: 🥈 Silber-Chance ' + vorschauE.silberChanceProzent + ' % · 🥇 Gold-Chance ' + vorschauE.goldChanceProzent + ' %</p>';
    if (f.befall) {
      html += '<p style="color:var(--rot)">🐛 <strong>Blattlaus-Befall!</strong> Der Ertrag ist schon um 30 % gekürzt – behandeln stellt den vollen Ertrag wieder her.</p>' +
        '<button class="knopf gross" data-aktion="behandeln">🐛 Blattläuse behandeln – ' + L.formatGeld(L.SCHAEDLING_BEHANDLUNG_CENT) + ' (wieder voller Ertrag)</button>';
    }
    if (frei < menge) {
      html += '<p style="color:var(--rot)">⚠️ Das Silo ist zu voll für diese Ernte. Verkaufe erst Ware oder baue das Silo aus.</p>';
    } else {
      html += '<button class="knopf gross" data-aktion="ernten">🌾 Ernten (' + sekundenText(L.MASCHINEN.maehdrescher.stufen[zustand.maschinen.maehdrescher - 1].erntenMs) + ')</button>';
    }
    if (pe.nachwuchsMs && !f.nachwuchs) html += '<p class="fussnote">' + pe.name + ' wachsen nach der Ernte noch einmal nach (2. Ernte mit halbem Ertrag).</p>';
  }

  // v14 (Paket 1): Feld-Automatik – Schalter + Pflanzen-Wahl für dieses Feld
  (function () {
    var freiAuto = L.automatikFreigeschaltet(zustand);
    html += '<div class="karte-titel" style="margin-top:14px">🤖 Feld-Automatik</div>';
    if (!freiAuto) {
      html += '<p class="fussnote">🔒 Die Feld-Automatik gibt es ab <strong>Level ' + L.AUTOMATIK_LEVEL + '</strong> und <strong>Sämaschine Stufe ' + L.AUTOMATIK_SAE_STUFE + '</strong> (du: Level ' + L.levelFuerXp(zustand.xp).level + ', Sämaschine Stufe ' + zustand.maschinen.saemaschine + '). Sie erntet, pflügt und sät dieses Feld dann endlos von selbst – für ' + L.formatGeld(L.automatikKostenCent(zustand)) + ' Betriebskosten pro Aktion.</p>';
    } else if (f.automatik && f.automatik.an) {
      var zielPflanze = L.automatikPflanze(zustand, f);
      html += '<p class="fussnote">Die Automatik läuft auf diesem Feld: Sie erntet <strong>' + L.PFLANZEN[zielPflanze].emoji + ' ' + L.PFLANZEN[zielPflanze].name + '</strong>, pflügt und sät neu – für je ' + L.formatGeld(L.automatikKostenCent(zustand)) + ' Betriebskosten pro Aktion plus Saatgut. Keine Funde und keine Riesen-Ernten aus der Automatik; Blattläuse bleiben unbehandelt.' +
        (f.automatik.pause === 'silo' ? '<br>⏸️ <strong>Pausiert: Silo voll</strong> – verkaufe Ware, dann läuft sie weiter.' : '') +
        (f.automatik.pause === 'geld' ? '<br>⏸️ <strong>Pausiert: Geld reicht nicht</strong> für die Betriebskosten.' : '') + '</p>' +
        '<button class="knopf sekundaer gross" data-automatik="aus">🤖 Automatik ausschalten</button>' +
        '<p class="fussnote" style="margin-top:8px">Andere Pflanze automatisch anbauen:</p><div class="pflanzen-liste">';
      L.PFLANZEN_IDS.forEach(function (pid) {
        var pA = L.PFLANZEN[pid];
        var gesperrtA = L.levelFuerXp(zustand.xp).level < pA.level;
        html += '<button class="pflanze-knopf" data-automatik-pflanze="' + pid + '"' + (gesperrtA ? ' disabled' : '') + '>' +
          '<span class="waren-emoji">' + pA.emoji + '</span>' +
          '<span class="waren-info"><span class="waren-name">' + pA.name + '</span></span>' +
          '<span class="waren-details">' + (gesperrtA ? 'ab Level ' + pA.level : (pid === zielPflanze ? '✓ läuft' : '')) + '</span></button>';
      });
      html += '</div>';
    } else {
      var limitA = L.automatikLimit(zustand), anzahlA = L.automatikAnzahl(zustand);
      html += '<p class="fussnote">Automatik auf diesem Feld: <strong>' + anzahlA + ' von ' + limitA + '</strong> Automatik-Feldern aktiv (Limit steigt mit deinem Level). Die Automatik erntet, pflügt und sät die zuletzt angebaute Pflanze endlos – je ' + L.formatGeld(L.automatikKostenCent(zustand)) + ' Betriebskosten pro Aktion plus Saatgut. Kein Geld oder volles Silo = Pause mit Vermerk. Funde und Riesen-Ernten gibt es nur bei Hand-Ernte.</p>' +
        '<button class="knopf gross" data-automatik="an"' + (anzahlA >= limitA ? ' disabled' : '') + '>🤖 Automatik einschalten' + (anzahlA >= limitA ? ' (Limit erreicht)' : '') + '</button>';
    }
  })();

  // v14 (Paket 6): Bodenqualität dieses Felds
  (function () {
    var stufeB = L.bodenStufe(f);
    html += '<div class="karte-titel" style="margin-top:14px">🌱 Bodenqualität</div>' +
      '<p class="fussnote">Boden-Stufe <strong>' + stufeB + ' von 5</strong> (' + '★'.repeat(stufeB) + '☆'.repeat(5 - stufeB) + ') – jede Stufe über 1 gibt <strong>+4 % Ertrag</strong> auf diesem Feld (aktuell +' + Math.round((L.bodenFaktor(f) - 1) * 100) + ' %).</p>';
    if (stufeB < 5) {
      var preisB = L.BODEN_PREISE_CENT[stufeB - 1];
      html += '<button class="knopf sekundaer gross" data-boden-kaufen="1"' + (zustand.geldCent < preisB ? ' disabled' : '') + '>🌱 Boden auf Stufe ' + (stufeB + 1) + ' verbessern – ' + L.formatGeld(preisB) + '</button>';
    } else {
      html += '<p class="fussnote">✅ Bester Boden – Stufe 5 erreicht.</p>';
    }
  })();

  // v11: Warteschlange – ein wartendes Feld kann hier wieder herausgenommen werden
  var wqBlatt = L.feldInWarteschlange(zustand, f.id);
  if (wqBlatt && !aktionLaeuft) {
    html += '<p class="fussnote" style="margin-top:10px">⏳ <strong>Warteschlange:</strong> ' +
      (wqBlatt.typ === 'pfluegen'
        ? 'Dieses Feld wird automatisch gepflügt, sobald der Traktor einen Platz frei hat.'
        : 'Dieses Feld wird automatisch mit ' + L.PFLANZEN[wqBlatt.pflanze].emoji + ' <strong>' + L.PFLANZEN[wqBlatt.pflanze].name + '</strong> besät, sobald die Sämaschine frei ist. Die Saat-Kosten werden erst beim Start abgebucht.') +
      '</p>' +
      '<button class="knopf sekundaer gross" data-aktion="warteschlange-entfernen">⏳ Aus Warteschlange nehmen</button>';
  }
  // Bewässerung (für jedes eigene Feld, solange nicht vorhanden)
  if (!f.bewaessert) {
    html += '<button class="knopf sekundaer gross" data-aktion="bewaesserung">💧 Bewässerung kaufen – ' + L.formatGeld(L.BEWAESSERUNG_KOSTEN_CENT) + ' (+25 % Wachstumstempo, dauerhaft)</button>';
  } else {
    html += '<p class="fussnote">💧 Bewässerung vorhanden (+25 % Wachstumstempo).</p>';
  }
  // Gewächshaus (Welle 3, pro Feld, dauerhaft, nicht umkehrbar)
  if (!f.gewaechshaus) {
    html += '<button class="knopf sekundaer gross" data-aktion="gewaechshaus">🏠 Gewächshaus bauen – ' + L.formatGeld(L.GEWAECHSHAUS_PREIS_CENT) + ' (+30 % Wachstum, Wetter egal, dauerhaft)</button>';
  } else {
    html += '<p class="fussnote">🏠 Gewächshaus vorhanden (+30 % Wachstum, Wetter hat keinen Effekt).</p>';
  }
  // Apfelbaum (Welle 3): nur auf freiem Feld ohne laufende Aktion, max. 2 Bäume
  if (f.zustand === 'brach' && !aktionLaeuft) {
    if (L.baumAnzahl(zustand) < L.BAUM_MAX) {
      html += '<button class="knopf sekundaer gross" data-aktion="baum">🌳 Apfelbaum pflanzen – ' + L.formatGeld(L.BAUM_PREIS_CENT) + ' (dauerhaft: alle 15 Min. 6 Äpfel à ' + L.formatGeld(L.WAREN.aepfel.basisCent) + ')</button>';
    } else {
      html += '<p class="fussnote">🌳 Du hast schon ' + L.BAUM_MAX + ' Apfelbäume (Maximum erreicht).</p>';
    }
    // Weinreben (Runde 2): eigenes Limit (max. 2), zusätzlich zu den Bäumen möglich
    if (L.rebenAnzahl(zustand) < L.REBEN_MAX) {
      html += '<button class="knopf sekundaer gross" data-aktion="reben">🍇 Weinreben pflanzen – ' + L.formatGeld(L.REBEN_PREIS_CENT) + ' (dauerhaft: alle 20 Min. 5 Trauben à ' + L.formatGeld(L.WAREN.trauben.basisCent) + ')</button>';
    } else {
      html += '<p class="fussnote">🍇 Du hast schon ' + L.REBEN_MAX + ' Weinberge (Maximum erreicht).</p>';
    }
  }
  document.getElementById('blattInhalt').innerHTML = html;
}

/* ---------- v11: „Alles säen“-Blatt (Pflanzen-Auswahl + Bestätigung) ----------
   Nutzt dasselbe Blatt wie das Feld-Menü, aber mit eigenem Modus
   (allesSaeenModus statt offenesFeld). Schritt 1: Pflanze wählen (gleiche
   Liste wie beim Einzel-Säen, mit Level-Sperren und Rabatt-Preisen).
   Schritt 2: Bestätigung mit Felder-Anzahl, Gesamtkosten und Warte-Zahl –
   erst „Säen starten“ löst die Sammel-Aktion aus. */

function allesSaeenOeffnen() {
  offenesFeld = null;
  allesSaeenModus = { schritt: 'wahl' };
  document.getElementById('blattTitel').textContent = '🌱 Alles säen';
  allesSaeenRendern();
  document.getElementById('blattRuecken').classList.remove('versteckt');
}

function allesSaeenRendern() {
  if (!allesSaeenModus) return;
  var html = '';
  if (allesSaeenModus.schritt === 'wahl') {
    html += '<p>Wähle eine Pflanze – sie wird auf <strong>allen freien gepflügten Feldern</strong> gesät. Was die Sämaschine nicht sofort schafft, wartet in der Warteschlange und startet automatisch nach.</p>';
    if (zustand.funde && zustand.funde.naechstesSaenGratis) {
      html += '<p style="margin-top:8px">✨ <strong>Vogelscheuche aktiv:</strong> Das erste gestartete Feld ist <strong>gratis</strong> (Fund-Bonus)!</p>';
    }
    html += '<div class="pflanzen-liste" style="margin-top:10px">';
    var wochenPflanze = L.pflanzeDerWoche(Date.now());
    L.PFLANZEN_IDS.forEach(function (pid) {
      var p = L.PFLANZEN[pid];
      var info = L.allesSaeenInfo(zustand, pid);
      var saatKosten = L.saatKostenCent(zustand, pid); // Sämaschine Stufe 5: −25 % Präzisions-Saat
      var rabattAktiv = saatKosten < p.saatCent;
      var sperre = '';
      if (!info.ok) sperre = info.fehler;
      else if (info.felderAnzahl === 0) sperre = 'Keine freien gepflügten Felder';
      else if (info.bezahlbar === 0) sperre = 'Geld reicht für kein Feld';
      html += '<button class="pflanze-knopf" data-alles-saat="' + pid + '"' + (sperre ? ' disabled' : '') + '>' +
        '<span class="waren-emoji">' + p.emoji + '</span>' +
        '<span class="waren-info"><span class="waren-name">' + p.name + (pid === wochenPflanze ? ' ⭐' : '') + '</span><br>' +
        '<span class="waren-details">Saat ' + L.formatGeld(saatKosten) + (rabattAktiv ? ' (−25 % Präzisions-Saat)' : '') + ' · wächst ' + L.formatDauer(p.wachstumMs) + ' · Ertrag ' + p.ertrag + ' Stück' +
        (p.nachwuchsMs ? ' · 2. Ernte möglich' : '') + (pid === wochenPflanze ? ' · ⭐ Pflanze der Woche (+30 % Preis)' : '') + '</span></span>' +
        '<span class="waren-details">' + (sperre ? esc(sperre) : info.bezahlbar + ' von ' + info.felderAnzahl + ' Feldern · gesamt ' + L.formatGeld(info.gesamtKostenCent)) + '</span></button>';
    });
    html += '</div>';
  } else {
    var info2 = L.allesSaeenInfo(zustand, allesSaeenModus.pflanze);
    if (!info2.ok) {
      html += '<p>' + esc(info2.fehler) + '</p>';
    } else {
      var p2 = L.PFLANZEN[allesSaeenModus.pflanze];
      html += '<p>' + p2.emoji + ' <strong>' + p2.name + '</strong> auf allen freien gepflügten Feldern säen:</p>' +
        '<p style="margin-top:8px">· Felder, die besät werden: <strong>' + info2.bezahlbar + '</strong> von ' + info2.felderAnzahl + ' freien gepflügten Feldern<br>' +
        '· Saat-Kosten pro Feld: <strong>' + L.formatGeld(info2.kostenProFeldCent) + '</strong>' + (info2.gratisAktiv ? ' – das erste gestartete Feld ist <strong>gratis</strong> (Vogelscheuche ✨)' : '') + '<br>' +
        '· Gesamtkosten: <strong>' + L.formatGeld(info2.gesamtKostenCent) + '</strong><br>' +
        '· Startet sofort: <strong>' + info2.startetSofort + '</strong> · Warteschlange: <strong>' + info2.wartend + '</strong></p>' +
        (info2.bezahlbar < info2.felderAnzahl
          ? '<p style="color:var(--rot);margin-top:8px">⚠️ Geld reicht nur für ' + info2.bezahlbar + ' von ' + info2.felderAnzahl + ' Feldern – der Rest wird gar nicht erst eingereiht.</p>'
          : '') +
        '<p class="fussnote" style="margin-top:8px">Abgebucht wird pro Feld erst, wenn das Säen dort wirklich startet. Reicht das Geld bei einem wartenden Feld später nicht mehr, fliegt es mit einer Meldung aus der Warteschlange.</p>' +
        '<button class="knopf gross" data-alles-saat-start="' + allesSaeenModus.pflanze + '">🌱 Säen starten</button>' +
        '<button class="knopf sekundaer gross" data-alles-saat-zurueck="1">← Andere Pflanze wählen</button>';
    }
  }
  document.getElementById('blattInhalt').innerHTML = html;
}

/* ---------- Markt-Ansicht ---------- */

function preisKlasse(faktor) {
  if (faktor >= 1.15) return 'preis hoch';
  if (faktor <= 0.85) return 'preis tief';
  return 'preis';
}
function trendSymbol(t) { return t > 0 ? '▲' : (t < 0 ? '▼' : '•'); }

function marktRendern() {
  var jetzt = Date.now();
  var wochenPflanze = L.pflanzeDerWoche(jetzt);
  var mt = L.markttagInfo(jetzt);
  var info = '⭐ <strong>Pflanze der Woche: ' + L.PFLANZEN[wochenPflanze].name + '</strong> – +30 % Preis auf diese Ware.';
  if (mt.aktiv) info += '<br>🏪 <strong>Markttag läuft!</strong> Alle Preise +25 % – noch ' + sekundenText(mt.restMs) + '.';
  else info += '<br>🏪 Nächster Markttag in ' + L.formatDauer(mt.bisStartMs) + ' (30 Min. lang alle Preise +25 %).';
  if (L.erntefestAktiv(jetzt)) info += '<br>🎉 <strong>Erntefest-Woche!</strong> Dorf-Aufträge geben +100 % Bonus.';
  // v14: Forschungs-Handel + Generationen-Bonus ehrlich ausweisen
  var handelF = L.handelFaktor(zustand), genF = L.generationFaktor(zustand);
  if (handelF > 1 || genF > 1) {
    info += '<br>🔬💰 <strong>Deine Preis-Boni:</strong>' +
      (handelF > 1 ? ' Forschung „Handel“ +' + Math.round((handelF - 1) * 100) + ' %' : '') +
      (genF > 1 ? ' · Generationen-Bonus +' + Math.round((genF - 1) * 100) + ' %' : '') +
      ' – schon in allen Preisen eingerechnet.';
  }
  document.getElementById('marktInfo').innerHTML = info;

  // Steuerung (Sortierung & Filter) aus dem Spielstand übernehmen (Paket 6)
  var ansicht = zustand.marktAnsicht || { sortierung: 'standard', nurBestand: false };
  var sortEl = document.getElementById('marktSortierung');
  if (sortEl) sortEl.value = ansicht.sortierung;
  var filterEl = document.getElementById('marktNurBestand');
  if (filterEl) filterEl.checked = !!ansicht.nurBestand;

  // Einträge mit allen Werten für Sortierung/Filter/Top-Preis aufbereiten.
  // Der Bestand zählt seit Runde 3 über alle Qualitäten (Normal/Silber/Gold).
  var eintraege = [];
  L.PFLANZEN_IDS.forEach(function (pid) {
    var faktor = zustand.markt.faktoren[pid];
    var effFaktor = faktor * (pid === wochenPflanze ? L.WOCHEN_BONUS_FAKTOR : 1) * (mt.aktiv ? L.MARKTTAG_BONUS_FAKTOR : 1);
    eintraege.push({ id: pid, istPflanze: true, bestand: L.lagerGesamt(zustand, pid), preis: L.marktPreisCent(zustand, pid, jetzt), effFaktor: effFaktor });
  });
  L.WAREN_IDS.forEach(function (wid) {
    eintraege.push({ id: wid, istPflanze: false, bestand: L.lagerGesamt(zustand, wid), preis: L.marktPreisCent(zustand, wid, jetzt), effFaktor: zustand.markt.faktoren[wid] });
  });
  if (ansicht.nurBestand) eintraege = eintraege.filter(function (e) { return e.bestand > 0; });
  if (ansicht.sortierung === 'trend') eintraege.sort(function (a, b) { return b.effFaktor - a.effFaktor; });
  else if (ansicht.sortierung === 'bestand') eintraege.sort(function (a, b) { return b.bestand - a.bestand; });
  else if (ansicht.sortierung === 'wert') eintraege.sort(function (a, b) { return (b.bestand * b.preis) - (a.bestand * a.preis); });

  var herkunft = { honig: 'Tier-Produkt', eier: 'Tier-Produkt', mehl: 'aus der Mühle', oel: 'aus der Ölpresse', aepfel: 'vom Obstbaum', brot: 'aus der Bäckerei', marmelade: 'aus dem Marmeladen-Kocher', trauben: 'von den Weinreben' };
  var html = '';
  eintraege.forEach(function (e) {
    var w = e.istPflanze ? L.PFLANZEN[e.id] : L.WAREN[e.id];
    var topPreis = e.effFaktor >= 1.4; // ⭐ Top-Preis ab 140 % des Basispreises
    var details;
    if (e.istPflanze) {
      var boni = '';
      if (e.id === wochenPflanze) boni += ' · ⭐ Woche +30 %';
      if (mt.aktiv) boni += ' · 🏪 Markttag +25 %';
      details = 'Im Silo: <span data-bestand="' + e.id + '">' + e.bestand + '</span> Stück · Basispreis ' + L.formatGeld(w.basisCent) + boni;
    } else {
      details = 'Im Silo: <span data-bestand="' + e.id + '">' + e.bestand + '</span> Stück · Basispreis ' + L.formatGeld(w.basisCent) + ' · ' + (herkunft[e.id] || 'Extra-Ware') + ' (keine Wochen-/Markttag-Boni)';
    }
    if (topPreis) details += ' · <strong class="top-preis">⭐ Top-Preis!</strong>';
    // Qualitäts-Bestände (Runde 3, Paket 2): Chips + eigene Verkaufs-Knöpfe
    var qualitaetHtml = '';
    if (L.istRohware(e.id)) {
      var bNormal = zustand.lager[e.id] || 0;
      var bSilber = L.qualitaetBestand(zustand, e.id, 'silber');
      var bGold = L.qualitaetBestand(zustand, e.id, 'gold');
      if (bSilber > 0 || bGold > 0) {
        qualitaetHtml = '<div class="qualitaet-zeile">' +
          '<span class="qualitaet-chip">Normal: ' + bNormal + '</span>' +
          (bSilber > 0 ? '<span class="qualitaet-chip silber">🥈 Silber: ' + bSilber + ' (×1,5)</span>' : '') +
          (bGold > 0 ? '<span class="qualitaet-chip gold">🥇 Gold: ' + bGold + ' (×2,0)</span>' : '') +
          '</div>' +
          '<div class="verkauf-reihe">' +
          (bSilber > 0 ? '<button class="knopf sekundaer" data-verkauf-qualitaet="silber" data-ware="' + e.id + '">🥈 Silber alles (' + bSilber + ')</button>' : '') +
          (bGold > 0 ? '<button class="knopf sekundaer" data-verkauf-qualitaet="gold" data-ware="' + e.id + '">🥇 Gold alles (' + bGold + ')</button>' : '') +
          '</div>';
      }
    }
    html += '<div class="karte"><div class="waren-zeile">' +
      '<span class="waren-emoji">' + w.emoji + '</span>' +
      '<span class="waren-info"><span class="waren-name">' + w.name + (e.istPflanze && e.id === wochenPflanze ? ' ⭐' : '') + (topPreis ? ' ⭐' : '') + '</span><br>' +
      '<span class="waren-details">' + details + '</span></span>' +
      '<span class="' + preisKlasse(e.effFaktor) + '"><span data-preis="' + e.id + '">' + L.formatGeld(e.preis) + '</span> <span class="trend">' + trendSymbol(zustand.markt.trends[e.id]) + '</span></span></div>' +
      qualitaetHtml +
      // v14 (Paket 3): Auto-Verkauf-Schwelle je Ware (nur Normal-Qualität)
      '<div class="verkauf-reihe"><label class="waren-details" for="auto-verkauf-' + e.id + '">🤖 Auto-Verkauf:</label>' +
      '<select class="auswahl" id="auto-verkauf-' + e.id + '" data-auto-verkauf="' + e.id + '">' +
      [0, 1.1, 1.3, 1.5].map(function (schwelle) {
        var aktivSchwelle = (zustand.autoVerkauf && zustand.autoVerkauf[e.id]) || 0;
        return '<option value="' + schwelle + '"' + (aktivSchwelle === schwelle ? ' selected' : '') + '>' +
          (schwelle === 0 ? 'Aus' : 'ab ' + Math.round(schwelle * 100) + ' % des Basispreises') + '</option>';
      }).join('') +
      '</select></div>' +
      '<div class="verkauf-reihe">' +
      '<input class="menge-eingabe" type="number" min="1" inputmode="numeric" placeholder="Menge" id="menge-' + e.id + '">' +
      '<button class="knopf" data-verkauf="' + e.id + '"' + ((zustand.lager[e.id] || 0) <= 0 ? ' disabled' : '') + '>Verkaufen</button>' +
      '<button class="knopf sekundaer" data-verkauf-alles="' + e.id + '"' + (e.bestand <= 0 ? ' disabled' : '') + '>Alles (' + e.bestand + ')</button>' +
      '</div></div>';
  });
  if (!eintraege.length) html = '<div class="karte"><p>Keine Waren mit Bestand – der Filter „Nur Waren mit Bestand“ ist aktiv und dein Silo ist leer.</p></div>';
  document.getElementById('marktListe').innerHTML = html;
  document.getElementById('allesVerkaufenKnopf').disabled = L.siloBestand(zustand) <= 0;
  kalleRendern();
}

// Händler Kalle (Runde 3, Paket 9): Karte oben im Markt – mittwochs/samstags.
function kalleRendern() {
  var el = document.getElementById('kalleKarte');
  if (!el) return;
  var jetzt = Date.now();
  var info = L.kalleInfo(zustand, jetzt);
  if (!info.da) {
    el.innerHTML = '<div class="karte kalle-karte"><div class="karte-titel">🧙 Wandernder Händler Kalle</div>' +
      '<p>Kalle kommt <strong>mittwochs und samstags</strong> an deinen Hof. Dann kauft er eine Ware zum Festpreis von <strong>200 % des Basispreises</strong> (max. 30 Stück) und verkauft Kompost (40 €) und Wunderdünger (60 €).</p></div>';
    return;
  }
  var w = L.wareInfo(info.ware);
  var bestand = L.lagerGesamt(zustand, info.ware);
  el.innerHTML = '<div class="karte kalle-karte"><div class="karte-titel">🧙 Händler Kalle ist da! <span class="abzeichen gruen">nur heute</span></div>' +
    '<p>Kalle kauft heute <strong>' + w.emoji + ' ' + w.name + '</strong> zum Festpreis <strong>' + L.formatGeld(info.preisCent) + ' pro Stück</strong> (200 % des Basispreises, unabhängig vom Marktpreis). Noch <strong>' + info.restVerkauf + ' von ' + info.maxStueck + ' Stück</strong> · Du hast ' + bestand + ' Stück im Silo (alle Qualitäten zählen, verkauft wird zuerst Normal).</p>' +
    '<div class="verkauf-reihe">' +
    '<input class="menge-eingabe" type="number" min="1" inputmode="numeric" placeholder="Menge" id="menge-kalle">' +
    '<button class="knopf" data-kalle-verkauf="1"' + (bestand <= 0 || info.restVerkauf <= 0 ? ' disabled' : '') + '>An Kalle verkaufen</button>' +
    '</div>' +
    '<div class="verkauf-reihe">' +
    '<button class="knopf sekundaer" data-kalle-kompost="1"' + (info.kompostRest <= 0 || zustand.geldCent < info.kompostPreisCent ? ' disabled' : '') + '>♻️ 1× Kompost kaufen – ' + L.formatGeld(info.kompostPreisCent) + ' (noch ' + info.kompostRest + ')</button>' +
    '<button class="knopf sekundaer" data-kalle-wunder="1"' + (info.wunderRest <= 0 || zustand.geldCent < info.wunderPreisCent ? ' disabled' : '') + '>✨ 1× Wunderdünger kaufen – ' + L.formatGeld(info.wunderPreisCent) + ' (noch ' + info.wunderRest + ')</button>' +
    '</div>' +
    '<p class="fussnote">Wunderdünger düngt ein Feld im Feld-Menü (+50 % Ertrag und +10 Prozentpunkte Gold-Chance für diese Ernte). Du hast aktuell ' + ((zustand.funde && zustand.funde.wunderduenger) || 0) + '× Wunderdünger und ' + ((zustand.kompost && zustand.kompost.lager) || 0) + '× Kompost.</p></div>';
}

function marktPreiseAktualisieren() {
  var jetzt = Date.now();
  L.ALLE_WAREN_IDS.forEach(function (pid) {
    var preisEl = document.querySelector('[data-preis="' + pid + '"]');
    if (preisEl) preisEl.textContent = L.formatGeld(L.marktPreisCent(zustand, pid, jetzt));
    var bestandEl = document.querySelector('[data-bestand="' + pid + '"]');
    if (bestandEl) bestandEl.textContent = L.lagerGesamt(zustand, pid);
  });
}

/* ---------- Aufträge-Ansicht ---------- */

var letzteAuftragSignatur = '';
var letzteZielSignatur = '';

function auftragSignatur() {
  return zustand.auftraege.map(function (a) {
    var bestand = L.lagerGesamt(zustand, a.pflanze);
    return a.id + ':' + (bestand >= a.menge ? 1 : 0);
  }).join('|');
}

function zielSignatur() {
  if (!zustand.ziele) return '';
  return (zustand.ziele.woche || '') + '|' + zustand.ziele.liste.map(function (z) {
    return z.fortschritt + (z.erledigt ? 'x' : '');
  }).join(',');
}

function auftragKarteHtml(a, jetzt) {
  var p = L.PFLANZEN[a.pflanze];
  var bestand = L.lagerGesamt(zustand, a.pflanze); // Aufträge zählen alle Qualitäten zusammen (Runde 3)
  var b = L.auftragBelohnung(zustand, a, jetzt);
  var restMs = Math.max(0, a.ablaufAm - jetzt);
  var lieferbar = bestand >= a.menge;
  return '<div class="karte">' +
    '<div class="waren-zeile">' +
    '<span class="waren-emoji">' + p.emoji + '</span>' +
    '<span class="waren-info"><span class="waren-name">' + esc(a.auftraggeber) + '</span><br>' +
    '<span class="waren-details">Will <strong>' + a.menge + ' × ' + p.name + '</strong> · Im Silo: <span data-auftrag-bestand="' + a.id + '">' + bestand + '</span> Stück</span></span>' +
    '<span class="preis">' + L.formatGeld(b.belohnungCent) + '</span></div>' +
    '<p class="waren-details" style="margin-top:6px">Belohnung: Warenwert ' + L.formatGeld(b.warenwertCent) + ' + ' + b.bonusProzent + ' % Bonus (' + L.formatGeld(b.bonusCent) + ')' + (b.festAktiv ? ' 🎉 Erntefest!' : '') + ' + ' + b.xp + ' XP · ' +
    '⏳ Noch <span data-auftrag-zeit="' + a.id + '">' + sekundenText(restMs) + '</span> Zeit</p>' +
    '<div class="verkauf-reihe">' +
    '<button class="knopf" data-liefern="' + a.id + '"' + (lieferbar ? '' : ' disabled') + '>Liefern (' + a.menge + ' Stück)</button>' +
    '<button class="knopf sekundaer" data-ablehnen="' + a.id + '">Ablehnen</button>' +
    '</div></div>';
}

function zieleRendern() {
  var el = document.getElementById('zielListe');
  if (!el) return;
  if (!zustand.ziele || !zustand.ziele.liste.length) {
    el.innerHTML = '<div class="karte"><p>Gerade keine Wochen-Ziele da – am Montag kommen neue.</p></div>';
  } else {
    el.innerHTML = zustand.ziele.liste.map(function (z) {
      var prozent = Math.min(100, Math.floor(z.fortschritt / z.ziel * 100));
      var fortschrittText = z.einheit === 'cent'
        ? L.formatGeld(z.fortschritt) + ' / ' + L.formatGeld(z.ziel)
        : z.fortschritt + ' / ' + z.ziel + ' Stück';
      return '<div class="karte">' +
        '<div class="waren-zeile">' +
        '<span class="waren-emoji">' + (z.erledigt ? '✅' : '🎯') + '</span>' +
        '<span class="waren-info"><span class="waren-name">' + esc(z.text) + '</span><br>' +
        '<span class="waren-details">Belohnung: ' + L.formatGeld(z.belohnungCent) + ' + ' + z.xp + ' XP</span></span>' +
        '<span class="preis">' + (z.erledigt ? 'Erledigt' : prozent + ' %') + '</span></div>' +
        '<div class="fortschritt"><div style="width:' + prozent + '%"></div></div>' +
        '<p class="waren-details" style="margin-top:6px">' + (z.erledigt ? '✅ Ausgezahlt – gut gemacht!' : 'Fortschritt: ' + fortschrittText) + '</p></div>';
    }).join('');
  }
  letzteZielSignatur = zielSignatur();
}

function auftraegeRendern() {
  var jetzt = Date.now();
  var liste = document.getElementById('auftragListe');
  if (!zustand.auftraege.length) {
    liste.innerHTML = '<div class="karte"><p>Gerade keine Aufträge da – gleich kommen neue aus dem Dorf.</p></div>';
  } else {
    liste.innerHTML = zustand.auftraege.map(function (a) { return auftragKarteHtml(a, jetzt); }).join('');
  }
  letzteAuftragSignatur = auftragSignatur();
  zieleRendern();
}

// Nur Countdowns + Bestände nachziehen (kein Neuaufbau → keine verlorenen Taps)
function auftraegeAktualisieren() {
  var jetzt = Date.now();
  zustand.auftraege.forEach(function (a) {
    var zeit = document.querySelector('[data-auftrag-zeit="' + a.id + '"]');
    if (zeit) zeit.textContent = sekundenText(Math.max(0, a.ablaufAm - jetzt));
    var bestandEl = document.querySelector('[data-auftrag-bestand="' + a.id + '"]');
    if (bestandEl) bestandEl.textContent = L.lagerGesamt(zustand, a.pflanze);
  });
}

/* ---------- Verarbeitungs-Ansicht (Welle 3: Mühle & Ölpresse) ---------- */

var letzteVerarbeitungSignatur = '';
var letzteBetriebeSignatur = ''; // v15

function vAuto(gid) { var v = zustand.verarbeitung && zustand.verarbeitung[gid]; return v && v.auto ? 1 : 0; }

function verarbeitungSignatur() {
  var jetzt = Date.now();
  return Object.keys(L.VERARBEITUNG).map(function (gid) {
    var g = L.VERARBEITUNG[gid];
    var st = L.verarbeitungStatus(zustand, gid, jetzt).zustand;
    return [gid, st, zustand.lager[g.von] || 0, zustand.lager[g.zu] || 0,
      (zustand.lager[g.von] || 0) >= g.vonMenge ? 1 : 0,
      L.siloFrei(zustand) >= g.zuMenge ? 1 : 0,
      L.levelFuerXp(zustand.xp).level >= g.level ? 1 : 0,
      zustand.geldCent >= g.preisCent ? 1 : 0,
      // v14: Stufe, Auto-Schalter und zweiter Lauf gehören in die Signatur
      L.verarbeitungStufe(zustand, gid), vAuto(gid), L.verarbeitungStatus(zustand, gid, jetzt).fertigAnzahl || 0].join(':');
  }).join('|');
}

function verarbeitungKarteHtml(gid) {
  var g = L.VERARBEITUNG[gid];
  var v = zustand.verarbeitung[gid];
  var jetzt = Date.now();
  var vonWare = L.wareInfo(g.von);
  var zuWare = L.WAREN[g.zu];
  var stufeV = L.verarbeitungStufe(zustand, gid);
  var rezept = g.vonMenge + ' × ' + vonWare.emoji + ' ' + vonWare.name + ' → ' + g.zuMenge + ' × ' + zuWare.emoji + ' ' + zuWare.name +
    ' · Dauer ' + L.formatDauer(L.verarbeitungDauerMs(zustand, gid)) + ' · ' + zuWare.name + ' verkauft sich für ' + L.formatGeld(zuWare.basisCent) + '/Stück (Basispreis)';
  var html = '<div class="karte"><div class="karte-titel">' + g.emoji + ' ' + g.name;
  if (!v.gekauft) {
    var lvl = L.levelFuerXp(zustand.xp).level;
    html += ' <span class="abzeichen">ab Level ' + g.level + '</span></div>' +
      '<p>Veredle deine Ernte: <strong>' + rezept + '</strong>. Die Verarbeitung läuft als Timer – auch wenn die App zu ist (bis 8 Stunden). Fertige Ware holst du hier ins Silo ab.</p>' +
      '<button class="knopf gross" data-gebaeude-kaufen="' + gid + '"' + (lvl < g.level || zustand.geldCent < g.preisCent ? ' disabled' : '') + '>' +
      g.name + ' bauen – ' + L.formatGeld(g.preisCent) + (lvl < g.level ? ' (ab Level ' + g.level + ')' : '') + '</button></div>';
    return html;
  }
  html += ' <span class="abzeichen gruen">gehört dir</span> <span class="abzeichen">Stufe ' + stufeV + ' / 3</span></div><p>' + rezept + '</p>';
  // v14 (Paket 7): Ausbau-Knopf + (Paket 3) Auto-Verarbeitung-Schalter
  if (stufeV < 3) {
    var preisAusbau = L.gebaeudeAusbauPreis(g.preisCent, stufeV + 1);
    html += '<button class="knopf sekundaer gross" data-gebaeude-ausbau="' + gid + '"' + (zustand.geldCent < preisAusbau ? ' disabled' : '') + '>' +
      '⬆️ Auf Stufe ' + (stufeV + 1) + ' ausbauen – ' + L.formatGeld(preisAusbau) +
      (stufeV === 1 ? ' (−30 % Laufzeit)' : ' (zweiter paralleler Lauf)') + '</button>';
  } else {
    html += '<p class="fussnote">✅ Maximal ausgebaut: −30 % Laufzeit und zwei parallele Läufe.</p>';
  }
  html += '<button class="knopf sekundaer gross" data-auto-verarbeitung="' + gid + '">' +
    (v.auto ? '🤖 Auto-Verarbeitung: AN (1 € Strom je Lauf) – ausschalten' : '🤖 Auto-Verarbeitung: AUS – einschalten') + '</button>' +
    '<p class="fussnote">Auto-Verarbeitung startet von selbst einen neuen Lauf, sobald der vorige abgeholt ist und genug Ausgangs-Ware da ist (Normal zuerst). Abholen bleibt Handarbeit oder Lisas Job.</p>';
  var st = L.verarbeitungStatus(zustand, gid, jetzt);
  if (st.zustand === 'frei') {
    var bestandVon = zustand.lager[g.von] || 0;
    html += '<p style="margin-top:8px">Im Silo: <strong>' + bestandVon + ' × ' + vonWare.name + '</strong> · ' + (zustand.lager[g.zu] || 0) + ' × ' + zuWare.name + '</p>' +
      '<button class="knopf gross" data-verarbeitung-starten="' + gid + '"' + (bestandVon < g.vonMenge ? ' disabled' : '') + '>' +
      'Verarbeitung starten (' + g.vonMenge + ' × ' + vonWare.name + ' → ' + g.zuMenge + ' × ' + zuWare.name + ')</button>' +
      (bestandVon < g.vonMenge ? '<p class="fussnote" style="margin-top:6px">Du brauchst erst ' + g.vonMenge + ' × ' + vonWare.name + ' im Silo.</p>' : '');
  } else if (st.zustand === 'laeuft') {
    var gesamtDauer = L.verarbeitungDauerMs(zustand, gid);
    var gelaufen = gesamtDauer - st.restMs;
    var prozent = Math.min(100, Math.floor(gelaufen / gesamtDauer * 100));
    html += '<p style="margin-top:8px">⚙️ Die ' + g.name + ' arbeitet … fertig in <span data-v-zeit="' + gid + '">' + sekundenText(st.restMs) + '</span></p>' +
      '<div class="fortschritt"><div data-v-balken="' + gid + '" style="width:' + prozent + '%"></div></div>' +
      '<p class="fussnote" style="margin-top:6px">' + (st.laeufe > 1 ? 'Es laufen gerade ' + st.laeufe + ' Verarbeitungen parallel (Stufe 3).' : (stufeV >= 3 ? 'Ab Stufe 3 sind zwei parallele Läufe möglich.' : 'Nur eine Verarbeitung pro Gebäude – danach hier abholen.')) + '</p>';
  } else if (st.zustand === 'fertig') {
    var frei = L.siloFrei(zustand);
    html += '<p style="margin-top:8px">✅ <strong>Fertig!</strong> ' + ((st.fertigAnzahl || 1) * g.zuMenge) + ' × ' + zuWare.emoji + ' ' + zuWare.name + ' warten auf die Abholung' + ((st.fertigAnzahl || 1) > 1 ? ' (' + st.fertigAnzahl + ' Läufe – je einmal abholen)' : '') + '.</p>' +
      '<button class="knopf gross" data-verarbeitung-abholen="' + gid + '"' + (frei < g.zuMenge ? ' disabled' : '') + '>' +
      zuWare.name + ' ins Silo abholen (' + g.zuMenge + ' Stück)</button>' +
      (frei < g.zuMenge ? '<p style="color:var(--rot); margin-top:6px">⚠️ Das Silo ist zu voll dafür. Verkaufe erst Ware oder baue das Silo aus.</p>' : '');
  }
  html += '</div>';
  return html;
}

function verarbeitungRendern() {
  document.getElementById('verarbeitungListe').innerHTML =
    Object.keys(L.VERARBEITUNG).map(function (gid) { return verarbeitungKarteHtml(gid); }).join('');
  letzteVerarbeitungSignatur = verarbeitungSignatur();
}

// Nur Countdowns + Fortschrittsbalken nachziehen (kein Neuaufbau → keine verlorenen Taps)
function verarbeitungAktualisieren() {
  var jetzt = Date.now();
  Object.keys(L.VERARBEITUNG).forEach(function (gid) {
    var st = L.verarbeitungStatus(zustand, gid, jetzt);
    if (st.zustand !== 'laeuft') return;
    var zeit = document.querySelector('[data-v-zeit="' + gid + '"]');
    if (zeit) zeit.textContent = sekundenText(st.restMs);
    var balken = document.querySelector('[data-v-balken="' + gid + '"]');
    if (balken) balken.style.width = Math.min(100, Math.floor((L.verarbeitungDauerMs(zustand, gid) - st.restMs) / L.verarbeitungDauerMs(zustand, gid) * 100)) + '%';
  });
}

/* ---------- v15: Hof-Betriebe (Adventure Capitalist als Bauern-Spiel) ----------
   Eigene Ansicht: 8 Linien mit Zyklus-Balken, Kauf-Mengen-Umschalter,
   Leitern und dem Betriebs-Shop (11 Upgrades). Die Logik sitzt komplett in
   logik.js (betriebInfo/betriebKaufen/…); hier wird nur dargestellt. */

function betriebeSignatur() {
  var b = L.betriebeSicher(zustand);
  var teile = [L.levelFuerXp(zustand.xp).level, b.kaufMenge, zustand.generation || 0];
  L.BETRIEBE_IDS.forEach(function (id) {
    var info = L.betriebInfo(zustand, id, Date.now());
    if (!info) { teile.push(id + ':x'); return; }
    teile.push([id, info.frei ? 1 : 0, info.anlagen, info.leiter ? 1 : 0, info.laeuft ? 1 : 0,
      zustand.geldCent >= info.naechsterPreisCent ? 1 : 0,
      info.leiter || zustand.geldCent >= info.leiterPreisCent ? 1 : 0,
      info.maxAnzahl > 0 ? 1 : 0].join(':'));
  });
  L.betriebUpgradeListe().forEach(function (d) {
    var gekauft = L.betriebUpgradeGekauft(zustand, d.id);
    var sperre = d.level ? (L.levelFuerXp(zustand.xp).level < d.level) : (L.betriebZustand(zustand, d.linie).anlagen < d.anlagenMin);
    teile.push(d.id + (gekauft ? ':g' : (sperre ? ':s' : (zustand.geldCent >= d.preisCent ? ':k' : ':w'))));
  });
  return teile.join('|');
}

// Oberer Bereich der Ansicht: Kauf-Mengen-Umschalter + Betriebs-Shop.
function betriebShopHtml() {
  var b = L.betriebeSicher(zustand);
  var lvl = L.levelFuerXp(zustand.xp).level;
  var html = '<div class="karte"><div class="karte-titel">🛒 Betriebs-Shop</div>' +
    '<p class="fussnote">Kauf-Menge für alle Linien (wie viele Anlagen ein Tipp kauft):</p>' +
    '<div class="knopf-reihe">' +
    '<button class="knopf' + (b.kaufMenge === 1 ? '' : ' sekundaer') + '" data-kaufmenge="1">×1</button>' +
    '<button class="knopf' + (b.kaufMenge === 10 ? '' : ' sekundaer') + '" data-kaufmenge="10">×10</button>' +
    '<button class="knopf' + (b.kaufMenge === 'max' ? '' : ' sekundaer') + '" data-kaufmenge="max">Max</button>' +
    '</div>' +
    '<p class="fussnote">Einmalige Upgrades für deine Betriebe – gekauft bleibt gekauft (bis zur Hof-Übergabe):</p>';
  L.betriebUpgradeListe().forEach(function (d) {
    var gekauft = L.betriebUpgradeGekauft(zustand, d.id);
    var sperreText = '';
    if (!gekauft) {
      if (d.level && lvl < d.level) sperreText = '🔒 ab Level ' + d.level;
      else if (d.linie && L.betriebZustand(zustand, d.linie).anlagen < d.anlagenMin) sperreText = '🔒 braucht ' + d.anlagenMin + ' Anlagen im ' + L.BETRIEBE[d.linie].name;
    }
    html += '<div class="waren-zeile"><div class="waren-info">' +
      '<div class="waren-name">' + d.emoji + ' ' + esc(d.name) + (gekauft ? ' <span class="abzeichen gruen">✅ Gekauft</span>' : '') + '</div>' +
      '<div class="waren-details">' + esc(d.text) + '</div></div>' +
      (gekauft ? '' : (sperreText ? '<span class="fussnote">' + sperreText + '</span>'
        : '<button class="knopf" data-betrieb-upgrade="' + d.id + '"' + (zustand.geldCent < d.preisCent ? ' disabled' : '') + '>' + L.formatGeld(d.preisCent) + '</button>')) +
      '</div>';
  });
  html += '</div>';
  return html;
}

function betriebKarteHtml(id, jetzt) {
  var info = L.betriebInfo(zustand, id, jetzt);
  if (!info) return '';
  var def = info.def;
  if (!info.frei) {
    return '<div class="karte gesperrt"><div class="waren-zeile"><div class="waren-info"><span class="karte-titel">' + def.emoji + ' ' + esc(def.name) + '</span></div><span class="abzeichen">🔒 Level ' + def.level + '</span></div>' +
      '<p>Schaltet frei ab <strong>Level ' + def.level + '</strong>. Zyklus: ' + sekundenText(def.zyklusMs) + ' · Basis-Ertrag ' + L.formatGeld(def.basisErtragCent) + ' je Anlage.</p>' +
      '<p class="fussnote">' + esc(L.FREISCHALT_KETTEN.betriebe || '') + '</p></div>';
  }
  var html = '<div class="karte"><div class="waren-zeile"><div class="waren-info"><span class="karte-titel">' + def.emoji + ' ' + esc(def.name) + '</span></div>' +
    '<span class="betrieb-zahl">' + info.anlagen + '</span></div>' +
    '<p class="fussnote">Anlagen · Ertrag <strong>+' + L.formatGeld(info.ertragProZyklusCent) + ' / Zyklus</strong> · Dauer ' + sekundenText(info.dauerMs) +
    (info.meilensteinErtrag > 1 || info.meilensteinTempo > 1 ? ' · <span class="abzeichen gold">🎖️ ×' + info.meilensteinErtrag + ' Ertrag · ×' + info.meilensteinTempo + ' Tempo</span>' : '') + '</p>';
  // Zyklus-Bereich
  if (info.anlagen <= 0) {
    html += '<p>Noch keine Anlage – kaufe unten deine erste Anlage, dann kann der Betrieb arbeiten.</p>';
  } else if (info.leiter) {
    html += '<div class="fortschritt"><div data-b-balken="' + id + '" style="width:' + info.fortschrittProzent + '%"></div></div>' +
      '<p class="fussnote">' + def.leiterEmoji + ' ' + esc(def.leiterName) + ' leitet diesen Betrieb – <strong>läuft automatisch</strong> ✅ · <span data-b-zeit="' + id + '">noch ' + sekundenText(info.restMs) + '</span></p>';
  } else if (info.laeuft) {
    html += '<div class="fortschritt"><div data-b-balken="' + id + '" style="width:' + info.fortschrittProzent + '%"></div></div>' +
      '<p class="fussnote">⏳ Zyklus läuft – <span data-b-zeit="' + id + '">noch ' + sekundenText(info.restMs) + '</span>, dann gibt es +' + L.formatGeld(info.ertragProZyklusCent) + '.</p>';
  } else {
    html += '<button class="knopf gross" data-betrieb-starten="' + id + '">▶ Zyklus starten (+' + L.formatGeld(info.ertragProZyklusCent) + ')</button>' +
      '<p class="fussnote">Ohne Leiter wartet die Linie auf deinen Tipp. Mit Leiter läuft sie von selbst.</p>';
  }
  // Meilenstein-Fortschritt (Mini-Balken zum nächsten Meilenstein)
  if (info.naechsterMeilenstein) {
    var ms = info.naechsterMeilenstein;
    var vorher = 0;
    L.BETRIEB_MEILENSTEINE.forEach(function (m) { if (m.schwelle < ms.schwelle) vorher = m.schwelle; });
    var anteil = Math.min(100, Math.floor((info.anlagen - vorher) / (ms.schwelle - vorher) * 100));
    html += '<div class="fortschritt mini"><div style="width:' + anteil + '%"></div></div>' +
      '<p class="fussnote">🎖️ Noch ' + ms.fehlt + ' Anlagen bis ' + (ms.art === 'ertrag' ? 'Ertrag ×2' : 'Tempo ×2') + ' (bei ' + ms.schwelle + ' Anlagen)</p>';
  } else if (info.anlagen > 0) {
    html += '<p class="fussnote">🎖️ Alle Meilensteine erreicht: Ertrag ×4 · Tempo ×4</p>';
  }
  // Kauf-Knopf (Menge folgt dem Umschalter oben)
  var b = L.betriebeSicher(zustand);
  var kaufText, kaufPreis, kaufAus;
  if (b.kaufMenge === 'max') { kaufText = 'Max Anlagen kaufen (' + info.maxAnzahl + ')'; kaufPreis = info.maxPreisCent; kaufAus = info.maxAnzahl < 1; }
  else if (b.kaufMenge === 10) { kaufText = '+10 Anlagen'; kaufPreis = info.preis10Cent; kaufAus = zustand.geldCent < info.naechsterPreisCent; }
  else { kaufText = '+1 Anlage'; kaufPreis = info.naechsterPreisCent; kaufAus = zustand.geldCent < kaufPreis; }
  html += '<div class="knopf-reihe"><button class="knopf" data-betrieb-kaufen="' + id + '"' + (kaufAus ? ' disabled' : '') + '>' + kaufText + ' – ' + L.formatGeld(kaufPreis) + '</button></div>';
  // Leiter-Bereich
  if (!info.leiter) {
    html += '<div class="waren-zeile"><div class="waren-info">' +
      '<div class="waren-name">' + def.leiterEmoji + ' ' + esc(def.leiterName) + '</div>' +
      '<div class="waren-details">Leitet den Betrieb: Zyklen starten automatisch – auch offline.</div></div>' +
      '<button class="knopf sekundaer" data-leiter-kaufen="' + id + '"' + (zustand.geldCent < info.leiterPreisCent ? ' disabled' : '') + '>Leiter einstellen – ' + L.formatGeld(info.leiterPreisCent) + '</button></div>';
  }
  html += '</div>';
  return html;
}

function betriebeRendern() {
  var el = document.getElementById('betriebInhalt');
  if (!el) return;
  var jetzt = Date.now();
  var lvl = L.levelFuerXp(zustand.xp).level;
  if (!L.betriebeFreigeschaltet(zustand)) {
    el.innerHTML = '<div class="karte gesperrt"><div class="waren-zeile"><div class="waren-info"><span class="karte-titel">🔒 Hof-Betriebe</span></div><span class="abzeichen">ab Level ' + L.BETRIEBE_LEVEL + '</span></div>' +
      '<p>Die Hof-Betriebe schalten ab <strong>Level ' + L.BETRIEBE_LEVEL + '</strong> frei (aktuell: Level ' + lvl + '). Dann produzieren 8 Linien in Zyklen direkt Geld – mit Leitern sogar vollautomatisch.</p>' +
      '<p class="fussnote">' + L.BETRIEBE_IDS.map(function (id) { var d = L.BETRIEBE[id]; return d.emoji + ' ' + esc(d.name) + ' (Level ' + d.level + ')'; }).join(' · ') + '</p></div>';
    letzteBetriebeSignatur = betriebeSignatur();
    return;
  }
  var html = betriebShopHtml();
  L.BETRIEBE_IDS.forEach(function (id) { html += betriebKarteHtml(id, jetzt); });
  el.innerHTML = html;
  letzteBetriebeSignatur = betriebeSignatur();
}

// Nur Balken + Restzeiten nachziehen (ohne Neuaufbau) – wie bei der Verarbeitung.
function betriebeAktualisieren() {
  var jetzt = Date.now();
  document.querySelectorAll('#betriebInhalt [data-b-balken]').forEach(function (el) {
    var id = el.getAttribute('data-b-balken');
    var info = L.betriebInfo(zustand, id, jetzt);
    if (!info || !info.laeuft) return;
    el.style.width = info.fortschrittProzent + '%';
    var zeitEl = document.querySelector('#betriebInhalt [data-b-zeit="' + id + '"]');
    if (zeitEl) zeitEl.textContent = 'noch ' + sekundenText(info.restMs);
  });
}

/* ---------- Maschinen-Ansicht ---------- */

function maschinenRendern() {
  var beschreibungen = {
    traktor: function (st) {
      // v14 (Paket 8): Frontlader zählt zentral über L.pfluegenParallel dazu
      var bonus = (zustand.geraete && zustand.geraete.frontlader) ? ' (inkl. Frontlader +1)' : '';
      return 'Pflügen: ' + sekundenText(st.pfluegenMs) + ' pro Feld · ' + L.pfluegenParallel(zustand) + ' Feld(er) gleichzeitig' + bonus;
    },
    saemaschine: function (st) {
      return 'Säen: ' + sekundenText(st.saeenMs) + ' pro Feld' +
        (st.autoNachsaat ? ' · sät nach der Ernte automatisch nach' : '') +
        (st.saatRabatt > 0 ? ' · 🎯 Präzisions-Saat: Saatgut −' + Math.round(st.saatRabatt * 100) + ' %' : '');
    },
    maehdrescher: function (st) {
      // v14 (Paket 8): Schneidwerk zählt zentral über L.erntenParallel dazu
      var bonusE = (zustand.geraete && zustand.geraete.schneidwerk) ? ' · inkl. Schneidwerk: ' + L.erntenParallel(zustand) + ' Felder parallel' : '';
      return 'Ernten: ' + sekundenText(st.erntenMs) + ' pro Feld · Ernteverlust ' + Math.round(st.verlust * 100) + ' %' +
        (st.ertragBonus > 0 ? ' · 🎯 Präzisions-Ernte: +' + Math.round(st.ertragBonus * 100) + ' % Ertrag' : '') + bonusE;
    }
  };
  // Vergleich „alt → neu" für die Vorschau auf die nächste Stufe
  var vergleiche = {
    traktor: function (alt, neu) {
      return 'Pflügen ' + sekundenText(alt.pfluegenMs) + ' → ' + sekundenText(neu.pfluegenMs) +
        ' · gleichzeitig ' + alt.parallel + ' → ' + neu.parallel + ' Felder';
    },
    saemaschine: function (alt, neu) {
      var t = 'Säen ' + sekundenText(alt.saeenMs) + ' → ' + sekundenText(neu.saeenMs);
      if (neu.autoNachsaat && !alt.autoNachsaat) t += ' · neu: Auto-Nachsaat nach der Ernte';
      if ((neu.saatRabatt || 0) > (alt.saatRabatt || 0)) t += ' · neu: 🎯 Präzisions-Saat – Saatgut −' + Math.round(neu.saatRabatt * 100) + ' %';
      return t;
    },
    maehdrescher: function (alt, neu) {
      var t = 'Ernten ' + sekundenText(alt.erntenMs) + ' → ' + sekundenText(neu.erntenMs) +
        ' · Verlust ' + Math.round(alt.verlust * 100) + ' % → ' + Math.round(neu.verlust * 100) + ' %';
      if ((neu.ertragBonus || 0) > (alt.ertragBonus || 0)) t += ' · neu: 🎯 Präzisions-Ernte +' + Math.round(neu.ertragBonus * 100) + ' % Ertrag';
      return t;
    }
  };
  function stufenLeiste(stufe, max) {
    var punkte = '';
    for (var i = 1; i <= max; i++) {
      punkte += '<span style="color:' + (i <= stufe ? 'var(--akzent)' : 'var(--gedaempft)') + '">●</span>';
    }
    return '<span class="stufen-leiste" style="letter-spacing:3px;font-size:15px" aria-label="Stufe ' + stufe + ' von ' + max + '">' + punkte + '</span>';
  }
  var html = '';
  ['traktor', 'saemaschine', 'maehdrescher'].forEach(function (mid) {
    var m = L.MASCHINEN[mid];
    var maxStufe = m.stufen.length;
    var stufe = zustand.maschinen[mid];
    var aktuell = m.stufen[stufe - 1];
    html += '<div class="karte"><div class="karte-titel">' + m.emoji + ' ' + m.name + ' <span class="abzeichen gruen">Stufe ' + stufe + ' / ' + maxStufe + '</span></div>' +
      '<p>' + stufenLeiste(stufe, maxStufe) + '</p>' +
      '<p style="margin-top:6px">' + beschreibungen[mid](aktuell) + '</p>';
    if (mid === 'saemaschine' && aktuell.autoNachsaat) {
      // v13: Kurz-Anzeige der Auto-Nachsaat-Auswahl (gepflegt wird sie in den
      // Einstellungen in der Statistik-Ansicht – hier nur Anzeige + Hinweis).
      var nsInfo = L.autoNachsaatInfo(zustand);
      html += '<p class="fussnote" style="margin-top:6px">🌱 Auto-Nachsaat: <strong>' +
        (nsInfo.modus === 'fest' && nsInfo.pflanze
          ? L.PFLANZEN[nsInfo.pflanze].emoji + ' ' + L.PFLANZEN[nsInfo.pflanze].name
          : 'Gleiche Pflanze') +
        '</strong> · Ändern kannst du das in den Einstellungen (Statistik-Ansicht).</p>';
    }
    if (stufe < maxStufe) {
      var ziel = m.stufen[stufe];
      var kosten = L.maschinenKosten(zustand, mid);
      var noetigLevel = L.MASCHINEN_LEVEL[stufe];
      var lvl = L.levelFuerXp(zustand.xp).level;
      // v14 (Paket 10): Freischalt-Kette an der nächsten Stufe zeigen
      var kettenId = mid === 'saemaschine' && stufe + 1 === 3 ? 'saemaschine3' : (mid === 'saemaschine' && stufe + 1 === 4 ? 'saemaschine4' : (mid === 'maehdrescher' && stufe + 1 === 3 ? 'maehdrescher3' : null));
      var kette = kettenId ? L.kettenText(kettenId) : null;
      html += '<p style="margin-top:8px"><strong>Nächste Stufe ' + (stufe + 1) + ':</strong> ' + beschreibungen[mid](ziel) + '</p>' +
        (kette ? '<p class="fussnote">🔓 ' + esc(kette) + '</p>' : '') +
        '<p class="fussnote">Verbesserung: ' + vergleiche[mid](aktuell, ziel) + '</p>' +
        '<button class="knopf gross" data-maschine="' + mid + '"' + (lvl < noetigLevel || zustand.geldCent < kosten ? ' disabled' : '') + '>' +
        'Auf Stufe ' + (stufe + 1) + ' verbessern – ' + L.formatGeld(kosten) +
        (lvl < noetigLevel ? ' (ab Level ' + noetigLevel + ')' : '') + '</button>' +
        '<p class="fussnote">Listenpreis ' + L.formatGeld(ziel.preisCent) + ' minus 50 % Anrechnung für deine alte Maschine.</p>';
    } else {
      html += '<p style="margin-top:8px">✅ <strong>Maximale Stufe erreicht</strong> – stärker geht es nicht.</p>';
    }
    html += '</div>';
  });
  document.getElementById('maschinenListe').innerHTML = html;
  geraeteRendern(); // v14 (Paket 8)
  skinShopRendern();
}

// v14 (Paket 8): Anbaugeräte – Einmalkäufe mit Bedingung, Preis und Kette
function geraeteRendern() {
  var el = document.getElementById('geraeteListe');
  if (!el) return;
  var ger = zustand.geraete || {};
  var html = '';
  Object.keys(L.GERAETE).forEach(function (gid) {
    var g = L.GERAETE[gid];
    var hat = !!ger[gid];
    var sperre = L.geraetBedingung(zustand, gid); // null = kaufbar, sonst Grund-Text
    html += '<div class="karte' + (!hat && sperre ? ' gesperrt' : '') + '"><div class="karte-titel">' + g.emoji + ' ' + g.name +
      (hat ? ' <span class="abzeichen gruen">gehört dir</span>' : (sperre ? ' <span class="abzeichen">🔒 gesperrt</span>' : '')) + '</div>' +
      '<p>' + esc(g.text) + '</p>';
    if (!hat) {
      if (sperre) html += '<p class="fussnote">🔒 ' + esc(sperre) + ' · Preis: ' + L.formatGeld(g.preisCent) + '</p>';
      html += '<button class="knopf gross" data-geraet-kaufen="' + gid + '"' + (sperre || zustand.geldCent < g.preisCent ? ' disabled' : '') + '>' +
        g.name + ' kaufen – ' + L.formatGeld(g.preisCent) + '</button>';
    }
    html += '</div>';
  });
  el.innerHTML = html;
}

// Lackierungs-Laden (Runde 3, Paket 7): Kauf/Auswahl je Fahrzeug. Die
// Stufe-5-Sonderlackierung wird von Skins nie überschrieben (Hinweis oben).
function skinShopRendern() {
  var el = document.getElementById('skinShop');
  if (!el) return;
  var namen = { traktor: '🚜 Traktor', drescher: '🌾 Mähdrescher' };
  var html = '<p class="fussnote">⭐ Regel: Die <strong>Stufe-5-Sonderlackierung</strong> bleibt den Stufe-5-Fahrzeugen vorbehalten – gekaufte Lackierungen überschreiben sie nicht (sie wirken auf allen Stufen darunter).</p>';
  ['traktor', 'drescher'].forEach(function (fz) {
    var skins = zustand.skins && zustand.skins[fz] ? zustand.skins[fz] : { gekauft: { standard: true }, aktiv: 'standard' };
    var stufe = fz === 'traktor' ? zustand.maschinen.traktor : zustand.maschinen.maehdrescher;
    html += '<div class="karte"><div class="karte-titel">' + namen[fz] + ' <span class="abzeichen">Stufe ' + stufe + '</span></div>';
    if (stufe >= 5) html += '<p class="fussnote">⭐ Dieses Fahrzeug fährt in der <strong>Stufe-5-Sonderlackierung</strong> – gekaufte Lackierungen werden dafür nicht angewendet (sie bleiben dir für später erhalten).</p>';
    L.SKINS[fz].forEach(function (skin) {
      var hat = !!skins.gekauft[skin.id] || (skin.id === 'gold' && zustand.skins && zustand.skins.goldFrei);
      var aktiv = skins.aktiv === skin.id;
      html += '<div class="waren-zeile" style="margin-top:8px"><span class="waren-emoji">🎨</span>' +
        '<span class="waren-info"><span class="waren-name">' + esc(skin.name) + '</span></span>';
      if (aktiv) html += '<span class="abzeichen gruen">aktiv</span>';
      else if (hat) html += '<button class="knopf sekundaer" data-skin-waehlen="' + fz + ':' + skin.id + '">Anwenden</button>';
      else if (skin.nurPass) html += '<span class="abzeichen">nur Hof-Pass Stufe 10</span>';
      else html += '<button class="knopf sekundaer" data-skin-kaufen="' + fz + ':' + skin.id + '"' + (zustand.geldCent < skin.preisCent ? ' disabled' : '') + '>' + L.formatGeld(skin.preisCent) + '</button>';
      html += '</div>';
    });
    html += '</div>';
  });
  el.innerHTML = html;
}

/* ---------- Upgrades-Ansicht ---------- */

var letzteUpgradeSignatur = '';

function upgradesZustandSignatur() {
  var jetzt = Date.now();
  var k = zustand.kompost || { gekauft: false, lager: 0 };
  return [
    L.helferAktiv(zustand, jetzt) ? 1 : 0,
    L.karlLevelInfo(zustand).level, L.karlLevelInfo(zustand).preisCent,
    L.lisaAktiv(zustand, jetzt) ? 1 : 0,
    // v14: Rollen, Tom, Forschung, Offline-Stufe und Tier-Stufen
    (zustand.helfer && zustand.helfer.rolle) || '', (zustand.lisa && zustand.lisa.rolle) || '',
    L.tomAktiv(zustand, jetzt) ? 1 : 0,
    L.FORSCHUNG_IDS.map(function (z) { return (zustand.forschung || {})[z] || 0; }).join(','),
    zustand.offlineStufe || 1,
    (zustand.bienen && zustand.bienen.stufe) || 1, (zustand.huehner && zustand.huehner.stufe) || 1,
    zustand.bello && zustand.bello.gekauft ? 1 : 0,
    zustand.deko ? Object.keys(zustand.deko).filter(function (d) { return zustand.deko[d]; }).join(',') : '',
    zustand.skins ? zustand.skins.traktor.aktiv + '/' + zustand.skins.drescher.aktiv : '',
    k.gekauft ? 1 : 0, L.kompostStatus(zustand, jetzt).zustand, k.lager || 0,
    zustand.bienen.gekauft ? 1 : 0, zustand.huehner.gekauft ? 1 : 0,
    zustand.siloStufe, L.levelFuerXp(zustand.xp).level
  ].join('|');
}

// Karte für den Erntehelfer (Paket 7): anheuern/verlängern, Restzeit-Countdown.
// Runde 3, Paket 8: Karl sammelt XP je Aktion, steigt bis Level 5 auf (je Level
// 5 % günstiger) und behandelt ab Level 3 Blattläuse automatisch.
function helferKarteHtml() {
  var jetzt = Date.now();
  var aktiv = L.helferAktiv(zustand, jetzt);
  var info = L.karlLevelInfo(zustand);
  var html = '<div class="karte"><div class="karte-titel">🧑‍🌾 Erntehelfer Karl <span class="abzeichen gruen">Karl-Level ' + info.level + ' / 5</span>';
  var xpText = info.naechsteSchwelle !== null
    ? 'Karl-XP: ' + info.aktionen + ' Aktionen · nächstes Level bei ' + info.naechsteSchwelle + ' Aktionen'
    : 'Karl-XP: ' + info.aktionen + ' Aktionen · Höchstlevel erreicht';
  var extras = '<p class="waren-details">' + xpText + ' · Lohn aktuell ' + L.formatGeld(info.preisCent) + ' pro 30 Min. (je Karl-Level 5 % günstiger)' +
    (info.level >= 3 ? ' · 🐛 Ab Level 3 behandelt Karl Blattläuse automatisch (10 €, wenn dein Geld reicht).' : ' · Ab Karl-Level 3 behandelt er Blattläuse automatisch.') + '</p>';
  var preisEffektiv = Math.round(info.preisCent * L.helferKostenFaktor(zustand)); // v14: Forschung „Automatik“ senkt den Lohn
  var rolleKarl = (zustand.helfer && zustand.helfer.rolle) || 'allrounder';
  if (aktiv) {
    html += ' <span class="abzeichen gruen">arbeitet noch <span data-helfer-zeit>' + sekundenText(zustand.helfer.aktivBis - jetzt) + '</span></span> <span class="abzeichen">Rolle: ' + L.KARL_ROLLEN[rolleKarl].name + '</span></div>' +
      '<p>Karl erntet erntereife Felder (mit Silber-/Gold-Qualität wie du), holt fertige Verarbeitung ab und sammelt Honig &amp; Eier ein – auch wenn die App zu ist. Er pflügt und sät <strong>nicht</strong> selbst, und Zufalls-Funde gibt es nur bei deiner eigenen Ernte.</p>' + extras +
      '<p class="fussnote">🎭 <strong>Rolle „' + L.KARL_ROLLEN[rolleKarl].name + '“:</strong> ' + L.KARL_ROLLEN[rolleKarl].text + ' Ein Rollenwechsel geht nur beim nächsten Neu-Anheuern.</p>' +
      '<button class="knopf gross" data-helfer="1"' + (zustand.geldCent < preisEffektiv ? ' disabled' : '') + '>Um 30 Min. verlängern – ' + L.formatGeld(preisEffektiv) + ' (max. 2 Std. gesamt)</button></div>';
  } else {
    html += '</div>' +
      '<p>Karl erntet für dich erntereife Felder ins Silo (mit Silber-/Gold-Qualität wie du) und sammelt Honig, Eier und fertige Verarbeitung ein – auch offline. Er pflügt und sät <strong>nicht</strong> selbst, und Zufalls-Funde gibt es nur bei deiner eigenen Ernte.</p>' + extras +
      '<p class="fussnote" style="margin-top:8px">🎭 <strong>Rolle wählen</strong> (gilt ab dem Anheuern, Wechsel nur bei Neu-Anheuern):</p>' +
      '<div class="knopf-reihe">' +
      '<button class="knopf' + (rolleKarl === 'erntechef' ? '' : ' sekundaer') + '" data-helfer-rolle="erntechef">🌾 Ernte-Chef</button>' +
      '<button class="knopf' + (rolleKarl === 'allrounder' ? '' : ' sekundaer') + '" data-helfer-rolle="allrounder">🧑‍🌾 Allrounder</button>' +
      '</div>' +
      '<p class="fussnote">🌾 <strong>Ernte-Chef:</strong> ' + L.KARL_ROLLEN.erntechef.text + '<br>🧑‍🌾 <strong>Allrounder:</strong> ' + L.KARL_ROLLEN.allrounder.text + '</p>' +
      '<button class="knopf gross" data-helfer="1"' + (zustand.geldCent < preisEffektiv ? ' disabled' : '') + '>Karl für 30 Min. anheuern – ' + L.formatGeld(preisEffektiv) + '</button></div>';
  }
  return html;
}

// Karte für Helferin Lisa (Runde 3, Paket 8): nur Bienen/Hühner/Verarbeitung.
function lisaKarteHtml() {
  var jetzt = Date.now();
  var aktiv = L.lisaAktiv(zustand, jetzt);
  var lvl = L.levelFuerXp(zustand.xp).level;
  var html = '<div class="karte"><div class="karte-titel">👩‍🌾 Helferin Lisa';
  var preisLisa = Math.round(L.LISA_PREIS_CENT * L.helferKostenFaktor(zustand)); // v14: Forschungs-Rabatt
  var rolleLisa = (zustand.lisa && zustand.lisa.rolle) || 'verarbeitung';
  if (aktiv) {
    html += ' <span class="abzeichen gruen">arbeitet noch <span data-lisa-zeit>' + sekundenText(zustand.lisa.aktivBis - jetzt) + '</span></span> <span class="abzeichen">Rolle: ' + L.LISA_ROLLEN[rolleLisa].name + '</span></div>' +
      '<p>Lisa sammelt Honig &amp; Eier ein und holt fertige Verarbeitung ab – auch wenn die App zu ist. Felder erntet sie <strong>nicht</strong> (das bleibt deine und Karls Sache).</p>' +
      '<p class="fussnote">🎭 <strong>Rolle „' + L.LISA_ROLLEN[rolleLisa].name + '“:</strong> ' + L.LISA_ROLLEN[rolleLisa].text + ' Ein Rollenwechsel geht nur beim nächsten Neu-Anheuern.</p>' +
      '<button class="knopf gross" data-lisa="1"' + (zustand.geldCent < preisLisa ? ' disabled' : '') + '>Um 30 Min. verlängern – ' + L.formatGeld(preisLisa) + ' (max. 2 Std. gesamt)</button></div>';
  } else {
    html += ' <span class="abzeichen">ab Level ' + L.LISA_LEVEL + '</span></div>' +
      '<p>Lisa sammelt für dich Honig &amp; Eier ein und holt fertige Verarbeitung ab – auch offline. Felder erntet sie <strong>nicht</strong>. Karl und Lisa können gleichzeitig arbeiten.</p>' +
      '<p class="fussnote" style="margin-top:8px">🎭 <strong>Rolle wählen</strong> (gilt ab dem Anheuern, Wechsel nur bei Neu-Anheuern):</p>' +
      '<div class="knopf-reihe">' +
      '<button class="knopf' + (rolleLisa === 'verarbeitung' ? '' : ' sekundaer') + '" data-lisa-rolle="verarbeitung">🏭 Verarbeitungs-Chefin</button>' +
      '<button class="knopf' + (rolleLisa === 'verkauf' ? '' : ' sekundaer') + '" data-lisa-rolle="verkauf">💰 Verkaufs-Profi</button>' +
      '</div>' +
      '<p class="fussnote">🏭 <strong>Verarbeitungs-Chefin:</strong> ' + L.LISA_ROLLEN.verarbeitung.text + '<br>💰 <strong>Verkaufs-Profi:</strong> ' + L.LISA_ROLLEN.verkauf.text + '</p>' +
      '<button class="knopf gross" data-lisa="1"' + (lvl < L.LISA_LEVEL || zustand.geldCent < preisLisa ? ' disabled' : '') + '>Lisa für 30 Min. anheuern – ' + L.formatGeld(preisLisa) + (lvl < L.LISA_LEVEL ? ' (ab Level ' + L.LISA_LEVEL + ')' : '') + '</button></div>';
  }
  return html;
}

// v14 (Paket 2): Azubi Tom – nur Honig/Eier einsammeln + Blattläuse behandeln
function tomKarteHtml() {
  var jetzt = Date.now();
  var aktiv = L.tomAktiv(zustand, jetzt);
  var lvl = L.levelFuerXp(zustand.xp).level;
  var preisTom = Math.round(L.TOM_PREIS_CENT * L.helferKostenFaktor(zustand));
  var html = '<div class="karte"><div class="karte-titel">🧢 Azubi Tom';
  if (aktiv) {
    html += ' <span class="abzeichen gruen">arbeitet noch <span data-tom-zeit>' + sekundenText(zustand.tom.aktivBis - jetzt) + '</span></span></div>' +
      '<p>Tom sammelt Honig &amp; Eier ein und behandelt Blattläuse automatisch (10 € pro Feld, nur wenn dein Geld reicht). Felder ernten, pflügen oder säen kann er <strong>nicht</strong> – er ist noch Azubi.</p>' +
      '<button class="knopf gross" data-tom="1"' + (zustand.geldCent < preisTom ? ' disabled' : '') + '>Um 30 Min. verlängern – ' + L.formatGeld(preisTom) + ' (max. 2 Std. gesamt)</button></div>';
  } else {
    html += ' <span class="abzeichen">ab Level ' + L.TOM_LEVEL + '</span></div>' +
      '<p>Der günstige Azubi: Tom sammelt für dich <strong>Honig &amp; Eier</strong> ein und <strong>behandelt Blattläuse</strong> automatisch (10 € pro Feld, nur bei Guthaben). Felder ernten kann er nicht. Karl, Lisa und Tom können gleichzeitig arbeiten.</p>' +
      '<button class="knopf gross" data-tom="1"' + (lvl < L.TOM_LEVEL || zustand.geldCent < preisTom ? ' disabled' : '') + '>Tom für 30 Min. anheuern – ' + L.formatGeld(preisTom) + (lvl < L.TOM_LEVEL ? ' (ab Level ' + L.TOM_LEVEL + ')' : '') + '</button></div>';
  }
  return html;
}

// v14 (Paket 5): Forschungs-Baum „Hof-Labor“ – eigener Bereich in den Upgrades
// (kein 8. Nav-Punkt: Die Navigation hat schon 7 Punkte; die Forschung gehört
// thematisch zu den Upgrades und bleibt so ohne Extra-Tipp erreichbar.)
function forschungKarteHtml() {
  var f = zustand.forschung || { ertrag: 0, tempo: 0, handel: 0, automatik: 0 };
  var html = '<div class="karte"><div class="karte-titel">🔬 Hof-Labor (Forschung)</div>' +
    '<p>Vier Forschungs-Zweige mit je 4 Stufen – gekauft wird der Reihe nach. Die Wirkung gilt <strong>überall</strong> im Spiel (Ernte-Vorschau, Marktpreise, Zeiten, Automatik-Kosten).</p>';
  L.FORSCHUNG_IDS.forEach(function (zid) {
    var z = L.FORSCHUNG[zid];
    var stufe = f[zid] || 0;
    html += '<div class="waren-zeile" style="margin-top:10px"><span class="waren-emoji">' + z.emoji + '</span>' +
      '<span class="waren-info"><span class="waren-name">' + z.name + ' · Stufe ' + stufe + ' / 4</span><br>' +
      '<span class="waren-details">' + esc(z.text) + '</span></span></div>';
    if (stufe < 4) {
      var preis = L.FORSCHUNG_PREISE_CENT[stufe];
      html += '<button class="knopf sekundaer gross" data-forschung="' + zid + '"' + (zustand.geldCent < preis ? ' disabled' : '') + '>' +
        '🔬 ' + z.name + ' Stufe ' + (stufe + 1) + ' erforschen – ' + L.formatGeld(preis) + '</button>';
    } else {
      html += '<p class="fussnote">✅ Zweig komplett erforscht.</p>';
    }
  });
  html += '</div>';
  return html;
}

// v14 (Paket 4): Offline-Ausbau – kaufbare Cap-Stufen
function offlineKarteHtml() {
  var stufe = zustand.offlineStufe || 1;
  var aktuell = L.OFFLINE_STUFEN[stufe - 1];
  var html = '<div class="karte"><div class="karte-titel">🌙 Offline-Ausbau <span class="abzeichen gruen">Stufe ' + stufe + ' / 3</span></div>' +
    '<p>Deine Farm arbeitet weiter, während die App zu ist – aktuell werden bis zu <strong>' + aktuell.stunden + ' Stunden</strong> nachgeholt (Wachstum, Helfer, Feld-Automatik, Produktion).</p>';
  if (stufe < 3) {
    var naechste = L.OFFLINE_STUFEN[stufe];
    var lvl = L.levelFuerXp(zustand.xp).level;
    html += '<button class="knopf gross" data-offline-kaufen="1"' + (lvl < naechste.level || zustand.geldCent < naechste.preisCent ? ' disabled' : '') + '>' +
      'Auf ' + naechste.stunden + ' Std. ausbauen – ' + L.formatGeld(naechste.preisCent) + (lvl < naechste.level ? ' (ab Level ' + naechste.level + ')' : '') + '</button>';
  } else {
    html += '<p style="margin-top:8px">✅ Maximal ausgebaut: 24 Stunden werden nachgeholt.</p>';
  }
  html += '</div>';
  return html;
}

// Karte für Hofhund Bello (Runde 3, Paket 5): Kauf in den Upgrades.
function belloKarteHtml() {
  var gekauft = zustand.bello && zustand.bello.gekauft;
  var lvl = L.levelFuerXp(zustand.xp).level;
  var html = '<div class="karte"><div class="karte-titel">🐕 Hofhund Bello';
  if (gekauft) {
    html += ' <span class="abzeichen gruen">gehört zu deinem Hof</span></div>' +
      '<p>Bello läuft in der 3D-Ansicht frei über den Hof und bringt dir bis zu <strong>1 Fund pro Tag</strong>. Tippe ihn an (oder nutze seine Karte in der Felder-Ansicht), um ihn zu streicheln. Funde bisher: <strong>' + (zustand.statistik.belloFunde || 0) + '</strong> · Gestreichelt: ' + (zustand.bello.streicheln || 0) + '×</p></div>';
  } else {
    html += ' <span class="abzeichen">ab Level ' + L.BELLO_LEVEL + '</span></div>' +
      '<p>Ein Hofhund, der in der 3D-Ansicht frei über den Hof läuft. Alle 2–4 Stunden würfelt er einen Fund (50 % Chance): alte Münze (+50 €), Gummiball (nur Freude), Leckerli-Knochen (+10 XP) oder selten ein glänzender Stein (+120 €) – höchstens <strong>1 Fund pro Tag</strong>. Kein Füttern, keine Pflichten.</p>' +
      '<button class="knopf gross" data-bello-kaufen="1"' + (lvl < L.BELLO_LEVEL || zustand.geldCent < L.BELLO_PREIS_CENT ? ' disabled' : '') + '>Bello adoptieren – ' + L.formatGeld(L.BELLO_PREIS_CENT) + (lvl < L.BELLO_LEVEL ? ' (ab Level ' + L.BELLO_LEVEL + ')' : '') + '</button></div>';
  }
  return html;
}

// Deko-Laden (Runde 3, Paket 7): feste Plätze in der 3D-Ansicht, nur Optik.
function dekoKarteHtml() {
  var html = '<div class="karte"><div class="karte-titel">🎨 Hof-Dekoration <span class="abzeichen">nur Deko – kein Spielvorteil</span></div>' +
    '<p>Diese Dinge stehen an festen Plätzen in der 3D-Ansicht und machen deinen Hof schöner – mehr nicht, ganz ehrlich.</p>';
  Object.keys(L.DEKO).forEach(function (id) {
    var d = L.DEKO[id];
    var hat = zustand.deko && zustand.deko[id];
    html += '<div class="waren-zeile" style="margin-top:8px"><span class="waren-emoji">' + d.emoji + '</span>' +
      '<span class="waren-info"><span class="waren-name">' + esc(d.name) + '</span></span>' +
      (hat
        ? '<span class="abzeichen gruen">steht auf dem Hof</span>'
        : d.nurPrestige
          ? '<span class="abzeichen">🔒 nur über die Hof-Übergabe (Prestige)</span>'
          : '<button class="knopf sekundaer" data-deko-kaufen="' + id + '"' + (zustand.geldCent < d.preisCent ? ' disabled' : '') + '>' + L.formatGeld(d.preisCent) + '</button>') +
      '</div>';
  });
  html += '</div>';
  return html;
}

// Karte für die Kompost-Tonne (Paket 10): kaufen, Produktion starten, Lagerstand.
function kompostKarteHtml() {
  var k = zustand.kompost;
  var jetzt = Date.now();
  var html = '<div class="karte"><div class="karte-titel">♻️ Kompost-Tonne';
  if (!k || !k.gekauft) {
    var lvl = L.levelFuerXp(zustand.xp).level;
    html += ' <span class="abzeichen">ab Level ' + L.KOMPOST_LEVEL + '</span></div>' +
      '<p>Aus <strong>' + L.KOMPOST_EINGABE + ' Stück</strong> beliebiger Feld-, Baum- oder Rebenfrucht wird in <strong>' + L.formatDauer(L.KOMPOST_DAUER_MS) + '</strong> <strong>1 Kompost</strong> (max. ' + L.KOMPOST_MAX + ' im Lager). Kompost düngt ein Feld im Feld-Menü <strong>gratis</strong> (+50 % Ertrag).</p>' +
      '<button class="knopf gross" data-kompost-kaufen="1"' + (lvl < L.KOMPOST_LEVEL || zustand.geldCent < L.KOMPOST_PREIS_CENT ? ' disabled' : '') + '>' +
      'Kompost-Tonne kaufen – ' + L.formatGeld(L.KOMPOST_PREIS_CENT) + (lvl < L.KOMPOST_LEVEL ? ' (ab Level ' + L.KOMPOST_LEVEL + ')' : '') + '</button></div>';
    return html;
  }
  html += ' <span class="abzeichen gruen">gehört dir</span></div>' +
    '<p>Kompost im Lager: <strong>' + k.lager + ' / ' + L.KOMPOST_MAX + '</strong> · Düngen damit geht gratis im Feld-Menü (solange eine Pflanze wächst).</p>';
  var st = L.kompostStatus(zustand, jetzt);
  if (st.zustand === 'laeuft') {
    var prozent = Math.min(100, Math.floor((L.KOMPOST_DAUER_MS - st.restMs) / L.KOMPOST_DAUER_MS * 100));
    html += '<p style="margin-top:8px">⚙️ Die Tonne arbeitet (' + L.wareName(st.ware) + ' wird zu Kompost) … fertig in <span data-kompost-zeit>' + sekundenText(st.restMs) + '</span></p>' +
      '<div class="fortschritt"><div data-kompost-balken style="width:' + prozent + '%"></div></div>';
  } else {
    var optionen = L.KOMPOST_WAREN.filter(function (wid) { return L.lagerGesamt(zustand, wid) >= L.KOMPOST_EINGABE; });
    if (k.lager >= L.KOMPOST_MAX) {
      html += '<p style="margin-top:8px">Das Kompost-Lager ist voll – verbrauche erst Kompost beim Düngen.</p>';
    } else if (!optionen.length) {
      html += '<p style="margin-top:8px">Für eine Produktion brauchst du ' + L.KOMPOST_EINGABE + ' Stück einer Frucht im Silo (Feld-, Baum- oder Rebenfrucht).</p>';
    } else {
      html += '<div class="verkauf-reihe">' +
        '<select class="auswahl" id="kompostWare">' +
        optionen.map(function (wid) {
          return '<option value="' + wid + '">' + L.wareInfo(wid).emoji + ' ' + L.wareName(wid) + ' (' + L.lagerGesamt(zustand, wid) + ' im Silo)</option>';
        }).join('') +
        '</select>' +
        '<button class="knopf" data-kompost-starten="1">Kompost machen (' + L.KOMPOST_EINGABE + ' Stück → 1)</button>' +
        '</div>';
    }
  }
  html += '</div>';
  return html;
}

// Karte für Bienenstock / Hühnerstall: Kauf (mit Level- & Geld-Sperre) oder
// Produktions-Stand mit Fortschrittsbalken und Sammel-Knopf (ins Silo).
function tierKarteHtml(art) {
  var istBienen = art === 'bienen';
  var prod = zustand[art];
  var emoji = istBienen ? '🐝' : '🐔';
  var name = istBienen ? 'Bienenstock' : 'Hühnerstall';
  var ware = istBienen ? L.WAREN.honig : L.WAREN.eier;
  var preis = istBienen ? L.BIENEN_PREIS_CENT : L.HUEHNER_PREIS_CENT;
  var levelNoetig = istBienen ? L.BIENEN_LEVEL : L.HUEHNER_LEVEL;
  var intervall = istBienen ? L.bienenIntervallMs(zustand) : L.huehnerIntervallMs(zustand);
  var max = istBienen ? L.bienenMax(zustand) : L.huehnerMax(zustand);
  var einheit = istBienen ? 'Glas' : 'Ei';
  var einheitMehrzahl = istBienen ? 'Gläser' : 'Eier';
  var html = '<div class="karte"><div class="karte-titel">' + emoji + ' ' + name;
  if (!prod.gekauft) {
    var lvl = L.levelFuerXp(zustand.xp).level;
    html += ' <span class="abzeichen">ab Level ' + levelNoetig + '</span></div>' +
      '<p>' + (istBienen
        ? 'Die Bienen produzieren passiv Honig: <strong>1 Glas alle 10 Min.</strong>, bis zu <strong>6 Gläser</strong> Vorrat – auch wenn die App zu ist. Honig erntest du hier ins Silo und verkaufst ihn im Markt für <strong>25 € pro Glas</strong>.'
        : '6 Hühner legen passiv Eier: <strong>1 Ei alle 5 Min.</strong>, bis zu <strong>12 Eier</strong> im Stall – ganz <strong>ohne Füttern oder Pflege</strong>, auch wenn die App zu ist. Eier sammelst du hier ins Silo und verkaufst sie im Markt für <strong>8 € pro Ei</strong>.') + '</p>' +
      '<button class="knopf gross" data-tier-kaufen="' + art + '"' + (lvl < levelNoetig || zustand.geldCent < preis ? ' disabled' : '') + '>' +
      name + ' kaufen – ' + L.formatGeld(preis) + (lvl < levelNoetig ? ' (ab Level ' + levelNoetig + ')' : '') + '</button></div>';
    return html;
  }
  var voll = prod.menge >= max;
  var prozent = voll ? 100 : Math.floor((prod.fortschrittMs || 0) / intervall * 100);
  var frei = L.siloFrei(zustand);
  var stufeTier = L.tiereStufe(zustand, art);
  html += ' <span class="abzeichen gruen">gehört dir</span> <span class="abzeichen">Stufe ' + stufeTier + ' / 3</span></div>' +
    '<p>' + ware.emoji + ' <strong><span data-tier-menge="' + art + '">' + prod.menge + '</span> / ' + max + ' ' + einheitMehrzahl + '</strong> ' + (istBienen ? 'Honig' : 'Eier') + ' bereit' +
    (voll ? ' – Lager voll, bitte einsammeln!' : ' · nächstes ' + einheit + ' in <span data-tier-zeit="' + art + '">' + sekundenText(intervall - (prod.fortschrittMs || 0)) + '</span>') + '</p>' +
    '<div class="fortschritt"><div data-tier-balken="' + art + '" style="width:' + prozent + '%"></div></div>' +
    '<button class="knopf gross" data-tier-sammeln="' + art + '"' + (prod.menge <= 0 || frei < prod.menge ? ' disabled' : '') + '>' +
    ware.emoji + ' ' + (istBienen ? 'Honig ernten' : 'Eier einsammeln') + ' (<span data-tier-menge-knopf="' + art + '">' + prod.menge + '</span> ins Silo)</button>' +
    (prod.menge > 0 && frei < prod.menge ? '<p style="color:var(--rot); margin-top:6px">⚠️ Das Silo ist zu voll dafür. Verkaufe erst Ware oder baue das Silo aus.</p>' : '');
  // v14 (Paket 7): Tier-Ställe ausbauen (Stufe 2 = mehr Lager, Stufe 3 = schneller)
  if (stufeTier < 3) {
    var preisTier = L.gebaeudeAusbauPreis(preis, stufeTier + 1);
    html += '<button class="knopf sekundaer gross" data-tier-ausbau="' + art + '"' + (zustand.geldCent < preisTier ? ' disabled' : '') + '>' +
      '⬆️ Auf Stufe ' + (stufeTier + 1) + ' ausbauen – ' + L.formatGeld(preisTier) +
      (stufeTier === 1
        ? (istBienen ? ' (Lager 12 statt 6 Gläser)' : ' (Lager 24 statt 12 Eier)')
        : (istBienen ? ' (Honig alle 7 Min. statt 10)' : ' (Ei alle 3,5 Min. statt 5)')) + '</button>';
  } else {
    html += '<p class="fussnote">✅ Maximal ausgebaut: mehr Lager und schnellere Produktion.</p>';
  }
  html += '</div>';
  return html;
}

function upgradesRendern() {
  var stufe = zustand.siloStufe;
  var aktuell = L.SILO_STUFEN[stufe - 1];
  var html = '<div class="karte"><div class="karte-titel">🏭 Silo <span class="abzeichen gruen">Stufe ' + stufe + ' / 4</span></div>' +
    '<p>Kapazität: <strong>' + aktuell.kapazitaet + ' Stück</strong> · Aktuell eingelagert: ' + L.siloBestand(zustand) + ' Stück</p>';
  if (stufe < 4) {
    var naechste = L.SILO_STUFEN[stufe];
    html += '<button class="knopf gross" id="siloKaufenKnopf"' + (zustand.geldCent < naechste.preisCent ? ' disabled' : '') + '>' +
      'Ausbauen auf ' + naechste.kapazitaet + ' Stück – ' + L.formatGeld(naechste.preisCent) + '</button>';
  } else {
    html += '<p style="margin-top:8px">✅ Das Silo ist maximal ausgebaut.</p>';
  }
  html += '</div>';
  html += tierKarteHtml('bienen');
  html += tierKarteHtml('huehner');
  html += helferKarteHtml();
  html += lisaKarteHtml();
  html += tomKarteHtml(); // v14 (Paket 2)
  html += forschungKarteHtml(); // v14 (Paket 5)
  html += offlineKarteHtml(); // v14 (Paket 4)
  html += belloKarteHtml();
  html += kompostKarteHtml();
  html += dekoKarteHtml();
  document.getElementById('upgradeListe').innerHTML = html;
  letzteUpgradeSignatur = upgradesZustandSignatur();
  var knopf = document.getElementById('siloKaufenKnopf');
  if (knopf) knopf.addEventListener('click', function () {
    if (ergebnisAnzeigen(L.siloKaufen(zustand))) toast('Silo ausgebaut: jetzt ' + L.siloKapazitaet(zustand) + ' Stück Platz');
    nachAktion();
  });
}

// Produktions-Anzeigen in der Upgrades-Ansicht jede Sekunde nachziehen
function upgradesAktualisieren() {
  var helferZeit = document.querySelector('[data-helfer-zeit]');
  if (helferZeit && zustand.helfer) helferZeit.textContent = sekundenText(Math.max(0, zustand.helfer.aktivBis - Date.now()));
  var lisaZeit = document.querySelector('[data-lisa-zeit]');
  if (lisaZeit && zustand.lisa) lisaZeit.textContent = sekundenText(Math.max(0, zustand.lisa.aktivBis - Date.now()));
  var tomZeit = document.querySelector('[data-tom-zeit]');
  if (tomZeit && zustand.tom) tomZeit.textContent = sekundenText(Math.max(0, zustand.tom.aktivBis - Date.now()));
  var kompostZeit = document.querySelector('[data-kompost-zeit]');
  if (kompostZeit) {
    var stK = L.kompostStatus(zustand, Date.now());
    if (stK.zustand === 'laeuft') {
      kompostZeit.textContent = sekundenText(stK.restMs);
      var kompostBalken = document.querySelector('[data-kompost-balken]');
      if (kompostBalken) kompostBalken.style.width = Math.min(100, Math.floor((L.KOMPOST_DAUER_MS - stK.restMs) / L.KOMPOST_DAUER_MS * 100)) + '%';
    }
  }
  ['bienen', 'huehner'].forEach(function (art) {
    var prod = zustand[art];
    if (!prod || !prod.gekauft) return;
    var intervall = art === 'bienen' ? L.bienenIntervallMs(zustand) : L.huehnerIntervallMs(zustand);
    var max = art === 'bienen' ? L.bienenMax(zustand) : L.huehnerMax(zustand);
    var mengeEl = document.querySelector('[data-tier-menge="' + art + '"]');
    if (!mengeEl) return;
    var mengeAlt = parseInt(mengeEl.textContent, 10);
    if (mengeAlt !== prod.menge) { upgradesRendern(); return; } // neue Einheit fertig → Karte frisch (Knopf-Zustand)
    var balken = document.querySelector('[data-tier-balken="' + art + '"]');
    if (balken) balken.style.width = (prod.menge >= max ? 100 : Math.floor((prod.fortschrittMs || 0) / intervall * 100)) + '%';
    var zeit = document.querySelector('[data-tier-zeit="' + art + '"]');
    if (zeit) zeit.textContent = sekundenText(intervall - (prod.fortschrittMs || 0));
  });
}

/* ---------- Statistik-Ansicht ---------- */

function statistikRendern() {
  var st = zustand.statistik;
  var spielzeit = st.spielzeitSek >= 3600
    ? Math.floor(st.spielzeitSek / 3600) + ' Std. ' + Math.floor(st.spielzeitSek % 3600 / 60) + ' Min.'
    : Math.floor(st.spielzeitSek / 60) + ' Min.';
  var albumF = L.albumFortschritt(zustand);
  var karlInfo = L.karlLevelInfo(zustand);
  var zeilen = [
    ['Geld aktuell', L.formatGeld(zustand.geldCent)],
    ['Level', L.levelFuerXp(zustand.xp).level + ' (' + zustand.xp + ' XP)'],
    ['Hof-Titel', L.hofWertung(zustand).emoji + ' ' + L.hofWertung(zustand).titel + ' (' + L.hofWertung(zustand).punkte + ' Wertungs-Punkte)'],
    ['Felder', zustand.felderBesitz + ' von 12'],
    ['Ernten gesamt', st.ernten],
    ['Riesen-Ernten 🌟', st.riesenErnten || 0],
    ['Erfüllte Aufträge', st.auftraegeErfuellt || 0],
    ['Gefundene Schätze', st.schaetze || 0],
    ['Bello-Funde 🐕', st.belloFunde || 0],
    ['Ernte-Rennen gewonnen 🏁', st.rennenGewonnen || 0],
    ['Wunderdünger-Vorrat ✨', (zustand.funde && zustand.funde.wunderduenger) || 0],
    ['Karl-Level', karlInfo.level + ' / 5 (' + karlInfo.aktionen + ' Aktionen)'],
    ['Honig verkauft', (st.honigVerkauft || 0) + ' Gläser'],
    ['Verkäufe gesamt', st.verkaeufe],
    ['Verdient gesamt (Verkäufe)', L.formatGeld(st.verdientGesamtCent)],
    ['Größter Einzelverkauf', L.formatGeld(st.groessterVerkaufCent)],
    ['Sammel-Album', albumF.anzahl + ' / ' + albumF.gesamt + ' Waren'],
    ['Kompost im Lager', (zustand.kompost ? zustand.kompost.lager : 0) + ' Stück'],
    ['Erntehelfer', L.helferAktiv(zustand, Date.now()) ? 'arbeitet noch ' + sekundenText(zustand.helfer.aktivBis - Date.now()) : 'nicht angeheuert'],
    ['Helferin Lisa', L.lisaAktiv(zustand, Date.now()) ? 'arbeitet noch ' + sekundenText(zustand.lisa.aktivBis - Date.now()) : 'nicht angeheuert'],
    ['Spielzeit', spielzeit]
  ];
  document.getElementById('statistikKarte').innerHTML = zeilen.map(function (z) {
    return '<div class="stat-zeile"><span>' + z[0] + '</span><span>' + z[1] + '</span></div>';
  }).join('');
  // Sammel-Album (Paket 12b): gesammelte Waren farbig, fehlende grau
  var albumHtml = L.ALLE_WAREN_IDS.map(function (id) {
    var w = L.wareInfo(id);
    var hat = !!(zustand.album && zustand.album.gesammelt[id]);
    return '<div class="album-chip' + (hat ? '' : ' offen') + '"><span class="album-emoji">' + w.emoji + '</span><span>' + w.name + '</span></div>';
  }).join('');
  var albumProzent = Math.round(albumF.anzahl / albumF.gesamt * 100);
  document.getElementById('albumListe').innerHTML = '<div class="karte">' +
    '<p><strong>' + albumF.anzahl + ' von ' + albumF.gesamt + ' Waren gesammelt · Album ' + albumProzent + ' %</strong>' +
    (albumF.komplett ? ' – Album komplett! 🎉 Die +500 € Abschluss-Bonus sind schon deins.' : ' · +50 € je neuer Ware, +500 € für das komplette Album.') + '</p>' +
    '<div class="album-raster">' + albumHtml + '</div></div>';
  var erfolgeAlle = L.erfolgePruefen(zustand);
  var erfolgeAnzahl = erfolgeAlle.filter(function (e) { return e.erreicht; }).length;
  var erfolgeProzent = Math.round(erfolgeAnzahl / erfolgeAlle.length * 100);
  document.getElementById('erfolgeListe').innerHTML =
    '<p class="fussnote"><strong>' + erfolgeAnzahl + ' von ' + erfolgeAlle.length + ' Erfolgen · Erfolge ' + erfolgeProzent + ' %</strong> – darunter 5 geheime Erfolge (???), die du selbst entdecken musst.</p>' +
    erfolgeAlle.map(function (e) {
    return '<div class="karte erfolg' + (e.erreicht ? '' : ' offen') + '">' +
      '<span class="erfolg-symbol">' + (e.erreicht ? '🏆' : '🔒') + '</span>' +
      '<span><strong>' + esc(e.name) + '</strong><br><span class="waren-details">' + esc(e.beschreibung) + '</span></span></div>';
  }).join('');
  // Hof-Pass (Runde 3, Paket 11): Monats-Leiter mit Abhol-Knöpfen
  var passEl = document.getElementById('passKarte');
  if (passEl) {
    var pi = L.passInfo(zustand, Date.now());
    var naechsteStufe = pi.stufen.filter(function (s2) { return !s2.erreicht; })[0];
    var passProzent = Math.round(pi.punkte / pi.stufen[pi.stufen.length - 1].punkte * 100);
    var passHtml = '<div class="karte"><p><strong>' + pi.punkte + ' Punkte</strong> in diesem Monat (' + pi.monat + ') · Hof-Pass ' + Math.min(100, passProzent) + ' %' +
      (naechsteStufe ? ' · nächste Stufe bei ' + naechsteStufe.punkte + ' Punkten' : ' · alle Stufen erreicht! 🎉') + '</p>';
    pi.stufen.forEach(function (s2) {
      passHtml += '<div class="waren-zeile" style="margin-top:8px"><span class="waren-emoji">' + (s2.abgeholt ? '✅' : (s2.erreicht ? '🎁' : '🔒')) + '</span>' +
        '<span class="waren-info"><span class="waren-name">Stufe ' + s2.nr + ' · ' + s2.punkte + ' Punkte</span><br><span class="waren-details">' + esc(s2.text) + '</span></span>' +
        (s2.abgeholt ? '<span class="abzeichen gruen">abgeholt</span>'
          : s2.erreicht ? '<button class="knopf" data-pass-stufe="' + s2.nr + '">Abholen</button>'
          : '<span class="abzeichen">' + Math.max(0, s2.punkte - pi.punkte) + ' Punkte fehlen</span>') +
        '</div>';
    });
    passHtml += '</div>';
    passEl.innerHTML = passHtml;
  }
  // Rekord-Tafel (Runde 3, Paket 12): zählt erst ab Version 10
  var rekordEl = document.getElementById('rekordKarte');
  if (rekordEl && zustand.rekorde) {
    var rk = zustand.rekorde;
    function datumText(d) { return d ? ' · ' + d.split('-').reverse().join('.') : ''; }
    var aufstiegText = rk.schnellsterAufstiegSek !== null && rk.schnellsterAufstiegSek !== undefined
      ? L.formatDauer(rk.schnellsterAufstiegSek * 1000) + datumText(rk.schnellsterAufstiegDatum)
      : 'noch kein Level-Aufstieg seit dem Update';
    var rekordZeilen = [
      ['🌾 Größte Einzel-Ernte', rk.groessteErnte.wert ? rk.groessteErnte.wert + ' Stück' + datumText(rk.groessteErnte.datum) : '–'],
      ['💰 Wertvollster Verkauf', rk.wertvollsterVerkauf.wert ? L.formatGeld(rk.wertvollsterVerkauf.wert) + datumText(rk.wertvollsterVerkauf.datum) : '–'],
      ['⚡ Schnellster Level-Aufstieg', aufstiegText],
      ['📋 Meiste Aufträge in einer Woche', rk.meisteAuftraegeWoche.wert ? rk.meisteAuftraegeWoche.wert + ' Aufträge (Woche ab ' + rk.meisteAuftraegeWoche.woche.split('-').reverse().join('.') + ')' : '–'],
      ['🌟 Größte Riesen-Ernte', rk.groessteRiesenErnte.wert ? rk.groessteRiesenErnte.wert + ' Stück' + datumText(rk.groessteRiesenErnte.datum) : '–']
    ];
    rekordEl.innerHTML = '<div class="karte">' + rekordZeilen.map(function (z) {
      return '<div class="stat-zeile"><span>' + z[0] + '</span><span>' + z[1] + '</span></div>';
    }).join('') + '</div>';
  }
  meilensteineRendern(); // v14 (Paket 11)
  prestigeRendern(); // v14 (Paket 12)
  // Sound-/Vibrations-Schalter (Paket 5) auf den gespeicherten Stand setzen
  var ein = zustand.einstellungen || { ton: true, vibration: true };
  var tonEl = document.getElementById('tonSchalter');
  if (tonEl) tonEl.textContent = '🔊 Töne: ' + (ein.ton ? 'An' : 'Aus');
  // v14 (Paket 15): Theme- und Anzeige-Schalter
  var themeEl = document.getElementById('themeSchalter');
  if (themeEl) themeEl.textContent = '🎨 Theme: ' + (ein.theme === 'tag' ? 'Tag-Hell' : 'Nacht-Grün');
  var zielEl = document.getElementById('zielLeisteSchalter');
  if (zielEl) zielEl.textContent = '🎯 Ziel-Leiste: ' + (ein.zielLeiste === false ? 'Aus' : 'An');
  var startEl = document.getElementById('startkarteSchalter');
  if (startEl) startEl.textContent = '🏡 Startkarte: ' + (ein.startkarte === false ? 'Aus' : 'An');
  var vibEl = document.getElementById('vibrationSchalter');
  if (vibEl) vibEl.textContent = '📳 Vibration: ' + (ein.vibration ? 'An' : 'Aus');
  // v12: Animationen-Schalter + Grafik-Modus + Sicherungen-Liste
  var animEl = document.getElementById('animSchalter');
  if (animEl) animEl.textContent = '✨ Animationen: ' + (ein.animationenReduziert ? 'Reduziert' : 'An');
  var grafikEl = document.getElementById('grafikAuswahl');
  if (grafikEl) grafikEl.value = ein.grafik || 'auto';
  autoNachsaatRendern(); // v13: Auto-Nachsaat-Auswahl
  backupListeRendern();
}

/* ---------- v14 (Paket 11): Meilenstein-Leiter in der Statistik ---------- */
function meilensteineRendern() {
  var el = document.getElementById('meilensteinListe');
  if (!el) return;
  var info = L.meilensteinInfo(zustand);
  var erreichtAnzahl = info.filter(function (m) { return m.erreicht; }).length;
  var html = '<p class="fussnote"><strong>' + erreichtAnzahl + ' von ' + info.length + ' Meilensteinen erreicht</strong> – Belohnungen (50 € bis 500 €) werden beim Erreichen automatisch gutgeschrieben.</p>';
  info.forEach(function (m) {
    var wertText = m.einheit === 'cent' ? L.formatGeld(Math.min(m.wert, m.ziel)) + ' / ' + L.formatGeld(m.ziel) : Math.min(m.wert, m.ziel) + ' / ' + m.ziel;
    html += '<div class="karte erfolg' + (m.erreicht ? '' : ' offen') + '">' +
      '<span class="erfolg-symbol">' + (m.erreicht ? '🏅' : '🔒') + '</span>' +
      '<span><strong>' + esc(m.text) + '</strong><br><span class="waren-details">' +
      (m.erreicht ? 'Erreicht · Belohnung ' + L.formatGeld(m.belohnungCent) + ' erhalten' : 'Fortschritt: ' + wertText + ' · Belohnung ' + L.formatGeld(m.belohnungCent)) +
      '</span></span></div>';
  });
  el.innerHTML = html;
}

/* ---------- v14 (Paket 12): Prestige light „Hof übergeben“ ---------- */
function prestigeRendern() {
  var el = document.getElementById('prestigeKarte');
  if (!el) return;
  var info = L.prestigeInfo(zustand);
  if (!info.sichtbar) {
    el.innerHTML = '<div class="karte"><div class="karte-titel">👑 Hof übergeben (Prestige)</div>' +
      '<p>Ab <strong>Level 10</strong> siehst du hier die Hof-Übergabe: Du gibst deinen Hof ab, startest frisch – und behältst Erfolge, Album, Rekorde, Forschung, Deko und Lackierungen. Dazu gibt es je Übergabe <strong>+2 % auf alle Verkaufspreise</strong> (max. +20 %) und eine exklusive Generationen-Deko. Aktuell: Level ' + info.level + '.</p></div>';
    return;
  }
  var html = '<div class="karte"><div class="karte-titel">👑 Hof übergeben (Prestige) <span class="abzeichen gruen">Generation ' + info.generation + '</span></div>' +
    '<p><strong>Alles im Spiel ist auch ohne Übergabe erreichbar.</strong> Die Übergabe ist nur für Spieler, die gern neu starten – mit einem kleinen Dauer-Bonus.</p>' +
    '<p style="margin-top:8px"><strong>Voraussetzungen:</strong> Level 12 ' + (info.levelOk ? '✅' : '(' + info.level + ' – fehlt noch)') +
    ' · Lebenszeit-Verdienst ' + L.formatGeld(L.PRESTIGE_VERDIENST_CENT) + ' ' + (info.verdienstOk ? '✅' : '(' + L.formatGeld(info.verdienstCent) + ' bisher)') + '</p>' +
    '<p style="margin-top:8px"><strong>Bleibt erhalten:</strong> Erfolge, Sammel-Album (Boni werden nicht doppelt gezahlt), Rekorde, Forschung (komplett), Deko, Lackierungen, Meilenstein-Stand, Generationen-Zähler +1, Preis-Bonus +2 % (aktuell +' + info.bonusProzent + ' %, max. +20 %).' +
    (info.naechsteDeko ? '<br>🎁 Nächste Generationen-Deko: <strong>' + esc(info.naechsteDeko) + '</strong>' : '<br>🎁 Alle Generationen-Deko gesammelt – ab jetzt gibt es je Übergabe 5.000 € Ersatz.') + '</p>' +
    '<p style="margin-top:8px"><strong>Wird zurückgesetzt:</strong> Geld (Start 500 €), Felder (Start-Setup), Maschinen (Stufe 1), Gebäude &amp; Stufen, Waren/Lager, Level/XP (Start 1), <strong>Bodenqualität (startet wieder bei Stufe 1)</strong>, Anbaugeräte, Offline-Stufe (wieder 8 Std.), Hof-Pass-Monat, Wochen-Ziele und die <strong>Hof-Betriebe (Anlagen, Leiter und Betriebs-Upgrades starten neu)</strong>.</p>' +
    '<button class="knopf gefahr gross" data-prestige="1"' + (info.moeglich ? '' : ' disabled') + '>👑 Hof übergeben und neu starten</button>' +
    (info.moeglich ? '' : '<p class="fussnote">Der Knopf wird aktiv, sobald beide Voraussetzungen erfüllt sind.</p>') +
    '</div>';
  el.innerHTML = html;
}

/* ---------- v13: Auto-Nachsaat-Auswahl in den Einstellungen ---------- */
var nachsaatListeOffen = false; // UI-Zustand: Pflanzen-Liste für „Feste Pflanze“ aufgeklappt

function autoNachsaatRendern() {
  var el = document.getElementById('autoNachsaatEinstellung');
  if (!el) return;
  var info = L.autoNachsaatInfo(zustand);
  var lvl = L.levelFuerXp(zustand.xp).level;
  var saeStufe = zustand.maschinen.saemaschine;
  var hatAuto = L.MASCHINEN.saemaschine.stufen[saeStufe - 1].autoNachsaat;
  var html = '<div class="karte-titel" style="margin-top:14px">🌱 Auto-Nachsaat</div>';
  if (!hatAuto) {
    html += '<p class="fussnote">Deine Sämaschine sät erst ab <strong>Stufe 3</strong> nach jeder Ernte automatisch nach (aktuell Stufe ' + saeStufe + '). Hier kannst du schon jetzt wählen, was sie dann säen soll.</p>';
  } else {
    html += '<p class="fussnote">Deine Sämaschine (Stufe ' + saeStufe + ') sät nach jeder Ernte automatisch nach. Wähle hier, was sie säen soll:</p>';
  }
  html += '<div class="knopf-reihe">' +
    '<button class="knopf' + (info.modus === 'gleiche' ? '' : ' sekundaer') + '" data-nachsaat-modus="gleiche">Gleiche Pflanze</button>' +
    '<button class="knopf' + (info.modus === 'fest' ? '' : ' sekundaer') + '" data-nachsaat-modus="fest">Feste Pflanze</button>' +
    '</div>';
  if (info.modus === 'gleiche' && !nachsaatListeOffen) {
    html += '<p class="fussnote">Aktuell wird nach der Ernte <strong>dieselbe Pflanze</strong> wieder gesät, die vorher auf dem Feld war.</p>';
  }
  if (info.modus === 'fest' || nachsaatListeOffen) {
    html += '<div class="pflanzen-liste" style="margin-top:10px">';
    L.PFLANZEN_IDS.forEach(function (pid) {
      var p = L.PFLANZEN[pid];
      var gesperrt = lvl < p.level;
      var gewaehlt = info.modus === 'fest' && info.pflanze === pid;
      var saatKosten = L.saatKostenCent(zustand, pid); // Sämaschine Stufe 5: −25 % Präzisions-Saat
      html += '<button class="pflanze-knopf" data-nachsaat-pflanze="' + pid + '"' + (gesperrt ? ' disabled' : '') + '>' +
        '<span class="waren-emoji">' + p.emoji + '</span>' +
        '<span class="waren-info"><span class="waren-name">' + p.name + '</span><br>' +
        '<span class="waren-details">Saat ' + L.formatGeld(saatKosten) + ' · wächst ' + L.formatDauer(p.wachstumMs) + ' · Ertrag ' + p.ertrag + ' Stück</span></span>' +
        '<span class="waren-details">' + (gesperrt ? 'ab Level ' + p.level : (gewaehlt ? '✓ gewählt' : '')) + '</span></button>';
    });
    html += '</div>';
    if (info.modus === 'fest' && info.pflanze) {
      html += '<p class="fussnote">Aktuell wird nach jeder Ernte <strong>' + L.PFLANZEN[info.pflanze].emoji + ' ' + L.PFLANZEN[info.pflanze].name + '</strong> gesät – egal, was vorher auf dem Feld war. Klappt das einmal nicht (Level fehlt oder Geld reicht nicht), wird stattdessen die bisherige Pflanze gesät.</p>';
    } else {
      html += '<p class="fussnote">Tippe eine Pflanze an – sie wird dann nach jeder Ernte automatisch gesät.</p>';
    }
  }
  el.innerHTML = html;
}

/* ---------- v12: Sicherungen (Auto-Backups) in den Einstellungen ---------- */

function backupListeRendern() {
  var el = document.getElementById('backupListe');
  if (!el) return;
  var liste = backupsLesen();
  var html = '<div class="karte-titel" style="margin-top:14px">💾 Sicherungen</div>';
  if (!liste.length) {
    html += '<p class="fussnote">Noch keine Sicherung vorhanden – sie entsteht automatisch beim Spielen.</p>';
  } else {
    html += '<p class="fussnote">Die App sichert deinen Spielstand automatisch (die letzten 3). Bei einem beschädigten Spielstand wird die jüngste intakte Sicherung von selbst geladen.</p>';
    for (var i = liste.length - 1; i >= 0; i--) {
      var zeitText = new Date(liste[i].zeit).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      html += '<div class="backup-eintrag"><span class="waren-info"><span class="waren-name">Sicherung</span><br>' +
        '<span class="waren-details">' + zeitText + ' Uhr</span></span>' +
        '<button class="knopf sekundaer" data-backup-wiederherstellen="' + i + '">Wiederherstellen</button></div>';
    }
  }
  el.innerHTML = html;
}

function backupWiederherstellen(index) {
  var liste = backupsLesen();
  var eintrag = liste[index];
  if (!eintrag) { toast('Diese Sicherung gibt es nicht mehr.', true); return; }
  var zeitText = new Date(eintrag.zeit).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (!confirm('Spielstand auf die Sicherung vom ' + zeitText + ' Uhr zurücksetzen? Dein aktueller Stand wird vorher sicherheitshalber als neue Sicherung abgelegt.')) return;
  var s = null;
  try { s = L.importieren(eintrag.daten); } catch (e) { s = null; }
  if (!s) { toast('Diese Sicherung ist leider beschädigt.', true); return; }
  backupErstellen(true); // aktuellen Stand vorher sichern
  zustand = s;
  geldAnzeigeWert = null; // Geld-Anzeige neu setzen (keine Zähl-Animation)
  letztesBekanntesLevel = L.levelFuerXp(zustand.xp).level;
  erfolgeFeierInit();
  blattSchliessen();
  nachAktion();
  toast('💾 Sicherung vom ' + zeitText + ' Uhr wiederhergestellt.');
}

/* ---------- Ansichten wechseln ---------- */

function ansichtZeigen(name) {
  aktiveAnsicht = name;
  document.querySelectorAll('.ansicht').forEach(function (el) { el.classList.remove('aktiv'); });
  document.getElementById('ansicht-' + name).classList.add('aktiv');
  document.querySelectorAll('.navi-knopf').forEach(function (el) {
    el.classList.toggle('aktiv', el.dataset.ansicht === name);
  });
  if (name === 'felder') felderRendern();
  if (name === 'auftraege') auftraegeRendern();
  if (name === 'markt') marktRendern();
  if (name === 'verarbeitung') verarbeitungRendern();
  if (name === 'betriebe') betriebeRendern(); // v15
  if (name === 'maschinen') maschinenRendern();
  if (name === 'upgrades') upgradesRendern();
  if (name === 'statistik') statistikRendern();
}

function nachAktion() {
  speichern();
  kopfAktualisieren();
  einfuehrungPruefenUndMelden(); // v12: Schritte sofort abhaken (z. B. erster Verkauf)
  erfolgeFeierPruefen(); // v12: neue Erfolge sofort feiern
  meilensteinePruefenUndMelden(); // v14 (Paket 11): Auszahlung + Meldung
  freischaltPruefenUndMelden(); // v14 (Paket 10): neue Freischaltungen einmalig feiern
  if (aktiveAnsicht === 'felder') felderRendern();
  if (aktiveAnsicht === 'auftraege') auftraegeRendern();
  if (aktiveAnsicht === 'markt') marktRendern();
  if (aktiveAnsicht === 'verarbeitung') verarbeitungRendern();
  if (aktiveAnsicht === 'betriebe') betriebeRendern(); // v15
  if (aktiveAnsicht === 'maschinen') maschinenRendern();
  if (aktiveAnsicht === 'upgrades') upgradesRendern();
  if (aktiveAnsicht === 'statistik') statistikRendern();
  if (offenesFeld) blattRendern();
}

/* ---------- Runde 3: Aktionen für Bello & Überraschungen ---------- */

function belloStreichelnAktion() {
  var r = L.belloStreicheln(zustand);
  if (ergebnisAnzeigen(r)) {
    toast('🐕💛 Bello freut sich! Wuff!');
    soundSpielen('bellen');
    vibrieren();
  }
  nachAktion();
}
function regenbogenAktion() {
  var r = L.regenbogenAbholen(zustand, Date.now());
  if (ergebnisAnzeigen(r)) {
    toast('🌈 Schatz gefunden: +' + L.formatGeld(r.betragCent) + '!');
    soundSpielen('funkeln');
  }
  nachAktion();
}
function sternschnuppeAktion() {
  var r = L.sternschnuppeAbholen(zustand, Date.now());
  if (ergebnisAnzeigen(r)) {
    toast('🌠 Wunsch erfüllt: +20 XP!');
    soundSpielen('funkeln');
  }
  nachAktion();
}

/* ---------- Ereignisse verdrahten ---------- */

function verdrahten() {
  document.querySelectorAll('.navi-knopf').forEach(function (el) {
    el.addEventListener('click', function () { soundSpielen('klick'); ansichtZeigen(el.dataset.ansicht); });
  });

  // AudioContext darf erst nach einer Nutzer-Interaktion starten (Autoplay-Regel)
  document.addEventListener('pointerdown', function () { audioBereit(); });

  // Tagesgeschenk abholen (Knopf wird ins Banner gerendert → Delegation)
  document.getElementById('geschenkBanner').addEventListener('click', function (ev) {
    if (!ev.target.closest('#geschenkAbholenKnopf')) return;
    var r = L.geschenkAbholen(zustand, Date.now());
    if (ergebnisAnzeigen(r)) {
      toast('🎁 Tagesgeschenk (Tag ' + r.tag + '): +' + L.formatGeld(r.geldCent) + (r.duengung ? ' + 1× Gratis-Düngung' : ''));
      soundSpielen('muenze');
    }
    nachAktion();
  });

  // Sammel-Ernte (Paket 2)
  document.getElementById('alleErntenKnopf').addEventListener('click', function () {
    var r = L.alleErnten(zustand, Date.now());
    var text = '';
    if (r.geerntet > 0) {
      text = '🧺 ' + r.geerntet + ' Feld(er) geerntet';
      if (r.funde > 0) text += ' · ' + r.funde + '× Fund 🎁';
      soundSpielen('ernte');
      vibrieren();
    }
    if (r.uebersprungenSilo > 0) text += (text ? ' · ' : '') + r.uebersprungenSilo + ' Feld(er) blieben stehen – Silo voll';
    if (!text) text = 'Gerade ist nichts erntereif.';
    toast(text, r.geerntet === 0);
    nachAktion();
  });

  // Sammel-Aktionen „Alles pflügen“ & „Alles säen“ (v11, Warteschlangen)
  document.getElementById('allePfluegenKnopf').addEventListener('click', function () {
    var r = L.allesPfluegen(zustand, Date.now());
    var text = '';
    if (r.gestartet > 0) text = '🚜 ' + r.gestartet + ' Feld(er) werden gepflügt';
    if (r.wartend > 0) text += (text ? ', ' : '🚜 ') + r.wartend + ' Feld(er) warten auf den Traktor';
    if (!text) text = 'Gerade gibt es keine brach liegenden Felder.';
    toast(text, !r.gestartet && !r.wartend);
    if (r.gestartet > 0) { soundSpielen('klick'); vibrieren(); }
    nachAktion();
  });
  document.getElementById('alleSaeenKnopf').addEventListener('click', function () {
    soundSpielen('klick');
    allesSaeenOeffnen();
  });
  // „Alles säen“-Blatt: Pflanzen-Wahl → Bestätigung → Start (eigener Modus,
  // der Feld-Menü-Handler oben greift nur bei offenem Feld).
  document.getElementById('blattInhalt').addEventListener('click', function (ev) {
    if (!allesSaeenModus) return;
    var wahl = ev.target.closest('[data-alles-saat]');
    if (wahl) {
      allesSaeenModus = { schritt: 'bestaetigung', pflanze: wahl.dataset.allesSaat };
      allesSaeenRendern();
      return;
    }
    if (ev.target.closest('[data-alles-saat-zurueck]')) {
      allesSaeenModus = { schritt: 'wahl' };
      allesSaeenRendern();
      return;
    }
    var start = ev.target.closest('[data-alles-saat-start]');
    if (start) {
      var r = L.allesSaeen(zustand, start.dataset.allesSaatStart, Date.now());
      if (ergebnisAnzeigen(r)) {
        var text = '🌱 ' + r.gestartet + ' Feld(er) werden gesät';
        if (r.wartend > 0) text += ', ' + r.wartend + ' warten in der Warteschlange';
        if (r.nichtEingereiht > 0) text += ' · Geld reichte nur für ' + r.eingereiht + ' von ' + (r.eingereiht + r.nichtEingereiht) + ' Feldern';
        toast(text);
        soundSpielen('klick');
        blattSchliessen();
      }
      nachAktion();
    }
  });

  // Markt-Steuerung (Paket 6): Sortierung & Filter werden im Spielstand gespeichert
  document.getElementById('marktSortierung').addEventListener('change', function (ev) {
    if (!zustand.marktAnsicht) zustand.marktAnsicht = { sortierung: 'standard', nurBestand: false };
    zustand.marktAnsicht.sortierung = ev.target.value;
    speichern();
    marktRendern();
  });
  document.getElementById('marktNurBestand').addEventListener('change', function (ev) {
    if (!zustand.marktAnsicht) zustand.marktAnsicht = { sortierung: 'standard', nurBestand: false };
    zustand.marktAnsicht.nurBestand = !!ev.target.checked;
    speichern();
    marktRendern();
  });

  // Verarbeitung: „Alles abholen“ (Paket 2)
  document.getElementById('verarbeitungAllesKnopf').addEventListener('click', function () {
    var r = L.verarbeitungAllesAbholen(zustand, Date.now());
    if (r.geholt.length) {
      toast('📦 Abgeholt: ' + r.geholt.map(function (g) { return g.menge + ' × ' + L.WAREN[g.ware].name; }).join(', '));
      soundSpielen('ernte');
    } else {
      toast('Noch nichts fertig zum Abholen.', true);
    }
    nachAktion();
  });

  // v15: Hof-Betriebe – ein delegierter Listener für Umschalter, Käufe,
  // Zyklus-Starts, Leiter und Betriebs-Upgrades.
  document.getElementById('betriebInhalt').addEventListener('click', function (ev) {
    var mengeKnopf = ev.target.closest('[data-kaufmenge]');
    var kaufen = ev.target.closest('[data-betrieb-kaufen]');
    var starten = ev.target.closest('[data-betrieb-starten]');
    var leiter = ev.target.closest('[data-leiter-kaufen]');
    var upgrade = ev.target.closest('[data-betrieb-upgrade]');
    if (mengeKnopf) {
      var m = mengeKnopf.dataset.kaufmenge;
      var r = L.betriebKaufMengeSetzen(zustand, m === 'max' ? 'max' : parseInt(m, 10));
      if (ergebnisAnzeigen(r)) toast('🛒 Kauf-Menge: ' + (m === 'max' ? 'Max' : '×' + m));
      nachAktion();
    } else if (kaufen) {
      var idK = kaufen.dataset.betriebKaufen;
      var rk = L.betriebKaufen(zustand, idK);
      if (ergebnisAnzeigen(rk)) toast(L.BETRIEBE[idK].emoji + ' ' + rk.gekauft + ' Anlage(n) für den ' + L.BETRIEBE[idK].name + ' gekauft (' + L.formatGeld(rk.kostenCent) + ')');
      nachAktion();
    } else if (starten) {
      var idS = starten.dataset.betriebStarten;
      var rs = L.betriebStarten(zustand, idS, Date.now());
      if (ergebnisAnzeigen(rs)) toast('▶ Zyklus im ' + L.BETRIEBE[idS].name + ' läuft …');
      nachAktion();
    } else if (leiter) {
      var idL = leiter.dataset.leiterKaufen;
      var rl = L.betriebLeiterKaufen(zustand, idL);
      if (ergebnisAnzeigen(rl)) toast(L.BETRIEBE[idL].leiterEmoji + ' ' + L.BETRIEBE[idL].leiterName + ' leitet jetzt den ' + L.BETRIEBE[idL].name + ' – läuft automatisch! ✅');
      nachAktion();
    } else if (upgrade) {
      var uid = upgrade.dataset.betriebUpgrade;
      var ru = L.betriebUpgradeKaufen(zustand, uid);
      if (ergebnisAnzeigen(ru)) toast('⭐ Betriebs-Upgrade gekauft!');
      nachAktion();
    }
  });

  // Upgrades: „Honig & Eier einsammeln“ (Paket 2)
  document.getElementById('tiereSammelnKnopf').addEventListener('click', function () {
    var r = L.tiereAllesSammeln(zustand);
    if (r.geholt.length) {
      toast('Eingesammelt: ' + r.geholt.map(function (g) { return g.menge + ' × ' + L.WAREN[g.ware].name; }).join(', ') + ' ins Silo');
      soundSpielen('ernte');
    } else {
      toast('Gerade kein Honig und keine Eier zum Einsammeln da (oder das Silo ist zu voll).', true);
    }
    nachAktion();
  });

  // Sound-/Vibrations-Schalter (Paket 5)
  document.getElementById('tonSchalter').addEventListener('click', function () {
    if (!zustand.einstellungen) zustand.einstellungen = { ton: true, vibration: true };
    zustand.einstellungen.ton = !zustand.einstellungen.ton;
    speichern();
    statistikRendern();
    if (zustand.einstellungen.ton) soundSpielen('klick');
    toast('🔊 Töne sind jetzt ' + (zustand.einstellungen.ton ? 'an' : 'aus') + '.');
  });
  document.getElementById('vibrationSchalter').addEventListener('click', function () {
    if (!zustand.einstellungen) zustand.einstellungen = { ton: true, vibration: true };
    zustand.einstellungen.vibration = !zustand.einstellungen.vibration;
    speichern();
    statistikRendern();
    if (zustand.einstellungen.vibration) vibrieren();
    toast('📳 Vibration ist jetzt ' + (zustand.einstellungen.vibration ? 'an' : 'aus') + '.');
  });

  // v12: Animationen reduzieren, Grafik-Modus, Einführung, Teilen, Backups
  document.getElementById('animSchalter').addEventListener('click', function () {
    L.einstellungenSicher(zustand);
    zustand.einstellungen.animationenReduziert = !zustand.einstellungen.animationenReduziert;
    speichern();
    animationsEinstellungAnwenden();
    statistikRendern();
    toast(zustand.einstellungen.animationenReduziert
      ? '✨ Animationen sind jetzt reduziert (ruhiger, akkuschonend).'
      : '✨ Animationen sind wieder voll an.');
  });
  document.getElementById('grafikAuswahl').addEventListener('change', function (ev) {
    L.einstellungenSicher(zustand);
    zustand.einstellungen.grafik = ev.target.value;
    speichern();
    grafikAnwenden();
    toast('🖼️ Grafik-Modus: ' + (ev.target.value === '2d' ? '2D' : ev.target.value === '3d' ? '3D' : 'Automatisch') + ' – übernommen.');
  });
  // v13: Auto-Nachsaat-Auswahl – Delegation, weil die Pflanzen-Liste dynamisch gerendert wird
  document.getElementById('autoNachsaatEinstellung').addEventListener('click', function (ev) {
    var modusKnopf = ev.target.closest('[data-nachsaat-modus]');
    var pflanzenKnopf = ev.target.closest('[data-nachsaat-pflanze]');
    if (modusKnopf) {
      if (modusKnopf.dataset.nachsaatModus === 'gleiche') {
        nachsaatListeOffen = false;
        L.autoNachsaatSetzen(zustand, 'gleiche');
        speichern();
        statistikRendern();
        toast('🌱 Auto-Nachsaat: Es wird wieder die gleiche Pflanze wie vorher gesät.');
      } else {
        nachsaatListeOffen = true; // Liste aufklappen – erst das Antippen einer Pflanze setzt den Modus
        statistikRendern();
      }
      return;
    }
    if (pflanzenKnopf && !pflanzenKnopf.disabled) {
      var pid = pflanzenKnopf.dataset.nachsaatPflanze;
      var r = L.autoNachsaatSetzen(zustand, 'fest', pid);
      if (ergebnisAnzeigen(r)) {
        nachsaatListeOffen = false;
        speichern();
        statistikRendern();
        toast('🌱 Auto-Nachsaat: Nach jeder Ernte wird jetzt ' + L.PFLANZEN[pid].name + ' gesät.');
      }
    }
  });
  document.getElementById('einfuehrungKnopf').addEventListener('click', function () {
    L.einfuehrungNeustarten(zustand);
    speichern();
    ansichtZeigen('felder');
    einfuehrungRendern();
    toast('🧭 Die Einführung läuft wieder – oben über deinen Feldern. (Diesmal ohne Belohnungen.)');
  });
  document.getElementById('teilenKnopf').addEventListener('click', function () {
    var text = L.hofTeilenText(zustand, Date.now());
    if (navigator.share) {
      navigator.share({ title: 'Chantis Farm', text: text }).catch(function () { /* Abbruch ist okay */ });
      return;
    }
    var feldEl = document.getElementById('teilenFeld');
    var kopiert = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast('📤 Hof-Text kopiert – du kannst ihn jetzt überall einfügen.');
      }, function () {
        feldEl.value = text;
        feldEl.classList.remove('versteckt');
        feldEl.select();
        toast('📤 Kopieren ging nicht automatisch – der Text steht im Feld, bitte von Hand kopieren.', true);
      });
      kopiert = true;
    }
    if (!kopiert) {
      feldEl.value = text;
      feldEl.classList.remove('versteckt');
      feldEl.select();
      toast('📤 Der Hof-Text steht im Feld – einfach kopieren.');
    }
  });
  document.getElementById('backupListe').addEventListener('click', function (ev) {
    var knopf = ev.target.closest('[data-backup-wiederherstellen]');
    if (knopf) backupWiederherstellen(parseInt(knopf.dataset.backupWiederherstellen, 10));
  });

  // v12: Willkommen, Einführung-Überspringen, Feier-Karte, Hinweis-Knöpfe
  document.getElementById('willkommenLosKnopf').addEventListener('click', function () {
    soundSpielen('klick');
    willkommenFertig(false);
  });
  document.getElementById('willkommenSkipKnopf').addEventListener('click', function () {
    willkommenFertig(true);
    toast('Einführung übersprungen – du findest alles Wichtige in der Anleitung (Statistik).');
  });
  document.getElementById('einfuehrungBanner').addEventListener('click', function (ev) {
    if (!ev.target.closest('#einfuehrungSkipKnopf')) return;
    L.einfuehrungUeberspringen(zustand);
    speichern();
    einfuehrungRendern();
    toast('🧭 Einführung übersprungen. In den Einstellungen kannst du sie jederzeit erneut starten.');
  });
  document.getElementById('feierSchliessen').addEventListener('click', feierKarteSchliessen);
  document.getElementById('feierKarte').addEventListener('click', function (ev) {
    if (ev.target.id === 'feierKarte') feierKarteSchliessen();
  });
  document.getElementById('fehlerOkKnopf').addEventListener('click', function () {
    document.getElementById('fehlerHinweis').classList.add('versteckt');
  });
  document.getElementById('installOkKnopf').addEventListener('click', function () {
    document.getElementById('installHinweis').classList.add('versteckt');
    try { localStorage.setItem(INSTALL_FLAG, '1'); } catch (e) { /* egal */ }
  });

  document.getElementById('feldRaster').addEventListener('click', function (ev) {
    var kauf = ev.target.closest('[data-kaufen]');
    if (kauf) {
      var r = L.feldKaufen(zustand);
      if (ergebnisAnzeigen(r)) toast('Feld ' + r.feldId + ' gekauft!');
      nachAktion();
      return;
    }
    var feldEl = ev.target.closest('[data-feld]');
    if (feldEl) blattOeffnen(parseInt(feldEl.dataset.feld, 10));
  });

  // Runde 3: Hof-Extras (Überraschungen, Ernte-Rennen, Bello streicheln)
  document.getElementById('hofExtras').addEventListener('click', function (ev) {
    var ue = ev.target.closest('[data-ueberraschung]');
    if (ue) {
      if (ue.dataset.ueberraschung === 'regenbogen') regenbogenAktion();
      else sternschnuppeAktion();
      return;
    }
    if (ev.target.closest('[data-rennen-starten]')) {
      var rr2 = L.rennenStarten(zustand, Date.now());
      if (ergebnisAnzeigen(rr2)) {
        toast('🏁 Rennen läuft! Ernte ' + rr2.ziel + ' Stück in 10 Minuten – viel Erfolg!');
        soundSpielen('fanfare');
      }
      nachAktion();
      return;
    }
    if (ev.target.closest('[data-bello-streicheln]')) { belloStreichelnAktion(); return; }
  });

  // 3D-Ansicht: Tippen auf eine Parzelle (Raycast) öffnet dasselbe Menü /
  // denselben Kauf wie die Feld-Karten darunter.
  var szeneLeinwand = document.getElementById('szene3dLeinwand');
  if (szeneLeinwand) {
    szeneLeinwand.addEventListener('click', function (ev) {
      if (!modus3D || !szene3d) return;
      var feldId = szene3d.feldBei(ev.clientX, ev.clientY);
      if (!feldId) return;
      soundSpielen('klick');
      // Runde 3: Sonder-Treffer in der 3D-Szene (Bello, Regenbogen, Sternschnuppe)
      if (feldId === 'bello') { belloStreichelnAktion(); return; }
      if (feldId === 'regenbogen') { regenbogenAktion(); return; }
      if (feldId === 'schnuppe') { sternschnuppeAktion(); return; }
      if (feldId > zustand.felderBesitz) {
        var rk = L.feldKaufen(zustand);
        if (ergebnisAnzeigen(rk)) toast('Feld ' + rk.feldId + ' gekauft!');
        nachAktion();
      } else {
        blattOeffnen(feldId);
      }
    });
    window.addEventListener('resize', function () {
      if (modus3D && szene3d) { szene3d.groesseSetzen(); szene3dAktualisieren(true); }
    });
  }

  document.getElementById('blattSchliessen').addEventListener('click', blattSchliessen);
  document.getElementById('blattRuecken').addEventListener('click', function (ev) {
    if (ev.target === this) blattSchliessen();
  });

  document.getElementById('blattInhalt').addEventListener('click', function (ev) {
    if (!offenesFeld) return;
    var jetzt = Date.now();
    var saat = ev.target.closest('[data-saat]');
    if (saat) {
      var rs = L.saeenStarten(zustand, offenesFeld, saat.dataset.saat, jetzt);
      if (ergebnisAnzeigen(rs)) toast(rs.gratis ? 'Säen gestartet – dank Vogelscheuche gratis! ✨' : 'Säen gestartet');
      nachAktion();
      return;
    }
    // v14 (Paket 8): Direktsaat auf brachem Feld
    var saatDirekt = ev.target.closest('[data-saat-direkt]');
    if (saatDirekt) {
      var rd = L.saeenStarten(zustand, offenesFeld, saatDirekt.dataset.saatDirekt, jetzt, { direktsaat: true });
      if (ergebnisAnzeigen(rd)) toast('🌱 Direktsaat gestartet – ganz ohne Pflügen (dauert dafür länger)');
      nachAktion();
      return;
    }
    // v14 (Paket 1): Feld-Automatik schalten / Pflanze wählen
    var autoKnopf = ev.target.closest('[data-automatik]');
    if (autoKnopf) {
      var ra = L.automatikSetzen(zustand, offenesFeld, autoKnopf.dataset.automatik === 'an', null);
      if (ergebnisAnzeigen(ra)) toast(autoKnopf.dataset.automatik === 'an' ? '🤖 Automatik läuft – dieses Feld macht jetzt alles selbst.' : '🤖 Automatik ausgeschaltet.');
      nachAktion();
      return;
    }
    var autoPflanze = ev.target.closest('[data-automatik-pflanze]');
    if (autoPflanze) {
      var rp = L.automatikSetzen(zustand, offenesFeld, true, autoPflanze.dataset.automatikPflanze);
      if (ergebnisAnzeigen(rp)) toast('🤖 Automatik baut jetzt ' + L.PFLANZEN[autoPflanze.dataset.automatikPflanze].name + ' an.');
      nachAktion();
      return;
    }
    // v14 (Paket 6): Boden verbessern
    var bodenKnopf = ev.target.closest('[data-boden-kaufen]');
    if (bodenKnopf) {
      var rb = L.bodenKaufen(zustand, offenesFeld);
      if (ergebnisAnzeigen(rb)) toast('🌱 Boden verbessert – mehr Ertrag auf diesem Feld!');
      nachAktion();
      return;
    }
    var aktion = ev.target.closest('[data-aktion]');
    if (!aktion) return;
    var typ = aktion.dataset.aktion;
    var r = null;
    if (typ === 'pfluegen') r = L.pfluegenStarten(zustand, offenesFeld, jetzt);
    if (typ === 'ernten') r = L.erntenStarten(zustand, offenesFeld, jetzt);
    if (typ === 'duengen') r = L.duengen(zustand, offenesFeld);
    if (typ === 'kompost-duengen') r = L.duengenMitKompost(zustand, offenesFeld);
    if (typ === 'wunder-duengen') r = L.duengenMitWunder(zustand, offenesFeld);
    if (typ === 'behandeln') r = L.schaedlingBehandeln(zustand, offenesFeld);
    if (typ === 'bewaesserung') r = L.bewaesserungKaufen(zustand, offenesFeld);
    if (typ === 'baum') r = L.baumPflanzen(zustand, offenesFeld, jetzt);
    if (typ === 'reben') r = L.rebenPflanzen(zustand, offenesFeld, jetzt);
    if (typ === 'gewaechshaus') r = L.gewaechshausKaufen(zustand, offenesFeld);
    if (typ === 'aepfel-ernten') r = L.aepfelErnten(zustand, offenesFeld);
    if (typ === 'trauben-ernten') r = L.traubenErnten(zustand, offenesFeld);
    if (typ === 'warteschlange-entfernen') r = L.warteschlangeEntfernen(zustand, offenesFeld);
    if (r && ergebnisAnzeigen(r)) {
      if (typ === 'aepfel-ernten') toast('🍎 ' + r.menge + ' Äpfel ins Silo geerntet' + (r.albumNeu ? ' · 📖 Neu im Album! +' + L.formatGeld(r.albumBonusCent) : ''));
      else if (typ === 'trauben-ernten') toast('🍇 ' + r.menge + ' Trauben ins Silo geerntet' + (r.albumNeu ? ' · 📖 Neu im Album! +' + L.formatGeld(r.albumBonusCent) : ''));
      else if (typ === 'duengen' && r.gratis) toast('🎁 Gratis-Düngung genutzt (+50 % Ertrag)');
      else toast({ pfluegen: 'Pflügen gestartet', ernten: 'Ernte gestartet', duengen: 'Feld gedüngt (+50 % Ertrag)', 'kompost-duengen': '♻️ Mit Kompost gedüngt (+50 % Ertrag, gratis)', 'wunder-duengen': '✨ Mit Wunderdünger gedüngt (+50 % Ertrag, +10 % Gold-Chance)', behandeln: 'Blattläuse behandelt – wieder voller Ertrag', bewaesserung: 'Bewässerung gebaut', baum: '🌳 Apfelbaum gepflanzt – er wächst jetzt 30 Min.', reben: '🍇 Weinreben gepflanzt – sie wachsen jetzt 45 Min.', gewaechshaus: '🏠 Gewächshaus gebaut (+30 % Wachstum)', 'warteschlange-entfernen': '⏳ Feld aus der Warteschlange genommen' }[typ] || 'Erledigt');
      if (typ === 'ernten') soundSpielen('klick');
    }
    nachAktion();
  });

  // v14 (Paket 3): Auto-Verkauf-Schwelle ändern
  document.getElementById('marktListe').addEventListener('change', function (ev) {
    var auswahl = ev.target.closest('[data-auto-verkauf]');
    if (!auswahl) return;
    var r = L.autoVerkaufSetzen(zustand, auswahl.dataset.autoVerkauf, parseFloat(auswahl.value));
    if (ergebnisAnzeigen(r)) {
      toast(parseFloat(auswahl.value) > 0
        ? '🤖 Auto-Verkauf für ' + L.wareName(auswahl.dataset.autoVerkauf) + ' aktiv: Normal-Bestand wird ab ' + Math.round(parseFloat(auswahl.value) * 100) + ' % des Basispreises verkauft.'
        : '🤖 Auto-Verkauf für ' + L.wareName(auswahl.dataset.autoVerkauf) + ' ausgeschaltet.');
    }
    nachAktion();
  });

  document.getElementById('marktListe').addEventListener('click', function (ev) {
    var qualitaetKnopf = ev.target.closest('[data-verkauf-qualitaet]');
    if (qualitaetKnopf) {
      var pidQ = qualitaetKnopf.dataset.ware;
      var qualitaet = qualitaetKnopf.dataset.verkaufQualitaet;
      var rq = L.verkaufen(zustand, pidQ, 'alles', Date.now(), qualitaet);
      if (ergebnisAnzeigen(rq)) { toast((qualitaet === 'gold' ? '🥇' : '🥈') + ' ' + L.wareName(pidQ) + ' (' + qualitaet + ') verkauft für ' + L.formatGeld(rq.umsatzCent)); soundSpielen('muenze'); }
      nachAktion();
      return;
    }
    var einzel = ev.target.closest('[data-verkauf]');
    var alles = ev.target.closest('[data-verkauf-alles]');
    if (einzel) {
      var pid = einzel.dataset.verkauf;
      var eingabe = document.getElementById('menge-' + pid);
      var menge = parseInt(eingabe && eingabe.value, 10);
      if (!menge || menge <= 0) { toast('Bitte zuerst eine Menge eingeben.', true); return; }
      var r = L.verkaufen(zustand, pid, menge, Date.now());
      if (ergebnisAnzeigen(r)) { toast('Verkauft für ' + L.formatGeld(r.umsatzCent) + (r.fundBonusCent ? ' – inkl. Glücksklee-Bonus +10 % 🍀' : '')); soundSpielen('muenze'); }
      nachAktion();
    } else if (alles) {
      var pid2 = alles.dataset.verkaufAlles;
      var r2 = L.verkaufen(zustand, pid2, 'alles', Date.now());
      if (ergebnisAnzeigen(r2)) { toast('Verkauft für ' + L.formatGeld(r2.umsatzCent)); soundSpielen('muenze'); }
      nachAktion();
    }
  });

  // Händler Kalle (Runde 3): Verkaufen + Kompost/Wunderdünger kaufen
  document.getElementById('kalleKarte').addEventListener('click', function (ev) {
    if (ev.target.closest('[data-kalle-verkauf]')) {
      var eingabeK = document.getElementById('menge-kalle');
      var mengeK = parseInt(eingabeK && eingabeK.value, 10);
      if (!mengeK || mengeK <= 0) { toast('Bitte zuerst eine Menge eingeben.', true); return; }
      var rk = L.kalleVerkaufen(zustand, mengeK, Date.now());
      if (ergebnisAnzeigen(rk)) { toast('🧙 Kalle kauft ' + rk.menge + ' × ' + L.wareName(rk.ware) + ' für ' + L.formatGeld(rk.umsatzCent) + ' (Festpreis!)'); soundSpielen('muenze'); }
      nachAktion();
    } else if (ev.target.closest('[data-kalle-kompost]')) {
      var rkk = L.kalleKompostKaufen(zustand, 1, Date.now());
      if (ergebnisAnzeigen(rkk)) toast('♻️ 1× Kompost bei Kalle gekauft – liegt im Kompost-Lager.');
      nachAktion();
    } else if (ev.target.closest('[data-kalle-wunder]')) {
      var rkw = L.kalleWunderKaufen(zustand, 1, Date.now());
      if (ergebnisAnzeigen(rkw)) toast('✨ 1× Wunderdünger bei Kalle gekauft – im Feld-Menü beim Düngen nutzbar.');
      nachAktion();
    }
  });

  document.getElementById('allesVerkaufenKnopf').addEventListener('click', function () {
    var gesamt = 0, etwas = false;
    L.ALLE_WAREN_IDS.forEach(function (pid) {
      if (L.lagerGesamt(zustand, pid) > 0) {
        var r = L.verkaufen(zustand, pid, 'alles', Date.now());
        if (r.ok) { gesamt += r.umsatzCent; etwas = true; }
      }
    });
    if (etwas) { toast('Alles verkauft für ' + L.formatGeld(gesamt)); soundSpielen('muenze'); }
    else toast('Das Silo ist leer.', true);
    nachAktion();
  });

  document.getElementById('verarbeitungListe').addEventListener('click', function (ev) {
    var kaufen = ev.target.closest('[data-gebaeude-kaufen]');
    var starten = ev.target.closest('[data-verarbeitung-starten]');
    var abholen = ev.target.closest('[data-verarbeitung-abholen]');
    var ausbau = ev.target.closest('[data-gebaeude-ausbau]');
    var autoSchalter = ev.target.closest('[data-auto-verarbeitung]');
    if (ausbau) {
      var gidB = ausbau.dataset.gebaeudeAusbau;
      var rAus = L.gebaeudeAusbauen(zustand, gidB);
      if (ergebnisAnzeigen(rAus)) toast('⬆️ ' + L.VERARBEITUNG[gidB].name + ' ist jetzt Stufe ' + L.verarbeitungStufe(zustand, gidB) + '!');
      nachAktion();
    } else if (autoSchalter) {
      var gidAuto = autoSchalter.dataset.autoVerarbeitung;
      var vAutoZustand = zustand.verarbeitung[gidAuto];
      var rAuto = L.verarbeitungAutoSetzen(zustand, gidAuto, !(vAutoZustand && vAutoZustand.auto));
      if (ergebnisAnzeigen(rAuto)) toast('🤖 Auto-Verarbeitung für die ' + L.VERARBEITUNG[gidAuto].name + (vAutoZustand && vAutoZustand.auto ? ' ausgeschaltet.' : ' eingeschaltet (1 € Strom je Lauf).'));
      nachAktion();
    } else if (kaufen) {
      var gidK = kaufen.dataset.gebaeudeKaufen;
      var rk = L.gebaeudeKaufen(zustand, gidK);
      if (ergebnisAnzeigen(rk)) toast(L.VERARBEITUNG[gidK].emoji + ' ' + L.VERARBEITUNG[gidK].name + ' gebaut!');
      nachAktion();
    } else if (starten) {
      var gidS = starten.dataset.verarbeitungStarten;
      var rs2 = L.verarbeitungStarten(zustand, gidS, Date.now());
      if (ergebnisAnzeigen(rs2)) toast('⚙️ Verarbeitung in der ' + L.VERARBEITUNG[gidS].name + ' gestartet');
      nachAktion();
    } else if (abholen) {
      var gidA = abholen.dataset.verarbeitungAbholen;
      var ra = L.verarbeitungAbholen(zustand, gidA, Date.now());
      if (ergebnisAnzeigen(ra)) toast(L.WAREN[ra.ware].emoji + ' ' + ra.menge + ' × ' + L.WAREN[ra.ware].name + ' ins Silo geholt' + (ra.albumNeu ? ' · 📖 Neu im Album! +' + L.formatGeld(ra.albumBonusCent) : ''));
      nachAktion();
    }
  });

  document.getElementById('maschinenListe').addEventListener('click', function (ev) {
    var knopf = ev.target.closest('[data-maschine]');
    if (!knopf) return;
    var r = L.maschineKaufen(zustand, knopf.dataset.maschine);
    if (ergebnisAnzeigen(r)) toast('Maschine verbessert!');
    nachAktion();
  });

  // v14 (Paket 8): Anbaugeräte kaufen
  document.getElementById('geraeteListe').addEventListener('click', function (ev) {
    var knopf = ev.target.closest('[data-geraet-kaufen]');
    if (!knopf) return;
    var gid = knopf.dataset.geraetKaufen;
    var r = L.geraetKaufen(zustand, gid);
    if (ergebnisAnzeigen(r)) toast(L.GERAETE[gid].emoji + ' ' + L.GERAETE[gid].name + ' gekauft!');
    nachAktion();
  });

  // Lackierungs-Laden (Runde 3): kaufen setzt die Farbe gleich aktiv
  document.getElementById('skinShop').addEventListener('click', function (ev) {
    var kaufen = ev.target.closest('[data-skin-kaufen]');
    var waehlen = ev.target.closest('[data-skin-waehlen]');
    if (kaufen) {
      var teileK = kaufen.dataset.skinKaufen.split(':');
      var rk = L.skinKaufen(zustand, teileK[0], teileK[1]);
      if (ergebnisAnzeigen(rk)) toast('🎨 Lackierung gekauft und angewendet!');
      nachAktion();
    } else if (waehlen) {
      var teileW = waehlen.dataset.skinWaehlen.split(':');
      var rw = L.skinWaehlen(zustand, teileW[0], teileW[1]);
      if (ergebnisAnzeigen(rw)) toast('🎨 Lackierung angewendet!');
      nachAktion();
    }
  });

  document.getElementById('auftragListe').addEventListener('click', function (ev) {
    var liefern = ev.target.closest('[data-liefern]');
    var ablehnen = ev.target.closest('[data-ablehnen]');
    if (liefern) {
      var r = L.auftragLiefern(zustand, parseInt(liefern.dataset.liefern, 10), Date.now());
      if (ergebnisAnzeigen(r)) { toast('📋 Auftrag erfüllt! +' + L.formatGeld(r.belohnungCent) + ' (inkl. Bonus)'); soundSpielen('muenze'); }
      nachAktion();
    } else if (ablehnen) {
      var r2 = L.auftragAblehnen(zustand, parseInt(ablehnen.dataset.ablehnen, 10), Date.now());
      if (ergebnisAnzeigen(r2)) toast('Auftrag abgelehnt – ein neuer ist da.');
      nachAktion();
    }
  });

  document.getElementById('upgradeListe').addEventListener('click', function (ev) {
    var kaufen = ev.target.closest('[data-tier-kaufen]');
    var sammeln = ev.target.closest('[data-tier-sammeln]');
    var helfer = ev.target.closest('[data-helfer]');
    var lisa = ev.target.closest('[data-lisa]');
    var belloKaufen = ev.target.closest('[data-bello-kaufen]');
    var dekoKaufen = ev.target.closest('[data-deko-kaufen]');
    var kompostKaufen = ev.target.closest('[data-kompost-kaufen]');
    var kompostStarten = ev.target.closest('[data-kompost-starten]');
    if (kaufen) {
      var art = kaufen.dataset.tierKaufen;
      var r = art === 'bienen' ? L.bienenKaufen(zustand) : L.huehnerKaufen(zustand);
      if (ergebnisAnzeigen(r)) toast(art === 'bienen' ? '🐝 Bienenstock gekauft – die Bienen arbeiten ab jetzt für dich!' : '🐔 Hühnerstall gekauft – 6 Hühner legen ab jetzt Eier!');
      nachAktion();
    } else if (sammeln) {
      var art2 = sammeln.dataset.tierSammeln;
      var r2 = art2 === 'bienen' ? L.honigErnten(zustand) : L.eierSammeln(zustand);
      if (ergebnisAnzeigen(r2)) toast(art2 === 'bienen' ? '🍯 ' + r2.menge + ' Gläser Honig ins Silo geerntet' : '🥚 ' + r2.menge + ' Eier ins Silo gesammelt');
      nachAktion();
    } else if (helfer) {
      var rh = L.helferAnheuern(zustand, Date.now(), (zustand.helfer && zustand.helfer.rolle) || undefined);
      if (ergebnisAnzeigen(rh)) {
        toast('🧑‍🌾 Karl ist angeheuert – er arbeitet bis ' + new Date(rh.aktivBis).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr für dich!');
        soundSpielen('fanfare');
      }
      nachAktion();
    } else if (ev.target.closest('[data-helfer-rolle]')) {
      // v14 (Paket 2): Rolle vorwählen (wird beim Anheuern übernommen)
      if (!zustand.helfer) zustand.helfer = { aktivBis: 0, karlAktionen: 0, rolle: null };
      zustand.helfer.rolle = ev.target.closest('[data-helfer-rolle]').dataset.helferRolle;
      speichern();
      upgradesRendern();
    } else if (lisa) {
      var rl = L.lisaAnheuern(zustand, Date.now(), (zustand.lisa && zustand.lisa.rolle) || undefined);
      if (ergebnisAnzeigen(rl)) {
        toast('👩‍🌾 Lisa ist angeheuert – sie sammelt Honig & Eier und holt Verarbeitung ab, bis ' + new Date(rl.aktivBis).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr!');
        soundSpielen('fanfare');
      }
      nachAktion();
    } else if (ev.target.closest('[data-lisa-rolle]')) {
      if (!zustand.lisa) zustand.lisa = { aktivBis: 0, rolle: null };
      zustand.lisa.rolle = ev.target.closest('[data-lisa-rolle]').dataset.lisaRolle;
      speichern();
      upgradesRendern();
    } else if (ev.target.closest('[data-tom]')) {
      var rt = L.tomAnheuern(zustand, Date.now());
      if (ergebnisAnzeigen(rt)) {
        toast('🧢 Tom ist angeheuert – er sammelt Honig & Eier und behandelt Blattläuse, bis ' + new Date(rt.aktivBis).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr!');
        soundSpielen('fanfare');
      }
      nachAktion();
    } else if (ev.target.closest('[data-forschung]')) {
      var zid = ev.target.closest('[data-forschung]').dataset.forschung;
      var rf = L.forschungKaufen(zustand, zid);
      if (ergebnisAnzeigen(rf)) toast('🔬 Forschung „' + L.FORSCHUNG[zid].name + '“ ist jetzt Stufe ' + zustand.forschung[zid] + '!');
      nachAktion();
    } else if (ev.target.closest('[data-offline-kaufen]')) {
      var ro = L.offlineKaufen(zustand);
      if (ergebnisAnzeigen(ro)) toast('🌙 Offline-Ausbau gekauft – jetzt werden ' + L.OFFLINE_STUFEN[zustand.offlineStufe - 1].stunden + ' Stunden nachgeholt!');
      nachAktion();
    } else if (ev.target.closest('[data-tier-ausbau]')) {
      var artA = ev.target.closest('[data-tier-ausbau]').dataset.tierAusbau;
      var rta = L.tiereAusbauen(zustand, artA);
      if (ergebnisAnzeigen(rta)) toast('⬆️ ' + (artA === 'bienen' ? 'Bienenstock' : 'Hühnerstall') + ' ist jetzt Stufe ' + L.tiereStufe(zustand, artA) + '!');
      nachAktion();
    } else if (belloKaufen) {
      var rbk = L.belloKaufen(zustand);
      if (ergebnisAnzeigen(rbk)) { toast('🐕 Bello gehört jetzt zu deinem Hof! Er läuft in der 3D-Ansicht herum – tippe ihn zum Streicheln an.'); soundSpielen('bellen'); }
      nachAktion();
    } else if (dekoKaufen) {
      var did = dekoKaufen.dataset.dekoKaufen;
      var rd = L.dekoKaufen(zustand, did);
      if (ergebnisAnzeigen(rd)) toast(L.DEKO[did].emoji + ' ' + L.DEKO[did].name + ' steht jetzt auf deinem Hof (nur Deko).');
      nachAktion();
    } else if (kompostKaufen) {
      var rk = L.kompostKaufen(zustand);
      if (ergebnisAnzeigen(rk)) toast('♻️ Kompost-Tonne gekauft – ab jetzt wird aus Ernteresten Dünger!');
      nachAktion();
    } else if (kompostStarten) {
      var auswahl = document.getElementById('kompostWare');
      var wareId = auswahl ? auswahl.value : null;
      var rs3 = L.kompostStarten(zustand, wareId, Date.now());
      if (ergebnisAnzeigen(rs3)) toast('♻️ Kompost-Produktion gestartet – fertig in ' + L.formatDauer(L.KOMPOST_DAUER_MS));
      nachAktion();
    }
  });

  // Hof-Pass: Belohnungen abholen (Runde 3)
  document.getElementById('passKarte').addEventListener('click', function (ev) {
    var knopf = ev.target.closest('[data-pass-stufe]');
    if (!knopf) return;
    var r = L.passAbholen(zustand, parseInt(knopf.dataset.passStufe, 10), Date.now());
    if (ergebnisAnzeigen(r)) {
      if (r.art === 'geld') toast('🎟️ Hof-Pass: +' + L.formatGeld(r.menge) + (r.ersatz ? ' (Ersatz für die Gold-Lackierung – du hast sie schon)' : ''));
      else if (r.art === 'kompost') toast('🎟️ Hof-Pass: +' + r.menge + '× Kompost ins Kompost-Lager');
      else if (r.art === 'duengung') toast('🎟️ Hof-Pass: +' + r.menge + '× Gratis-Düngung');
      else if (r.art === 'goldlack') toast('🥇 Hof-Pass komplett: Die Gold-Lackierung für den Traktor ist freigeschaltet (bei den Maschinen anwenden)!');
      soundSpielen('fanfare');
    }
    nachAktion();
  });

  // v14 (Paket 12): Hof-Übergabe mit doppelter Sicherheitsabfrage
  document.getElementById('prestigeKarte').addEventListener('click', function (ev) {
    if (!ev.target.closest('[data-prestige]')) return;
    var info = L.prestigeInfo(zustand);
    if (!info.moeglich) return;
    if (!confirm('👑 Hof wirklich übergeben?\n\nZurückgesetzt werden: Geld (Start 500 €), Felder, Maschinen (Stufe 1), Gebäude, Lager, Level (Start 1), Bodenqualität, Anbaugeräte, die Offline-Stufe und die Hof-Betriebe (Anlagen, Leiter, Betriebs-Upgrades).\n\nErhalten bleiben: Erfolge, Sammel-Album, Rekorde, Forschung, Deko, Lackierungen und dein Meilenstein-Stand.\n\nDu bekommst: Generation ' + (info.generation + 1) + ', dauerhaft +2 % Verkaufspreise (max. +20 %)' + (info.naechsteDeko ? ' und die Deko „' + info.naechsteDeko + '“.' : ' und 5.000 € Ersatz.'))) return;
    if (!confirm('Letzte Sicherheitsfrage: Wirklich übergeben? Vorher wird automatisch eine Sicherung deines aktuellen Hofs angelegt – über „Sicherungen“ in den Einstellungen kannst du notfalls zurück.')) return;
    backupErstellen(true); // v14: Sicherung VOR der Übergabe (v12-System)
    var r = L.prestigeAusfuehren(zustand, Date.now());
    if (ergebnisAnzeigen(r)) {
      geldAnzeigeWert = null;
      letztesBekanntesLevel = 1;
      erfolgeFeierInit();
      blattSchliessen();
      speichern();
      ansichtZeigen('felder');
      feierKarteZeigen('👑', 'Hof übergeben – Generation ' + r.generation + '!', 'Dein neuer Hof startet mit 500 €. Erfolge, Album, Rekorde, Forschung, Deko und Lackierungen sind geblieben – und alle Verkaufspreise haben jetzt dauerhaft +' + Math.min(20, r.generation * 2) + ' % Generationen-Bonus.' + (r.ersatzCent ? ' Dazu gab es ' + L.formatGeld(r.ersatzCent) + ' Ersatz für die schon komplette Generationen-Deko.' : ''));
      soundSpielen('fanfare');
    }
  });

  // v14 (Paket 15): Theme- und Anzeige-Schalter
  document.getElementById('themeSchalter').addEventListener('click', function () {
    var ein = zustand.einstellungen;
    ein.theme = ein.theme === 'tag' ? 'nacht' : 'tag';
    themeAnwenden();
    toast('🎨 Theme: ' + (ein.theme === 'tag' ? 'Tag-Hell' : 'Nacht-Grün'));
    nachAktion();
  });
  document.getElementById('zielLeisteSchalter').addEventListener('click', function () {
    zustand.einstellungen.zielLeiste = zustand.einstellungen.zielLeiste === false ? true : false;
    toast('🎯 Ziel-Leiste ' + (zustand.einstellungen.zielLeiste ? 'eingeschaltet' : 'ausgeschaltet'));
    nachAktion();
  });
  document.getElementById('startkarteSchalter').addEventListener('click', function () {
    zustand.einstellungen.startkarte = zustand.einstellungen.startkarte === false ? true : false;
    toast('🏡 Startkarte ' + (zustand.einstellungen.startkarte ? 'eingeschaltet' : 'ausgeschaltet'));
    nachAktion();
  });

  // v14 (Paket 9+15): Ziel-Leiste + Startkarten-Knöpfe springen in die Ansicht
  document.getElementById('zielLeiste').addEventListener('click', function () {
    ansichtZeigen(document.getElementById('zielLeiste').dataset.ansicht || 'felder');
  });
  document.getElementById('startKarte').addEventListener('click', function (ev) {
    var knopf = ev.target.closest('[data-ziel-ansicht]');
    if (knopf) ansichtZeigen(knopf.dataset.zielAnsicht);
  });

  // Einstellungen: Export / Import / Neustart
  document.getElementById('exportKnopf').addEventListener('click', function () {
    var json = L.exportieren(zustand);
    var feldEl = document.getElementById('exportFeld');
    feldEl.value = json;
    feldEl.classList.remove('versteckt');
    feldEl.select();
    try {
      var blob = new Blob([json], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'chantis-farm-spielstand.json';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    } catch (e) { /* Download optional – Textfeld zeigt den Stand */ }
    toast('Spielstand exportiert');
  });
  document.getElementById('importKnopf').addEventListener('click', function () {
    document.getElementById('importDatei').click();
  });
  document.getElementById('importDatei').addEventListener('change', function (ev) {
    var datei = ev.target.files[0];
    if (!datei) return;
    var leser = new FileReader();
    leser.onload = function () {
      var s = L.importieren(String(leser.result));
      if (!s) { toast('Diese Datei ist kein gültiger Spielstand.', true); return; }
      backupErstellen(true); // v12: alten Stand vorher sichern
      zustand = s;
      geldAnzeigeWert = null;
      letztesBekanntesLevel = L.levelFuerXp(zustand.xp).level;
      erfolgeFeierInit();
      blattSchliessen();
      nachAktion();
      toast('Spielstand importiert');
    };
    leser.readAsText(datei);
    ev.target.value = '';
  });
  document.getElementById('neustartKnopf').addEventListener('click', function () {
    if (!confirm('Wirklich neu starten? Dein aktueller Spielstand wird gelöscht.')) return;
    if (!confirm('Bist du sicher? Das kann nicht rückgängig gemacht werden.')) return;
    backupErstellen(true); // v12: vorher sichern – über „Sicherungen“ in den Einstellungen umkehrbar
    zustand = L.neuesSpiel(Date.now());
    geldAnzeigeWert = null;
    letztesBekanntesLevel = 1;
    erfolgeFeierInit();
    blattSchliessen();
    ansichtZeigen('felder');
    nachAktion();
    willkommenPruefen();
    toast('Neues Spiel gestartet – viel Erfolg!');
  });
}

/* ---------- Start ---------- */

// Ladebildschirm ausblenden, sobald die App bereit ist (v12)
function ladebildschirmAusblenden() {
  var lb = document.getElementById('ladebildschirm');
  if (!lb) return;
  lb.classList.add('fertig');
  setTimeout(function () { if (lb.parentNode) lb.parentNode.removeChild(lb); }, 550);
}

// Installations-Hinweis: nur im Browser (nicht als installierte PWA) und
// nur, bis er einmal weggeklickt wurde (v12).
function installHinweisPruefen() {
  var el = document.getElementById('installHinweis');
  if (!el) return;
  var installiert = false;
  try {
    installiert = !!((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true);
  } catch (e) { installiert = false; }
  var weggeklickt = false;
  try { weggeklickt = !!localStorage.getItem(INSTALL_FLAG); } catch (e) { /* egal */ }
  if (!installiert && !weggeklickt) el.classList.remove('versteckt');
}

function start() {
  var lad = laden(); // v12: { zustand, wiederhergestelltAm, kaputt? }
  zustand = lad.zustand;
  var jetzt = Date.now();
  var warGespeichert = !!localStorage.getItem(SCHLUESSEL);
  letztesBekanntesLevel = L.levelFuerXp(zustand.xp).level; // vor dem Offline-Fortschritt: Aufstiege im Schlaf werden gefeiert
  var honigVorher = zustand.bienen ? zustand.bienen.menge : 0;
  var eierVorher = zustand.huehner ? zustand.huehner.menge : 0;
  var offline = L.offlineFortschritt(zustand, jetzt);
  speichern();
  verdrahten();
  animationsEinstellungAnwenden();
  themeAnwenden(); // v14 (Paket 15): gespeichertes Theme ab dem ersten Bild
  L.freischaltungenPruefen(zustand); // v14 (Paket 10): Basis still übernehmen – keine Karten-Flut beim Laden
  erfolgeFeierInit(); // still: offline verdiente Erfolge lösen keine Karten aus
  kopfAktualisieren();
  szene3dStarten(); // vor dem ersten Rendern: entscheidet 3D oder 2D-Rückfall
  ansichtZeigen('felder');
  einfuehrungPruefenUndMelden(); // v12: bei alten Ständen ein No-Op
  willkommenPruefen(); // v12: Willkommens-Karte nur beim allerersten Start
  installHinweisPruefen(); // v12: einmaliger Installations-Hinweis im Browser
  if (lad.wiederhergestelltAm) {
    feierKarteZeigen('💾', 'Spielstand wiederhergestellt',
      'Dein Spielstand war beschädigt – die Sicherung vom ' +
      new Date(lad.wiederhergestelltAm).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) +
      ' Uhr wurde geladen. Es geht nahtlos weiter!');
  } else if (lad.kaputt) {
    feierKarteZeigen('⚠️', 'Spielstand war beschädigt',
      'Leider war auch keine intakte Sicherung da – ein neues Spiel wurde gestartet. Deine Sicherungen findest du künftig in den Einstellungen.');
  }

  if (warGespeichert && offline.ms >= 5 * 60 * 1000 && offline.bericht) {
    // v14 (Paket 4): „Willkommen zurück“-Karte aus dem Offline-Bericht –
    // ersetzt die alte Text-Zusammenfassung (keine Doppel-Meldungen).
    var b = offline.bericht;
    var zeilen = [];
    zeilen.push('🌙 <strong>Willkommen zurück!</strong> Du warst ' + L.formatDauer(b.dauerMs) + ' weg' + (b.gedeckelt ? ' (auf ' + L.formatDauer(L.offlineCapMs(zustand)) + ' begrenzt – Offline-Stufe ' + (zustand.offlineStufe || 1) + ')' : '') + '.');
    if (b.verdientCent > 0) zeilen.push('💰 Verkauft wurde für <strong>' + L.formatGeld(b.verdientCent) + '</strong>' + (b.autoVerkaufCent > 0 ? ' (davon Auto-Verkauf: ' + L.formatGeld(b.autoVerkaufCent) + ')' : '') + '.');
    var geerntetListe = Object.keys(b.geerntet).map(function (w) { return b.geerntet[w] + ' × ' + L.wareName(w); });
    if (geerntetListe.length) zeilen.push('🌾 Geerntet: ' + geerntetListe.join(', ') + '.');
    var produziertListe = Object.keys(b.produziert).map(function (w) { return b.produziert[w] + ' × ' + L.wareName(w); });
    if (produziertListe.length) zeilen.push('📦 Eingesammelt/produziert: ' + produziertListe.join(', ') + '.');
    if (b.automatikAktionen > 0) zeilen.push('🤖 Die Feld-Automatik hat ' + b.automatikAktionen + ' Aktion(en) ausgeführt.');
    if (b.betriebeCent > 0) zeilen.push('🏭 Betriebe: +' + L.formatGeld(b.betriebeCent) + ' aus ' + b.betriebeZyklen + ' Zyklen (Direktverkauf an die Genossenschaft).'); // v15
    b.belloFunde.forEach(function (fu) { zeilen.push('🐕 Bello-Fund: ' + fu.name + ' – ' + fu.text); });
    b.besonderheiten.forEach(function (t) { zeilen.push('ℹ️ ' + esc(t)); });
    if (b.geldDeltaCent !== 0) zeilen.push('💶 Geld-Veränderung: ' + (b.geldDeltaCent > 0 ? '+' : '') + L.formatGeld(b.geldDeltaCent) + ' (Verkäufe minus Kosten für Helfer, Automatik & Co.)');
    var hinweisW = document.getElementById('offlineHinweis');
    hinweisW.innerHTML = zeilen.join('<br>') + '<br><button class="knopf" id="offlineOkKnopf" style="margin-top:8px">👍 Einsammeln</button>';
    hinweisW.classList.remove('versteckt');
    hinweisW.addEventListener('click', function () { hinweisW.classList.add('versteckt'); });
    // Offline verdiente Meilensteine direkt melden (Auszahlung ist schon durch)
    meilensteinePruefenUndMelden();
  } else if (warGespeichert && offline.ms >= 60 * 1000) {
    var teile = [];
    var reif = offline.ereignisse.filter(function (e) { return e.typ === 'erntereif'; }).length;
    var geerntet = offline.ereignisse.filter(function (e) { return e.typ === 'geerntet'; }).length;
    if (reif) teile.push(reif + ' Feld(er) sind erntereif geworden');
    if (geerntet) teile.push(geerntet + ' Ernte(n) wurden eingelagert');
    var aepfelReif = offline.ereignisse.filter(function (e) { return e.typ === 'aepfel-reif'; }).length;
    if (aepfelReif) teile.push('an deinen Apfelbäumen sind Äpfel reif geworden');
    var traubenReif = offline.ereignisse.filter(function (e) { return e.typ === 'trauben-reif'; }).length;
    if (traubenReif) teile.push('an deinen Weinreben sind Trauben reif geworden');
    var helferErnten = offline.ereignisse.filter(function (e) { return e.typ === 'geerntet' && e.helfer; }).length;
    if (helferErnten) teile.push('Karl der Erntehelfer hat ' + helferErnten + ' Ernte(n) für dich eingelagert 🧑‍🌾');
    var zieleOffline = offline.ereignisse.filter(function (e) { return e.typ === 'ziel-erfuellt'; }).length;
    if (zieleOffline) teile.push('du hast ' + zieleOffline + ' Wochen-Ziel(e) erfüllt 🎯');
    var fundeOffline = offline.ereignisse.filter(function (e) { return e.typ === 'fund'; }).length;
    if (fundeOffline) teile.push('du hast ' + fundeOffline + (fundeOffline === 1 ? ' Schatz' : ' Schätze') + ' gefunden 🎁');
    var belloOffline = offline.ereignisse.filter(function (e) { return e.typ === 'bello-fund'; });
    if (belloOffline.length) teile.push('Bello hat dir etwas gebracht: ' + belloOffline.map(function (e) { return e.name + ' (' + e.text + ')'; }).join(', ') + ' 🐕');
    var riesenOffline = offline.ereignisse.filter(function (e) { return e.typ === 'riesen-ernte'; }).length;
    if (riesenOffline) teile.push('es gab ' + riesenOffline + ' Riesen-Ernte(n) 🌟');
    var geldFehltOffline = offline.ereignisse.filter(function (e) { return e.typ === 'saeen-geld-fehlt'; }).length;
    if (geldFehltOffline) teile.push('für ' + geldFehltOffline + ' Feld(er) aus der Sä-Warteschlange hat das Geld nicht gereicht');
    var nsFallbackOffline = offline.ereignisse.filter(function (e) { return e.typ === 'auto-nachsaat-fallback'; }).length;
    if (nsFallbackOffline) teile.push('die Auto-Nachsaat ist ' + nsFallbackOffline + '× auf die bisherige Pflanze zurückgefallen (Wunsch-Pflanze war nicht möglich)');
    var honigNeu = (zustand.bienen ? zustand.bienen.menge : 0) - honigVorher;
    var eierNeu = (zustand.huehner ? zustand.huehner.menge : 0) - eierVorher;
    if (honigNeu > 0) teile.push('die Bienen haben ' + honigNeu + (honigNeu === 1 ? ' Glas' : ' Gläser') + ' Honig produziert');
    if (eierNeu > 0) teile.push('die Hühner haben ' + eierNeu + ' Eier gelegt');
    var text = '⏰ Während du weg warst (' + L.formatDauer(offline.ms) + (offline.gedeckelt ? ', auf 8 Std. begrenzt' : '') + '), ist deine Farm weitergewachsen.' +
      (teile.length ? ' ' + teile.join(' · ') + '.' : '');
    var hinweis = document.getElementById('offlineHinweis');
    hinweis.textContent = text;
    hinweis.classList.remove('versteckt');
    hinweis.addEventListener('click', function () { hinweis.classList.add('versteckt'); });
  }

  // Spielschleife: jede Sekunde Zeit nachholen + Anzeigen aktualisieren
  setInterval(function () {
    var n = Date.now();
    var ereignisse = L.aktualisiere(zustand, n);
    kopfAktualisieren();
    if (feldSignatur() !== letzteSignatur) {
      if (aktiveAnsicht === 'felder') felderRendern();
      if (offenesFeld) blattRendern();
      var ernte = ereignisse.filter(function (e) { return e.typ === 'geerntet'; })[0];
      if (ernte) {
        if (ernte.helfer) toast('🧑‍🌾 Karl hat ' + L.PFLANZEN[ernte.pflanze].name + ' geerntet: +' + ernte.menge + ' Stück ins Silo');
        else toast('🌾 ' + L.PFLANZEN[ernte.pflanze].name + ' geerntet: +' + ernte.menge + ' Stück ins Silo');
        soundSpielen('ernte');
        vibrieren();
        // v12: Ernte-Spielgefühl – Partikel-Wolke in 3D, „+N“-Einblendung in 2D
        if (aktiveAnsicht === 'felder') {
          ereignisse.filter(function (e) { return e.typ === 'geerntet'; }).forEach(function (ev) {
            if (modus3D && szene3d && szene3d.erntePartikel) {
              szene3d.erntePartikel(ev.feldId, ev.pflanze);
              szene3dSchleifePruefen();
            } else {
              schwebeTextZeigen(ev.feldId, '+' + ev.menge + ' ' + L.PFLANZEN[ev.pflanze].emoji);
            }
          });
        }
      }
      var reifEvent = ereignisse.filter(function (e) { return e.typ === 'erntereif'; })[0];
      if (reifEvent && !ernte) vibrieren(); // kurze Vibration, wenn eine Ernte reif wird
      var befall = ereignisse.filter(function (e) { return e.typ === 'befall'; })[0];
      if (befall) toast('🐛 Blattläuse auf Feld ' + befall.feldId + '! Tippe das Feld an und behandle es für 10 €.', true);
      var fund = ereignisse.filter(function (e) { return e.typ === 'fund'; })[0];
      if (fund) { // v12: Funde bekommen die größere Feier-Karte statt nur Toast
        feierKarteZeigen('🎁', 'Fund auf Feld ' + fund.feldId + ': ' + fund.name, fund.text);
        soundSpielen('fanfare');
      }
      var albumEvent = ereignisse.filter(function (e) { return e.typ === 'album-neu'; })[0];
      if (albumEvent) toast('📖 Sammel-Album: ' + L.wareName(albumEvent.ware) + ' erstmals gesammelt! +' + L.formatGeld(albumEvent.bonusCent) + (albumEvent.komplett ? ' · 🎉 Album komplett: +500 €!' : ''));
      var zielEvent = ereignisse.filter(function (e) { return e.typ === 'ziel-erfuellt'; })[0];
      if (zielEvent) { toast('🎯 Wochen-Ziel erfüllt: ' + zielEvent.text + ' · +' + L.formatGeld(zielEvent.belohnungCent) + ' + ' + zielEvent.xp + ' XP'); soundSpielen('fanfare'); }
      var kompostEvent = ereignisse.filter(function (e) { return e.typ === 'kompost-fertig'; })[0];
      if (kompostEvent) toast('♻️ Ein Kompost ist fertig und liegt im Kompost-Lager.');
      // Runde 3: neue Ereignisse melden
      var riesenEvent = ereignisse.filter(function (e) { return e.typ === 'riesen-ernte'; })[0];
      if (riesenEvent) { toast('🌟 RIESEN-Ernte auf Feld ' + riesenEvent.feldId + ': ' + riesenEvent.menge + ' Stück ' + L.PFLANZEN[riesenEvent.pflanze].name + ' (×3)!'); soundSpielen('fanfare'); }
      var riesenWuchs = ereignisse.filter(function (e) { return e.typ === 'riesen-wuchs'; })[0];
      if (riesenWuchs && !riesenEvent) toast('🌟 Auf Feld ' + riesenWuchs.feldId + ' wächst eine RIESEN-Pflanze heran!');
      var belloEvent = ereignisse.filter(function (e) { return e.typ === 'bello-fund'; })[0];
      if (belloEvent) { toast('🐕 Bello hat etwas gefunden: ' + belloEvent.name + ' – ' + belloEvent.text); soundSpielen('bellen'); }
      var karlBehandlung = ereignisse.filter(function (e) { return e.typ === 'karl-behandlung'; })[0];
      if (karlBehandlung) toast('🧑‍🌾 Karl hat die Blattläuse auf Feld ' + karlBehandlung.feldId + ' behandelt (−10 €).');
      var geldFehlt = ereignisse.filter(function (e) { return e.typ === 'saeen-geld-fehlt'; })[0];
      if (geldFehlt) toast('🌱 Für Feld ' + geldFehlt.feldId + ' hat das Geld zum Säen nicht gereicht – es wurde aus der Warteschlange genommen.', true);
      var nsFallback = ereignisse.filter(function (e) { return e.typ === 'auto-nachsaat-fallback'; })[0];
      if (nsFallback) toast('🌱 Auto-Nachsaat: ' + L.PFLANZEN[nsFallback.wunsch].name + ' nicht möglich – stattdessen ' + L.PFLANZEN[nsFallback.pflanze].name + ' gesät.', true);
      var rennenGeschafft = ereignisse.filter(function (e) { return e.typ === 'rennen-geschafft'; })[0];
      if (rennenGeschafft) { toast('🏁 Rennen geschafft! ' + rennenGeschafft.fortschritt + ' / ' + rennenGeschafft.ziel + ' Stück · +' + L.formatGeld(rennenGeschafft.belohnungCent) + ' + ' + rennenGeschafft.xp + ' XP'); soundSpielen('fanfare'); }
      var rennenVorbei = ereignisse.filter(function (e) { return e.typ === 'rennen-vorbei'; })[0];
      if (rennenVorbei && !rennenGeschafft) toast('🏁 Das Ernte-Rennen ist vorbei – die Zeit war um. Morgen gibt es eine neue Chance.', true);
      // v14: Autoplay-Ereignisse melden
      var autoVerkaufEv = ereignisse.filter(function (e) { return e.typ === 'auto-verkauf'; })[0];
      if (autoVerkaufEv) { toast('🤖 Auto-Verkauf: ' + autoVerkaufEv.menge + ' × ' + L.wareName(autoVerkaufEv.ware) + ' für ' + L.formatGeld(autoVerkaufEv.umsatzCent) + ' verkauft (Schwelle erreicht)'); soundSpielen('muenze'); }
      var autoVerarbEv = ereignisse.filter(function (e) { return e.typ === 'auto-verarbeitung'; })[0];
      if (autoVerarbEv) toast('🤖 Auto-Verarbeitung: Lauf in der ' + L.VERARBEITUNG[autoVerarbEv.gebaeude].name + ' gestartet (−1 € Strom).');
      var lisaNotEv = ereignisse.filter(function (e) { return e.typ === 'lisa-notverkauf'; })[0];
      if (lisaNotEv) toast('👩‍🌾 Lisa (Verkaufs-Profi) hat einen Notverkauf gemacht: ' + lisaNotEv.menge + ' × ' + L.wareName(lisaNotEv.ware) + ' für ' + L.formatGeld(lisaNotEv.umsatzCent) + ' – das Silo war fast voll.');
      var tomBehEv = ereignisse.filter(function (e) { return e.typ === 'tom-behandlung'; })[0];
      if (tomBehEv) toast('🧢 Tom hat die Blattläuse auf Feld ' + tomBehEv.feldId + ' behandelt (−10 €).');
      var karlAutoEv = ereignisse.filter(function (e) { return e.typ === 'karl-automatik-neustart'; })[0];
      if (karlAutoEv) toast('🧑‍🌾 Karl (Ernte-Chef) hat ' + karlAutoEv.anzahl + ' pausierte Automatik-Feld(er) neu gestartet.');
      var autoPauseEv = ereignisse.filter(function (e) { return e.typ === 'automatik-pause'; })[0];
      if (autoPauseEv) toast(autoPauseEv.grund === 'silo' ? '🤖 Automatik auf Feld ' + autoPauseEv.feldId + ' pausiert: Silo voll.' : '🤖 Automatik auf Feld ' + autoPauseEv.feldId + ' pausiert: Geld reicht nicht für die Betriebskosten.', true);
    } else {
      felderFortschrittAktualisieren();
      traktorSchleifePruefen();
      szene3dSchleifePruefen();
    }
    if (aktiveAnsicht === 'felder') hofExtrasAktualisieren();
    if (aktiveAnsicht === 'auftraege') {
      if (auftragSignatur() !== letzteAuftragSignatur) auftraegeRendern();
      else {
        auftraegeAktualisieren();
        if (zielSignatur() !== letzteZielSignatur) zieleRendern();
      }
    }
    if (aktiveAnsicht === 'verarbeitung') {
      if (verarbeitungSignatur() !== letzteVerarbeitungSignatur) verarbeitungRendern();
      else verarbeitungAktualisieren();
    }
    if (aktiveAnsicht === 'betriebe') { // v15: Linien-Karten ticken wie die Verarbeitung
      if (betriebeSignatur() !== letzteBetriebeSignatur) betriebeRendern();
      else betriebeAktualisieren();
    }
    if (aktiveAnsicht === 'upgrades') {
      if (upgradesZustandSignatur() !== letzteUpgradeSignatur) upgradesRendern();
      else upgradesAktualisieren();
    }
    if (aktiveAnsicht === 'markt') marktPreiseAktualisieren();
    // v12: Einführung & Erfolge jeden Tick prüfen (Schritte haken sich ab,
    // neue Erfolge werden gefeiert)
    einfuehrungPruefenUndMelden();
    erfolgeFeierPruefen();
    // v14: Meilensteine zahlen auch für Offline-/Automatik-Fortschritt aus,
    // Freischaltungen werden einmalig gefeiert
    meilensteinePruefenUndMelden();
    freischaltPruefenUndMelden();
  }, 1000);

  // Autosave alle 10 Sekunden
  setInterval(speichern, 10000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') speichern();
    if (document.visibilityState === 'visible') { L.aktualisiere(zustand, Date.now()); kopfAktualisieren(); if (aktiveAnsicht === 'felder') felderRendern(); }
  });

  ladebildschirmAusblenden(); // v12: App ist bereit
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').catch(function () { /* offline-Hülle optional */ });
  });
}

start();
