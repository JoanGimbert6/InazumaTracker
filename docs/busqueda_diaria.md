# Búsqueda diaria de precios

El encargo que hace cada día un agente (Neon). Lo prepara y lo recoge `pipeline/busqueda.py`; lo publica `herramientas/diario.mjs`.

Trabajas solo, sin subagentes. Responde en español. No toques nada fuera de la carpeta `data/privado/busqueda/`. No publiques, no compres, no contactes con nadie, no inicies sesión. No pongas datos personales en las búsquedas ni apuntes nombres de vendedores.

Archivos: `catalogo.txt` (código|nombre|nombre japonés|precio actual), `prioridad.txt` (las 80 más caras), `ya_vistos.txt` (enlaces que ya tenemos: no los repitas, salvo que ahora salgan vendidos o con otro precio), `zona.txt` (lo que toca hoy).
En los anuncios japoneses, IG-07 001/068 es IG-07-001. Las promos de GO «P3-012» son IG-P3-012; «P2-20» es la serie original.

## Qué webs
- Usa el BUSCADOR y lee solo lo que enseña: título, dirección y fragmento.
- NO abras, con ninguna herramienta, ni copias, cachés, archive.org ni proxys de: Vinted, Wallapop, Milanuncios, Leboncoin, Subito, Kleinanzeigen, Marktplaats, Todocoleccion, Catawiki, Etsy, Mercari, Rakuma/fril, Yahoo/PayPay, magi, SNKRDUNK, Suruga-ya, Lashinbang, Rakuten, Qoo10, Amazon, Buyee, Neokyo, FromJapan, OffMall, Toretoku, K-BOOKS, Jimoty, Mobaku, Aucfan, Aucfree, Cardmarket, Ultrajeux, Coleka. Sus normas o bloqueos no lo permiten. Lo que el buscador enseñe de ellas sí vale.
- eBay: no lo uses ni como resultado de buscador (su contrato no nos deja calcular precios con sus anuncios).
- Otras webs (tiendas de cartas, blogs, foros, listas 買取): puedes abrirlas si su robots.txt y sus condiciones lo permiten. Una página cada 3 segundos como mucho. Nada de saltarse captchas, 403 ni bloqueos, ni falsear la identidad.

## Qué vale
Cada fila necesita las cuatro cosas:
1. Dirección directa del anuncio o la ficha concreta. Nunca portada, catálogo ni página de búsqueda.
2. Título y fragmento COPIADOS tal cual, con el precio a la vista.
3. La búsqueda exacta que lo sacó.
4. La carta, por un código visible en el título o el fragmento. Si no hay código pero jugador + expansión + rareza solo pueden ser una carta del catálogo, ponla con `"codigo_visible": false` y explica la duda.
Si falta el precio o la dirección, no la apuntes. No deduzcas, no redondees, no hagas rangos ni medias, no inventes. Diez filas buenas valen más que cien dudosas. Encontrar pocas es normal: dilo.
- `"tipo": "venta"` SOLO si el texto dice vendido / SOLD / 売り切れ / 落札 / vendu / venduto. Copia esa parte en `prueba_venta`. En una tienda, «agotado» NO es venta: es `"oferta"` con `"agotada": true`.
- Lista de compra de una tienda (買取): `"tipo": "compra_tienda"`.
- Lotes: `"lote"` = número de cartas; `precio` = el del lote entero. No lo dividas.
- Versión con brillo, paralela o secreta: dilo en `duda`. Edición (japonesa, española, francesa, italiana) si se ve.

## Salida
Lista JSON en `data/privado/busqueda/encontrado.json`, guardando cada poco:
{"web","url","titulo","fragmento","busqueda","precio","moneda","cartas":["código"],"codigo_visible":true,"lote":1,"tipo":"oferta|venta|compra_tienda","prueba_venta":"","agotada":false,"fecha":"AAAA-MM-DD o null","edicion":"","duda":""}
El precio tiene que salir en `titulo` o `fragmento`, o la fila se descarta sola. Unas 40 búsquedas y como mucho 25 minutos. Al acabar di: búsquedas hechas, filas con código, ventas, y qué búsquedas dan más fruto (para repetirlas cada día).

## Búsquedas que dan fruto
- Ventas de Mercari: `site:jp.mercari.com/item "イナズマイレブンGO" "<nombre japonés>" "イナズマレア" "売り切れ"`, un personaje cada vez, o `"IG-08" "※売り切れのためコメントできません"`. El precio tiene que ser el del anuncio, no el de los recomendados.
- Ventas con fecha en Yahoo!フリマ: `site:paypayfleamarket.yahoo.co.jp/item "イナズマイレブン" "IG-" "購入日時"`. La fecha de `購入日時` es la de la venta.
- Suruga-ya, venta y recompra: `site:suruga-ya.jp/product/detail ("IG-08 005" OR "IG-12 002") "イナズマイレブン"`, cinco o seis códigos cada vez. IG-03 e IG-04 salen como `"究極の絆編" "001/054"` (`シャイン` es IG-03 y `ダーク`, IG-04).
- Wallapop: `site:es.wallapop.com/item "inazuma eleven"` con `"Referencia"`, `"Número de serie"` o `"Edición"`.
- De Vinted, los buscadores casi no enseñan anuncios sueltos: no insistas.
- Licencias: Suruga-ya por código (`site:suruga-ya.jp/product/detail "EL05-19" OR "EL05-20" イレブンライセンス`). Las ELR no llevan código: se buscan por la exposición (`site:jp.mercari.com/item "イナズマイレブン展" ライセンス`, `"イナズマイレブン企画展" "イレブンライセンス"`) y las ELX por `スペシャルプロトタイプ`.
- Serie original: `site:suruga-ya.jp/kaitori/kaitori_detail "イナズマイレブンTCG" ("P2-" OR "P-") "買取価格" "円"`, y en Mercari `"売り切れのためコメントできません" "税込" "送料込み"` con el jugador. Fuera los resultados con `のサムネイル` o `この商品を見ている人におすすめ`: el precio es de otro anuncio.
- Europeas: `site:todocoleccion.net "INAZUMA ELEVEN TRADING CARD GAME" "Estado del lote" "1,50 €"` (y otros precios) y `site:marktplaats.nl/v "inazuma eleven"`. De UTC, GC, FI y S2 no sale casi nada: prueba, pero sin gastar ahí el tiempo.
- wowma.jp está lleno de revendedores a tarifa plana (2.980 a 3.980 JPY): no son precios de mercado, no los apuntes.
