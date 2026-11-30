// Genera los guiones de grabación de los audios del memorama (versión Silk):
//   tts_es.txt y tts_en.txt  →  una línea "id|texto" por tarjeta, ordenadas por id.
// El id es el nombre del mp3: silk/audio/es/<id>.mp3 y silk/audio/en/<id>.mp3
// Los .txt son material de trabajo (están en .gitignore); se regeneran con este script.
//
// Uso (desde la raíz del repo):
//   node scripts/generar-tts.js             → revisa datos y avisa qué audios faltan
//   node scripts/generar-tts.js --escribir  → además escribe tts_es.txt y tts_en.txt
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const escribir = process.argv.includes('--escribir');
const leer = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8').replace(/^﻿/, ''));

const temas = leer('data/memorama-temas.json');
const porId = new Map();   // id -> { es, en, temas[] }
const conflictos = [], incompletos = [];

for (const t of temas) {
  const datos = leer(t.archivo);
  for (const it of datos.items) {
    const es = (it['es-MX'] || '').trim(), en = (it['en-US'] || '').trim();
    if (!es || !en) incompletos.push(`${t.id}:${it.id} es="${es}" en="${en}"`);
    const prev = porId.get(it.id);
    if (prev) {
      prev.temas.push(t.id);
      if (prev.es !== es || prev.en !== en) conflictos.push(`${it.id}: [${prev.temas[0]}] ${prev.es}/${prev.en} vs [${t.id}] ${es}/${en}`);
      continue;
    }
    porId.set(it.id, { es, en, temas: [t.id] });
  }
  console.log(`${t.id}: ${datos.items.length} tarjetas`);
}

console.log(`\nIds únicos: ${porId.size}`);
if (conflictos.length) { console.log(`Mismo id con textos distintos: ${conflictos.length}`); conflictos.forEach(c => console.log('  ' + c)); }
if (incompletos.length) { console.log(`Sin texto en algún idioma: ${incompletos.length}`); incompletos.forEach(c => console.log('  ' + c)); }
const conPipa = [...porId].filter(([, v]) => v.es.includes('|') || v.en.includes('|'));
if (conPipa.length) console.log(`Textos con "|" (rompen el formato): ${conPipa.map(([id]) => id).join(', ')}`);

for (const [dir, campo] of [['es', 'es'], ['en', 'en']]) {
  const faltan = [...porId].filter(([id]) => !fs.existsSync(path.join(root, 'silk', 'audio', dir, id + '.mp3')));
  console.log(`Audios faltantes en silk/audio/${dir}: ${faltan.length}` +
    (faltan.length ? '\n  ' + faltan.map(([id, v]) => `${id}|${v[campo]}`).join('\n  ') : ''));
}

if (escribir) {
  const filas = [...porId].sort((a, b) => a[0] - b[0]);
  fs.writeFileSync(path.join(root, 'tts_es.txt'), filas.map(([id, v]) => `${id}|${v.es}`).join('\n') + '\n', 'utf8');
  fs.writeFileSync(path.join(root, 'tts_en.txt'), filas.map(([id, v]) => `${id}|${v.en}`).join('\n') + '\n', 'utf8');
  console.log('\nEscritos tts_es.txt y tts_en.txt');
}
