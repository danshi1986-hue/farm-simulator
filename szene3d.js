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

  /* ---------- Szenen-Aufbau ---------- */

  function baueSzene(THREE, L) {
    var szene = new THREE.Scene();
    szene.background = new THREE.Color(0x27331f);

    // Licht: eine helle „Sonne“ + Umgebungslicht (keine Schatten-Maps –
    // Schatten sind als dunkle Flächen unter Fahrzeugen/Bäumen gefakt)
    var sonne = new THREE.DirectionalLight(0xfff1d6, 1.35);
    sonne.position.set(18, 32, 12);
    szene.add(sonne);
    szene.add(new THREE.HemisphereLight(0xd8ecff, 0x39512a, 0.95));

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

    function baueTraktor(stufe) {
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
      return { gruppe: g, raeder: raeder, haspel: null, halbLaenge: 1.45 * skalierung, typ: 'traktor', stufe: stufe, leuchte: leuchte };
    }

    function baueDrescher(stufe) {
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
      return { gruppe: g, raeder: raeder, haspel: haspel, halbLaenge: 2.15 * skalierung, typ: 'maehdrescher', stufe: stufe, leuchte: leuchte };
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
      var s = f.zustand + ':' + (f.pflanze || '') + ':' + (f.gewaechshaus ? 'g' : '') + ':' + (f.befall ? 'b' : '');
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

    function fahrzeugAktualisieren(e, f, jetzt, stufe) {
      var typ = f.aktion.typ === 'ernten' ? 'maehdrescher' : 'traktor';
      stufe = stufe || 1;
      if (!e.fahrzeug || e.fahrzeug.typ !== typ || e.fahrzeug.stufe !== stufe) {
        fahrzeugEntfernen(e);
        e.fahrzeug = typ === 'maehdrescher' ? baueDrescher(stufe) : baueTraktor(stufe);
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
      e.fahrzeugPos = { anteil: anteil, x01: pos.x01, z01: pos.z01, bahn: pos.bahn };
      if (e.dynamik) dynamikSetzen(e, anteil);
      return true; // Bewegung → neu rendern
    }

    /* ----- Haupt-Abgleich: Spielstand → Szene ----- */

    function aktualisiere(zustand, jetzt) {
      var geaendert = false;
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
          fahrzeugAktualisieren(e, f, jetzt, fzStufe);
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
      feldPosition: feldPosition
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
      var distH = 29.5 / (2 * Math.tan(fovR / 2));
      var distB = 36.0 / (2 * Math.tan(fovR / 2) * kamera.aspect);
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
    baueSzene: baueSzene,
    starte: starte
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Farm3D = api;
})(typeof window !== 'undefined' ? window : globalThis);
