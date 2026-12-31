# Rolig Avis

En lokal, reklamefri og 100 % objektiv dagsavis på bokmål for Trondheim og Norge, utformet som en minimalistisk papiravis. **Forsiden** viser dagens åtte viktigste saker med hovedoppslag i to spalter. **Trondheim** samler lokale saker. **Alle saker** viser hele det filtrerte utvalget, nyeste først. Alle kilder (NRK, VG, TV 2, NRK Trøndelag og Adresseavisen) er alltid med i bakgrunnen uten kildevalg, og lengre brødtekstavsnitt hentes fra åpne artikler. Saker med reell uenighet eller forslag viser korte, objektive argumenter **For** og **Mot**. Tekststørrelse (`A−` / `A+`) lagres lokalt i nettleseren.

## Start på PC eller Mac

Bruk Node.js 24 LTS eller nyere. Kjør fra prosjektmappen.

```sh
npm ci
npm start
```

Åpne [localhost:5176](http://localhost:5176/). På Mac kan du i stedet dobbeltklikke [run-mac.command](run-mac.command). Hvis filen har mistet kjøretillatelsen, kjør `bash run-mac.command` i Terminal. Stopp med Ctrl+C. For utvikling med automatisk omlasting bruker du `npm run dev`.

## Valgfri DeepSeek

Uten nøkkel behandles alt lokalt på rent bokmål. For KI-bearbeiding, kopier [.env.example](.env.example) til `.env`, fyll inn `DEEPSEEK_API_KEY` lokalt og start på nytt. Hold nøkkelen utenfor Git og bruk aldri prefikset `VITE_`.

Med nøkkel sendes kilde, overskrift, ingress og utdrag fra åpne artikler til DeepSeek i grupper på opptil åtte. API-bruk kan koste penger. Standardvalget er `deepseek-chat` med overgang til `deepseek-flash` ved avvist modellnavn. Du kan velge Flash direkte med `DEEPSEEK_MODEL=deepseek-flash`. Se [DeepSeeks modelloversikt](https://api-docs.deepseek.com/quick_start/pricing/).

API-et på 127.0.0.1:5177 nås via `/api` på port 5176. RSS lagres i 15 minutter. Trykk på «Oppdatert»-knappen i navigasjonen for å hente ferske saker. Behold `.cache/summaries.json` for å gjenbruke KI-svar. En forespørsel med usikker betalingsstatus gjentas ikke automatisk. Saker som får helt nye lenker uten overlapp kan bli oppfattet som nye.

## Senere på iPhone

`localhost` viser til enheten du bruker. For iPhone må appen først ha en privat HTTPS-adresse som telefonen når. La en HTTPS-proxy på vertsmaskinen levere `dist/` og videresende `/api/` til `http://127.0.0.1:5177/api/`. Kjør `npm run build` og `npm run api` på verten. Ikke eksponer API-et åpent.

Åpne HTTPS-adressen i Safari, velg **Del → Legg til på Hjem-skjerm**, aktiver **Åpne som nettapp** og velg **Legg til**. Se [Apples veiledning](https://support.apple.com/no-no/guide/iphone/iphea86e5236/ios). En tidligere åpnet utgave kan leses uten nett. Ferske saker krever kontakt med verten.

## Verifisering

Kjør `npm test` for Vitest og `npm run audit` for nye RSS-målinger. Med appen i gang og Chrome installert kjører `npm run qa` nettlesertestene. [Kontrollrapporten](AUDIT_REPORT.md) dokumenterer kilder, målinger og begrensninger.