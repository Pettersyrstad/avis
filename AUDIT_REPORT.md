# Kontroll av Rolig Avis

## Live RSS 31. desember 2026

Kjørt på Windows med `npm run audit` kl. 08.45 norsk tid (CET). Alle seks svarte med HTTP 200 og hadde artikler fra samme dato. Antall gjelder gyldige elementer før støyfilter og sammenslåing. Klokkeslettet kommer fra artikkelens publiseringsdato, ikke kanalens byggedato.

| RSS-adresse | Antall | Nyeste | Tema i nyeste sak |
| --- | ---: | ---: | --- |
| [NRK siste](https://www.nrk.no/nyheter/siste.rss) | 20 | 08.33.07 | Skred i Kashmir |
| [NRK toppsaker](https://www.nrk.no/toppsaker.rss) | 99 | 08.18.49 | Søvn og nyttårsforsetter |
| [VG nyheter](https://www.vg.no/rss/feed?categories=1068) | 42 | 08.04.46 | Bussulykke i Tyrkia |
| [TV 2 Nyheter](https://www.tv2.no/rss/nyheter/) | 20 | 08.01.45 | Kreftforskning |
| [NRK Trøndelag](https://www.nrk.no/trondelag.rss) | 20 | 01.16.30 | Bilbrann på Flatåsen |
| [Adresseavisen](https://www.adressa.no/rss/) | 101 | 08.41.05 | Røykmelding i Trondheim |

TV 2s `/rss/` leverte HTML og `/rss/nyheter.xml` leverte XML uten saker. NRKs `/trondelag/toppsaker.rss` videresendte til adressen over. Adresseavisens /rss/trondheim/ inneholdt også andre saker. Appen bruker derfor hovedstrømmen med geografisk filtrering. Den henter ingen artikler bak betalingsmur. RSS-strømmen ga ingen entydig abonnementsstatus, så ukjente lenker til Adresseavisen merkes «Kan kreve abonnement».

## Redaksjonelle begrensninger

Sammenslåing og geografisk sortering er heuristiske. Overskrifter og ingresser gir ikke grunnlag for uavhengig faktasjekk. Ved lite tekst kan punkt to være kilde og tidspunkt. Kildene kan endre tall og beskrivelser i løpet av dagen. Originalene er lenket for kontroll. Ingen API-nøkkel var konfigurert i appen under testen. DeepSeek-svar og modellbytte testes med simulerte HTTP-svar.

## Tester og visuell kontroll

31.12.2026 på PC med Node.js 26.15.1. `npm test` ga 113 beståtte Vitest-tester fordelt på fem filer. `npm run build` fullførte typesjekk og produksjonsbygg. Ingen fysisk iPhone eller Mac ble brukt.

**Runde 1** i T3-nettleseren ved 390 × 844 og 1280 × 720 med normal skrift og A+. Ingen horisontal rulling eller klipping av sakstitler. På mobil brøt antallet lokalsaker over to linjer og siste kilde havnet på egen rad. Justerte overskriftsraden og kildemerkene. Justerte også linjehøyden i innstillingene.

**Runde 2** ved samme skjermstørrelser og tekstvalg. Kildene på saken om Flatåsen fikk plass på én mobilrad. Trondheim-tittelen fikk mer plass. Testet bytte av fane, kildevalg, sport, lagring og manuell oppdatering. Alle seks strømmer svarte ved oppdatering. A+ ble beholdt etter omlasting. Ingen konsoll- eller nettverksfeil i appen under bruk på nett.

**Utvidet kontroll** med `npm run qa` i Chrome. Etter et problem med å endre størrelse på T3-vinduet ble hele listen sjekket med Playwright. Første gjennomgang avdekket at «Vis flere saker» forble synlig ved slutten av listen. Rettet CSS og kjørt testen på nytt. Siste måling kl. 09.00 ga følgende resultat.

| Visning | Varm omlasting | Saker kontrollert | Tekststørrelser | Overløp / kutt / trykkflater under 48 px |
| --- | ---: | ---: | --- | --- |
| 390 × 844 | 93 ms | 116 | Normal, A+, maks | 0 / 0 / 0 |
| 1280 × 720 | 105 ms | 116 | Normal, A+, maks | 0 / 0 / 0 |

Målingen går fra navigasjonsstart til første synlige sak og innlastede skrifter på lokal PC med varm hurtigbuffer. Første henting uten lagrede strømmer avhenger av nettet. Alle 116 kort hadde 2–3 punkter og lenke til original i ny fane. Ingen konsoll- eller nettverksfeil på nett. Siste lagrede utgave åpnet også etter simulert frakobling på begge størrelser.

Ved siste kontroll hadde Trondheim-fanen 15 saker. Fem meldinger om bilbrannen på Flatåsen ble samlet til ett kort med NRK, NRK Trøndelag, Adresseavisen og VG. Oppdateringene om Dovrebanen ble samlet under meldingen om gjenåpning. En test med lik ordlyd og ulike steder avdekket en feilaktig sammenslåing. Filteret sjekker nå også motstridende stedsnavn.

**Utvalget i dag** prioriterer ferskhet, praktisk betydning, lokal tilknytning og flere kilder. Når nok saker fra siste døgn er tilgjengelige, får høyst tre utenrikssaker plass i topp åtte. Ledige plasser fylles fra resten av den rangerte listen. Alle kilder viser det filtrerte utvalget fra de siste 72 timene i tidsrekkefølge.