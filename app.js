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
  document.getElementById('wetterAnzeige').textContent = wText;
}

/* ---------- Felder-Ansicht ---------- */

function feldSignatur() {
  return zustand.felder.map(function (f) {
    return [f.zustand, f.pflanze || '', f.aktion ? f.aktion.typ : '', f.geduengt ? 1 : 0, f.bewaessert ? 1 : 0, f.nachwuchs ? 1 : 0].join(',');
  }).join('|') + '#' + zustand.felderBesitz;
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
  var klasse = 'feld', emoji = '🟫', name = 'Feld ' + f.id, status = '', balken = '';
  if (f.aktion) {
    klasse += ' feld-aktion';
    var aktionName = { pfluegen: 'Pflügen', saeen: 'Säen', ernten: 'Ernten' }[f.aktion.typ];
    emoji = { pfluegen: '🚜', saeen: '🌱', ernten: '🚜' }[f.aktion.typ];
    if (f.aktion.typ === 'ernten') emoji = '🌾';
    name = aktionName + ' …';
    var gesamt = f.aktion.ende - f.aktion.start;
    var anteil = gesamt > 0 ? Math.min(100, (jetzt - f.aktion.start) / gesamt * 100) : 100;
    status = '<span data-zeit="' + f.id + '">' + sekundenText(f.aktion.ende - jetzt) + '</span>';
    balken = '<div class="fortschritt"><div data-balken="' + f.id + '" style="width:' + anteil + '%"></div></div>';
  } else if (f.zustand === 'brach') {
    klasse += ' feld-brach'; emoji = '🟫'; status = 'Brach – pflügen';
  } else if (f.zustand === 'gepfluegt') {
    klasse += ' feld-gepfluegt'; emoji = '🟤'; status = 'Gepflügt – säen';
  } else if (f.zustand === 'wachsend') {
    klasse += ' feld-wachsend';
    var p = L.PFLANZEN[f.pflanze];
    emoji = p.emoji; name = p.name + (f.nachwuchs ? ' (2. Ernte)' : '');
    var prozent = Math.floor(f.fortschrittMs / f.gesamtMs * 100);
    var rest = f.gesamtMs - f.fortschrittMs;
    status = prozent + ' % · noch <span data-zeit="' + f.id + '">' + sekundenText(rest) + '</span>' +
      (f.geduengt ? '<br>🧪 gedüngt' : '') + (f.bewaessert ? ' · 💧' : '');
    balken = '<div class="fortschritt"><div data-balken="' + f.id + '" style="width:' + prozent + '%"></div></div>';
  } else if (f.zustand === 'erntereif') {
    klasse += ' feld-erntereif';
    var p2 = L.PFLANZEN[f.pflanze];
    emoji = p2.emoji; name = p2.name;
    status = 'Erntereif! Ertrag: ' + L.erwarteterErtrag(zustand, f) + ' Stück';
  }
  return '<button class="' + klasse + '" data-feld="' + f.id + '">' +
    '<div class="feld-emoji">' + emoji + '</div>' +
    '<div class="feld-name">' + esc(name) + '</div>' +
    '<div class="feld-status">' + status + '</div>' + balken + '</button>';
}

function felderRendern() {
  var html = '';
  zustand.felder.forEach(function (f) { html += feldKarteHtml(f); });
  document.getElementById('feldRaster').innerHTML = html;
  letzteSignatur = feldSignatur();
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
      }
    }
  }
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
    html += '<p>Das Feld ist gepflügt. Wähle eine Pflanze zum Säen:</p><div class="pflanzen-liste" style="margin-top:10px">';
    var lvl = L.levelFuerXp(zustand.xp).level;
    L.PFLANZEN_IDS.forEach(function (pid) {
      var p = L.PFLANZEN[pid];
      var gesperrt = lvl < p.level;
      var zuTeuer = zustand.geldCent < p.saatCent;
      var gewinn = p.ertrag * p.basisCent - p.saatCent;
      html += '<button class="pflanze-knopf" data-saat="' + pid + '"' + (gesperrt || zuTeuer ? ' disabled' : '') + '>' +
        '<span class="waren-emoji">' + p.emoji + '</span>' +
        '<span class="waren-info"><span class="waren-name">' + p.name + '</span><br>' +
        '<span class="waren-details">Saat ' + L.formatGeld(p.saatCent) + ' · wächst ' + L.formatDauer(p.wachstumMs) + ' · Ertrag ' + p.ertrag + ' Stück' +
        (p.nachwuchsMs ? ' · 2. Ernte möglich' : '') + '</span></span>' +
        '<span class="waren-details">' + (gesperrt ? 'ab Level ' + p.level : '≈ +' + L.formatGeld(gewinn)) + '</span></button>';
    });
    html += '</div>';
  } else if (f.zustand === 'wachsend') {
    var pw = L.PFLANZEN[f.pflanze];
    var prozent = Math.floor(f.fortschrittMs / f.gesamtMs * 100);
    html += '<p>' + pw.emoji + ' <strong>' + pw.name + '</strong>' + (f.nachwuchs ? ' (Nachwuchs – 2. Ernte)' : '') + ' wächst: ' + prozent + ' %</p>' +
      '<div class="fortschritt" style="margin:12px 0"><div data-balken style="width:' + prozent + '%"></div></div>' +
      '<p class="fussnote">Noch etwa ' + sekundenText(f.gesamtMs - f.fortschrittMs) + ' · Erwarteter Ertrag: ' + L.erwarteterErtrag(zustand, f) + ' Stück' + (f.geduengt ? ' (inkl. Dünger +50 %)' : '') + '</p>';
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
    if (frei < menge) {
      html += '<p style="color:var(--rot)">⚠️ Das Silo ist zu voll für diese Ernte. Verkaufe erst Ware oder baue das Silo aus.</p>';
    } else {
      html += '<button class="knopf gross" data-aktion="ernten">🌾 Ernten (' + sekundenText(L.MASCHINEN.maehdrescher.stufen[zustand.maschinen.maehdrescher - 1].erntenMs) + ')</button>';
    }
    if (pe.nachwuchsMs && !f.nachwuchs) html += '<p class="fussnote">Tomaten wachsen nach der Ernte noch einmal nach (2. Ernte mit halbem Ertrag).</p>';
  }

  // Bewässerung (für jedes eigene Feld, solange nicht vorhanden)
  if (!f.bewaessert) {
    html += '<button class="knopf sekundaer gross" data-aktion="bewaesserung">💧 Bewässerung kaufen – ' + L.formatGeld(L.BEWAESSERUNG_KOSTEN_CENT) + ' (+25 % Wachstumstempo, dauerhaft)</button>';
  } else {
    html += '<p class="fussnote">💧 Bewässerung vorhanden (+25 % Wachstumstempo).</p>';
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
  var html = '';
  L.PFLANZEN_IDS.forEach(function (pid) {
    var p = L.PFLANZEN[pid];
    var bestand = zustand.lager[pid] || 0;
    var preis = L.marktPreisCent(zustand, pid);
    var faktor = zustand.markt.faktoren[pid];
    html += '<div class="karte"><div class="waren-zeile">' +
      '<span class="waren-emoji">' + p.emoji + '</span>' +
      '<span class="waren-info"><span class="waren-name">' + p.name + '</span><br>' +
      '<span class="waren-details">Im Silo: <span data-bestand="' + pid + '">' + bestand + '</span> Stück · Basispreis ' + L.formatGeld(p.basisCent) + '</span></span>' +
      '<span class="' + preisKlasse(faktor) + '"><span data-preis="' + pid + '">' + L.formatGeld(preis) + '</span> <span class="trend">' + trendSymbol(zustand.markt.trends[pid]) + '</span></span></div>' +
      '<div class="verkauf-reihe">' +
      '<input class="menge-eingabe" type="number" min="1" inputmode="numeric" placeholder="Menge" id="menge-' + pid + '">' +
      '<button class="knopf" data-verkauf="' + pid + '"' + (bestand <= 0 ? ' disabled' : '') + '>Verkaufen</button>' +
      '<button class="knopf sekundaer" data-verkauf-alles="' + pid + '"' + (bestand <= 0 ? ' disabled' : '') + '>Alles (' + bestand + ')</button>' +
      '</div></div>';
  });
  document.getElementById('marktListe').innerHTML = html;
  document.getElementById('allesVerkaufenKnopf').disabled = L.siloBestand(zustand) <= 0;
}

function marktPreiseAktualisieren() {
  L.PFLANZEN_IDS.forEach(function (pid) {
    var preisEl = document.querySelector('[data-preis="' + pid + '"]');
    if (preisEl) preisEl.textContent = L.formatGeld(L.marktPreisCent(zustand, pid));
    var bestandEl = document.querySelector('[data-bestand="' + pid + '"]');
    if (bestandEl) bestandEl.textContent = zustand.lager[pid] || 0;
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
  document.getElementById('upgradeListe').innerHTML = html;
  var knopf = document.getElementById('siloKaufenKnopf');
  if (knopf) knopf.addEventListener('click', function () {
    if (ergebnisAnzeigen(L.siloKaufen(zustand))) toast('Silo ausgebaut: jetzt ' + L.siloKapazitaet(zustand) + ' Stück Platz');
    nachAktion();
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
  if (name === 'markt') marktRendern();
  if (name === 'maschinen') maschinenRendern();
  if (name === 'upgrades') upgradesRendern();
  if (name === 'statistik') statistikRendern();
}

function nachAktion() {
  speichern();
  kopfAktualisieren();
  if (aktiveAnsicht === 'felder') felderRendern();
  if (aktiveAnsicht === 'markt') marktRendern();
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
      if (ergebnisAnzeigen(L.saeenStarten(zustand, offenesFeld, saat.dataset.saat, jetzt))) toast('Säen gestartet');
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
    if (typ === 'bewaesserung') r = L.bewaesserungKaufen(zustand, offenesFeld);
    if (r && ergebnisAnzeigen(r)) {
      toast({ pfluegen: 'Pflügen gestartet', ernten: 'Ernte gestartet', duengen: 'Feld gedüngt (+50 % Ertrag)', bewaesserung: 'Bewässerung gebaut' }[typ] || 'Erledigt');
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
      if (ergebnisAnzeigen(r)) toast('Verkauft für ' + L.formatGeld(r.umsatzCent));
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
    L.PFLANZEN_IDS.forEach(function (pid) {
      if ((zustand.lager[pid] || 0) > 0) {
        var r = L.verkaufen(zustand, pid, 'alles', Date.now());
        if (r.ok) { gesamt += r.umsatzCent; etwas = true; }
      }
    });
    if (etwas) toast('Alles verkauft für ' + L.formatGeld(gesamt));
    else toast('Das Silo ist leer.', true);
    nachAktion();
  });

  document.getElementById('maschinenListe').addEventListener('click', function (ev) {
    var knopf = ev.target.closest('[data-maschine]');
    if (!knopf) return;
    var r = L.maschineKaufen(zustand, knopf.dataset.maschine);
    if (ergebnisAnzeigen(r)) toast('Maschine verbessert!');
    nachAktion();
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
    } else {
      felderFortschrittAktualisieren();
    }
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
