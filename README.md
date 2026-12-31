# Avis

En reklamefri, objektiv og minimalistisk dagsavis på bokmål for Trondheim, Norge og verden — utformet som en klassisk norsk papiravis.

- **Alt i én avis:** Forsiden øverst, deretter **Trondheim**, **Norge** og **Verden**.
- **Komplett nyhetsbilde:** Henter fortløpende fra NRK, NRK Norge, NRK Urix, NRK Trøndelag, VG, TV 2 og Adresseavisen, med ekte pressebilder, lange brødtekster fra åpne kilder og «Les hele artikkelen» rett på siden.
- **100 % objektivt bokmål:** All tekst normaliseres til rent bokmål uten politisk vinkling. Saker med reell debatt eller forslag viser detaljerte argumenter **For** og **Mot**.
- **Enkel for leseren:** Kun `A−` / `A+` (lagres lokalt) og seksjonslenker — ingen kildevalg eller forstyrrende menyer.

## Kjøre uavhengig i skyen (automatisk oppdatering)

### Alternativ 1: GitHub Pages + GitHub Actions (helt gratis, ingen server)
Arbeidsflyten [.github/workflows/publish.yml](.github/workflows/publish.yml) bygger og publiserer en fersk dagsutgave automatisk annenhver time gjennom dagen (`dist/edition.json`).
- Valgfritt: legg inn `GEMINI_API_KEY` (Google AI Studio) eller `DEEPSEEK_API_KEY` under **Settings → Secrets and variables → Actions** i GitHub-repoet for full KI-redigering av artikler og argumenter.

### Alternativ 2: Google Cloud Run (med egen server)
Prosjektet inkluderer [Dockerfile](Dockerfile) som kjører både nettsiden og `/api/news` i én container:

```sh
gcloud run deploy avis --source . --region europe-north1 --allow-unauthenticated --set-env-vars GEMINI_API_KEY=DIN_NØKKEL
```

## Kjøre lokalt (PC eller Mac)

```sh
npm ci
npm run build
npm run build:edition
npm run serve
```

Eller bruk `npm start` for utviklingsserver med proxy på [http://localhost:5176/](http://localhost:5176/).

## Legge til på iPhone / iPad

Åpne den publiserte HTTPS-adressen i Safari → trykk **Del** → **Legg til på Hjem-skjerm** → **Legg til**.
