"""Gera backend/gift-card-pdf-fonts.js: as fontes do site (fonts/*.woff2) em TTF, só com os
caracteres do português, em base64, para o PDF do vale-presente (backend/gift-card-pdf.js).

O PDF é feito no servidor (Render e Cloudflare Workers), que não lê arquivos do disco no
Worker: por isso as fontes vão dentro de um módulo JS.

Rodar (da raiz do repositório), só quando mudar uma fonte:
    pip install fonttools brotli
    python3 scripts/gift-card-pdf-fonts.py
"""
import base64
import io
import pathlib

from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONTS = {
    "playfair": "playfair-display-latin-400-normal.woff2",
    "playfairItalic": "playfair-display-latin-400-italic.woff2",
    "dmSans": "dm-sans-latin-400-normal.woff2",
    "dmSansMedium": "dm-sans-latin-500-normal.woff2",
}
# Básico, acentos (Latin-1), Œ œ, travessões, aspas curvas, ponto médio, reticências e €.
UNICODES = "U+0020-007E,U+00A0-00FF,U+0152-0153,U+2013-2014,U+2018-201E,U+2022,U+2026,U+20AC"


def ttf_base64(name):
    options = subset.Options()
    options.flavor = None
    options.layout_features = ["kern", "liga", "lnum"]
    font = subset.load_font(str(ROOT / "fonts" / name), options)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=subset.parse_unicodes(UNICODES))
    subsetter.subset(font)
    out = io.BytesIO()
    font.flavor = None
    font.save(out)
    return base64.b64encode(out.getvalue()).decode("ascii")


lines = [
    "// Gerado por scripts/gift-card-pdf-fonts.py a partir de fonts/*.woff2 (não editar à mão).",
    "// Fontes do PDF do vale-presente em TTF (base64), só com os caracteres do português.",
    "module.exports = {",
]
for key, name in FONTS.items():
    lines.append(f'    {key}: "{ttf_base64(name)}",')
lines.append("};")
(ROOT / "backend" / "gift-card-pdf-fonts.js").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("backend/gift-card-pdf-fonts.js gerado")
