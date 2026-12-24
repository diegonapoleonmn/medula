#!/usr/bin/env python3
"""Genera js/catalog.js desde data/questions.json.

Solo guarda títulos de temas y cuántas preguntas activas del banco hay en cada uno
(sin enunciados ni claves), para que la versión gratis muestre el banco completo con candado
en "Practicar por tema". Vuelve a correrlo cuando cambien las preguntas:
    python3 tools/catalogo.py
"""
import collections, json, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
d = json.loads((root / 'data' / 'questions.json').read_text())
temas = {t['id']: t['t'] for t in d['temas']}
cnt = collections.Counter((i.get('area') or 'MED', i.get('tema') or '')
                          for i in d['items'] if i.get('set') == 'pool' and not i.get('hidden'))
out = {}
for (a, t), n in sorted(cnt.items()):
    out.setdefault(a, []).append([t, temas.get(t, ''), n])
js = ('// Generado por tools/catalogo.py desde data/questions.json: títulos de temas y número de preguntas\n'
      '// activas del banco por área y tema (no incluye preguntas). Sirve para mostrar el banco completo con candado.\n'
      'export const BANCO = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n')
(root / 'js' / 'catalog.js').write_text(js)
print('js/catalog.js:', sum(cnt.values()), 'preguntas en', len(cnt), 'grupos')
