"""Catálogo de las expansiones que solo salieron en francés (Upper Deck, 2012 y 2013), a partir de data/francesas.tsv.

Los personajes llevan el mismo nombre que en el resto del catálogo, para que se agrupen con sus otras cartas. El nombre impreso
va en `eu`, y sirve para buscar. Las técnicas que no se sabe con seguridad cuál son se dejan con su nombre en francés.
"""
import collections, pathlib

ROOT = pathlib.Path(__file__).parent.parent
LISTA = ROOT / "data" / "francesas.tsv"
# codigo: (nombre, salida). Las fechas, solo si las da una fuente
SETS = {"UTC": ("Le Défi de l'Équipe Ultime, edición francesa", None), "FI": ("Football Ardent, edición francesa", "febrero de 2013"),
        "GC": ("Champions Galactiques, edición francesa", "agosto de 2013"),
        "S2": ("Mazo inicial, edición francesa", None)}
MAZOS = {"S2": 35}  # cartas que lleva
# nombre impreso -> nombre en el catalogo
PERSONAJE = {"Ethan Withering": "Ethan Whitering", "Janus": "Jordan Greenway", "R. Countdown": "Rhona Countdown", "H. Mirror": "Holly Mirror",
             "Tytan": "Mike Tytan", "Kayson": "Kayson Wattever", "Krypto": "Karen Ripton", "Kenville": "Craven Kenville", "Metron": "Ronny Metcalf",
             "Mole": "Anna Mole", "Zell": "Zeke Valanche", "Nelly & Silvia & Celia": "Nelly Raimon / Silvia Woods / Celia Hills"}
TECNICA = {"Phénix": "Fénix", "Tir Puissance Deux": "Remate Combinado", "Frappe Cosmique": "Disparo Cósmico", "Blizzard Éternel": "Eternal Blizzard",
           "Flèche Céleste": "Divine Arrows", "Main Magique": "Mano Mágica", "Éclair Pulvérisant": "Ruptura Relámpago", "Inazuma-1 Drop": "Supertrampolín Relámpago",
           "Choc de la Vouivre": "Wyvern Crash", "Patinoire": "Land Of Ice", "Manchot Empereur Numéro 2": "Emperor Penguin No. 2", "Manchot Empereur Numéro 1": "Emperor Penguin No. 1",
           "Instant Céleste": "Heaven's Time", "Tir de Sécurité": "Security Shot", "La Tour": "The Tower", "Batte Toute-Puissante": "Bateo Total", "Toile d'Araignée": "Telaraña",
           "Tir Astral": "Astro Remate", "Tornade Finale": "Tornado Fénix", "La Terre": "La Tierra", "Loup Légendaire": "Aullido de Lobo", "Impact Nordique": "Balón Iceberg",
           "Révolution V": "Revolution V", "Tir Puissance 3": "Remate Triple", "Triangle de la Mort 2": "Triángulo Letal 2", "Blizzard Enflammé": "Fire Blizzard",
           "Tour Parfaite": "Perfect Tower", "Manchot Spatial": "Space Penguin", "Supernova": "Supernova", "Blizzard de la Vouivre": "Wyvern Blizzard",
           "Mains de l'Infini": "Manos Infinitas", "Mains de l'Infini G4": "Manos Infinitas", "Carbonisation": "Combustión", "Tête Explosive": "Cabezazo Megatón",
           "Tir de Barrage": "Cross Fire", "Mur Temporel": "Muro Dimensional", "Double Fusée": "Puños Voladores", "Water Veil": "Bomba Géiser", "Phénix Noir": "Dark Phoenix",
           "Tir Tsunami": "Tsunami Boost", "Frappe de Gaïa": "Gaia Break", "Météore Géant": "Cañón de Meteoritos", "Danse Ardente": "Baile de Llamas", "Main Céleste": "Mano Celestial",
           "Souffle de Feu": "Lanzallamas", "Morsure Sauvage": "Colmillo de Pantera", "Gungnir": "Gungnir", "Tornade Noire": "Dark Tornado", "Trou Noir": "Agujero Negro",
           "Rayon Ganymède": "Rayo de Ganímedes", "Ballon Illusoire": "Illusion Ball", "Le Mur": "El Muro", "Poing de la Justice": "Super Puño Invencible"}


def build(cards, lista=LISTA):
    """(sets, cartas) para añadir a las que ya hay. `cards`: el resto del catálogo, de donde sale el nombre japonés de cada personaje."""
    romaji = collections.defaultdict(collections.Counter)
    for c in cards:
        if c["romaji"] and "/" not in c["romaji"]: romaji[c["type"] == "Supertécnica", c["name"]][c["romaji"]] += 1
    out = []
    for l in lista.read_text(encoding="utf8").splitlines():
        if not l or l.startswith("#"): continue
        cid, rar, impreso, tipo, pos = l.split("\t"); s, num, *var = cid.split("-"); tec = tipo == "Supertécnica"
        name = (TECNICA if tec else PERSONAJE).get(impreso, impreso); r = romaji.get((tec, name))
        out.append({"id": cid, "set": s, "num": num, "name": name, "romaji": r.most_common(1)[0][0] if r else "", "jp": "", "eu": impreso if impreso != name else "",
                    "type": tipo, "pos": pos, "attr": "", "team": "", "rar": rar, "var": var[0] if var else "", "img": []})
    # n: el total impreso en la carta. Hay ademas una 000 y una 101
    sets = [{"code": c, "serie": "ie", "name": n, "kind": "mazo" if c in MAZOS else "sobre", "prod": c, "jp": "", "date": None, **({"salida": d} if d else {}), "n": MAZOS.get(c, 100), "eu": True, "idioma": "fr"} for c, (n, d) in SETS.items()]
    return sets, out
