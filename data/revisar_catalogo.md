# Rarezas y entradas dudosas del catálogo para revisar

Esta lista recoge las discrepancias detectadas al cruzar `data/catalog_raw.json` con los anuncios de tiendas japonesas en `data/raw_mercari.jsonl`, `data/vistos_eu.txt` y `data/lecturas/*.json`. **No se ha modificado ninguna rareza ni nombre del catálogo automáticamente**: cada caso requiere comprobación visual con el escaneo de la carta.

## 1. Rareza del catálogo distinta a la etiqueta de tienda japonesa (`Mercari Japón`)

| Carta | Nombre | Catálogo | Tienda Mercari | Prueba (título y enlace) |
| --- | --- | --- | --- | --- |
| `1-1-010` | Nathan Swift (`風丸 一郎太`) | `U` | `R` | `【中古】イナズマイレブンTCG 1-1 010/100[R]：風丸一郎太` — https://jp.mercari.com/shops/product/2JGKHtaky6Dx3vWFxTecaZ |
| `1-1-038` | Steve Eagle (`大鷲 誠次`) | `U` | `R` | `【中古】イナズマイレブンTCG 1-1 038/100[R]：大鷲 誠次` — https://jp.mercari.com/shops/product/2JGJ6i4g4iPyxbgrXpJcrQ |
| `1-2-36` | Arion Matlock (`経目 須商`) | `U` | `R` | `【中古】イナズマイレブンTCG 1-2 36/68[R]：経目 須商` — https://jp.mercari.com/shops/product/2JM7axxUZdvWhfunD8UJya |
| `2-1-51` | Dylan Bluemoon (`三浦 大夢`) | `U` | `R` | `【中古】イナズマイレブンTCG 2-1 51/58[R]：ディアム` — https://jp.mercari.com/shops/product/2JauNFDGwEce5WyHLSHzWp |
| `2-3-24` | Wilbur Watkins (`伊豆野 由宇`) | `U` | `R` | `【中古】イナズマイレブンTCG 2-3 24/68[R]：ウィーズ` — https://jp.mercari.com/shops/product/2JZoEHH7GvNBUbtJzm5Kj9 |
| `2-4-07` | Erik Eagle (`一之瀬 一哉`) | `U` | `R` | `【中古】イナズマイレブンTCG 2-4 07/69[R]：一之瀬 一哉` — https://jp.mercari.com/shops/product/2JM7LnaxXRHYiv8iRyAHQb |
| `2-4-25` | Katie Brown (`久井 ルル`) | `U` | `R` | `【中古】イナズマイレブンTCG 2-4 25/69[R]：クィール` — https://jp.mercari.com/shops/product/2JMR3nZjYJELnjiy4GwaYW |
| `3-2-45` | Gene Whalon (`ジーン・ベイカー`) | `U` | `C` | `【中古】イナズマイレブンTCG 3-2 045/64[C]：ジーン ベイカー` — https://jp.mercari.com/shops/product/2JM6uiGjTdK6feJP4TB7dY |
| `3-4-57` | Lanza Invencible (`無敵の槍`) | `U` | `R` | `【中古】イナズマイレブンTCG 3-4 57/64[R]：むてきのヤリ` — https://jp.mercari.com/shops/product/2JM7dZDPegoMYymxw76Y2G |
| `IG-02-019` | Doug McArthur (`南沢 篤志`) | `SR` | `R` | `【中古】イナズマイレブンTCG IG-02 019/065[R]：南沢 篤志` — https://jp.mercari.com/shops/product/2JLzL7W4ffwdp7geGTMxJR |
| `IG-05-009` | Jean-Pierre Lapin (`西園 信助`) | `SR` | `R` | `【中古】イナズマイレブンTCG IG-05 009/068[R]：西園信助` — https://jp.mercari.com/shops/product/2JTTdyr3PVgSDzTbLjNsgn |
| `IG-05-057` | Neptuno, Señor de los Mares (`海帝ネプチューン`) | `C` | `R` | `【中古】イナズマイレブンTCG IG-05 057/068[R]：海帝ネプチューン/鉄壁のギガドーン` — https://jp.mercari.com/shops/product/h3BxAX2uuNEiqX5kCXehnN |
| `IG-05-062` | Trident Torpedo (`ヘヴィアクアランス`) | `C` | `R` | `【中古】イナズマイレブンTCG IG-05 062/068[R]：ヘヴィアクアランス/ギガンティックボム` — https://jp.mercari.com/shops/product/UBriaP4bZBX6RFoiKsKcic |
| `IG-11-027` | Manos Infinitas (`ムゲン・ザ・ハンド`) | `SR` | `C` | `【中古】イナズマイレブンTCG IG-11 027/100[C]：ムゲン・ザ・ハンド` — https://jp.mercari.com/shops/product/zqogVS9FprSEkc6sbnZacK |
| `IG-15-059` | Dmitri Sobirov (`ドミトリー・ソビロフ`) | `C` | `R` | `【中古】イナズマイレブンTCG IG-15 059/080[R]：ドミトリー・ソビロフ` — https://jp.mercari.com/shops/product/vAB4uyWBZeCeUH9shDNWe8 |

> Nota sobre `IG-A3`, `IG-A4` e `IG-A5`: el catálogo las etiqueta como `A` (Promo A) mientras que las tiendas japonesas usan `[PR]`. Es una diferencia de nomenclatura, no necesariamente un error de rareza, salvo las posibles discordancias de personaje indicadas abajo.

## 2. Cartas marcadas como `U` en la serie original pero vendidas/anunciadas como `Holo` en eBay

En los sobres `1-1` a `3-6`, además de los 8 casos `U -> R` anteriores en Mercari, 22 cartas catalogadas como `U` aparecen como `Holo` en `data/vistos_eu.txt`, incluidas ventas cerradas a precio de rara/superrara:

- `2-2-05` (Axel Blaze, `U`): vendida por 16,99 € (`Goenji Shuya TCG Holo 2-2 05/65`, https://www.ebay.es/itm/156625487087)
- `2-2-22` (Lanzallamas, `U`): vendida por 14,72 € (`Lanzallamas TCG Holo 2-2 22/65`, https://www.ebay.es/itm/396122958614)
- Anuncios abiertos `Holo` en `U`: `1-1-027`, `1-1-069`, `1-2-21`, `1-2-31`, `1-2-51`, `2-1-01`, `2-1-04`, `2-1-23`, `2-1-44`, `2-2-14`, `2-2-52`, `2-3-06`, `2-3-19`, `2-3-21`, `2-3-61`, `2-4-34`, `2-4-64`, `3-1-04`, `3-1-35`, `3-3-19`.

Conviene comprobar si el wiki etiquetó como `U` cartas que en el TCG original japonés eran `R` (plateadas/holo) o si existen versiones foil paralelas no separadas en el catálogo.

## 3. Posibles errores de nombre o ficha vacía en el catálogo

- `EPD-04-028`: aparece sin nombre ni tipo (`"Carta EPD-04 028"`, `type: ""`, `rar: ""`), mientras que el mazo DX real listado en Vinted (`10802295090`) indica 27 cartas distintas (`EPD-04-001` a `EPD-04-027`). Comprobar si `EPD-04-028` es una hoja de reglas, ficha extra o error del wiki.
- `IG-A5-002`: catálogo dice `Samguk Han` (`三国 太一`), pero Mercari muestra `【中古】イナズマイレブンTCG A5-002[PR]：瞬木 隼人` (Falco Flashman) — https://jp.mercari.com/shops/product/2JM7NCVqo8iF5kv4pgwDMc
- `IG-A5-003`: catálogo dice `Jean-Pierre Lapin` (`西園 信助`), pero Mercari muestra `【中古】イナズマイレブンTCG A5-003[PR]：松風 天馬` (Arion Sherwind) — https://jp.mercari.com/shops/product/2JM7CxqrbALBNuM9y4psQD
- `IG-17-044`: catálogo dice `Horse Sprint` (`ホース・スプリント`), pero Mercari muestra `【中古】イナズマイレブンTCG IG-17 044/055[C]：ホース・ソウルストライク` — revisar escaneo.
- `EP-P-024`: catálogo dice `Perfect Penguin` (`パーフェクトペンギン`); en sesiones anteriores las tiendas japonesas la listaban como `灰崎凌兵` (Elliot Ember).
- Revisar también las fichas señaladas en la sesión anterior por posibles cruces de numeración o nombre: `EPD-02-012`, `EPD-02-013`, `EPS-03-014`, `EPS-03-016`, `EPS-03-018`, `EPS-03-020`, `EP-05-045`, `R2-170`.

## 4. Expansiones sin rareza en `catalog_raw.json`

Estas colecciones tienen `rar: ""` en el catálogo original y dependen de la rareza inferida en memoria o del tipo de expansión (`mazo`/`promo`):

- `R1`: 78 de 108 cartas sin rareza (el resto tiene `C`/`SR`).
- `R2`: las 171 cartas sin rareza.
- `EP-01` a `EP-06`, `EPD-01` a `EPD-04`, `EPS-01` a `EPS-03`, `EP-P`: las 493 cartas de Eleven Playca sin rareza.
- `Y1` a `Y9`, `TE`, `FFI-1`, `FFI-2`, `P`, `P2`: sin rareza en `catalog_raw.json` (se agrupan como `mazo` o `P` según el tipo de set).
