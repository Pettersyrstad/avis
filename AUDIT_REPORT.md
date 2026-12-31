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