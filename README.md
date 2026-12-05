# OffRoadMap

Saját üzemeltetésű, **offline is működő offroad térkép Európához**: telepíthető PWA iPhone-ra és Androidra, a szerver egy Raspberry Pi-on fut Docker konténerben (amd64 és arm64).

*Self-hosted, offline-capable offroad map for Europe – installable PWA for iOS/Android, server runs in Docker on a Raspberry Pi (amd64 + arm64).*

## Funkciók

**Felület:** minimalista, Apple-stílusú (világos/sötét mód, áttetsző anyagok, iOS kapcsolók, „sheet” panelek). Teljes képernyős térkép, alul 5 menüpont – *Felfedezés* (keresés, közeli offroad utak nehézséggel, helyek), *Offline térképek*, *Saját tartalom* (trackek, kategorizált pontok), *Eszközök* (útvonaltervező, helymegosztás, időjárás, autós mód, rétegek, távolságmérés, ugrás koordinátára), *Indulás & Track* (felvétel, navigálás ponthoz). Bal alul a **jármű és tevékenység** (4x4 / UTV / ATV-quad / motor; Földút / Nehéz terep / Nem tiltott utak / Minden út), jobb oldalt rétegek, 3D és GPS gomb, fent kereső és időjárás.

- **Offroad réteg** az OpenStreetMap-ből: földutak (`highway=track`), burkolatlan utak, 4x4 utak, a kiválasztott járművel járható ösvények
  - **nehézségi színezés**: zöld = könnyű, kék = közepes, fekete = nehéz, piros = extrém
    (`tracktype`, `smoothness`, `4wd_only`, burkolat és láthatóság alapján)
  - **úthelyzet**: nyitott, **lezárt** (szaggatott), **szezonális** (pl. `motor_vehicle:conditional`, `seasonal`, `winter_road`)
  - váltható **behajtási színezésre** a kiválasztott jármű szerint (`motorcar` / `motorcycle` / `atv` → `motor_vehicle` → `vehicle` → `access`):
    zöld = engedélyezett, narancs = célforgalom/korlátozott, piros = tilos, lila = nincs adat
  - minden ponttípus saját piktogrammal: kapuk, sorompók, lánc, oszlop, betontömb, marharács, gázló; benzinkút, ivóvíz, forrás, WC, autó- és gumiszerviz, kemping, lakókocsi-kemping, pihenőhely, esőbeálló, kunyhó, menedékház, kilátó, csúcs (jelmagyarázat a Rétegek panelen)
  - koppintásra részletek (nehézség, státusz, burkolat, minőség, behajtás…)
- **3D domborzat**: terepmodell (3D döntés), domborzatárnyékolás és szintvonalak – offline is
- **Területhatárok**: védett területek, katonai és magánterületek (OSM), **Natura 2000** területek (EEA adat, lásd lent)
- **Útvonaltervező**: pontok koppintással, utak mentén vagy egyenesen; járműhöz igazított, földút-preferáló profil
  - netről a Pi tervez ([BRouter](https://github.com/abrensch/brouter)), **net nélkül a telefon** a letöltött offroad rétegből
  - saját track hozzáfűzhető (akár megfordítva), az eredmény trackként menthető
- **Közösségi térkép**: a felhasználók megoszthatják saját trackjeiket vagy tervezett útvonalaikat (név, jármű, nehézség, leírás) a szerver minden felhasználójával. Külön réteg (lila keret, nehézség szerinti szín), lista távolság szerint, mentés a sajátok közé, jelentés; a beküldő és az admin szerkesztheti/törölheti. Offline is látszik (a telefon gyorsítótárazza).
- **Helymegosztás csoportokban**: csoport létrehozása → **kód / link** megosztása; csak a csoport tagjai látják egymást, és csak amíg mindketten bekapcsolták. A pozíciót a szerver csak a memóriában tartja (15 perc).
- **Időjárás**: aktuális szél (irány, lökés), csapadék, 24 órás és többnapos előrejelzés a saját helyzetre vagy a térkép közepére ([Open-Meteo](https://open-meteo.com), a Pi-n keresztül, gyorsítótárral)
- **GPS iránytű**: iránykúp a saját pozíción; a GPS gomb második koppintására a térkép a menetiránnyal együtt fordul. Menet közben a GPS haladási irányát, álló helyzetben a telefon iránytűjét használja. Külön *Iránytű* panel (Eszközök) fokokkal, égtájjal, koordinátával, magassággal, sebességgel és a navigációs cél irányával.
- **Autós mód**: nagy gombok, sebesség, követő térkép (CarPlay / Android Auto PWA-ból nem érhető el, ez a helyettesítője)
- **Offline térképek**:
  - **teljes ország** letöltése a telefonra (a szerverre telepített országokból), vagy
  - a képernyőn látható terület (z12–z14)
  - opcionálisan a **3D domborzattal** együtt
  - 8 MB-os darabokban tárolva, megszakadás után **folytatható**
- **GPS track felvétel** (táv, idő, sebesség, emelkedés), a félbehagyott felvétel újraindítás után is megmarad
- **GPX import/export** (trackek és pontok)
- **Waypointok** kategóriával (tábor, parkoló, akadály, látnivaló, víz, üzemanyag, kilátás, egyéb), jegyzettel, **fotókkal**; hosszú nyomás a térképen = új pont, „útvonal ide” a tervezőbe
- **Szinkronizálás** a Pi-ra (offline-first, a változások net nélkül is mentődnek)
- **Felhasználók passkey-vel** (Face ID / ujjlenyomat) – nincs jelszó, nincs e-mail
  - az első felhasználó az admin
  - új felhasználó: admin által generált **meghívó link**
  - elveszett eszköz: admin által generált **visszaállító link** (opcionálisan a régi passkey-k tiltásával)
  - saját „új eszköz hozzáadása” link (15 percig érvényes)
- **Régiókezelés az admin felületen**: ország / régió kiválasztása → a Pi letölti az alaptérképet, a domborzatot, a BRouter útvonal-adatot és felépíti az offroad réteget
- Magyar és angol felület

## Hogyan működik

```
 Telefon (PWA)                                 Raspberry Pi (Docker)
 ┌───────────────────────────┐   HTTPS (CF)   ┌─────────────────────────────────────┐
 │ MapLibre GL               │◄──────────────►│ Node.js (Fastify)                   │
 │  ├ orm:// protokoll:      │                │  ├ passkey auth (WebAuthn), SQLite  │
 │  │  1. offline csomag     │                │  ├ /tiles/... vektor csempék        │
 │  │     (IndexedDB)        │                │  │   PMTiles fájlokból              │
 │  │  2. szerver            │                │  ├ offline kivágás (pmtiles extract)│
 │  ├ offline útvonaltervező │                │  ├ szinkron, fotók, csoportok       │
 │  ├ trackek, pontok (IDB)  │                │  ├ BRouter (útvonaltervezés)        │
 │  └ service worker cache   │                │  ├ időjárás proxy, Natura 2000      │
 └───────────────────────────┘                │  └ régió-építés:                    │
                                              │     Protomaps → alaptérkép          │
                                              │     Mapterhorn → 3D domborzat       │
                                              │     brouter.de → útvonal szegmensek │
                                              │     Geofabrik + Planetiler → offroad│
                                              └─────────────────────────────────────┘
```

- **Alaptérkép**: a napi [Protomaps](https://protomaps.com) OSM build-ből vágja ki a Pi az adott régiót (`pmtiles extract`, HTTP range kérésekkel – nem kell a teljes bolygót letölteni).
- **Offroad réteg**: a [Geofabrik](https://download.geofabrik.de) `.osm.pbf` kivonatokból a [Planetiler](https://github.com/onthegomap/planetiler) építi (`server/src/offroad-schema.js`).
- **Domborzat**: a [Mapterhorn](https://mapterhorn.com) terepmodelljéből vágja ki a régiót (alapból z11-ig, `TERRAIN_MAXZOOM`).
- **Útvonaltervezés**: a BRouter a Pi-n fut (igény szerint indul, 15 perc tétlenség után leáll), a régió 5°×5°-os `.rd5` szegmenseit a [brouter.de](https://brouter.de/brouter/segments4/)-ről tölti le. Saját profil: `server/brouter/offroad.brf`.
- **Offline a telefonon**: a szerver a kért területről kis `.pmtiles` csomagot vág, a telefon ezt IndexedDB-ben tárolja és közvetlenül abból renderel.

## Telepítés Raspberry Pi-ra

Követelmény: Raspberry Pi 4/5, **64 bites** Raspberry Pi OS, Docker + Docker Compose. Ajánlott SSD.

```bash
mkdir offroadmap && cd offroadmap
curl -O https://raw.githubusercontent.com/mykrem/OffRoadMap/main/docker-compose.yml
nano docker-compose.yml      # PUBLIC_URL beállítása!
docker compose up -d
```

Az image-et a GitHub Actions építi (`ghcr.io/mykrem/offroadmap`, `linux/amd64` + `linux/arm64`).
Az első push után a GHCR csomag privát: állítsd publikusra (GitHub → Packages → offroadmap → Package settings → Change visibility), vagy a Pi-n `docker login ghcr.io`.
Helyben is építhető: a compose fájlban `build: .`, majd `docker compose up -d --build`.

### Beállítások (környezeti változók)

| Változó | Alapérték | Leírás |
|---|---|---|
| `PUBLIC_URL` | – | A Cloudflare Tunnel publikus HTTPS címe, pl. `https://terkep.example.com`. **A passkey-k ehhez a domainhez kötődnek – később ne változtasd.** |
| `JAVA_XMX` | `1536m` | Memória az offroad réteg építéséhez. 4 GB-os Pi: `1536m`, 8 GB: `3g`. |
| `DEFAULT_REGIONS` | – | Első induláskor automatikusan hozzáadott régiók (Geofabrik azonosító), pl. `hungary,slovakia` |
| `OPEN_REGISTRATION` | `false` | `true` esetén bárki regisztrálhat, aki eléri az oldalt |
| `SESSION_DAYS` | `180` | Bejelentkezés érvényessége |
| `TERRAIN_MAXZOOM` | `11` | A domborzat legnagyobb zoomszintje. 12 = részletesebb, de kb. 4× akkora |
| `BROUTER_XMX` | `256m` | Memória a BRouternek |
| `BROUTER_PORT` | `17777` | A BRouter belső portja (csak 127.0.0.1-en) |
| `TERRAIN_URL`, `BROUTER_SEGMENTS_URL`, `WEATHER_URL`, `NATURA2000_URL` | lásd `server/src/config.js` | Adatforrások címe (tükör / saját példány esetén) |
| `PORT` | `8080` | |

Minden adat a `./data` mappában van (adatbázis, térképfájlok, fotók) – ezt mentsd.

### Cloudflare Tunnel

A tunnel ingress szabálya mutasson a konténerre, pl. `~/.cloudflared/config.yml`:

```yaml
ingress:
  - hostname: terkep.example.com
    service: http://localhost:8080
  - service: http_status:404
```

(Ha a `cloudflared` is konténerben fut ugyanazon a Docker hálózaton: `service: http://offroadmap:8080`.)
A HTTPS kötelező: iPhone-on csak így működik a PWA telepítés, a GPS és a passkey.

## Első lépések

1. Nyisd meg a `PUBLIC_URL`-t → **Első indítás**: adj meg egy felhasználónevet és hozz létre passkey-t. Ez lesz az admin.
2. **Menü → Régiók**: válaszd ki az országot (pl. Hungary) → *Régió hozzáadása*. A feladat naplója élőben látszik.
3. **Menü → Felhasználók → Meghívó link**: küldd el a linket; a meghívott a saját telefonján hoz létre passkey-t.
4. A telefonon telepítsd az appot:
   - **iPhone (Safari)**: Megosztás → *Főképernyőhöz adás*
   - **Android (Chrome)**: menü → *Alkalmazás telepítése*
5. **Offline**: nagyíts a kívánt területre → *Offline* → *Méret kiszámítása* → *Letöltés*.

### Méretek, idők (tájékoztató)

| Régió | Alaptérkép (z14) | Domborzat (z11) | BRouter szegmensek | OSM pbf | Offroad réteg építése Pi 4-en |
|---|---|---|---|---|---|
| Liechtenstein | ~8 MB | ~5 MB | ~250 MB (1 csempe) | ~4 MB | másodpercek |
| Magyarország | ~0,5–1 GB | ~1–1,6 GB | ~1 GB (4–6 csempe) | ~300 MB | ~10–20 perc |
| Németország | ~5–7 GB | ~5 GB | ~3 GB | ~4 GB | órák, 8 GB RAM ajánlott (vagy tartományonként) |

A domborzat és az útvonal-adat régió hozzáadásakor kikapcsolható. A telefonra letöltött ország-csomagnál a domborzat külön kapcsolható (Offline térképek → *3D domborzat*).

A nagy országok (DE, FR, IT, PL…) Geofabrik alrégiói (tartományok) külön is választhatók.

### Natura 2000 területek

**Menü → Natura 2000**:
- *Importálás*: a Pi letölti a kiválasztott országok területeit az EEA szolgáltatásából. (Ez a szolgáltatás időnként nem elérhető – ilyenkor a feladat hibával leáll.)
- *Feltöltés*: saját GeoJSON fájl (max. 300 MB, WGS84). A hivatalos adat az [EEA Natura 2000 adatbázisból](https://www.eea.europa.eu/en/datahub/datahubitem-view/6fc8ad2d-195d-40f4-bdec-576e7d1268e4) tölthető le (GeoPackage / Shapefile). Átalakítás, pl. csak Magyarország:

```bash
ogr2ogr -f GeoJSON -t_srs EPSG:4326 -where "MS='HU'" -simplify 0.0002 natura2000_hu.geojson Natura2000_end2023.gpkg NaturaSite_polygon
```

A telefon a réteget egyszer letölti és offline is megjeleníti. Natura 2000 területen a gépjárműves közlekedést külön jogszabályok és a természetvédelmi kezelő korlátozhatja.

## Fontos tudnivalók

- **iPhone háttér-GPS**: a PWA-k iOS-en csak előtérben kapnak helyadatot. Felvétel közben az app ébren tartja a képernyőt (Wake Lock); ha lezárod a telefont, a felvétel szünetel.
- **Helymegosztás iPhone-on** szintén csak akkor megy, amíg az app előtérben van.
- **CarPlay / Android Auto**: weboldal/PWA nem jelenhet meg az autó kijelzőjén (ehhez natív app kellene) – helyette az **autós mód** használható telefontartóban.
- **Tárhely**: iOS a nem telepített weboldalak adatait törölheti. Az appot **add hozzá a kezdőképernyőhöz**, úgy a tárolás tartós.
- **Jogi**: az OSM adatok hiányosak lehetnek. A behajtást mindig a helyszíni táblák és a helyi jogszabályok határozzák meg (pl. Magyarországon erdei utakon gépjárművel közlekedni főszabályként tilos).

## Fejlesztés

```bash
# szerver
cd server && npm install && DATA_DIR=../data node src/index.js
# web (Vite dev szerver, az /api-t a 8080-ra proxyzza)
cd web && npm install && npm run dev
```

A régió-építéshez a `pmtiles` CLI és Java 25 + `planetiler.jar` kell (`PMTILES_BIN`, `JAVA_BIN`, `PLANETILER_JAR`) – a Docker image ezeket tartalmazza.

Logó és ikonok újragenerálása: `python scripts/make-icons.py web/public`

## Licenc, adatforrások

- Kód: MIT
- Térképadat: © [OpenStreetMap](https://www.openstreetmap.org/copyright) közreműködők (ODbL)
- Alaptérkép séma, betűk, ikonok: [Protomaps](https://github.com/protomaps/basemaps)
- Domborzat: [Mapterhorn](https://mapterhorn.com/attribution) (a forrásadatok saját licencei szerint)
- Útvonaltervezés: [BRouter](https://github.com/abrensch/brouter) (MIT); szegmensek OSM és SRTM adatból
- Időjárás: [Open-Meteo](https://open-meteo.com) (CC BY 4.0)
- Natura 2000: © [European Environment Agency](https://www.eea.europa.eu/en/legal-notice) (újrafelhasználás forrásmegjelöléssel)
- Független, nyílt forráskódú projekt; semmilyen kereskedelmi térképalkalmazáshoz nem kapcsolódik.
