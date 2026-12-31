# Meritulvat Helsingissä

Interaktiivinen kartta: mihin meri ulottuu Helsingin keskustassa kolmella tulvatasolla (2023, 2100 keski, 2100 korkea) ja mitkä rakennukset jäävät veden alle.

Pelkkää HTML:ää, CSS:ää ja JavaScriptiä, ei koontivaihetta.

| Tiedosto | Sisältö |
| --- | --- |
| `index.html`, `tyyli.css` | Sivu ja ulkoasu |
| `app.js` | Kartta, paneeli ja infokortit |
| `malli.js` | Tulvamallin laskenta taustasäikeessä |
| `data/` | Aineistot, viety QGISistä (WGS 84) |
| `vendor/`, `fontit/` | MapLibre GL JS 4.7.1 ja KoHo-fontti lisensseineen |

## Aineistojen päivittäminen

Korvaa tiedosto kansiossa `data/` samannimisellä. Kartta laskee tulvan uudelleen latauksen yhteydessä.

- `korkeus.png`: korkeusmalli harmaasävyinä, arvo = korkeus (m, N2000) × 50. Kulmien koordinaatit ovat tiedostossa `korkeus.json`.
- `rakennukset.geojson`: kenttä `z_min` = maanpinnan alin korkeus rakennuksen kohdalla.
- `kohdealueet.geojson`: lisätietoalueet, kentät `nimi`, `kuvaus` ja halutessa `kuva`, `kuvateksti`, `kuvalahde`.
- `yhteydet.geojson`: käsin piirretyt vesiyhteydet siltojen ja rumpujen kohdalla.

## Katselu omalla koneella

`python3 -m http.server 4310` tässä kansiossa ja selaimeen <http://localhost:4310>.

## Lähteet

Korkeusmalli, rakennukset ja taustakartta: Helsingin kaupunki, kaupunkimittauspalvelut, CC BY 4.0. Taustakartta haetaan suoraan [Helsingin avoimesta karttapalvelusta](https://kartta.hel.fi/ws/geoserver/avoindata/wms). Tulvatasojen lähteet ovat kartan ikkunassa "Miten malli on laskettu?".
