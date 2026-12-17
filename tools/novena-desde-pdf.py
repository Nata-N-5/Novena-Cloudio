# Prepara la revista de la novena a partir del PDF.
# Uso (desde CloudioNovena):  python tools/novena-desde-pdf.py "C:\ruta\Novena 2026.pdf"
# Necesita PyMuPDF:  pip install --user pymupdf
#
# Escribe en Assets/novena/:
#   pagina-01.jpg … pagina-NN.jpg   cada página como imagen
#   hd/pagina-NN.jpg                las mismas en alta resolución (se cargan solo al hacer zoom)
#   portada.jpg                     la portada en pequeño (tapa del librito 3D)
#   novena.json                     cantidad de páginas, tamaño, dónde está cada estrofa de los gozos,
#                                   cada parte de la novena (título resaltable) y la consideración de cada día
#
# tools/novena-config.json dice el orden en que se recorre la novena y trae las oraciones que no están
# en el PDF (p. ej. la Oración al Niño Jesús): se agregan al final como páginas nuevas, con el fondo de
# una página del PDF sin su texto; el texto lo pone la revista encima (fuente Raleway, como el PDF).
#
# Los gozos se buscan solos: van desde la página que tiene el título "Gozos" hasta la anterior a
# "Consideraciones". Cada estrofa es un grupo de renglones de la misma columna, separado de la
# siguiente por un espacio grande. La primera estrofa es el estribillo ("Dulce Jesús mío") y la
# última la despedida ("Ven, Salvador nuestro").
import json, os, sys
import pymupdf

BASE = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
OUT = os.path.join(BASE, 'Assets', 'novena')
ZOOM = 1.5          # resolución de las páginas (1 = 72 ppp)
CALIDAD = 82        # calidad JPG
ZOOM_HD = 3.2       # resolución de las páginas para el zoom
CALIDAD_HD = 78
ESPACIO = 12        # puntos de separación entre renglones a partir de los cuales empieza otra estrofa
MARGEN = 7          # puntos alrededor de cada estrofa para el resaltado

pdf = sys.argv[1] if len(sys.argv) > 1 else os.path.join(OUT, 'Novena.pdf')
doc = pymupdf.open(pdf)
os.makedirs(os.path.join(OUT, 'hd'), exist_ok=True)

for i, page in enumerate(doc):
    page.get_pixmap(matrix=pymupdf.Matrix(ZOOM, ZOOM)).save(os.path.join(OUT, f'pagina-{i + 1:02d}.jpg'), jpg_quality=CALIDAD)
    page.get_pixmap(matrix=pymupdf.Matrix(ZOOM_HD, ZOOM_HD)).save(os.path.join(OUT, 'hd', f'pagina-{i + 1:02d}.jpg'), jpg_quality=CALIDAD_HD)
doc[0].get_pixmap(matrix=pymupdf.Matrix(0.9, 0.9)).save(os.path.join(OUT, 'portada.jpg'), jpg_quality=85)

texts = [p.get_text().lower() for p in doc]
start = next(i for i, t in enumerate(texts) if 'gozos' in t)
end = next((i for i, t in enumerate(texts) if 'consideraciones' in t and i > start), doc.page_count)

estrofas = []
for pi in range(start, end):
    page = doc[pi]
    W, H = page.rect.width, page.rect.height
    lines = []
    for x0, y0, x1, y1, text, *_ in page.get_text('blocks'):
        text = text.strip()
        if not text or y1 - y0 > 24:  # títulos grandes ("Gozos") no son estrofas
            continue
        lines.append((x0, y0, x1, y1, text))
    # Columnas por su borde izquierdo
    cols = {}
    for ln in lines:
        key = next((k for k in cols if abs(k - ln[0]) < 30), ln[0])
        cols.setdefault(key, []).append(ln)
    for key in sorted(cols):
        col = sorted(cols[key], key=lambda l: l[1])
        group = [col[0]]
        for ln in col[1:]:
            if ln[1] - group[-1][3] > ESPACIO:
                estrofas.append((pi, group))
                group = []
            group.append(ln)
        estrofas.append((pi, group))

out = []
for k, (pi, g) in enumerate(estrofas):
    W, H = doc[pi].rect.width, doc[pi].rect.height
    x0 = min(l[0] for l in g) - MARGEN; y0 = min(l[1] for l in g) - MARGEN
    x1 = max(l[2] for l in g) + MARGEN; y1 = max(l[3] for l in g) + MARGEN
    tipo = 'estribillo' if k == 0 else 'final' if k == len(estrofas) - 1 else 'gozo'
    out.append({
        'pagina': pi + 1,
        'tipo': tipo,
        'inicio': ' '.join(l[4] for l in g).replace('\n', ' ')[:40],
        'caja': [round(x0 / W, 4), round(y0 / H, 4), round(x1 / W, 4), round(y1 / H, 4)],
    })

# --- Partes de la novena (títulos grandes) y consideración de cada día ---
CONFIG = json.load(open(os.path.join(BASE, 'tools', 'novena-config.json'), encoding='utf-8'))
ORDINALES = ['primero', 'segundo', 'tercero', 'cuarto', 'quinto', 'sexto', 'séptimo', 'octavo', 'noveno']
CLAVES = {'oracion': 'todos los d', 'virgen': 'virgen', 'jose': 'san jos', 'gozos': 'gozos', 'consideraciones': 'consideraciones'}

def caja(rects, W, H):
    x0 = min(r[0] for r in rects) - MARGEN; y0 = min(r[1] for r in rects) - MARGEN
    x1 = max(r[2] for r in rects) + MARGEN; y1 = max(r[3] for r in rects) + MARGEN
    return [round(x0 / W, 4), round(y0 / H, 4), round(x1 / W, 4), round(y1 / H, 4)]

titulos, dias = {}, []
for pi, page in enumerate(doc):
    W, H = page.rect.width, page.rect.height
    big, small = [], []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            t = ''.join(sp['text'] for sp in l['spans']).strip()
            if not t:
                continue
            size = max(sp['size'] for sp in l['spans'])
            if size >= 24:
                big.append((l['bbox'], t))
            elif size >= 13.5 and t.lower().startswith('día '):
                small.append((l['bbox'], t))
    if big:
        text = ' '.join(t for _, t in big).lower()
        for key, clave in CLAVES.items():
            if clave in text and key not in titulos:
                titulos[key] = {'pagina': pi + 1, 'caja': caja([r for r, _ in big], W, H)}
    for r, t in small:
        palabra = t.lower().split()[1]
        if palabra in ORDINALES:
            rects = [r] + ([bb for bb, tt in big if 'consideraciones' in tt.lower()] if not dias else [])
            dias.append({'dia': ORDINALES.index(palabra) + 1, 'pagina': pi + 1, 'caja': caja(rects, W, H)})
for k, d in enumerate(dias):
    fin = dias[k + 1]['pagina'] - 1 if k + 1 < len(dias) else doc.page_count
    d['paginas'] = list(range(d['pagina'], fin + 1))

# Páginas nuevas para las oraciones que no están en el PDF
extras = []
for n, ex in enumerate(CONFIG.get('extras', [])):
    num = doc.page_count + n + 1
    tmp = pymupdf.open()
    tmp.insert_pdf(doc, from_page=ex['plantilla'] - 1, to_page=ex['plantilla'] - 1)
    pg = tmp[0]
    for b in pg.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            pg.add_redact_annot(pymupdf.Rect(l['bbox']))
    pg.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
    pg.get_pixmap(matrix=pymupdf.Matrix(ZOOM, ZOOM)).save(os.path.join(OUT, f'pagina-{num:02d}.jpg'), jpg_quality=CALIDAD)
    pg.get_pixmap(matrix=pymupdf.Matrix(ZOOM_HD, ZOOM_HD)).save(os.path.join(OUT, 'hd', f'pagina-{num:02d}.jpg'), jpg_quality=CALIDAD_HD)
    extras.append({'pagina': num, 'titulo': ex['titulo'], 'parrafos': ex['parrafos']})
    titulos[ex['id']] = {'pagina': num, 'caja': None}  # la revista resalta el título que ella misma escribe

secciones = []
for key in CONFIG['orden']:
    sec = {'id': key, 'titulo': CONFIG['nombres'][key], 'corto': CONFIG['cortos'][key]}
    if key == 'consideracion':
        if not dias:
            print('  ¡ojo! no se encontraron los días de las consideraciones')
            continue
        sec['pagina'] = dias[0]['pagina']
    elif key in titulos:
        sec.update(titulos[key])
    else:
        print(f'  ¡ojo! no se encontró la parte "{key}" en el PDF')
        continue
    secciones.append(sec)

first = doc[0].rect
data = {'paginas': doc.page_count + len(extras), 'proporcion': round(first.width / first.height, 4), 'estrofas': out,
        'secciones': secciones, 'dias': dias, 'extras': extras}
with open(os.path.join(OUT, 'novena.json'), 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
print(f'{doc.page_count} páginas; {len(out)} estrofas en las páginas {start + 1}–{end}')
for e in out:
    print(f"  p{e['pagina']} {e['tipo']:10} {e['inicio']}")
print('Partes:', ', '.join(f"{s['corto']} p{s['pagina']}" for s in secciones))
print('Días:', ', '.join(f"{d['dia']}: p{'-'.join(map(str, d['paginas']))}" for d in dias))
