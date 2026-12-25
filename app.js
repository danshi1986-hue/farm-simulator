/* Chantis Farm – Oberfläche. Spiellogik liegt in logik.js (FarmLogik). */
'use strict';
var L = window.FarmLogik;
var SCHLUESSEL = 'chantis-farm-v1';

var zustand = null;
var aktiveAnsicht = 'felder';
var offenesFeld = null;
var letzteSignatur = '';

/* ---------- Laden / Speichern ---------- */

function laden() {
  try {
    var roh = localStorage.getItem(SCHLUESSEL);
    if (roh) {
      var s = L.importieren(roh);
      if (s) return s;
    }
  } catch (e) { /* defekter Stand → neues Spiel */ }
  return L.neuesSpiel(Date.now());
}

function speichern() {
  zustand.zuletztGespeichert = Date.now();
  try { localStorage.setItem(SCHLUESSEL, JSON.stringify(zustand)); } catch (e) { /* ignorieren */ }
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
  if (!r.ok) toast(r.fehler, true);
  return r.ok;
}

/* ---------- Kopfzeile ---------- */

function kopfAktualisieren() {
  var jetzt = Date.now();
  document.getElementById('geldAnzeige').textContent = L.formatGeld(zustand.geldCent);
  var lvl = L.levelFuerXp(zustand.xp);
  document.getElementById('levelAnzeige').textContent = lvl.level;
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
  document.getElementById('wetterAnzeige').innerHTML = esc(wText) +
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
}

/* ---------- Felder-Ansicht ---------- */

function feldSignatur() {
  var jetzt = Date.now();
  return zustand.felder.map(function (f) {
    var baumTeil = '';
    if (f.baum) baumTeil = 'B' + f.baum.reif + (L.baumGewachsen(f, jetzt) ? 'g' : 'w');
    return [f.zustand, f.pflanze || '', f.aktion ? f.aktion.typ : '', f.geduengt ? 1 : 0, f.bewaessert ? 1 : 0, f.nachwuchs ? 1 : 0, f.befall ? 1 : 0, f.gewaechshaus ? 1 : 0, baumTeil].join(',');
  }).join('|') + '#' + zustand.felderBesitz +
  // Wetter-Slot in die Signatur: bei Wetterwechsel Karten neu zeichnen (Regen-Boost-Hinweis)
  '@' + Math.floor(Date.now() / L.WETTER_SLOT_MS);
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
  var leinwand = '<canvas class="feld-leinwand" data-leinwand="' + f.id + '" width="264" height="176"></canvas>';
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
  } else if (f.zustand === 'gepfluegt') {
    klasse += ' feld-gepfluegt'; status = 'Gepflügt – säen';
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
      (f.befall ? '<br>🐛 Blattläuse! Ertrag −30 %' : '');
  }
  return '<button class="' + klasse + '" data-feld="' + f.id + '">' +
    leinwand +
    '<div class="feld-name">' + esc(name) + '</div>' +
    '<div class="feld-status">' + status + '</div>' + balken + '</button>';
}

function felderRendern() {
  var html = '';
  zustand.felder.forEach(function (f) { html += feldKarteHtml(f); });
  document.getElementById('feldRaster').innerHTML = html;
  letzteSignatur = feldSignatur();
  alleFelderZeichnen();
  traktorSchleifePruefen();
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
      }
    }
  }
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

/* ---------- Feld-Aktionsblatt ---------- */

function blattOeffnen(feldId) {
  offenesFeld = feldId;
  blattRendern();
  document.getElementById('blattRuecken').classList.remove('versteckt');
}
function blattSchliessen() {
  offenesFeld = null;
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
      var zuTeuer = zustand.geldCent < p.saatCent;
      var gewinn = p.ertrag * p.basisCent - p.saatCent;
      html += '<button class="pflanze-knopf" data-saat="' + pid + '"' + (gesperrt || zuTeuer ? ' disabled' : '') + '>' +
        '<span class="waren-emoji">' + p.emoji + '</span>' +
        '<span class="waren-info"><span class="waren-name">' + p.name + (pid === wochenPflanze ? ' ⭐' : '') + '</span><br>' +
        '<span class="waren-details">Saat ' + L.formatGeld(p.saatCent) + ' · wächst ' + L.formatDauer(p.wachstumMs) + ' · Ertrag ' + p.ertrag + ' Stück' +
        (p.nachwuchsMs ? ' · 2. Ernte möglich' : '') + (pid === wochenPflanze ? ' · ⭐ Pflanze der Woche (+30 % Preis)' : '') + '</span></span>' +
        '<span class="waren-details">' + (gesperrt ? 'ab Level ' + p.level : '≈ +' + L.formatGeld(gewinn)) + '</span></button>';
    });
    html += '</div>';
  } else if (f.zustand === 'wachsend') {
    var pw = L.PFLANZEN[f.pflanze];
    var prozent = Math.floor(f.fortschrittMs / f.gesamtMs * 100);
    html += '<p>' + pw.emoji + ' <strong>' + pw.name + '</strong>' + (f.nachwuchs ? ' (Nachwuchs – 2. Ernte)' : '') + ' wächst: ' + prozent + ' %</p>' +
      '<div class="fortschritt" style="margin:12px 0"><div data-balken style="width:' + prozent + '%"></div></div>' +
      '<p class="fussnote">Noch etwa ' + sekundenText(f.gesamtMs - f.fortschrittMs) + ' · Erwarteter Ertrag: ' + L.erwarteterErtrag(zustand, f) + ' Stück' + (f.geduengt ? ' (inkl. Dünger +50 %)' : '') + (f.befall ? ' (inkl. Blattläuse −30 %)' : '') + '</p>';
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
    } else {
      html += '<p>🧪 Dieses Feld ist gedüngt.</p>';
    }
  } else if (f.zustand === 'erntereif') {
    var pe = L.PFLANZEN[f.pflanze];
    var menge = L.erwarteterErtrag(zustand, f);
    var frei = L.siloFrei(zustand);
    html += '<p>' + pe.emoji + ' <strong>' + pe.name + '</strong> ist erntereif!</p>' +
      '<p class="fussnote">Ertrag: ' + menge + ' Stück · Freier Platz im Silo: ' + frei + ' Stück</p>';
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
  document.getElementById('marktInfo').innerHTML = info;
  var html = '';
  L.PFLANZEN_IDS.forEach(function (pid) {
    var p = L.PFLANZEN[pid];
    var bestand = zustand.lager[pid] || 0;
    var preis = L.marktPreisCent(zustand, pid, jetzt);
    var faktor = zustand.markt.faktoren[pid];
    var effFaktor = faktor * (pid === wochenPflanze ? L.WOCHEN_BONUS_FAKTOR : 1) * (mt.aktiv ? L.MARKTTAG_BONUS_FAKTOR : 1);
    var boni = '';
    if (pid === wochenPflanze) boni += ' · ⭐ Woche +30 %';
    if (mt.aktiv) boni += ' · 🏪 Markttag +25 %';
    html += '<div class="karte"><div class="waren-zeile">' +
      '<span class="waren-emoji">' + p.emoji + '</span>' +
      '<span class="waren-info"><span class="waren-name">' + p.name + (pid === wochenPflanze ? ' ⭐' : '') + '</span><br>' +
      '<span class="waren-details">Im Silo: <span data-bestand="' + pid + '">' + bestand + '</span> Stück · Basispreis ' + L.formatGeld(p.basisCent) + boni + '</span></span>' +
      '<span class="' + preisKlasse(effFaktor) + '"><span data-preis="' + pid + '">' + L.formatGeld(preis) + '</span> <span class="trend">' + trendSymbol(zustand.markt.trends[pid]) + '</span></span></div>' +
      '<div class="verkauf-reihe">' +
      '<input class="menge-eingabe" type="number" min="1" inputmode="numeric" placeholder="Menge" id="menge-' + pid + '">' +
      '<button class="knopf" data-verkauf="' + pid + '"' + (bestand <= 0 ? ' disabled' : '') + '>Verkaufen</button>' +
      '<button class="knopf sekundaer" data-verkauf-alles="' + pid + '"' + (bestand <= 0 ? ' disabled' : '') + '>Alles (' + bestand + ')</button>' +
      '</div></div>';
  });
  L.WAREN_IDS.forEach(function (wid) {
    var w = L.WAREN[wid];
    var bestandW = zustand.lager[wid] || 0;
    var preisW = L.marktPreisCent(zustand, wid, jetzt);
    var faktorW = zustand.markt.faktoren[wid];
    var herkunft = { honig: 'Tier-Produkt', eier: 'Tier-Produkt', mehl: 'aus der Mühle', oel: 'aus der Ölpresse', aepfel: 'vom Obstbaum' }[wid] || 'Extra-Ware';
    html += '<div class="karte"><div class="waren-zeile">' +
      '<span class="waren-emoji">' + w.emoji + '</span>' +
      '<span class="waren-info"><span class="waren-name">' + w.name + '</span><br>' +
      '<span class="waren-details">Im Silo: <span data-bestand="' + wid + '">' + bestandW + '</span> Stück · Basispreis ' + L.formatGeld(w.basisCent) + ' · ' + herkunft + ' (keine Wochen-/Markttag-Boni)</span></span>' +
      '<span class="' + preisKlasse(faktorW) + '"><span data-preis="' + wid + '">' + L.formatGeld(preisW) + '</span> <span class="trend">' + trendSymbol(zustand.markt.trends[wid]) + '</span></span></div>' +
      '<div class="verkauf-reihe">' +
      '<input class="menge-eingabe" type="number" min="1" inputmode="numeric" placeholder="Menge" id="menge-' + wid + '">' +
      '<button class="knopf" data-verkauf="' + wid + '"' + (bestandW <= 0 ? ' disabled' : '') + '>Verkaufen</button>' +
      '<button class="knopf sekundaer" data-verkauf-alles="' + wid + '"' + (bestandW <= 0 ? ' disabled' : '') + '>Alles (' + bestandW + ')</button>' +
      '</div></div>';
  });
  document.getElementById('marktListe').innerHTML = html;
  document.getElementById('allesVerkaufenKnopf').disabled = L.siloBestand(zustand) <= 0;
}

function marktPreiseAktualisieren() {
  var jetzt = Date.now();
  L.ALLE_WAREN_IDS.forEach(function (pid) {
    var preisEl = document.querySelector('[data-preis="' + pid + '"]');
    if (preisEl) preisEl.textContent = L.formatGeld(L.marktPreisCent(zustand, pid, jetzt));
    var bestandEl = document.querySelector('[data-bestand="' + pid + '"]');
    if (bestandEl) bestandEl.textContent = zustand.lager[pid] || 0;
  });
}

/* ---------- Aufträge-Ansicht ---------- */

var letzteAuftragSignatur = '';

function auftragSignatur() {
  return zustand.auftraege.map(function (a) {
    var bestand = zustand.lager[a.pflanze] || 0;
    return a.id + ':' + (bestand >= a.menge ? 1 : 0);
  }).join('|');
}

function auftragKarteHtml(a, jetzt) {
  var p = L.PFLANZEN[a.pflanze];
  var bestand = zustand.lager[a.pflanze] || 0;
  var b = L.auftragBelohnung(zustand, a, jetzt);
  var restMs = Math.max(0, a.ablaufAm - jetzt);
  var lieferbar = bestand >= a.menge;
  return '<div class="karte">' +
    '<div class="waren-zeile">' +
    '<span class="waren-emoji">' + p.emoji + '</span>' +
    '<span class="waren-info"><span class="waren-name">' + esc(a.auftraggeber) + '</span><br>' +
    '<span class="waren-details">Will <strong>' + a.menge + ' × ' + p.name + '</strong> · Im Silo: <span data-auftrag-bestand="' + a.id + '">' + bestand + '</span> Stück</span></span>' +
    '<span class="preis">' + L.formatGeld(b.belohnungCent) + '</span></div>' +
    '<p class="waren-details" style="margin-top:6px">Belohnung: Warenwert ' + L.formatGeld(b.warenwertCent) + ' + 50 % Bonus (' + L.formatGeld(b.bonusCent) + ') + ' + b.xp + ' XP · ' +
    '⏳ Noch <span data-auftrag-zeit="' + a.id + '">' + sekundenText(restMs) + '</span> Zeit</p>' +
    '<div class="verkauf-reihe">' +
    '<button class="knopf" data-liefern="' + a.id + '"' + (lieferbar ? '' : ' disabled') + '>Liefern (' + a.menge + ' Stück)</button>' +
    '<button class="knopf sekundaer" data-ablehnen="' + a.id + '">Ablehnen</button>' +
    '</div></div>';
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
}

// Nur Countdowns + Bestände nachziehen (kein Neuaufbau → keine verlorenen Taps)
function auftraegeAktualisieren() {
  var jetzt = Date.now();
  zustand.auftraege.forEach(function (a) {
    var zeit = document.querySelector('[data-auftrag-zeit="' + a.id + '"]');
    if (zeit) zeit.textContent = sekundenText(Math.max(0, a.ablaufAm - jetzt));
    var bestandEl = document.querySelector('[data-auftrag-bestand="' + a.id + '"]');
    if (bestandEl) bestandEl.textContent = zustand.lager[a.pflanze] || 0;
  });
}

/* ---------- Verarbeitungs-Ansicht (Welle 3: Mühle & Ölpresse) ---------- */

var letzteVerarbeitungSignatur = '';

function verarbeitungSignatur() {
  var jetzt = Date.now();
  return ['muehle', 'presse'].map(function (gid) {
    var g = L.VERARBEITUNG[gid];
    var st = L.verarbeitungStatus(zustand, gid, jetzt).zustand;
    return [gid, st, zustand.lager[g.von] || 0, zustand.lager[g.zu] || 0,
      (zustand.lager[g.von] || 0) >= g.vonMenge ? 1 : 0,
      L.siloFrei(zustand) >= g.zuMenge ? 1 : 0,
      L.levelFuerXp(zustand.xp).level >= g.level ? 1 : 0,
      zustand.geldCent >= g.preisCent ? 1 : 0].join(':');
  }).join('|');
}

function verarbeitungKarteHtml(gid) {
  var g = L.VERARBEITUNG[gid];
  var v = zustand.verarbeitung[gid];
  var jetzt = Date.now();
  var vonWare = L.PFLANZEN[g.von];
  var zuWare = L.WAREN[g.zu];
  var rezept = g.vonMenge + ' × ' + vonWare.emoji + ' ' + vonWare.name + ' → ' + g.zuMenge + ' × ' + zuWare.emoji + ' ' + zuWare.name +
    ' · Dauer ' + L.formatDauer(g.dauerMs) + ' · ' + zuWare.name + ' verkauft sich für ' + L.formatGeld(zuWare.basisCent) + '/Stück (Basispreis)';
  var html = '<div class="karte"><div class="karte-titel">' + g.emoji + ' ' + g.name;
  if (!v.gekauft) {
    var lvl = L.levelFuerXp(zustand.xp).level;
    html += ' <span class="abzeichen">ab Level ' + g.level + '</span></div>' +
      '<p>Veredle deine Ernte: <strong>' + rezept + '</strong>. Die Verarbeitung läuft als Timer – auch wenn die App zu ist (bis 8 Stunden). Fertige Ware holst du hier ins Silo ab.</p>' +
      '<button class="knopf gross" data-gebaeude-kaufen="' + gid + '"' + (lvl < g.level || zustand.geldCent < g.preisCent ? ' disabled' : '') + '>' +
      g.name + ' bauen – ' + L.formatGeld(g.preisCent) + (lvl < g.level ? ' (ab Level ' + g.level + ')' : '') + '</button></div>';
    return html;
  }
  html += ' <span class="abzeichen gruen">gehört dir</span></div><p>' + rezept + '</p>';
  var st = L.verarbeitungStatus(zustand, gid, jetzt);
  if (st.zustand === 'frei') {
    var bestandVon = zustand.lager[g.von] || 0;
    html += '<p style="margin-top:8px">Im Silo: <strong>' + bestandVon + ' × ' + vonWare.name + '</strong> · ' + (zustand.lager[g.zu] || 0) + ' × ' + zuWare.name + '</p>' +
      '<button class="knopf gross" data-verarbeitung-starten="' + gid + '"' + (bestandVon < g.vonMenge ? ' disabled' : '') + '>' +
      'Verarbeitung starten (' + g.vonMenge + ' × ' + vonWare.name + ' → ' + g.zuMenge + ' × ' + zuWare.name + ')</button>' +
      (bestandVon < g.vonMenge ? '<p class="fussnote" style="margin-top:6px">Du brauchst erst ' + g.vonMenge + ' × ' + vonWare.name + ' im Silo.</p>' : '');
  } else if (st.zustand === 'laeuft') {
    var gesamtDauer = g.dauerMs;
    var gelaufen = gesamtDauer - st.restMs;
    var prozent = Math.min(100, Math.floor(gelaufen / gesamtDauer * 100));
    html += '<p style="margin-top:8px">⚙️ Die ' + g.name + ' arbeitet … fertig in <span data-v-zeit="' + gid + '">' + sekundenText(st.restMs) + '</span></p>' +
      '<div class="fortschritt"><div data-v-balken="' + gid + '" style="width:' + prozent + '%"></div></div>' +
      '<p class="fussnote" style="margin-top:6px">Nur eine Verarbeitung pro Gebäude – danach hier abholen.</p>';
  } else if (st.zustand === 'fertig') {
    var frei = L.siloFrei(zustand);
    html += '<p style="margin-top:8px">✅ <strong>Fertig!</strong> ' + g.zuMenge + ' × ' + zuWare.emoji + ' ' + zuWare.name + ' warten auf die Abholung.</p>' +
      '<button class="knopf gross" data-verarbeitung-abholen="' + gid + '"' + (frei < g.zuMenge ? ' disabled' : '') + '>' +
      zuWare.name + ' ins Silo abholen (' + g.zuMenge + ' Stück)</button>' +
      (frei < g.zuMenge ? '<p style="color:var(--rot); margin-top:6px">⚠️ Das Silo ist zu voll dafür. Verkaufe erst Ware oder baue das Silo aus.</p>' : '');
  }
  html += '</div>';
  return html;
}

function verarbeitungRendern() {
  document.getElementById('verarbeitungListe').innerHTML =
    verarbeitungKarteHtml('muehle') + verarbeitungKarteHtml('presse');
  letzteVerarbeitungSignatur = verarbeitungSignatur();
}

// Nur Countdowns + Fortschrittsbalken nachziehen (kein Neuaufbau → keine verlorenen Taps)
function verarbeitungAktualisieren() {
  var jetzt = Date.now();
  ['muehle', 'presse'].forEach(function (gid) {
    var st = L.verarbeitungStatus(zustand, gid, jetzt);
    if (st.zustand !== 'laeuft') return;
    var zeit = document.querySelector('[data-v-zeit="' + gid + '"]');
    if (zeit) zeit.textContent = sekundenText(st.restMs);
    var balken = document.querySelector('[data-v-balken="' + gid + '"]');
    if (balken) balken.style.width = Math.min(100, Math.floor((L.VERARBEITUNG[gid].dauerMs - st.restMs) / L.VERARBEITUNG[gid].dauerMs * 100)) + '%';
  });
}

/* ---------- Maschinen-Ansicht ---------- */

function maschinenRendern() {
  var beschreibungen = {
    traktor: function (st) { return 'Pflügen: ' + sekundenText(st.pfluegenMs) + ' pro Feld · ' + st.parallel + ' Feld(er) gleichzeitig'; },
    saemaschine: function (st) { return 'Säen: ' + sekundenText(st.saeenMs) + ' pro Feld' + (st.autoNachsaat ? ' · sät nach der Ernte automatisch nach' : ''); },
    maehdrescher: function (st) { return 'Ernten: ' + sekundenText(st.erntenMs) + ' pro Feld · Ernteverlust ' + Math.round(st.verlust * 100) + ' %'; }
  };
  var html = '';
  ['traktor', 'saemaschine', 'maehdrescher'].forEach(function (mid) {
    var m = L.MASCHINEN[mid];
    var stufe = zustand.maschinen[mid];
    var aktuell = m.stufen[stufe - 1];
    html += '<div class="karte"><div class="karte-titel">' + m.emoji + ' ' + m.name + ' <span class="abzeichen gruen">Stufe ' + stufe + ' / 3</span></div>' +
      '<p>' + beschreibungen[mid](aktuell) + '</p>';
    if (stufe < 3) {
      var ziel = m.stufen[stufe];
      var kosten = L.maschinenKosten(zustand, mid);
      var noetigLevel = L.MASCHINEN_LEVEL[stufe];
      var lvl = L.levelFuerXp(zustand.xp).level;
      html += '<p style="margin-top:8px"><strong>Stufe ' + (stufe + 1) + ':</strong> ' + beschreibungen[mid](ziel) + '</p>' +
        '<button class="knopf gross" data-maschine="' + mid + '"' + (lvl < noetigLevel || zustand.geldCent < kosten ? ' disabled' : '') + '>' +
        'Auf Stufe ' + (stufe + 1) + ' verbessern – ' + L.formatGeld(kosten) +
        (lvl < noetigLevel ? ' (ab Level ' + noetigLevel + ')' : '') + '</button>' +
        '<p class="fussnote">Listenpreis ' + L.formatGeld(ziel.preisCent) + ' minus 50 % Anrechnung für deine alte Maschine.</p>';
    } else {
      html += '<p style="margin-top:8px">✅ Höchste Stufe erreicht.</p>';
    }
    html += '</div>';
  });
  document.getElementById('maschinenListe').innerHTML = html;
}

/* ---------- Upgrades-Ansicht ---------- */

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
  var intervall = istBienen ? L.BIENEN_INTERVALL_MS : L.HUEHNER_INTERVALL_MS;
  var max = istBienen ? L.BIENEN_MAX : L.HUEHNER_MAX;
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
  html += ' <span class="abzeichen gruen">gehört dir</span></div>' +
    '<p>' + ware.emoji + ' <strong><span data-tier-menge="' + art + '">' + prod.menge + '</span> / ' + max + ' ' + einheitMehrzahl + '</strong> ' + (istBienen ? 'Honig' : 'Eier') + ' bereit' +
    (voll ? ' – Lager voll, bitte einsammeln!' : ' · nächstes ' + einheit + ' in <span data-tier-zeit="' + art + '">' + sekundenText(intervall - (prod.fortschrittMs || 0)) + '</span>') + '</p>' +
    '<div class="fortschritt"><div data-tier-balken="' + art + '" style="width:' + prozent + '%"></div></div>' +
    '<button class="knopf gross" data-tier-sammeln="' + art + '"' + (prod.menge <= 0 || frei < prod.menge ? ' disabled' : '') + '>' +
    ware.emoji + ' ' + (istBienen ? 'Honig ernten' : 'Eier einsammeln') + ' (<span data-tier-menge-knopf="' + art + '">' + prod.menge + '</span> ins Silo)</button>' +
    (prod.menge > 0 && frei < prod.menge ? '<p style="color:var(--rot); margin-top:6px">⚠️ Das Silo ist zu voll dafür. Verkaufe erst Ware oder baue das Silo aus.</p>' : '') +
    '</div>';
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
  document.getElementById('upgradeListe').innerHTML = html;
  var knopf = document.getElementById('siloKaufenKnopf');
  if (knopf) knopf.addEventListener('click', function () {
    if (ergebnisAnzeigen(L.siloKaufen(zustand))) toast('Silo ausgebaut: jetzt ' + L.siloKapazitaet(zustand) + ' Stück Platz');
    nachAktion();
  });
}

// Produktions-Anzeigen in der Upgrades-Ansicht jede Sekunde nachziehen
function upgradesAktualisieren() {
  ['bienen', 'huehner'].forEach(function (art) {
    var prod = zustand[art];
    if (!prod || !prod.gekauft) return;
    var intervall = art === 'bienen' ? L.BIENEN_INTERVALL_MS : L.HUEHNER_INTERVALL_MS;
    var max = art === 'bienen' ? L.BIENEN_MAX : L.HUEHNER_MAX;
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
  var zeilen = [
    ['Geld aktuell', L.formatGeld(zustand.geldCent)],
    ['Level', L.levelFuerXp(zustand.xp).level + ' (' + zustand.xp + ' XP)'],
    ['Felder', zustand.felderBesitz + ' von 12'],
    ['Ernten gesamt', st.ernten],
    ['Erfüllte Aufträge', st.auftraegeErfuellt || 0],
    ['Gefundene Schätze', st.schaetze || 0],
    ['Honig verkauft', (st.honigVerkauft || 0) + ' Gläser'],
    ['Verkäufe gesamt', st.verkaeufe],
    ['Verdient gesamt (Verkäufe)', L.formatGeld(st.verdientGesamtCent)],
    ['Größter Einzelverkauf', L.formatGeld(st.groessterVerkaufCent)],
    ['Spielzeit', spielzeit]
  ];
  document.getElementById('statistikKarte').innerHTML = zeilen.map(function (z) {
    return '<div class="stat-zeile"><span>' + z[0] + '</span><span>' + z[1] + '</span></div>';
  }).join('');
  document.getElementById('erfolgeListe').innerHTML = L.erfolgePruefen(zustand).map(function (e) {
    return '<div class="karte erfolg' + (e.erreicht ? '' : ' offen') + '">' +
      '<span class="erfolg-symbol">' + (e.erreicht ? '🏆' : '🔒') + '</span>' +
      '<span><strong>' + esc(e.name) + '</strong><br><span class="waren-details">' + esc(e.beschreibung) + '</span></span></div>';
  }).join('');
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
  if (name === 'maschinen') maschinenRendern();
  if (name === 'upgrades') upgradesRendern();
  if (name === 'statistik') statistikRendern();
}

function nachAktion() {
  speichern();
  kopfAktualisieren();
  if (aktiveAnsicht === 'felder') felderRendern();
  if (aktiveAnsicht === 'auftraege') auftraegeRendern();
  if (aktiveAnsicht === 'markt') marktRendern();
  if (aktiveAnsicht === 'verarbeitung') verarbeitungRendern();
  if (aktiveAnsicht === 'maschinen') maschinenRendern();
  if (aktiveAnsicht === 'upgrades') upgradesRendern();
  if (aktiveAnsicht === 'statistik') statistikRendern();
  if (offenesFeld) blattRendern();
}

/* ---------- Ereignisse verdrahten ---------- */

function verdrahten() {
  document.querySelectorAll('.navi-knopf').forEach(function (el) {
    el.addEventListener('click', function () { ansichtZeigen(el.dataset.ansicht); });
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
    var aktion = ev.target.closest('[data-aktion]');
    if (!aktion) return;
    var typ = aktion.dataset.aktion;
    var r = null;
    if (typ === 'pfluegen') r = L.pfluegenStarten(zustand, offenesFeld, jetzt);
    if (typ === 'ernten') r = L.erntenStarten(zustand, offenesFeld, jetzt);
    if (typ === 'duengen') r = L.duengen(zustand, offenesFeld);
    if (typ === 'behandeln') r = L.schaedlingBehandeln(zustand, offenesFeld);
    if (typ === 'bewaesserung') r = L.bewaesserungKaufen(zustand, offenesFeld);
    if (typ === 'baum') r = L.baumPflanzen(zustand, offenesFeld, jetzt);
    if (typ === 'gewaechshaus') r = L.gewaechshausKaufen(zustand, offenesFeld);
    if (typ === 'aepfel-ernten') r = L.aepfelErnten(zustand, offenesFeld);
    if (r && ergebnisAnzeigen(r)) {
      if (typ === 'aepfel-ernten') toast('🍎 ' + r.menge + ' Äpfel ins Silo geerntet');
      else toast({ pfluegen: 'Pflügen gestartet', ernten: 'Ernte gestartet', duengen: 'Feld gedüngt (+50 % Ertrag)', behandeln: 'Blattläuse behandelt – wieder voller Ertrag', bewaesserung: 'Bewässerung gebaut', baum: '🌳 Apfelbaum gepflanzt – er wächst jetzt 30 Min.', gewaechshaus: '🏠 Gewächshaus gebaut (+30 % Wachstum)' }[typ] || 'Erledigt');
    }
    nachAktion();
  });

  document.getElementById('marktListe').addEventListener('click', function (ev) {
    var einzel = ev.target.closest('[data-verkauf]');
    var alles = ev.target.closest('[data-verkauf-alles]');
    if (einzel) {
      var pid = einzel.dataset.verkauf;
      var eingabe = document.getElementById('menge-' + pid);
      var menge = parseInt(eingabe && eingabe.value, 10);
      if (!menge || menge <= 0) { toast('Bitte zuerst eine Menge eingeben.', true); return; }
      var r = L.verkaufen(zustand, pid, menge, Date.now());
      if (ergebnisAnzeigen(r)) toast('Verkauft für ' + L.formatGeld(r.umsatzCent) + (r.fundBonusCent ? ' – inkl. Glücksklee-Bonus +10 % 🍀' : ''));
      nachAktion();
    } else if (alles) {
      var pid2 = alles.dataset.verkaufAlles;
      var r2 = L.verkaufen(zustand, pid2, 'alles', Date.now());
      if (ergebnisAnzeigen(r2)) toast('Verkauft für ' + L.formatGeld(r2.umsatzCent));
      nachAktion();
    }
  });

  document.getElementById('allesVerkaufenKnopf').addEventListener('click', function () {
    var gesamt = 0, etwas = false;
    L.ALLE_WAREN_IDS.forEach(function (pid) {
      if ((zustand.lager[pid] || 0) > 0) {
        var r = L.verkaufen(zustand, pid, 'alles', Date.now());
        if (r.ok) { gesamt += r.umsatzCent; etwas = true; }
      }
    });
    if (etwas) toast('Alles verkauft für ' + L.formatGeld(gesamt));
    else toast('Das Silo ist leer.', true);
    nachAktion();
  });

  document.getElementById('verarbeitungListe').addEventListener('click', function (ev) {
    var kaufen = ev.target.closest('[data-gebaeude-kaufen]');
    var starten = ev.target.closest('[data-verarbeitung-starten]');
    var abholen = ev.target.closest('[data-verarbeitung-abholen]');
    if (kaufen) {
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
      if (ergebnisAnzeigen(ra)) toast(L.WAREN[ra.ware].emoji + ' ' + ra.menge + ' × ' + L.WAREN[ra.ware].name + ' ins Silo geholt');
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

  document.getElementById('auftragListe').addEventListener('click', function (ev) {
    var liefern = ev.target.closest('[data-liefern]');
    var ablehnen = ev.target.closest('[data-ablehnen]');
    if (liefern) {
      var r = L.auftragLiefern(zustand, parseInt(liefern.dataset.liefern, 10), Date.now());
      if (ergebnisAnzeigen(r)) toast('📋 Auftrag erfüllt! +' + L.formatGeld(r.belohnungCent) + ' (inkl. 50 % Bonus)');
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
    }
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
      zustand = s;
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
    zustand = L.neuesSpiel(Date.now());
    blattSchliessen();
    ansichtZeigen('felder');
    nachAktion();
    toast('Neues Spiel gestartet – viel Erfolg!');
  });
}

/* ---------- Start ---------- */

function start() {
  zustand = laden();
  var jetzt = Date.now();
  var warGespeichert = !!localStorage.getItem(SCHLUESSEL);
  var honigVorher = zustand.bienen ? zustand.bienen.menge : 0;
  var eierVorher = zustand.huehner ? zustand.huehner.menge : 0;
  var offline = L.offlineFortschritt(zustand, jetzt);
  speichern();
  verdrahten();
  kopfAktualisieren();
  ansichtZeigen('felder');

  if (warGespeichert && offline.ms >= 60 * 1000) {
    var teile = [];
    var reif = offline.ereignisse.filter(function (e) { return e.typ === 'erntereif'; }).length;
    var geerntet = offline.ereignisse.filter(function (e) { return e.typ === 'geerntet'; }).length;
    if (reif) teile.push(reif + ' Feld(er) sind erntereif geworden');
    if (geerntet) teile.push(geerntet + ' Ernte(n) wurden eingelagert');
    var aepfelReif = offline.ereignisse.filter(function (e) { return e.typ === 'aepfel-reif'; }).length;
    if (aepfelReif) teile.push('an deinen Apfelbäumen sind Äpfel reif geworden');
    var fundeOffline = offline.ereignisse.filter(function (e) { return e.typ === 'fund'; }).length;
    if (fundeOffline) teile.push('du hast ' + fundeOffline + (fundeOffline === 1 ? ' Schatz' : ' Schätze') + ' gefunden 🎁');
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
      if (ernte) toast('🌾 ' + L.PFLANZEN[ernte.pflanze].name + ' geerntet: +' + ernte.menge + ' Stück ins Silo');
      var befall = ereignisse.filter(function (e) { return e.typ === 'befall'; })[0];
      if (befall) toast('🐛 Blattläuse auf Feld ' + befall.feldId + '! Tippe das Feld an und behandle es für 10 €.', true);
      var fund = ereignisse.filter(function (e) { return e.typ === 'fund'; })[0];
      if (fund) toast('🎁 Fund auf Feld ' + fund.feldId + ': ' + fund.name + ' – ' + fund.text);
    } else {
      felderFortschrittAktualisieren();
      traktorSchleifePruefen();
    }
    if (aktiveAnsicht === 'auftraege') {
      if (auftragSignatur() !== letzteAuftragSignatur) auftraegeRendern();
      else auftraegeAktualisieren();
    }
    if (aktiveAnsicht === 'verarbeitung') {
      if (verarbeitungSignatur() !== letzteVerarbeitungSignatur) verarbeitungRendern();
      else verarbeitungAktualisieren();
    }
    if (aktiveAnsicht === 'upgrades') upgradesAktualisieren();
    if (aktiveAnsicht === 'markt') marktPreiseAktualisieren();
  }, 1000);

  // Autosave alle 10 Sekunden
  setInterval(speichern, 10000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') speichern();
    if (document.visibilityState === 'visible') { L.aktualisiere(zustand, Date.now()); kopfAktualisieren(); if (aktiveAnsicht === 'felder') felderRendern(); }
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').catch(function () { /* offline-Hülle optional */ });
  });
}

start();
