/* Chantis Farm – 3D-Feldansicht (Three.js, Low-Poly aus Grundkörpern).
   Reine Darstellung: gelesen werden nur Zustand + Zeitstempel aus logik.js.
   Läuft im Browser (window.Farm3D) und in Node (module.exports) für die Tests.

   Aufbau: EIN gemeinsames WebGL-Canvas zeigt alle Felder als 3D-Parzellen
   in einem Raster (schräg von oben). Fahrzeuge (Traktor / Mähdrescher) sind
   Low-Poly-Modelle aus Boxen/Zylindern/Kugeln; ihre Serpentinen-Position und
   die Rad-Drehung folgen exakt dem Aktions-Fortschritt (Zeitstempel), wie
   vorher in der 2D-Ansicht. Fehlt THREE oder WebGL, liefert starte() null
   zurück und app.js nutzt weiter die 2D-Canvas-Ansicht als Rückfall. */
(function (global) {
  'use strict';

  var BAHNEN = 5;               // Fahrbahnen / Pflanzenreihen pro Feld (wie 2D)
  var PFLANZEN_PRO_BAHN = 8;
  var FELD_B = 10;              // Parzellen-Breite (Welt-Einheiten, x)
  var FELD_T = 7;               // Parzellen-Tiefe (z)
  var LUECKE = 1.6;             // Abstand zwischen den Parzellen
  var SPALTEN = 3;

  // Pflanzenfarben wie in der 2D-Ansicht (app.js: PFLANZEN_FARBEN)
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

  /* ---------- Reine Fahr-Mathematik (zeitstempel-basiert, testbar) ---------- */

  function bahnRichtung(bahn) { return bahn % 2 === 0 ? 1 : -1; }

  // Anteil (0–1), der von einer Bahn schon abgefahren ist
  function bahnDeckung(anteil, bahn) {
    var pos = Math.max(0, Math.min(1, anteil)) * BAHNEN;
    if (bahn < Math.floor(pos)) return 1;
    if (bahn > Math.floor(pos)) return 0;
    return pos - Math.floor(pos);
  }

  // Serpentinen-Position zum Aktions-Anteil: normierte Koordinaten im Feld
  // (x01/z01 jeweils 0–1), aktuelle Bahn, Fortschritt in der Bahn, Richtung.
  function bahnPosition(anteil) {
    var pos = Math.min(Math.max(anteil, 0), 0.9999) * BAHNEN;
    var bahn = Math.floor(pos);
    var bruch = pos - bahn;
    var richtung = bahnRichtung(bahn);
    return {
      x01: richtung === 1 ? bruch : 1 - bruch,
      z01: (bahn + 0.5) / BAHNEN,
      bahn: bahn,
      bahnAnteil: bruch,
      richtung: richtung,
      winkel: richtung === 1 ? 0 : Math.PI // Fahrzeug-Blickrichtung (lokal +x)
    };
  }

  function aktionsAnteil(f, jetzt) {
    if (!f.aktion) return 0;
    var gesamt = f.aktion.ende - f.aktion.start;
    if (gesamt <= 0) return 1;
    return Math.max(0, Math.min(1, (jetzt - f.aktion.start) / gesamt));
  }

  // Wachstumsstufe 0–3 aus dem echten Fortschritt (wie in der 2D-Ansicht)
  function wachstumsStufe(f) {
    var p = f.gesamtMs > 0 ? f.fortschrittMs / f.gesamtMs : 0;
    if (p < 0.25) return 0;
    if (p < 0.55) return 1;
    if (p < 0.85) return 2;
    return 3;
  }

  // Deterministischer Zufall je Feld, damit Texturen stabil bleiben
  function feldZufall(samen) {
    var a = (samen * 2654435761) >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- Runde 3, Paket 6: Tag-/Nacht-Stimmung (rein optisch) ---------- */

  // Lichtstimmung nach Berliner Uhrzeit – reine Anzeige, KEIN Spieleinfluss.
  function stimmungFuerStunde(stunde) {
    stunde = ((Math.floor(stunde) % 24) + 24) % 24;
    if (stunde >= 6 && stunde < 9)   return { name: 'morgen', hintergrund: 0x3a4a2c, sonne: 0xffd9a0, sonneStaerke: 1.15, hemiStaerke: 0.85, nacht: false };
    if (stunde >= 9 && stunde < 18)  return { name: 'tag',    hintergrund: 0x27331f, sonne: 0xfff1d6, sonneStaerke: 1.35, hemiStaerke: 0.95, nacht: false };
    if (stunde >= 18 && stunde < 21) return { name: 'abend',  hintergrund: 0x40342a, sonne: 0xff9e5e, sonneStaerke: 0.95, hemiStaerke: 0.7, nacht: false };
    return { name: 'nacht', hintergrund: 0x101a2a, sonne: 0x8fb4ff, sonneStaerke: 0.35, hemiStaerke: 0.4, nacht: true };
  }

  /* ---------- Szenen-Aufbau ---------- */

  function baueSzene(THREE, L) {
    var szene = new THREE.Scene();
    szene.background = new THREE.Color(0x27331f);

    // Licht: eine helle „Sonne“ + Umgebungslicht (keine Schatten-Maps –
    // Schatten sind als dunkle Flächen unter Fahrzeugen/Bäumen gefakt).
    // Runde 3, Paket 6: Die Lichtstimmung folgt der echten Berliner Uhrzeit.
    var sonne = new THREE.DirectionalLight(0xfff1d6, 1.35);
    sonne.position.set(18, 32, 12);
    szene.add(sonne);
    var hemi = new THREE.HemisphereLight(0xd8ecff, 0x39512a, 0.95);
    szene.add(hemi);
    var aktuelleStimmung = stimmungFuerStunde(12);

    // Gemeinsame Geometrien (werden von allen Meshes geteilt)
    var GEO = {
      box: new THREE.BoxGeometry(1, 1, 1),
      kegel: new THREE.ConeGeometry(0.5, 1, 6),
      kugel: new THREE.SphereGeometry(0.5, 10, 8),
      zylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
      rad: new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
      schatten: new THREE.CircleGeometry(0.5, 20)
    };
    GEO.rad.rotateX(Math.PI / 2);       // Rad-Achse zeigt nach z
    GEO.schatten.rotateX(-Math.PI / 2); // flach auf dem Boden

    // Material-Ablage (gleiche Farbe = gleiches Material)
    var matCache = {};
    function mat(farbe, optionen) {
      var schluessel = farbe + '|' + (optionen ? JSON.stringify(optionen) : '');
      if (!matCache[schluessel]) {
        var p = { color: new THREE.Color(farbe), roughness: 0.92, metalness: 0.0 };
        if (optionen) for (var k in optionen) p[k] = optionen[k];
        matCache[schluessel] = new THREE.MeshStandardMaterial(p);
      }
      return matCache[schluessel];
    }
    var glasMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x9fd4ef), roughness: 0.12, metalness: 0.1,
      transparent: true, opacity: 0.30, depthWrite: false
    });
    var fensterMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x8ec9e8), roughness: 0.08, metalness: 0.15,
      transparent: true, opacity: 0.65
    });
    var schattenMat = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false
    });
    var trefferMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    trefferMat.colorWrite = false; // unsichtbar, aber per Raycast treffbar

    function kiste(geo, material, sx, sy, sz, x, y, z) {
      var m = new THREE.Mesh(geo, material);
      m.scale.set(sx, sy, sz);
      m.position.set(x, y, z);
      return m;
    }

    // Wiese unter allem
    var wiese = new THREE.Mesh(new THREE.CircleGeometry(80, 24),
      mat(0x3c5a26));
    wiese.rotation.x = -Math.PI / 2;
    wiese.position.y = -0.32;
    szene.add(wiese);

    /* ----- Runde 3: Hof-Leben (Stimmung, Bello, Deko, Überraschungen) ----- */

    // Hof-Ausdehnung (für Zaun & Co.): Raster aus feldPosition abgeleitet
    var HOF = { x: (SPALTEN - 1) / 2 * (FELD_B + LUECKE) + FELD_B / 2, z: 1.5 * (FELD_T + LUECKE) + FELD_T / 2 };

    // Sterne (nur nachts sichtbar): feste Punkte hoch über dem Hof
    var sterneGruppe = new THREE.Group();
    (function () {
      var rngS = feldZufall(777);
      var sternMat = new THREE.MeshBasicMaterial({ color: 0xdceaff });
      for (var i = 0; i < 90; i++) {
        var st = new THREE.Mesh(GEO.kugel, sternMat);
        var r = 0.08 + rngS() * 0.12;
        st.scale.set(r, r, r);
        st.position.set((rngS() - 0.5) * 150, 26 + rngS() * 22, (rngS() - 0.5) * 150);
        sterneGruppe.add(st);
      }
    })();
    sterneGruppe.visible = false;
    szene.add(sterneGruppe);

    // Schmetterlinge (tagsüber): zwei flatternde Flügel an einem Körper
    var schmetterlinge = [];
    var schmetterlingGruppe = new THREE.Group();
    (function () {
      var farben = [0xff8a65, 0xfff176, 0x81d4fa, 0xf48fb1];
      for (var i = 0; i < 4; i++) {
        var g = new THREE.Group();
        var fm = mat(farben[i % farben.length], { roughness: 0.6 });
        var fl = kiste(GEO.box, fm, 0.34, 0.03, 0.24, -0.18, 0, 0);
        var fr = kiste(GEO.box, fm, 0.34, 0.03, 0.24, 0.18, 0, 0);
        var koerper = kiste(GEO.box, mat(0x37474f), 0.07, 0.07, 0.3, 0, 0, 0);
        g.add(fl); g.add(fr); g.add(koerper);
        g.userData = { fluegelL: fl, fluegelR: fr, phase: i * 1.7, basisX: -14 + i * 9, basisZ: -8 + (i % 2) * 14 };
        schmetterlingGruppe.add(g);
        schmetterlinge.push(g);
      }
    })();
    szene.add(schmetterlingGruppe);

    // Glühwürmchen (nachts): kleine leuchtende Punkte über den Feldern
    var gluehwuermchen = [];
    var gluehGruppe = new THREE.Group();
    (function () {
      var rngG = feldZufall(4242);
      var gm = new THREE.MeshBasicMaterial({ color: 0xd8ff9e });
      for (var i = 0; i < 14; i++) {
        var p = new THREE.Mesh(GEO.kugel, gm);
        p.scale.set(0.13, 0.13, 0.13);
        p.userData = { phase: rngG() * 6.28, x: (rngG() - 0.5) * 34, z: (rngG() - 0.5) * 30, y: 0.8 + rngG() * 1.6 };
        gluehGruppe.add(p);
        gluehwuermchen.push(p);
      }
    })();
    gluehGruppe.visible = false;
    szene.add(gluehGruppe);

    /* ----- v14 (Paket 14): Hof-Umgebung -----
       Wiese gibt es schon (Kreis oben). Dazu kommen: Schotter-Weg an den
       Feldern entlang, ein schlichter Grenzzaun, Rand-Bäume, langsam
       ziehende Wolken und Hof-Gebäude als reine Deko-Modelle am Rand
       (Scheune immer, Silo-Turm ab Silo-Stufe 2, Mühle mit drehendem Rad
       ab Mühlen-Kauf, Bienenstock/Hühnerstall ab Kauf). */
    var umgebungGruppe = new THREE.Group();
    szene.add(umgebungGruppe);
    (function umgebungBauen() {
      var kies = mat(0xb3a488, { roughness: 1 });
      // Schotter-Weg: Band vor den Feldern (Süd) + Band an der Ost-Seite
      var wegSued = kiste(GEO.box, kies, (HOF.x + 5) * 2, 0.07, 2.4, 0, -0.06, HOF.z + 3.1);
      umgebungGruppe.add(wegSued);
      var wegOst = kiste(GEO.box, kies, 2.4, 0.07, (HOF.z + 5) * 2, HOF.x + 3.1, -0.06, 0);
      umgebungGruppe.add(wegOst);
      // Grenzzaun am Hofrand (bewusst schlichter als die kaufbare Deko)
      var zaunM = mat(0x6d4c33);
      var zx = HOF.x + 5.6, zz = HOF.z + 5.6;
      [[0, -zz, zx * 2, 0], [0, zz, zx * 2, 0]].forEach(function (s) {
        umgebungGruppe.add(kiste(GEO.box, zaunM, s[2], 0.1, 0.08, s[0], 0.5, s[1]));
        umgebungGruppe.add(kiste(GEO.box, zaunM, s[2], 0.1, 0.08, s[0], 0.85, s[1]));
      });
      [[-zx, 0], [zx, 0]].forEach(function (s) {
        umgebungGruppe.add(kiste(GEO.box, zaunM, 0.08, 0.1, zz * 2, s[0], 0.5, s[1]));
        umgebungGruppe.add(kiste(GEO.box, zaunM, 0.08, 0.1, zz * 2, s[0], 0.85, s[1]));
      });
      for (var px = -zx; px <= zx; px += 4.2) {
        umgebungGruppe.add(kiste(GEO.box, zaunM, 0.14, 1.0, 0.14, px, 0.5, -zz));
        umgebungGruppe.add(kiste(GEO.box, zaunM, 0.14, 1.0, 0.14, px, 0.5, zz));
      }
      // Rand-Bäume (wie die Apfelbaum-Modelle, ohne Spielfunktion)
      [[-zx - 2.5, -zz + 3, 1.15], [zx + 2.5, -zz + 6, 0.95], [-zx - 2, zz - 4, 1.3], [zx + 3, zz - 2, 1.05], [-zx + 6, -zz - 2.5, 0.9]].forEach(function (b) {
        var bg = new THREE.Group();
        bg.position.set(b[0], 0, b[1]);
        bg.scale.setScalar(b[2]);
        var stamm = new THREE.Mesh(GEO.zylinder, mat(0x6d4c33));
        stamm.scale.set(0.55, 1.9, 0.55); stamm.position.y = 0.95;
        bg.add(stamm);
        [[0, 3.0, 0, 2.7], [-1.0, 2.5, 0.2, 1.8], [1.0, 2.55, -0.2, 1.85]].forEach(function (k) {
          var kugel = new THREE.Mesh(GEO.kugel, mat(0x466e2e));
          kugel.scale.set(k[3], k[3] * 0.92, k[3]);
          kugel.position.set(k[0], k[1], k[2]);
          bg.add(kugel);
        });
        umgebungGruppe.add(bg);
      });
    })();

    // Wolken: flache Kugel-Gruppen, ziehen langsam über den Hof
    var wolkenGruppe = new THREE.Group();
    var wolken = [];
    (function wolkenBauen() {
      var wm = mat(0xf4f7ee, { roughness: 1 });
      [[-30, 27, -18, 1.2], [12, 30, -26, 1.5], [38, 26, 8, 0.95], [-8, 29, 22, 1.1]].forEach(function (w, i) {
        var g = new THREE.Group();
        [[0, 0, 0, 3.4], [2.6, -0.25, 0.4, 2.4], [-2.6, -0.2, -0.3, 2.6], [0.6, 0.5, -0.5, 2.2]].forEach(function (k) {
          var kugel = new THREE.Mesh(GEO.kugel, wm);
          kugel.scale.set(k[3], k[3] * 0.42, k[3] * 0.7);
          kugel.position.set(k[0], k[1], k[2]);
          g.add(kugel);
        });
        g.position.set(w[0], w[1], w[2]);
        g.scale.setScalar(w[3]);
        g.userData = { startX: w[0], tempo: 0.55 + i * 0.13 };
        wolkenGruppe.add(g);
        wolken.push(g);
      });
    })();
    szene.add(wolkenGruppe);

    // Hof-Gebäude am Rand (reine Deko) – werden per Signatur neu gebaut
    var hofGebaeudeGruppe = new THREE.Group();
    szene.add(hofGebaeudeGruppe);
    var hofGebaeudeSignatur = null;
    var muehlenRad = null;
    function hofGebaeudeBauen(zustand) {
      gruppeLeerenHof(hofGebaeudeGruppe);
      muehlenRad = null;
      var holz = mat(0x8a6844), holzDunkel = mat(0x6d4c33), dachRot = mat(0xa0402f), wand = mat(0xcbb59a);
      // Scheune (immer da) – Westseite hinten
      var scheune = new THREE.Group();
      scheune.position.set(-(HOF.x + 6.5), 0, -(HOF.z - 3));
      scheune.add(kiste(GEO.box, wand, 5.2, 2.8, 4.0, 0, 1.4, 0));
      var dachS = kiste(GEO.box, dachRot, 5.8, 0.18, 4.6, 0, 3.3, 0);
      dachS.rotation.z = 0; // flaches Satteldach-Plateau (Low-Poly ehrlich eckig)
      scheune.add(dachS);
      scheune.add(kiste(GEO.box, dachRot, 5.8, 1.1, 0.16, 0, 2.95, -2.05));
      scheune.add(kiste(GEO.box, dachRot, 5.8, 1.1, 0.16, 0, 2.95, 2.05));
      scheune.add(kiste(GEO.box, holzDunkel, 1.8, 2.1, 0.12, 0, 1.05, 2.03)); // Tor
      hofGebaeudeGruppe.add(scheune);
      // Silo-Turm (ab erster Silo-Stufe 2)
      if ((zustand.siloStufe || 1) >= 2) {
        var silo = new THREE.Group();
        silo.position.set(HOF.x + 6.2, 0, -(HOF.z - 3));
        var turm = new THREE.Mesh(GEO.zylinder, mat(0xb8bfc4, { roughness: 0.35, metalness: 0.5 }));
        turm.scale.set(2.6, 6.4, 2.6); turm.position.y = 3.2;
        silo.add(turm);
        var kappe = new THREE.Mesh(GEO.kegel, mat(0x78909c, { roughness: 0.4, metalness: 0.4 }));
        kappe.scale.set(2.9, 1.4, 2.9); kappe.position.y = 7.1;
        silo.add(kappe);
        hofGebaeudeGruppe.add(silo);
      }
      // Mühle mit drehendem Windrad (ab Mühlen-Kauf) – Ostseite hinten
      if (zustand.verarbeitung && zustand.verarbeitung.muehle && zustand.verarbeitung.muehle.gekauft) {
        var muehle = new THREE.Group();
        muehle.position.set(HOF.x + 6.5, 0, HOF.z - 7);
        var turmM = new THREE.Mesh(GEO.zylinder, mat(0xd8cfbc, { roughness: 0.8 }));
        turmM.scale.set(3.4, 5.2, 3.4); turmM.position.y = 2.6;
        muehle.add(turmM);
        var kappeM = new THREE.Mesh(GEO.kegel, holzDunkel);
        kappeM.scale.set(3.8, 1.8, 3.8); kappeM.position.y = 6.1;
        muehle.add(kappeM);
        var rad = new THREE.Group();
        rad.position.set(-1.85, 4.6, 0);
        for (var w2 = 0; w2 < 4; w2++) {
          var blattM = kiste(GEO.box, mat(0xe8e2d2, { roughness: 0.6 }), 0.08, 2.6, 0.55, 0, 1.15, 0);
          var halterM = new THREE.Group();
          halterM.rotation.x = (w2 / 4) * Math.PI * 2;
          halterM.add(blattM);
          rad.add(halterM);
        }
        muehle.add(rad);
        muehlenRad = rad;
        hofGebaeudeGruppe.add(muehle);
      }
      // Bienenstöcke (ab Kauf) – kleine Kästen an der Ostseite
      if (zustand.bienen && zustand.bienen.gekauft) {
        var stock = new THREE.Group();
        stock.position.set(HOF.x + 4.6, 0, 2.5);
        [0, 1.15].forEach(function (dx) {
          stock.add(kiste(GEO.box, mat(0xf2c14e, { roughness: 0.6 }), 0.95, 0.75, 0.8, dx, 0.38, 0));
          stock.add(kiste(GEO.box, mat(0xd9a92c), 1.05, 0.12, 0.9, dx, 0.82, 0));
        });
        hofGebaeudeGruppe.add(stock);
      }
      // Hühnerstall (ab Kauf) – kleines Haus mit Auslauf an der Ostseite
      if (zustand.huehner && zustand.huehner.gekauft) {
        var stall = new THREE.Group();
        stall.position.set(HOF.x + 4.8, 0, 6.8);
        stall.add(kiste(GEO.box, holz, 2.2, 1.3, 1.6, 0, 0.65, 0));
        stall.add(kiste(GEO.box, dachRot, 2.5, 0.14, 1.9, 0, 1.42, 0));
        stall.add(kiste(GEO.box, holzDunkel, 0.6, 0.8, 0.1, 0.4, 0.4, 0.82));
        hofGebaeudeGruppe.add(stall);
      }
    }
    function gruppeLeerenHof(g) {
      for (var i = g.children.length - 1; i >= 0; i--) g.remove(g.children[i]);
    }

    // Hofhund Bello (Paket 5): Low-Poly-Hund, Schwanz wedelt, läuft Wegpunkte
    function belloBauen() {
      var g = new THREE.Group();
      var fell = mat(0xa9805a), fellDunkel = mat(0x8a6844);
      var koerper = kiste(GEO.box, fell, 0.95, 0.55, 0.5, 0, 0.62, 0);
      g.add(koerper);
      var kopf = new THREE.Group();
      kopf.position.set(0.62, 0.85, 0);
      kopf.add(kiste(GEO.box, fell, 0.48, 0.44, 0.46, 0, 0, 0));
      kopf.add(kiste(GEO.box, fellDunkel, 0.3, 0.24, 0.3, 0.3, -0.08, 0)); // Schnauze
      kopf.add(kiste(GEO.box, mat(0x263238), 0.1, 0.1, 0.12, 0.46, -0.02, 0)); // Nase
      var ohrL = kiste(GEO.box, fellDunkel, 0.16, 0.34, 0.08, -0.08, 0.3, -0.2);
      var ohrR = kiste(GEO.box, fellDunkel, 0.16, 0.34, 0.08, -0.08, 0.3, 0.2);
      kopf.add(ohrL); kopf.add(ohrR);
      g.add(kopf);
      [[-0.32, -0.18], [-0.32, 0.18], [0.32, -0.18], [0.32, 0.18]].forEach(function (b) {
        g.add(kiste(GEO.box, fellDunkel, 0.13, 0.4, 0.13, b[0], 0.2, b[1]));
      });
      var schwanz = new THREE.Group();
      schwanz.position.set(-0.5, 0.78, 0);
      var schwanzMesh = kiste(GEO.box, fell, 0.42, 0.1, 0.1, -0.2, 0.1, 0);
      schwanz.add(schwanzMesh);
      schwanz.rotation.z = 0.5;
      g.add(schwanz);
      var sch = new THREE.Mesh(GEO.schatten, schattenMat);
      sch.scale.set(1.5, 1, 0.9); sch.position.y = 0.03; sch.renderOrder = 1;
      g.add(sch);
      // Unsichtbare Treffer-Box: Antippen = Streicheln
      var treffer = new THREE.Mesh(GEO.box, trefferMat);
      treffer.scale.set(1.7, 1.6, 1.2);
      treffer.position.y = 0.7;
      treffer.userData.feldId = 'bello';
      g.add(treffer);
      return { gruppe: g, schwanz: schwanz, treffer: treffer };
    }
    var bello3d = null;

    // Treffer-Fläche in die Raycast-Liste ein-/aushängen (Bello/Regenbogen/Schnuppe)
    function trefferSync(mesh, aktiv) {
      if (!mesh) return;
      var i = trefferMeshes.indexOf(mesh);
      if (aktiv && i < 0) trefferMeshes.push(mesh);
      if (!aktiv && i >= 0) trefferMeshes.splice(i, 1);
    }

    // Regenbogen (Paket 3): drei Bögen über dem Hof + Treffer-Box
    var regenbogenGruppe = new THREE.Group();
    (function () {
      var farben = [0xe53935, 0xfb8c00, 0xfdd835, 0x43a047, 0x1e88e5];
      farben.forEach(function (farbe, i) {
        var bogen = new THREE.Mesh(
          new THREE.TorusGeometry(17 - i * 0.55, 0.28, 6, 32, Math.PI),
          new THREE.MeshBasicMaterial({ color: farbe, transparent: true, opacity: 0.75 })
        );
        regenbogenGruppe.add(bogen);
      });
      regenbogenGruppe.position.set(0, 0.5, -6);
      var treffer = new THREE.Mesh(GEO.box, trefferMat);
      treffer.scale.set(36, 15, 2);
      treffer.position.set(0, 7, 0);
      treffer.userData.feldId = 'regenbogen';
      regenbogenGruppe.add(treffer);
      regenbogenGruppe.userData.treffer = treffer;
    })();
    regenbogenGruppe.visible = false;
    szene.add(regenbogenGruppe);

    // Sternschnuppe (Paket 3): leuchtende Kugel mit Schweif, nur nachts
    var schnuppeGruppe = new THREE.Group();
    (function () {
      var kern = new THREE.Mesh(GEO.kugel, new THREE.MeshBasicMaterial({ color: 0xfffde7 }));
      kern.scale.set(0.55, 0.55, 0.55);
      schnuppeGruppe.add(kern);
      var schweif = kiste(GEO.box, new THREE.MeshBasicMaterial({ color: 0xfff9c4, transparent: true, opacity: 0.5 }), 4.5, 0.12, 0.12, -2.4, 0.35, 0);
      schnuppeGruppe.add(schweif);
      var treffer = new THREE.Mesh(GEO.box, trefferMat);
      treffer.scale.set(6, 3, 3);
      treffer.userData.feldId = 'schnuppe';
      schnuppeGruppe.add(treffer);
      schnuppeGruppe.userData.treffer = treffer;
      schnuppeGruppe.position.set(-16, 21, -14);
      schnuppeGruppe.rotation.z = 0.15;
    })();
    schnuppeGruppe.visible = false;
    szene.add(schnuppeGruppe);

    // Hof-Dekoration (Paket 7): feste Plätze, reine Optik
    var dekoGruppe = new THREE.Group();
    szene.add(dekoGruppe);
    var dekoSignatur = '';
    var windradFluegel = null;
    function dekoBauen(deko) {
      gruppeLeerenDeko(dekoGruppe);
      windradFluegel = null;
      var holz = mat(0x8a6844), holzHell = mat(0xa9805a);
      if (deko.zaun) { // Zaun rund um den Hof
        var zaunM = holz;
        var laengeX = (HOF.x + 1.6) * 2, laengeZ = (HOF.z + 1.6) * 2;
        [[0, -(HOF.z + 1.6), laengeX, 0], [0, HOF.z + 1.6, laengeX, 0]].forEach(function (s) {
          dekoGruppe.add(kiste(GEO.box, zaunM, s[2], 0.14, 0.1, s[0], 0.55, s[1]));
          dekoGruppe.add(kiste(GEO.box, zaunM, s[2], 0.14, 0.1, s[0], 0.95, s[1]));
        });
        [[-(HOF.x + 1.6), 0], [HOF.x + 1.6, 0]].forEach(function (s) {
          dekoGruppe.add(kiste(GEO.box, zaunM, 0.1, 0.14, laengeZ, s[0], 0.55, s[1]));
          dekoGruppe.add(kiste(GEO.box, zaunM, 0.1, 0.14, laengeZ, s[0], 0.95, s[1]));
        });
        for (var px = -HOF.x - 1.6; px <= HOF.x + 1.6; px += 3.4) {
          dekoGruppe.add(kiste(GEO.box, zaunM, 0.16, 1.1, 0.16, px, 0.55, -(HOF.z + 1.6)));
          dekoGruppe.add(kiste(GEO.box, zaunM, 0.16, 1.1, 0.16, px, 0.55, HOF.z + 1.6));
        }
      }
      if (deko.blumen) { // Blumenbeete: bunte Punkte entlang der vorderen Hofkante
        var blumenFarben = [0xef5350, 0xfdd835, 0xab47bc, 0xff8a65, 0xffffff];
        var rngB = feldZufall(99);
        for (var i = 0; i < 26; i++) {
          var bl = new THREE.Mesh(GEO.kugel, mat(blumenFarben[i % blumenFarben.length], { roughness: 0.6 }));
          var br = 0.16 + rngB() * 0.1;
          bl.scale.set(br, br, br);
          bl.position.set(-HOF.x + rngB() * HOF.x * 2, 0.35, HOF.z + 0.7 + rngB() * 0.5);
          dekoGruppe.add(bl);
          dekoGruppe.add(kiste(GEO.box, mat(0x4e7d32), 0.08, 0.35, 0.08, bl.position.x, 0.17, bl.position.z));
        }
      }
      if (deko.scheuche) { // Vogelscheuche am ersten Feld
        var g = new THREE.Group();
        var p1 = feldPosition(1);
        g.position.set(p1.x + FELD_B / 2 - 0.7, 0, p1.z - FELD_T / 2 + 0.7);
        g.add(kiste(GEO.box, holz, 0.14, 2.0, 0.14, 0, 1.0, 0));
        g.add(kiste(GEO.box, holz, 1.3, 0.12, 0.12, 0, 1.55, 0));
        g.add(kiste(GEO.box, mat(0x5d7fa3), 0.55, 0.8, 0.3, 0, 1.05, 0)); // Jacke
        var kopfS = new THREE.Mesh(GEO.kugel, mat(0xe8c07a));
        kopfS.scale.set(0.5, 0.5, 0.5); kopfS.position.y = 1.95;
        g.add(kopfS);
        var hut = new THREE.Mesh(GEO.zylinder, mat(0xd9a92c));
        hut.scale.set(0.85, 0.1, 0.85); hut.position.y = 2.18;
        g.add(hut);
        dekoGruppe.add(g);
      }
      if (deko.schild) { // Hofschild am vorderen Hofrand
        var gs = new THREE.Group();
        gs.position.set(-HOF.x + 2.5, 0, HOF.z + 1.2);
        gs.add(kiste(GEO.box, holz, 0.16, 1.7, 0.16, -0.8, 0.85, 0));
        gs.add(kiste(GEO.box, holz, 0.16, 1.7, 0.16, 0.8, 0.85, 0));
        gs.add(kiste(GEO.box, holzHell, 2.1, 0.95, 0.12, 0, 1.45, 0));
        gs.add(kiste(GEO.box, mat(0xd9a92c), 1.7, 0.55, 0.05, 0, 1.45, 0.08));
        dekoGruppe.add(gs);
      }
      if (deko.brunnen) { // Brunnen an der Hofmitte (versetzt, Felder bleiben frei)
        var gb = new THREE.Group();
        gb.position.set(0, 0, HOF.z + 0.4);
        var rand = new THREE.Mesh(GEO.zylinder, mat(0x9e9e9e, { roughness: 0.7 }));
        rand.scale.set(2.2, 0.7, 2.2); rand.position.y = 0.35;
        gb.add(rand);
        var wasser = new THREE.Mesh(GEO.zylinder, mat(0x4fc3f7, { roughness: 0.15 }));
        wasser.scale.set(1.9, 0.1, 1.9); wasser.position.y = 0.62;
        gb.add(wasser);
        gb.add(kiste(GEO.box, holz, 0.14, 1.5, 0.14, 0, 1.1, 0));
        gb.add(kiste(GEO.box, holz, 1.6, 0.1, 0.5, 0, 1.9, 0));
        dekoGruppe.add(gb);
      }
      if (deko.windrad) { // Windrad in der hinteren Hofecke – Flügel drehen sich
        var gw = new THREE.Group();
        gw.position.set(HOF.x + 0.5, 0, -(HOF.z + 0.5));
        gw.add(kiste(GEO.box, mat(0x78909c, { roughness: 0.4, metalness: 0.4 }), 0.22, 5.6, 0.22, 0, 2.8, 0));
        var fluegel = new THREE.Group();
        fluegel.position.set(0, 5.4, 0.35);
        for (var w = 0; w < 4; w++) {
          var blatt = kiste(GEO.box, mat(0xdfe9dc, { roughness: 0.4 }), 0.34, 1.5, 0.05, 0, 0.85, 0);
          var halter = new THREE.Group();
          halter.rotation.z = (w / 4) * Math.PI * 2;
          halter.add(blatt);
          fluegel.add(halter);
        }
        gw.add(fluegel);
        windradFluegel = fluegel;
        dekoGruppe.add(gw);
      }
    }
    function gruppeLeerenDeko(g) {
      for (var i = g.children.length - 1; i >= 0; i--) g.remove(g.children[i]);
    }

    /* ----- Fahrzeug-Modelle (Low-Poly, lokal zeigt +x nach vorn) ----- */

    function radBauen(radius, breite, nabenFarbe) {
      var g = new THREE.Group();
      var reifen = new THREE.Mesh(GEO.rad, mat(0x263238, { roughness: 0.95 }));
      reifen.scale.set(radius * 2, radius * 2, breite);
      var nabe = new THREE.Mesh(GEO.rad, mat(nabenFarbe));
      nabe.scale.set(radius * 0.9, radius * 0.9, breite + 0.03);
      g.add(reifen); g.add(nabe);
      g.userData.radius = radius;
      return g;
    }

    function fahrzeugSchatten(breite, laenge) {
      var s = new THREE.Mesh(GEO.schatten, schattenMat);
      s.scale.set(laenge * 1.15, 1, breite * 1.5);
      s.position.y = 0.03;
      s.renderOrder = 1;
      return s;
    }

    // v14 (Paket 13): Fahrer-Figur mit Cap – sitzt in beiden Kabinen.
    function fahrerBauen() {
      var g = new THREE.Group();
      g.userData.teil = 'fahrer';
      var hose = mat(0x37474f), jacke = mat(0x2e7d32), haut = mat(0xe8b98a), capM = mat(0xd84315);
      g.add(kiste(GEO.box, hose, 0.4, 0.3, 0.42, 0, 0.15, 0));            // Beine/Sitz
      g.add(kiste(GEO.box, jacke, 0.46, 0.55, 0.4, -0.03, 0.55, 0));      // Oberkörper
      var kopf = new THREE.Mesh(GEO.kugel, haut);
      kopf.scale.set(0.34, 0.36, 0.34); kopf.position.set(0, 1.0, 0);
      g.add(kopf);
      var cap = new THREE.Mesh(GEO.zylinder, capM);
      cap.scale.set(0.38, 0.09, 0.38); cap.position.set(0, 1.16, 0);
      g.add(cap);
      g.add(kiste(GEO.box, capM, 0.26, 0.04, 0.2, 0.2, 1.13, 0));          // Cap-Schirm nach vorn
      return g;
    }

    // v14 (Paket 13): Außenspiegel an der Kabine (Stiel + Spiegelplatte).
    function spiegelBauen(x, y, z) {
      var g = new THREE.Group();
      g.userData.teil = 'spiegel';
      g.add(kiste(GEO.box, mat(0x263238), 0.05, 0.05, 0.22, x, y, z));
      var platte = kiste(GEO.box, mat(0xb0bec5, { roughness: 0.2, metalness: 0.5 }), 0.05, 0.24, 0.17, x + 0.03, y - 0.05, z * 1.13);
      g.add(platte);
      return g;
    }

    // v14 (Paket 13): Kennzeichen „CH-1“ hinten. Im Browser mit Canvas-Textur,
    // in Node (Tests, kein document) als schlichte weiße Platte.
    var kennzeichenMat = null;
    function kennzeichenMaterial() {
      if (kennzeichenMat) return kennzeichenMat;
      var m = null;
      try {
        if (typeof document !== 'undefined' && document.createElement) {
          var cv = document.createElement('canvas');
          cv.width = 128; cv.height = 40;
          var ctx = cv.getContext('2d');
          ctx.fillStyle = '#f5f5f0'; ctx.fillRect(0, 0, 128, 40);
          ctx.strokeStyle = '#263238'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, 124, 36);
          ctx.fillStyle = '#1a1a1a'; ctx.font = 'bold 26px sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('CH-1', 64, 22);
          var tex = new THREE.CanvasTexture(cv);
          m = new THREE.MeshBasicMaterial({ map: tex });
        }
      } catch (e) { m = null; }
      if (!m) m = mat(0xf5f5f0, { roughness: 0.4 });
      kennzeichenMat = m;
      return kennzeichenMat;
    }
    function kennzeichenBauen(x, y, z) {
      var platte = kiste(GEO.box, kennzeichenMaterial(), 0.05, 0.3, 0.85, x, y, z);
      platte.userData.teil = 'kennzeichen';
      return platte;
    }

    // Warnleuchte (ab Maschinen-Stufe 3): orange Kuppel auf der Kabine.
    // Stufe 3/4 blinkt sie (emissiveIntensity wird im Update getaktet),
    // Stufe 5 hat einen rotierenden Reflektor (spinner wird gedreht).
    function warnleuchte() {
      var gruppe = new THREE.Group();
      var sockel = new THREE.Mesh(GEO.zylinder, mat(0x263238));
      sockel.scale.set(0.17, 0.08, 0.17);
      sockel.position.y = 0.04;
      gruppe.add(sockel);
      var leuchtMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xff8f00), emissive: new THREE.Color(0xff6d00),
        emissiveIntensity: 1.2, roughness: 0.35, transparent: true, opacity: 0.92
      });
      var kuppel = new THREE.Mesh(GEO.kugel, leuchtMat);
      kuppel.scale.set(0.16, 0.18, 0.16);
      kuppel.position.y = 0.17;
      gruppe.add(kuppel);
      var spinner = new THREE.Group();
      var reflektor = kiste(GEO.box, leuchtMat, 0.05, 0.12, 0.05, 0.08, 0.17, 0);
      spinner.add(reflektor);
      gruppe.add(spinner);
      return { gruppe: gruppe, mat: leuchtMat, spinner: spinner };
    }

    function baueTraktor(stufe, farbe, mitFrontlader) {
      stufe = stufe || 1;
      var g = new THREE.Group();
      // Farbgebung je Stufe: 1/2 Basis-Grün, 3 dunkler/kräftiger, 4 mit Chrom,
      // 5 Sonderlackierung Dunkelgrün mit Gold-Akzenten
      var lack = [
        null,
        { koerper: 0x558b2f, hell: 0x689f38, nabe: 0x90a4ae },
        { koerper: 0x558b2f, hell: 0x689f38, nabe: 0x90a4ae },
        { koerper: 0x33691e, hell: 0x558b2f, nabe: 0x90a4ae },
        { koerper: 0x2e7d32, hell: 0x43a047, nabe: 0xd7dde3 },
        { koerper: 0x14401c, hell: 0x1d5c29, nabe: 0xe3b341 }
      ][stufe];
      // Runde 3, Paket 7: Gekaufte Lackierung ersetzt Körper/Haube – aber NIE
      // die Stufe-5-Sonderlackierung (die bleibt Stufe 5 vorbehalten).
      if (typeof farbe === 'number' && stufe < 5) {
        lack = { koerper: farbe, hell: new THREE.Color(farbe).offsetHSL(0, 0, 0.09).getHex(), nabe: lack.nabe };
      }
      var gruen = mat(lack.koerper), gruenHell = mat(lack.hell), dunkel = mat(0x37474f);
      var chrom = mat(0xd7dde3, { roughness: 0.25, metalness: 0.7 });
      var gold = mat(0xe3b341, { roughness: 0.35, metalness: 0.45 });
      var skalierung = stufe >= 5 ? 1.12 : (stufe >= 4 ? 1.07 : 1);
      g.scale.setScalar(skalierung);
      g.add(fahrzeugSchatten(1.3, 2.7));
      // Heck-Körper + Motorhaube
      g.add(kiste(GEO.box, gruen, 1.15, 0.78, 1.28, -0.55, 0.92, 0));
      g.add(kiste(GEO.box, gruenHell, 1.2, 0.6, 1.02, 0.62, 0.8, 0));
      // Kabine: Rahmen + Glas + Dach (Stufe 5: Golddach)
      g.add(kiste(GEO.box, dunkel, 1.0, 1.0, 1.24, -0.58, 1.78, 0));
      g.add(kiste(GEO.box, fensterMat, 0.88, 0.74, 1.28, -0.58, 1.82, 0));
      g.add(kiste(GEO.box, stufe >= 5 ? gold : gruen, 1.08, 0.09, 1.3, -0.58, 2.32, 0));
      // v14 (Paket 13): Fahrer mit Cap in der Kabine + Spiegel + Kennzeichen
      var fahrerT = fahrerBauen();
      fahrerT.position.set(-0.58, 1.22, 0);
      fahrerT.scale.setScalar(0.92);
      g.add(fahrerT);
      g.add(spiegelBauen(-0.12, 2.05, -0.68));
      g.add(spiegelBauen(-0.12, 2.05, 0.68));
      g.add(kennzeichenBauen(-1.16, 0.95, 0));
      // Auspuff (ab Stufe 4 in Chrom) + Frontlichter
      var auspuff = new THREE.Mesh(GEO.zylinder, stufe >= 4 ? chrom : mat(0x263238));
      auspuff.scale.set(0.09, 0.75, 0.09);
      auspuff.position.set(1.0, 1.35, -0.36);
      g.add(auspuff);
      var lichtMat = mat(0xfff3a6, { emissive: new THREE.Color(0xccaa33), emissiveIntensity: 0.7 });
      g.add(kiste(GEO.box, lichtMat, 0.07, 0.16, 0.2, 1.24, 0.92, -0.33));
      g.add(kiste(GEO.box, lichtMat, 0.07, 0.16, 0.2, 1.24, 0.92, 0.33));
      if (stufe >= 2) { // Frontgewicht vorn
        g.add(kiste(GEO.box, mat(0x37474f), 0.3, 0.52, 0.92, 1.34, 0.48, 0));
      }
      if (stufe >= 4) { // Chrom-Zierleiste an der Haube (Stufe 5: Gold)
        g.add(kiste(GEO.box, stufe >= 5 ? gold : chrom, 1.1, 0.07, 1.04, 0.62, 1.13, 0));
      }
      // Räder: hinten groß, vorn klein; ab Stufe 2 größer, ab Stufe 4 Zwillingsräder hinten
      var radFaktor = stufe >= 2 ? 1.15 : 1;
      var rHinten = 0.52 * radFaktor, rVorn = 0.36 * radFaktor;
      var raeder = [];
      [[-0.62, -0.64, rHinten, 0.34], [-0.62, 0.64, rHinten, 0.34],
       [0.8, -0.56, rVorn, 0.26], [0.8, 0.56, rVorn, 0.26]].forEach(function (r) {
        var rad = radBauen(r[2], r[3], lack.nabe);
        rad.position.set(r[0], r[2], r[1]);
        g.add(rad); raeder.push(rad);
      });
      if (stufe >= 4) { // Zwillingsräder: je ein zweites Rad außen an der Hinterachse
        [-1, 1].forEach(function (seite) {
          var zwilling = radBauen(rHinten, 0.3, lack.nabe);
          zwilling.position.set(-0.62, rHinten, seite * 1.0);
          g.add(zwilling); raeder.push(zwilling);
        });
      }
      // Warnleuchte ab Stufe 3 auf dem Kabinendach
      var leuchte = null;
      if (stufe >= 3) {
        leuchte = warnleuchte();
        leuchte.gruppe.position.set(-0.58, 2.37, 0);
        g.add(leuchte.gruppe);
      }
      // v14 (Paket 13/8): Frontlader-Arm, sobald das Gerät gekauft ist
      if (mitFrontlader) {
        var fl = new THREE.Group();
        fl.userData.teil = 'frontlader';
        var flM = mat(0x455a64, { roughness: 0.5, metalness: 0.3 });
        [-0.52, 0.52].forEach(function (z) {
          fl.add(kiste(GEO.box, flM, 0.14, 1.15, 0.14, 1.12, 0.95, z)); // Mast
          var arm = kiste(GEO.box, flM, 1.35, 0.13, 0.13, 1.62, 1.32, z);
          arm.rotation.z = -0.38;
          fl.add(arm);
        });
        fl.add(kiste(GEO.box, flM, 0.55, 0.16, 1.25, 2.18, 0.92, 0));  // Schaufel-Unterteil
        fl.add(kiste(GEO.box, flM, 0.12, 0.42, 1.25, 1.95, 1.08, 0));  // Schaufel-Rückwand
        g.add(fl);
      }
      return { gruppe: g, raeder: raeder, haspel: null, halbLaenge: 1.45 * skalierung, typ: 'traktor', stufe: stufe, leuchte: leuchte, farbe: typeof farbe === 'number' ? farbe : null, lichtMat: lichtMat, frontlader: !!mitFrontlader };
    }

    function baueDrescher(stufe, farbe) {
      stufe = stufe || 1;
      var g = new THREE.Group();
      // Farbgebung je Stufe: 1/2 Basis-Gold, 3 tieferes Gold, 4 mit Silber-Details,
      // 5 Sonderlackierung Schwarz-Gold
      var lack = [
        null,
        { koerper: 0xe3b341, dunkel: 0xc9971f, nabe: 0x6d4c33 },
        { koerper: 0xe3b341, dunkel: 0xc9971f, nabe: 0x6d4c33 },
        { koerper: 0xd9a017, dunkel: 0xa87b0a, nabe: 0x6d4c33 },
        { koerper: 0xc9971f, dunkel: 0x8f6a12, nabe: 0xd7dde3 },
        { koerper: 0x212121, dunkel: 0xe3b341, nabe: 0xe3b341 }
      ][stufe];
      // Runde 3, Paket 7: Skin wie beim Traktor – Stufe 5 bleibt unberührt.
      if (typeof farbe === 'number' && stufe < 5) {
        lack = { koerper: farbe, dunkel: new THREE.Color(farbe).offsetHSL(0, 0, -0.09).getHex(), nabe: lack.nabe };
      }
      var gold = mat(lack.koerper), goldDunkel = mat(lack.dunkel), dunkel = mat(0x37474f);
      var chrom = mat(0xd7dde3, { roughness: 0.25, metalness: 0.7 });
      var skalierung = stufe >= 5 ? 1.12 : (stufe >= 4 ? 1.07 : 1);
      g.scale.setScalar(skalierung);
      g.add(fahrzeugSchatten(1.7, 3.6));
      // Körper + Heck + Korntank (Stufe 5: Tank in Gold auf schwarzem Körper)
      g.add(kiste(GEO.box, gold, 2.9, 1.45, 1.62, -0.25, 1.5, 0));
      g.add(kiste(GEO.box, goldDunkel, 0.9, 1.05, 1.5, -1.85, 1.32, 0));
      g.add(kiste(GEO.box, goldDunkel, 1.7, 0.45, 1.45, -0.45, 2.45, 0));
      // Kabine vorn oben mit Glasfront
      g.add(kiste(GEO.box, dunkel, 0.95, 0.95, 1.6, 1.0, 2.3, 0));
      g.add(kiste(GEO.box, fensterMat, 0.2, 0.7, 1.45, 1.5, 2.32, 0));
      // v14 (Paket 13): Fahrer mit Cap + Spiegel + Kennzeichen hinten
      var fahrerD = fahrerBauen();
      fahrerD.position.set(0.98, 1.78, 0);
      fahrerD.scale.setScalar(0.92);
      g.add(fahrerD);
      g.add(spiegelBauen(1.42, 2.72, -0.86));
      g.add(spiegelBauen(1.42, 2.72, 0.86));
      g.add(kennzeichenBauen(-2.32, 1.35, 0));
      // Frontlichter (Runde 3: leuchten nachts stärker)
      var lichtMatD = mat(0xfff3a6, { emissive: new THREE.Color(0xccaa33), emissiveIntensity: 0.7 });
      g.add(kiste(GEO.box, lichtMatD, 0.08, 0.16, 0.22, 1.52, 1.85, -0.55));
      g.add(kiste(GEO.box, lichtMatD, 0.08, 0.16, 0.22, 1.52, 1.85, 0.55));
      // Auswurfrohr an der Seite (ab Stufe 4 in Chrom)
      var rohr = new THREE.Mesh(GEO.zylinder, stufe >= 4 ? chrom : goldDunkel);
      rohr.scale.set(0.16, 1.9, 0.16);
      rohr.rotation.z = 0.6;
      rohr.position.set(-0.2, 2.35, 1.0);
      g.add(rohr);
      // Schneidwerk vorn + Haspel (rotiert beim Fahren) – ab Stufe 2 immer breiter
      var schnittBreite = [0, 2.0, 2.5, 2.5, 2.75, 3.0][stufe];
      g.add(kiste(GEO.box, mat(0x78909c), 0.45, 0.32, schnittBreite, 1.95, 0.42, 0));
      var haspel = new THREE.Group();
      var walze = new THREE.Mesh(GEO.rad, mat(0x546e7a));
      walze.scale.set(0.55, 0.55, schnittBreite - 0.05);
      haspel.add(walze);
      for (var i = 0; i < 4; i++) {
        var latte = kiste(GEO.box, mat(0x90a4ae), 0.05, 0.95, schnittBreite - 0.05, 0, 0, 0);
        var halter = new THREE.Group();
        halter.rotation.z = (i / 4) * Math.PI;
        latte.position.set(0.26, 0, 0);
        halter.add(latte);
        haspel.add(halter);
      }
      haspel.position.set(2.0, 0.66, 0);
      g.add(haspel);
      // Räder (ab Stufe 2 größer)
      var radFaktor = stufe >= 2 ? 1.12 : 1;
      var raeder = [];
      [[0.85, -0.8, 0.55 * radFaktor, 0.4], [0.85, 0.8, 0.55 * radFaktor, 0.4],
       [-1.55, -0.72, 0.4 * radFaktor, 0.3], [-1.55, 0.72, 0.4 * radFaktor, 0.3]].forEach(function (r) {
        var rad = radBauen(r[2], r[3], lack.nabe);
        rad.position.set(r[0], r[2], r[1]);
        g.add(rad); raeder.push(rad);
      });
      // Warnleuchte ab Stufe 3 auf der Kabine
      var leuchte = null;
      if (stufe >= 3) {
        leuchte = warnleuchte();
        leuchte.gruppe.position.set(1.0, 2.8, 0);
        g.add(leuchte.gruppe);
      }
      return { gruppe: g, raeder: raeder, haspel: haspel, halbLaenge: 2.15 * skalierung, typ: 'maehdrescher', stufe: stufe, leuchte: leuchte, farbe: typeof farbe === 'number' ? farbe : null, lichtMat: lichtMatD };
    }

    /* ----- Parzellen-Inhalte ----- */

    function bahnZ(bahn) { return ((bahn + 0.5) / BAHNEN - 0.5) * FELD_T; }

    function furchenGruppe(hell) {
      var g = new THREE.Group();
      var m = mat(hell ? 0x6d4c33 : 0x63452c);
      for (var i = 0; i < BAHNEN; i++) {
        g.add(kiste(GEO.box, m, FELD_B * 0.96, 0.17, 0.52, 0, 0.1, bahnZ(i)));
      }
      return g;
    }

    // Pflanzen-Positionen (x, z) je Bahn – deterministisch wie in 2D
    function pflanzenPositionen(feldId) {
      var rng = feldZufall(feldId * 7 + 3);
      var pos = [];
      for (var bahn = 0; bahn < BAHNEN; bahn++) {
        for (var spalte = 0; spalte < PFLANZEN_PRO_BAHN; spalte++) {
          pos.push({
            bahn: bahn,
            x: ((spalte + 0.5) / PFLANZEN_PRO_BAHN - 0.5) * FELD_B * 0.9 + (rng() - 0.5) * 0.6,
            z: bahnZ(bahn) + (rng() - 0.5) * 0.35
          });
        }
      }
      return pos;
    }

    var dummy = null; // wird unten mit THREE.Object3D belegt

    function pflanzenMesh(f, stufe, reif) {
      var farben = PFLANZEN_FARBEN[f.pflanze] || PFLANZEN_FARBEN.weizen;
      var farbe = reif && farben.reif ? farben.reif : farben.blatt;
      var mesh = new THREE.InstancedMesh(GEO.kegel, mat(new THREE.Color(farbe).getHex()), BAHNEN * PFLANZEN_PRO_BAHN);
      mesh.frustumCulled = false;
      var faktor = [0.3, 0.55, 0.85, 1.15][stufe];
      if (f.pflanze === 'mais') faktor *= 1.25;
      if (f.riesig) faktor *= 1.9; // Riesen-Ernte (Runde 3, Paket 4): übergroße Pflanzen
      var pos = pflanzenPositionen(f.id);
      pos.forEach(function (p, i) {
        dummy.position.set(p.x, 0.42 * faktor, p.z);
        dummy.scale.set(0.62 * faktor, 0.95 * faktor, 0.62 * faktor);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      var ergebnis = { mesh: mesh, fruechte: null };
      if (reif && farben.frucht) { // Frucht-/Blütenpunkte auf den Pflanzen
        var fm = new THREE.InstancedMesh(GEO.kugel, mat(new THREE.Color(farben.frucht).getHex()), pos.length);
        fm.frustumCulled = false;
        pos.forEach(function (p, i) {
          dummy.position.set(p.x, 0.85 * faktor, p.z);
          dummy.scale.set(0.3, 0.3, 0.3);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          fm.setMatrixAt(i, dummy.matrix);
        });
        fm.instanceMatrix.needsUpdate = true;
        ergebnis.fruechte = fm;
      }
      return ergebnis;
    }

    function grasTupfer(feldId, anzahl, flaeche) {
      var g = new THREE.Group();
      var rng = feldZufall(feldId * 3 + 1);
      var m = mat(0x5d8a36);
      for (var i = 0; i < anzahl; i++) {
        var s = 0.14 + rng() * 0.22;
        g.add(kiste(GEO.box, m, s, s * 1.6, s,
          (rng() - 0.5) * FELD_B * flaeche, s * 0.7, (rng() - 0.5) * FELD_T * flaeche));
      }
      return g;
    }

    function baumBauen(f, jetzt) {
      var g = new THREE.Group();
      var fortschritt = Math.min(1, Math.max(0, (jetzt - f.baum.gepflanztAm) / L.BAUM_WACHSEN_MS));
      var s = 0.35 + 0.65 * fortschritt;
      var baum = new THREE.Group();
      baum.scale.set(s, s, s);
      // Fake-Schatten
      var sch = new THREE.Mesh(GEO.schatten, schattenMat);
      sch.scale.set(3.6, 1, 2.6); sch.position.set(0.25, 0.03, 0.15); sch.renderOrder = 1;
      g.add(sch);
      // Stamm + Krone aus drei Kugeln
      var stamm = new THREE.Mesh(GEO.zylinder, mat(0x6d4c33));
      stamm.scale.set(0.55, 1.7, 0.55); stamm.position.y = 0.85;
      baum.add(stamm);
      var kroneM = mat(0x4e7d32), kroneHell = mat(0x5d9242);
      [[0, 2.6, 0, 2.5, kroneM], [-1.0, 2.15, 0.2, 1.7, kroneM], [1.0, 2.2, -0.2, 1.75, kroneM], [-0.3, 3.0, 0.1, 1.6, kroneHell]].forEach(function (k) {
        var kugel = new THREE.Mesh(GEO.kugel, k[4]);
        kugel.scale.set(k[3], k[3] * 0.92, k[3]);
        kugel.position.set(k[0], k[1], k[2]);
        baum.add(kugel);
      });
      if (f.baum.reif > 0) { // rote Äpfel in der Krone
        var am = mat(0xd23c2a);
        [[-0.8, 2.2, 0.8], [0.7, 2.5, 0.7], [0.1, 1.9, 1.0], [-0.3, 2.9, 0.8], [0.9, 2.0, -0.6], [-1.1, 2.6, -0.4]].forEach(function (p) {
          var a = new THREE.Mesh(GEO.kugel, am);
          a.scale.set(0.34, 0.34, 0.34);
          a.position.set(p[0], p[1], p[2]);
          baum.add(a);
        });
      }
      g.add(baum);
      g.add(grasTupfer(f.id, 16, 0.92));
      return g;
    }

    function rebenBauen(f, jetzt) {
      var g = new THREE.Group();
      g.add(furchenGruppe(false));
      var fortschritt = Math.min(1, Math.max(0, (jetzt - f.reben.gepflanztAm) / L.REBEN_WACHSEN_MS));
      var s = 0.3 + 0.7 * fortschritt;
      var pfahlM = mat(0x5d4037), laubM = mat(0x4e7d32), traubenM = mat(0x7b1fa2);
      for (var z = 0; z < 3; z++) {
        var reihenZ = (z - 1) * (FELD_T / 3);
        for (var x = -3.6; x <= 3.6; x += 2.4) {
          g.add(kiste(GEO.box, pfahlM, 0.14, 1.5, 0.14, x, 0.75, reihenZ));
          var laub = new THREE.Mesh(GEO.kugel, laubM);
          laub.scale.set(1.5 * s, 1.15 * s, 0.9 * s);
          laub.position.set(x + 0.55, 1.25, reihenZ);
          g.add(laub);
          if (f.reben.reif > 0) {
            var tr = new THREE.Mesh(GEO.kugel, traubenM);
            tr.scale.set(0.42, 0.55, 0.42);
            tr.position.set(x + 0.55, 0.8, reihenZ + 0.25);
            g.add(tr);
          }
        }
        // Spanndrähte
        g.add(kiste(GEO.box, pfahlM, FELD_B * 0.9, 0.045, 0.045, 0, 1.35, reihenZ));
        g.add(kiste(GEO.box, pfahlM, FELD_B * 0.9, 0.045, 0.045, 0, 0.95, reihenZ));
      }
      return g;
    }

    function gewaechshausBauen() {
      var g = new THREE.Group();
      var glas = new THREE.Mesh(GEO.box, glasMat);
      glas.scale.set(FELD_B + 0.25, 2.3, FELD_T + 0.25);
      glas.position.y = 1.15;
      glas.renderOrder = 5;
      g.add(glas);
      var rahmenM = mat(0xdfe9dc, { roughness: 0.5 });
      [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (e) {
        g.add(kiste(GEO.box, rahmenM, 0.14, 2.3, 0.14, e[0] * (FELD_B / 2 + 0.06), 1.15, e[1] * (FELD_T / 2 + 0.06)));
      });
      g.add(kiste(GEO.box, rahmenM, FELD_B + 0.3, 0.12, 0.12, 0, 2.32, -(FELD_T / 2 + 0.06)));
      g.add(kiste(GEO.box, rahmenM, FELD_B + 0.3, 0.12, 0.12, 0, 2.32, FELD_T / 2 + 0.06));
      g.add(kiste(GEO.box, rahmenM, 0.12, 0.12, FELD_T + 0.3, -(FELD_B / 2 + 0.06), 2.32, 0));
      g.add(kiste(GEO.box, rahmenM, 0.12, 0.12, FELD_T + 0.3, FELD_B / 2 + 0.06, 2.32, 0));
      return g;
    }

    function befallBauen(f) {
      var g = new THREE.Group();
      var rng = feldZufall(f.id * 29 + 11);
      var m = mat(0x1a1208);
      for (var i = 0; i < 14; i++) {
        var s = new THREE.Mesh(GEO.kugel, m);
        var r = 0.07 + rng() * 0.06;
        s.scale.set(r * 2, r * 2, r * 2);
        s.position.set((rng() - 0.5) * FELD_B * 0.85, 0.55 + rng() * 0.5, (rng() - 0.5) * FELD_T * 0.85);
        g.add(s);
      }
      return g;
    }

    /* ----- Feld-Einträge ----- */

    dummy = new THREE.Object3D();

    function feldPosition(id) {
      var spalte = (id - 1) % SPALTEN;
      var zeile = Math.floor((id - 1) / SPALTEN);
      return {
        x: (spalte - (SPALTEN - 1) / 2) * (FELD_B + LUECKE),
        z: (zeile - 1.5) * (FELD_T + LUECKE)
      };
    }

    var felder = {};       // id -> Eintrag
    var trefferMeshes = []; // für das Raycasting (Tippen)

    function neuerEintrag(f) {
      var gruppe = new THREE.Group();
      var pos = feldPosition(f.id);
      gruppe.position.set(pos.x, 0, pos.z);
      // Boden-Platte
      var boden = new THREE.Mesh(GEO.box, mat(0x8a6d46));
      boden.scale.set(FELD_B, 0.5, FELD_T);
      boden.position.y = -0.25;
      gruppe.add(boden);
      // Gras-Rahmen um die Parzelle
      var rahmenM = mat(0x4e7d32);
      gruppe.add(kiste(GEO.box, rahmenM, FELD_B + 0.35, 0.3, 0.3, 0, -0.12, -(FELD_T / 2 + 0.1)));
      gruppe.add(kiste(GEO.box, rahmenM, FELD_B + 0.35, 0.3, 0.3, 0, -0.12, FELD_T / 2 + 0.1));
      gruppe.add(kiste(GEO.box, rahmenM, 0.3, 0.3, FELD_T + 0.35, -(FELD_B / 2 + 0.1), -0.12, 0));
      gruppe.add(kiste(GEO.box, rahmenM, 0.3, 0.3, FELD_T + 0.35, FELD_B / 2 + 0.1, -0.12, 0));
      // Unsichtbare Treffer-Box (Tippen → Aktionsmenü)
      var treffer = new THREE.Mesh(GEO.box, trefferMat);
      treffer.scale.set(FELD_B + 0.3, 3.6, FELD_T + 0.3);
      treffer.position.y = 1.5;
      treffer.userData.feldId = f.id;
      gruppe.add(treffer);
      trefferMeshes.push(treffer);
      var inhalt = new THREE.Group();
      gruppe.add(inhalt);
      szene.add(gruppe);
      return {
        id: f.id, gruppe: gruppe, boden: boden, inhalt: inhalt,
        signatur: '', fahrzeug: null, dynamik: null, pflanzen: null,
        fahrzeugPos: null
      };
    }

    function gruppeLeeren(g) {
      for (var i = g.children.length - 1; i >= 0; i--) {
        var kind = g.children[i];
        g.remove(kind);
        if (kind && kind.isInstancedMesh && kind.dispose) kind.dispose();
      }
    }

    // Inhalt einer Parzelle passend zum Feld-Zustand (neu) aufbauen
    function inhaltBauen(e, f, besitz, jetzt) {
      gruppeLeeren(e.inhalt);
      e.dynamik = null;
      e.pflanzen = null;
      if (f.id > besitz) { // kaufbares Feld: freie Grasfläche mit Plus-Zeichen
        e.boden.material = mat(0x55702f);
        var plus = new THREE.Group();
        var pm = mat(0xd8e6c8, { transparent: true, opacity: 0.55 });
        plus.add(kiste(GEO.box, pm, 1.7, 0.1, 0.45, 0, 0.06, 0));
        plus.add(kiste(GEO.box, pm, 0.45, 0.1, 1.7, 0, 0.06, 0));
        e.inhalt.add(plus);
        return;
      }
      if (f.baum) {
        e.boden.material = mat(0x5d7d38);
        e.inhalt.add(baumBauen(f, jetzt));
        return;
      }
      if (f.reben) {
        e.boden.material = mat(0x5a3d26);
        e.inhalt.add(rebenBauen(f, jetzt));
        return;
      }
      e.boden.material = mat(f.zustand === 'brach' && !f.aktion ? 0x8a6d46 : 0x4e3420);

      if (f.aktion) {
        var anteil = aktionsAnteil(f, jetzt);
        if (f.aktion.typ === 'pfluegen') {
          e.inhalt.add(grasTupfer(f.id, 22, 0.95));
          var bahnTeile = [];
          for (var i = 0; i < BAHNEN; i++) {
            var streifen = kiste(GEO.box, mat(0x63452c), 0.01, 0.17, 0.52, 0, 0.1, bahnZ(i));
            e.inhalt.add(streifen);
            bahnTeile.push(streifen);
          }
          e.dynamik = { typ: 'pfluegen', bahnTeile: bahnTeile };
        } else if (f.aktion.typ === 'saeen') {
          e.inhalt.add(furchenGruppe(false));
          var farbenS = PFLANZEN_FARBEN[f.aktion.pflanze] || PFLANZEN_FARBEN.weizen;
          var samenBahnen = [];
          for (var b = 0; b < BAHNEN; b++) {
            var samen = new THREE.InstancedMesh(GEO.kegel, mat(new THREE.Color(farbenS.blatt).getHex()), PFLANZEN_PRO_BAHN);
            samen.frustumCulled = false;
            var posS = pflanzenPositionen(f.id).filter(function (p) { return p.bahn === b; });
            posS.forEach(function (p, idx) {
              dummy.position.set(p.x, 0.1, p.z);
              dummy.scale.set(0.16, 0.22, 0.16);
              dummy.rotation.set(0, 0, 0);
              dummy.updateMatrix();
              samen.setMatrixAt(idx, dummy.matrix);
            });
            samen.instanceMatrix.needsUpdate = true;
            samen.count = 0;
            e.inhalt.add(samen);
            samenBahnen.push(samen);
          }
          e.dynamik = { typ: 'saeen', bahnTeile: samenBahnen };
        } else if (f.aktion.typ === 'ernten') {
          e.inhalt.add(furchenGruppe(true));
          var stoppel = [], pflanzenBahnen = [];
          var farbenE = PFLANZEN_FARBEN[f.pflanze] || PFLANZEN_FARBEN.weizen;
          var posAlle = pflanzenPositionen(f.id);
          for (var b2 = 0; b2 < BAHNEN; b2++) {
            var st = kiste(GEO.box, mat(0xc4a46e), 0.01, 0.1, 0.55, 0, 0.06, bahnZ(b2));
            e.inhalt.add(st);
            stoppel.push(st);
            // Pflanzen dieser Bahn – sortiert ab der noch NICHT abgeernteten Seite,
            // damit .count beim Schrumpfen die richtigen stehen lässt
            var richtung = bahnRichtung(b2);
            var posB = posAlle.filter(function (p) { return p.bahn === b2; });
            posB.sort(function (a, bq) { return richtung === 1 ? bq.x - a.x : a.x - bq.x; });
            var pm2 = new THREE.InstancedMesh(GEO.kegel, mat(new THREE.Color(farbenE.reif).getHex()), PFLANZEN_PRO_BAHN);
            pm2.frustumCulled = false;
            posB.forEach(function (p, idx) {
              dummy.position.set(p.x, 0.48, p.z);
              dummy.scale.set(0.72, 1.1, 0.72);
              dummy.rotation.set(0, 0, 0);
              dummy.updateMatrix();
              pm2.setMatrixAt(idx, dummy.matrix);
            });
            pm2.instanceMatrix.needsUpdate = true;
            e.inhalt.add(pm2);
            pflanzenBahnen.push(pm2);
          }
          e.dynamik = { typ: 'ernten', bahnTeile: stoppel, pflanzenBahnen: pflanzenBahnen };
        }
        dynamikSetzen(e, anteil);
        return;
      }

      if (f.zustand === 'brach') {
        e.inhalt.add(grasTupfer(f.id, 26, 0.95));
      } else if (f.zustand === 'gepfluegt') {
        e.inhalt.add(furchenGruppe(false));
      } else if (f.zustand === 'wachsend' || f.zustand === 'erntereif') {
        e.inhalt.add(furchenGruppe(false));
        var reif = f.zustand === 'erntereif';
        var p = pflanzenMesh(f, reif ? 3 : wachstumsStufe(f), reif);
        e.inhalt.add(p.mesh);
        if (p.fruechte) e.inhalt.add(p.fruechte);
        e.pflanzen = p.mesh;
        if (f.befall) e.inhalt.add(befallBauen(f));
      }
      if (f.gewaechshaus) e.inhalt.add(gewaechshausBauen());
    }

    // Dynamische Bahn-Teile einer laufenden Aktion auf den Fortschritt setzen
    function dynamikSetzen(e, anteil) {
      var d = e.dynamik;
      if (!d) return;
      for (var bahn = 0; bahn < BAHNEN; bahn++) {
        var deckung = bahnDeckung(anteil, bahn);
        var richtung = bahnRichtung(bahn);
        if (d.typ === 'pfluegen' || d.typ === 'ernten') {
          var teil = d.bahnTeile[bahn];
          var laenge = Math.max(0.01, FELD_B * 0.96 * deckung);
          teil.scale.x = laenge;
          teil.position.x = richtung === 1
            ? -FELD_B * 0.48 + laenge / 2
            : FELD_B * 0.48 - laenge / 2;
          if (d.typ === 'ernten') {
            d.pflanzenBahnen[bahn].count = Math.round((1 - deckung) * PFLANZEN_PRO_BAHN);
          }
        } else if (d.typ === 'saeen') {
          d.bahnTeile[bahn].count = Math.round(deckung * PFLANZEN_PRO_BAHN);
        }
      }
    }

    function signatur(f, besitz, jetzt) {
      if (f.id > besitz) return 'kauf';
      if (f.baum) {
        var fb = Math.min(1, Math.max(0, (jetzt - f.baum.gepflanztAm) / L.BAUM_WACHSEN_MS));
        return 'baum:r' + f.baum.reif + ':w' + Math.floor(fb * 12);
      }
      if (f.reben) {
        var fr = Math.min(1, Math.max(0, (jetzt - f.reben.gepflanztAm) / L.REBEN_WACHSEN_MS));
        return 'reben:r' + f.reben.reif + ':w' + Math.floor(fr * 12);
      }
      var s = f.zustand + ':' + (f.pflanze || '') + ':' + (f.gewaechshaus ? 'g' : '') + ':' + (f.befall ? 'b' : '') + ':' + (f.riesig ? 'R' : '');
      if (f.aktion) s += ':akt:' + f.aktion.typ + ':' + (f.aktion.pflanze || '');
      else if (f.zustand === 'wachsend') s += ':st' + wachstumsStufe(f);
      return s;
    }

    /* ----- Fahrzeuge positionieren ----- */

    function fahrzeugEntfernen(e) {
      if (e.fahrzeug) {
        e.gruppe.remove(e.fahrzeug.gruppe);
        e.fahrzeug = null;
        e.fahrzeugPos = null;
      }
    }

    function fahrzeugAktualisieren(e, f, jetzt, stufe, farbe, mitFrontlader) {
      var typ = f.aktion.typ === 'ernten' ? 'maehdrescher' : 'traktor';
      stufe = stufe || 1;
      var flAktiv = typ === 'traktor' && !!mitFrontlader;
      if (!e.fahrzeug || e.fahrzeug.typ !== typ || e.fahrzeug.stufe !== stufe || e.fahrzeug.farbe !== (typeof farbe === 'number' ? farbe : null) || !!e.fahrzeug.frontlader !== flAktiv) {
        fahrzeugEntfernen(e);
        e.fahrzeug = typ === 'maehdrescher' ? baueDrescher(stufe, farbe) : baueTraktor(stufe, farbe, flAktiv);
        e.gruppe.add(e.fahrzeug.gruppe);
      }
      var anteil = aktionsAnteil(f, jetzt);
      var pos = bahnPosition(anteil);
      var fz = e.fahrzeug;
      var nutzHalb = FELD_B / 2 - fz.halbLaenge - 0.2;
      fz.gruppe.position.set(
        -nutzHalb + pos.x01 * 2 * nutzHalb,
        0,
        (pos.z01 - 0.5) * FELD_T
      );
      fz.gruppe.rotation.y = pos.winkel;
      // v14 (Paket 13): leichte Federung – das Fahrzeug wippt über die Furchen
      fz.gruppe.position.y = Math.abs(Math.sin(anteil * Math.PI * BAHNEN * 2)) * 0.045;
      // v14 (Paket 13): Auspuff-Rauch beim Anfahren + Staub hinter den Rädern
      var feldPos = feldPosition(f.id);
      var winkelF = pos.winkel;
      var cosW = Math.cos(winkelF), sinW = Math.sin(winkelF);
      function weltPunkt(lx, ly, lz) {
        // Fahrzeug-Lokal (x vorn) → Welt: Fahrzeuggruppe rotiert um Y (winkel)
        var rx = lx * cosW + lz * sinW;
        var rz = -lx * sinW + lz * cosW;
        return {
          x: feldPos.x + fz.gruppe.position.x + rx,
          y: ly,
          z: feldPos.z + fz.gruppe.position.z + rz
        };
      }
      if (e.rauchAktionStart !== f.aktion.start) {
        e.rauchAktionStart = f.aktion.start;
        var ap = weltPunkt(typ === 'maehdrescher' ? -0.2 : 1.0, 2.0, typ === 'maehdrescher' ? 1.0 : -0.36);
        partikelStoss(ap.x, ap.y, ap.z, 0x9e9e9e, 4, 'rauch', jetzt);
      }
      if (!e.staubZuletzt || jetzt - e.staubZuletzt >= 200) {
        e.staubZuletzt = jetzt;
        [-0.62, 0.62].forEach(function (seite) {
          var sp = weltPunkt(-0.7, 0.3, seite);
          partikelStoss(sp.x, sp.y, sp.z, 0xa8895c, 1, 'staub', jetzt);
        });
      }
      // Räder + Haspel drehen sich mit der zurückgelegten Wegstrecke
      var weg = anteil * (BAHNEN * 2 * nutzHalb + (BAHNEN - 1) * (FELD_T / BAHNEN));
      fz.raeder.forEach(function (rad) {
        rad.rotation.z = -weg / rad.userData.radius;
      });
      if (fz.haspel) fz.haspel.rotation.z = -weg / 0.42;
      // Warnleuchte: Stufe 3/4 blinkt im Takt, Stufe 5 rotiert der Reflektor
      if (fz.leuchte) {
        if (fz.stufe >= 5) {
          fz.leuchte.spinner.rotation.y = jetzt / 130;
          fz.leuchte.mat.emissiveIntensity = 1.6;
        } else {
          fz.leuchte.mat.emissiveIntensity = (Math.floor(jetzt / 450) % 2 === 0) ? 1.7 : 0.1;
        }
      }
      // Frontlichter: nachts deutlich heller (Runde 3, Paket 6 – nur Optik)
      if (fz.lichtMat) fz.lichtMat.emissiveIntensity = aktuelleStimmung.nacht ? 2.4 : 0.7;
      e.fahrzeugPos = { anteil: anteil, x01: pos.x01, z01: pos.z01, bahn: pos.bahn };
      if (e.dynamik) dynamikSetzen(e, anteil);
      return true; // Bewegung → neu rendern
    }

    /* ----- Haupt-Abgleich: Spielstand → Szene ----- */

    // Bello läuft Wegpunkte zwischen den eigenen Feldern ab (zeitstempel-
    // basiert, Segment = 6 Sek.) und wedelt mit dem Schwanz.
    function belloPosition(zustand, jetzt) {
      var punkte = [{ x: 0, z: HOF.z + 0.4 }];
      zustand.felder.forEach(function (f) {
        if (f.id <= zustand.felderBesitz) {
          var p = feldPosition(f.id);
          punkte.push({ x: p.x + FELD_B / 2 + 0.9, z: p.z });
        }
      });
      punkte.push({ x: -HOF.x - 0.5, z: 0 }, { x: HOF.x + 0.5, z: -HOF.z / 2 });
      var seg = Math.floor(jetzt / 6000);
      var a = punkte[seg % punkte.length];
      var b = punkte[(seg + 1) % punkte.length];
      var t = (jetzt % 6000) / 6000;
      var lauf = t < 0.7 ? (t / 0.7) : 1; // 70 % laufen, 30 % stehen/schnüffeln
      return {
        x: a.x + (b.x - a.x) * lauf,
        z: a.z + (b.z - a.z) * lauf,
        winkel: Math.atan2(-(b.z - a.z), b.x - a.x),
        laeuft: t < 0.7
      };
    }

    /* ----- v12: Ernte-Partikel (Spielgefühl) -----
       Kurzer Blätter-/Körner-Schauer über einer Parzelle, wenn dort eine
       Ernte eingelagert wurde. Reine Optik, zeitbasiert, lebt knapp eine
       Sekunde und räumt sich selbst aus der Szene – keine Dauer-Animation. */
    var partikelGruppe = new THREE.Group();
    szene.add(partikelGruppe);
    var partikel = []; // { mesh, start, zuletzt, dauer, vx, vy, vz, dreh, basis }
    var partikelRng = feldZufall(4242);

    function erntePartikel(feldId, pflanzeId, jetzt) {
      var pos = feldPosition(feldId);
      var def = PFLANZEN_FARBEN[pflanzeId] || { blatt: '#7fae4c', reif: '#d9a92c' };
      var farben = [def.blatt, def.reif, '#f2b84b'];
      var start = typeof jetzt === 'number' ? jetzt : Date.now();
      for (var i = 0; i < 14; i++) {
        var m = new THREE.Mesh(GEO.box, mat(farben[i % farben.length]));
        var g = 0.16 + partikelRng() * 0.16;
        m.scale.set(g, g * 0.55, g);
        m.position.set(
          pos.x + (partikelRng() - 0.5) * FELD_B * 0.6,
          1.1 + partikelRng() * 0.5,
          pos.z + (partikelRng() - 0.5) * FELD_T * 0.6
        );
        partikelGruppe.add(m);
        partikel.push({
          mesh: m, start: start, zuletzt: start, dauer: 850 + partikelRng() * 250, basis: g,
          vx: (partikelRng() - 0.5) * 1.6, vy: 2.6 + partikelRng() * 1.8, vz: (partikelRng() - 0.5) * 1.6,
          dreh: (partikelRng() - 0.5) * 6, art: 'ernte', grav: 5.5
        });
      }
    }

    // v14 (Paket 13): Auspuff-Rauch & Rad-Staub über dasselbe Partikel-System.
    // Gedeckelt (max. ~90 Partikel gesamt) und nur bei laufender Aktion.
    function partikelStoss(x, y, z, farbe, anzahl, art, jetzt) {
      if (partikel.length > 90) return;
      for (var i = 0; i < anzahl; i++) {
        var m = new THREE.Mesh(GEO.box, mat(farbe, { transparent: true, opacity: art === 'rauch' ? 0.55 : 0.8 }));
        var g = art === 'rauch' ? 0.22 + partikelRng() * 0.2 : 0.16 + partikelRng() * 0.14;
        m.scale.set(g, g, g);
        m.position.set(x + (partikelRng() - 0.5) * 0.3, y + partikelRng() * 0.2, z + (partikelRng() - 0.5) * 0.3);
        partikelGruppe.add(m);
        partikel.push({
          mesh: m, start: jetzt, zuletzt: jetzt,
          dauer: art === 'rauch' ? 900 + partikelRng() * 400 : 600 + partikelRng() * 300, basis: g,
          vx: (partikelRng() - 0.5) * 0.7,
          vy: art === 'rauch' ? 1.5 + partikelRng() * 0.9 : 0.7 + partikelRng() * 0.6,
          vz: (partikelRng() - 0.5) * 0.7,
          dreh: (partikelRng() - 0.5) * 3, art: art, grav: art === 'rauch' ? -0.9 : 2.2
        });
      }
    }

    function partikelAktualisieren(jetzt) {
      var aktiv = false;
      for (var i = partikel.length - 1; i >= 0; i--) {
        var p = partikel[i];
        var alter = (jetzt - p.start) / p.dauer;
        if (alter >= 1) {
          partikelGruppe.remove(p.mesh);
          partikel.splice(i, 1);
          continue;
        }
        aktiv = true;
        var dt = Math.min(0.05, Math.max(0, (jetzt - p.zuletzt) / 1000));
        p.zuletzt = jetzt;
        p.vy -= (p.grav || 5.5) * dt; // Schwerkraft (Rauch: negativ = steigt)
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y = Math.max(0.15, p.mesh.position.y + p.vy * dt);
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.x += p.dreh * dt;
        p.mesh.rotation.z += p.dreh * 0.7 * dt;
        // Ernte-/Staub-Partikel schrumpfen zum Ende, Rauch wächst auf und verweht
        var f = p.art === 'rauch' ? (0.7 + alter * 1.3) : Math.max(0.05, 1 - alter * 0.7);
        p.mesh.scale.set(p.basis * f, p.basis * (p.art === 'ernte' ? 0.55 : 1) * f, p.basis * f);
      }
      return aktiv;
    }

    function aktualisiere(zustand, jetzt) {
      var geaendert = false;
      // Tag-/Nacht-Stimmung (Paket 6): nur Licht/Himmel – kein Spieleinfluss
      var stunde = L.berlinStunde ? L.berlinStunde(jetzt) : 12;
      var stimmung = stimmungFuerStunde(stunde);
      if (stimmung.name !== aktuelleStimmung.name) {
        aktuelleStimmung = stimmung;
        szene.background = new THREE.Color(stimmung.hintergrund);
        sonne.color = new THREE.Color(stimmung.sonne);
        sonne.intensity = stimmung.sonneStaerke;
        hemi.intensity = stimmung.hemiStaerke;
        sterneGruppe.visible = stimmung.nacht;
        gluehGruppe.visible = stimmung.nacht;
        schmetterlingGruppe.visible = !stimmung.nacht;
        geaendert = true;
      }
      if (schmetterlingGruppe.visible) { // flattern (deterministisch aus der Zeit)
        schmetterlinge.forEach(function (fl) {
          var u = fl.userData;
          fl.position.set(
            u.basisX + Math.sin(jetzt / 2600 + u.phase) * 3.2,
            1.5 + Math.sin(jetzt / 480 + u.phase * 2) * 0.45,
            u.basisZ + Math.cos(jetzt / 3400 + u.phase) * 2.6
          );
          fl.rotation.y = Math.sin(jetzt / 2600 + u.phase) * 0.8;
          var schlag = Math.sin(jetzt / 55 + u.phase) * 0.75;
          u.fluegelL.rotation.z = schlag;
          u.fluegelR.rotation.z = -schlag;
        });
        geaendert = true;
      }
      if (gluehGruppe.visible) {
        gluehwuermchen.forEach(function (p) {
          var u = p.userData;
          p.position.set(
            u.x + Math.sin(jetzt / 1900 + u.phase) * 1.6,
            u.y + Math.sin(jetzt / 700 + u.phase) * 0.3,
            u.z + Math.cos(jetzt / 2300 + u.phase) * 1.6
          );
        });
        geaendert = true;
      }
      // Hofhund Bello (Paket 5)
      var belloDa = !!(zustand.bello && zustand.bello.gekauft);
      if (belloDa && !bello3d) {
        bello3d = belloBauen();
        szene.add(bello3d.gruppe);
        trefferMeshes.push(bello3d.treffer);
        geaendert = true;
      } else if (!belloDa && bello3d) {
        szene.remove(bello3d.gruppe);
        var ti = trefferMeshes.indexOf(bello3d.treffer);
        if (ti >= 0) trefferMeshes.splice(ti, 1);
        bello3d = null;
        geaendert = true;
      }
      if (bello3d) {
        var bp = belloPosition(zustand, jetzt);
        bello3d.gruppe.position.set(bp.x, 0, bp.z);
        bello3d.gruppe.rotation.y = bp.winkel;
        bello3d.schwanz.rotation.z = 0.5 + Math.sin(jetzt / 130) * 0.45; // Schwanz wedelt
        bello3d.gruppe.position.y = bp.laeuft ? Math.abs(Math.sin(jetzt / 140)) * 0.06 : 0; // Traben
        geaendert = true;
      }
      // Regenbogen (Paket 3): sichtbar, solange der Slot läuft und der Schatz offen ist
      var rbInfo = L.regenbogenInfo ? L.regenbogenInfo(jetzt) : { aktiv: false };
      var rbOffen = rbInfo.aktiv && (!zustand.ueberraschung || zustand.ueberraschung.regenbogenSlot !== rbInfo.slot);
      if (rbOffen !== regenbogenGruppe.visible) {
        regenbogenGruppe.visible = rbOffen;
        trefferSync(regenbogenGruppe.userData.treffer, rbOffen);
        geaendert = true;
      }
      // Sternschnuppe (Paket 3): sichtbar im aktiven Nacht-Slot, solange der Wunsch offen ist
      var snInfo = L.sternschnuppeInfo ? L.sternschnuppeInfo(jetzt) : { aktiv: false };
      var snOffen = snInfo.aktiv && (!zustand.ueberraschung || !L.nachtSchluessel || zustand.ueberraschung.schnuppeNacht !== L.nachtSchluessel(jetzt));
      if (snOffen !== schnuppeGruppe.visible) {
        schnuppeGruppe.visible = snOffen;
        trefferSync(schnuppeGruppe.userData.treffer, snOffen);
        geaendert = true;
      }
      if (schnuppeGruppe.visible) {
        var snT = (jetzt % L.WETTER_SLOT_MS) / L.WETTER_SLOT_MS;
        schnuppeGruppe.position.x = -16 + snT * 26;
        schnuppeGruppe.position.y = 21 - snT * 5;
        geaendert = true;
      }
      // Hof-Dekoration (Paket 7): bei Änderung neu aufbauen
      var dSig = zustand.deko ? Object.keys(zustand.deko).filter(function (k) { return zustand.deko[k]; }).sort().join(',') : '';
      if (dSig !== dekoSignatur) {
        dekoSignatur = dSig;
        dekoBauen(zustand.deko || {});
        geaendert = true;
      }
      if (windradFluegel) { windradFluegel.rotation.z = jetzt / 900; geaendert = true; }
      // v12: laufende Ernte-Partikel halten die Szene kurz in Bewegung
      if (partikel.length) { partikelAktualisieren(jetzt); geaendert = true; }
      // v14 (Paket 14): Wolken ziehen langsam über den Hof
      wolken.forEach(function (w) {
        var spanne = (HOF.x + 34) * 2;
        var gefahren = ((jetzt / 1000 * w.userData.tempo + w.userData.startX + HOF.x + 34) % spanne + spanne) % spanne;
        w.position.x = gefahren - (HOF.x + 34);
      });
      geaendert = true;
      // v14 (Paket 14): Hof-Gebäude per Signatur pflegen + Mühlenrad drehen
      var hSig = [(zustand.siloStufe || 1) >= 2 ? 's' : '', zustand.verarbeitung && zustand.verarbeitung.muehle && zustand.verarbeitung.muehle.gekauft ? 'm' : '', zustand.bienen && zustand.bienen.gekauft ? 'b' : '', zustand.huehner && zustand.huehner.gekauft ? 'h' : ''].join('|');
      if (hSig !== hofGebaeudeSignatur) { hofGebaeudeSignatur = hSig; hofGebaeudeBauen(zustand); geaendert = true; }
      if (muehlenRad) { muehlenRad.rotation.x = jetzt / 1100; geaendert = true; }

      zustand.felder.forEach(function (f) {
        var e = felder[f.id];
        if (!e) { e = felder[f.id] = neuerEintrag(f); geaendert = true; }
        var sig = signatur(f, zustand.felderBesitz, jetzt);
        if (sig !== e.signatur) {
          inhaltBauen(e, f, zustand.felderBesitz, jetzt);
          e.signatur = sig;
          geaendert = true;
        }
        if (f.aktion && f.id <= zustand.felderBesitz) {
          var fzStufe = f.aktion.typ === 'ernten' ? zustand.maschinen.maehdrescher : zustand.maschinen.traktor;
          var fzTyp = f.aktion.typ === 'ernten' ? 'drescher' : 'traktor';
          var fzFarbe = L.skinFarbe ? L.skinFarbe(zustand, fzTyp) : null;
          var fzFrontlader = fzTyp === 'traktor' && !!(zustand.geraete && zustand.geraete.frontlader);
          fahrzeugAktualisieren(e, f, jetzt, fzStufe, fzFarbe, fzFrontlader);
          geaendert = true;
        } else if (e.fahrzeug) {
          fahrzeugEntfernen(e);
          geaendert = true;
        }
      });
      return geaendert;
    }

    return {
      szene: szene,
      felder: felder,
      trefferMeshes: trefferMeshes,
      aktualisiere: aktualisiere,
      feldPosition: feldPosition,
      // v12: Ernte-Partikel (Spielgefühl)
      erntePartikel: erntePartikel,
      partikelAktiv: function () { return partikel.length > 0; },
      partikelGruppe: partikelGruppe,
      // Runde 3: für Tests und Fehlersuche sichtbar
      stimmung: function () { return aktuelleStimmung; },
      belloGruppe: function () { return bello3d ? bello3d.gruppe : null; },
      regenbogenGruppe: regenbogenGruppe,
      schnuppeGruppe: schnuppeGruppe,
      dekoGruppe: dekoGruppe,
      // v14 (Paket 14): Hof-Umgebung für Tests sichtbar
      umgebungGruppe: umgebungGruppe,
      wolkenGruppe: wolkenGruppe,
      hofGebaeudeGruppe: hofGebaeudeGruppe,
      sterneGruppe: sterneGruppe,
      gluehGruppe: gluehGruppe,
      schmetterlingGruppe: schmetterlingGruppe
    };
  }

  /* ---------- Start im Browser (Renderer + Kamera + Raycasting) ---------- */

  function starte(canvas, L) {
    var THREE = global.THREE;
    if (!THREE || !canvas) return null;
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    } catch (e) { return null; }
    if (!renderer || !renderer.getContext()) return null;
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));

    var bau = baueSzene(THREE, L);
    var kamera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
    var raycaster = new THREE.Raycaster();

    function groesseSetzen() {
      var b = canvas.clientWidth || 300;
      var h = canvas.clientHeight || 300;
      renderer.setSize(b, h, false);
      kamera.aspect = b / h;
      // Kamera so weit zurück, dass das ganze Raster (12 Parzellen) passt
      var fovR = kamera.fov * Math.PI / 180;
      var distH = 31.5 / (2 * Math.tan(fovR / 2));
      var distB = 40.5 / (2 * Math.tan(fovR / 2) * kamera.aspect);
      var dist = Math.max(distH, distB) * 1.04;
      var richtung = new THREE.Vector3(0, 1.05, 0.86).normalize();
      kamera.position.copy(richtung).multiplyScalar(dist);
      kamera.lookAt(0, 0, 0.6);
      kamera.updateProjectionMatrix();
    }
    groesseSetzen();

    return {
      bau: bau,
      renderer: renderer,
      kamera: kamera,
      groesseSetzen: groesseSetzen,
      aktualisiere: function (zustand, jetzt) { return bau.aktualisiere(zustand, jetzt); },
      // v12: Ernte-Partikel über einer Parzelle auslösen (Spielgefühl)
      erntePartikel: function (feldId, pflanzeId) { bau.erntePartikel(feldId, pflanzeId, Date.now()); },
      partikelAktiv: function () { return bau.partikelAktiv(); },
      rendern: function () { renderer.render(bau.szene, kamera); },
      // Tippen: Bildschirm-Punkt → Feld-ID (oder null)
      feldBei: function (clientX, clientY) {
        var rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        var zeiger = new THREE.Vector2(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          -((clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(zeiger, kamera);
        var treffer = raycaster.intersectObjects(bau.trefferMeshes, false);
        return treffer.length ? treffer[0].object.userData.feldId : null;
      }
    };
  }

  var api = {
    BAHNEN: BAHNEN,
    PFLANZEN_PRO_BAHN: PFLANZEN_PRO_BAHN,
    FELD_B: FELD_B,
    FELD_T: FELD_T,
    bahnPosition: bahnPosition,
    bahnDeckung: bahnDeckung,
    bahnRichtung: bahnRichtung,
    aktionsAnteil: aktionsAnteil,
    stimmungFuerStunde: stimmungFuerStunde,
    baueSzene: baueSzene,
    starte: starte
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Farm3D = api;
})(typeof window !== 'undefined' ? window : globalThis);
