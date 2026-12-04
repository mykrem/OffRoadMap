# OffRoadMap

Saját üzemeltetésű, **offline is működő offroad térkép Európához**: telepíthető PWA iPhone-ra és Androidra, a szerver egy Raspberry Pi-on fut Docker konténerben (amd64 és arm64).

*Self-hosted, offline-capable offroad map for Europe – installable PWA for iOS/Android, server runs in Docker on a Raspberry Pi (amd64 + arm64).*

## Funkciók

**Felület:** teljes képernyős térkép, alul 5 menüpont – *Felfedezés* (keresés, közeli offroad utak, helyek), *Offline térképek*, *Saját tartalom* (trackek, pontok), *Eszközök* (távolságmérés, ugrás koordinátára, 2D/3D), *Indulás & Track* (felvétel, navigálás ponthoz). Bal alul a **tevékenység-választó** (Földút / Nehéz terep–4x4 / Nem tiltott utak / Minden út), jobb alul térképstílus (Terep / Világos / Sötét / Szürke, 2D/3D) és GPS gomb.

- **Offroad réteg** az OpenStreetMap-ből: földutak (`highway=track`), burkolatlan utak, 4x4 utak
  - színezés a **behajtási szabály** szerint (`motorcar` → `motor_vehicle` → `vehicle` → `access`):
    zöld = engedélyezett, narancs = célforgalom/korlátozott, piros = tilos/magán/erdészeti/mezőgazdasági, lila = nincs adat
  - szaggatott vonal: rosszabb minőségű út (`tracktype` grade3–5), fekete szegély: `4wd_only`
  - sorompók/kapuk, gázlók, hasznos pontok (kút, forrás, kemping, kilátó, menedékház)
  - koppintásra részletek (burkolat, minőség, behajtás…)
- **Offline térképek**:
  - **teljes ország** letöltése a telefonra (a szerverre telepített országokból), vagy
  - a képernyőn látható terület (z12–z14)
  - 8 MB-os darabokban tárolva, megszakadás után **folytatható**
- **GPS track felvétel** (táv, idő, sebesség, emelkedés), a félbehagyott felvétel újraindítás után is megmarad
- **GPX import/export** (trackek és pontok)
- **Waypointok** jegyzettel, színnel, **fotókkal**; hosszú nyomás a térképen = új pont
- **Szinkronizálás** a Pi-ra (offline-first, a változások net nélkül is mentődnek)
- **Felhasználók passkey-vel** (Face ID / ujjlenyomat) – nincs jelszó, nincs e-mail
  - az első felhasználó az admin
  - új felhasználó: admin által generált **meghívó link**
  - elveszett eszköz: admin által generált **visszaállító link** (opcionálisan a régi passkey-k tiltásával)
  - saját „új eszköz hozzáadása” link (15 percig érvényes)
- **Régiókezelés az admin felületen**: ország / régió kiválasztása → a Pi letölti az alaptérképet és felépíti az offroad réteget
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
 │  ├ trackek, pontok (IDB)  │                │  ├ szinkron, fotók                  │
 │  └ service worker cache   │                │  └ régió-építés:                    │
 └───────────────────────────┘                │     Protomaps → alaptérkép          │
                                              │     Geofabrik + Planetiler → offroad│
                                              └─────────────────────────────────────┘
```

- **Alaptérkép**: a napi [Protomaps](https://protomaps.com) OSM build-ből vágja ki a Pi az adott régiót (`pmtiles extract`, HTTP range kérésekkel – nem kell a teljes bolygót letölteni).
- **Offroad réteg**: a [Geofabrik](https://download.geofabrik.de) `.osm.pbf` kivonatokból a [Planetiler](https://github.com/onthegomap/planetiler) építi (`server/src/offroad-schema.js`).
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

| Régió | Alaptérkép (z14) | OSM pbf | Offroad réteg építése Pi 4-en |
|---|---|---|---|
| Liechtenstein | ~8 MB | ~4 MB | másodpercek |
| Magyarország | ~0,5–1 GB | ~300 MB | ~10–20 perc |
| Németország | ~5–7 GB | ~4 GB | órák, 8 GB RAM ajánlott (vagy tartományonként) |

A nagy országok (DE, FR, IT, PL…) Geofabrik alrégiói (tartományok) külön is választhatók.

## Fontos tudnivalók

- **iPhone háttér-GPS**: a PWA-k iOS-en csak előtérben kapnak helyadatot. Felvétel közben az app ébren tartja a képernyőt (Wake Lock); ha lezárod a telefont, a felvétel szünetel.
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

Ikonok újragenerálása: `python scripts/make-icons.py web/public/icons`

## Licenc, adatforrások

- Kód: MIT
- Térképadat: © [OpenStreetMap](https://www.openstreetmap.org/copyright) közreműködők (ODbL)
- Alaptérkép séma, betűk, ikonok: [Protomaps](https://github.com/protomaps/basemaps)
- Független, nyílt forráskódú projekt; semmilyen kereskedelmi térképalkalmazáshoz nem kapcsolódik.
