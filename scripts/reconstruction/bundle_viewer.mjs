import {build} from 'esbuild';
import {readFile, writeFile, stat, readdir} from 'node:fs/promises';
// Validate the complete pixel-verified depth set before producing publishable HTML.
await import('./test_depth_assets.mjs');
// Fail before bundling if retired display resources are accidentally restored.
for(const [directory,suffix] of [['v1','.webp'],['v2','.cloud.gz']]) {
  if((await readdir('public/reconstruction/quick/'+directory)).some(name=>name.endsWith(suffix))) throw Error('Retired assets found in quick/'+directory);
}
await build({
  entryPoints: ['public/reconstruction/viewer.js'],
  outfile: 'public/reconstruction/viewer.bundle.js',
  bundle: true, minify: true, format: 'esm', target: 'es2022',
  alias: {three: './public/reconstruction/vendor/three.module.js'},
  legalComments: 'inline',
});
await build({
  entryPoints: ['public/reconstruction/app.js'],
  outfile: 'public/reconstruction/app.bundle.js',
  bundle: true, minify: true, format: 'esm', target: 'es2022',
  external: ['./viewer.bundle.js?v=3'],
  define:{__CLOUD_STREAM_WORKER__:JSON.stringify(await readFile('public/reconstruction/cloud-stream-worker.js','utf8'))},
  legalComments: 'inline',
});
// Embedded GLSL keeps source formatting after minification. Normalize its
// whitespace so generated files pass the same commit checks as the sources.
for (const name of ['viewer.bundle.js', 'app.bundle.js']) {
  const file = 'public/reconstruction/' + name;
  const source = await readFile(file, 'utf8');
  await writeFile(file, source.replace(/^[\t ]+/gm, s => s.replace(/\t/g, '  ')).replace(/[\t ]+$/gm, ''));
}
const bootstrap = await build({
  entryPoints:['public/reconstruction/bootstrap.js'], bundle:true, minify:true,
  format:'iife', target:'es2022', write:false, legalComments:'none',
});
const config = JSON.parse(await readFile('public/reconstruction/config.json', 'utf8'));
const catalog = JSON.parse(await readFile('public/reconstruction/catalog.json', 'utf8'));
const navigation = JSON.parse(await readFile('public/reconstruction/thumbnails/v2/manifest.json','utf8'));
if(navigation.release !== catalog.release || navigation.views.length !== catalog.captures.length * 2) throw Error('Navigation release mismatch');
for(const view of navigation.views) {
  if(!/^[A-Za-z0-9_-]+-(wide|tele)\.webp$/.test(view.file)) throw Error('Invalid navigation filename');
  if((await stat('public/reconstruction/thumbnails/v2/'+view.file)).size !== view.bytes) throw Error('Incomplete navigation image: '+view.file);
}
const quick = JSON.parse(await readFile('public/reconstruction/quick/v2/manifest.json', 'utf8'));
const stream = JSON.parse(await readFile('public/reconstruction/quick/stream-v1/manifest.json','utf8'));
const fallback = JSON.parse(await readFile('public/reconstruction/quick/v1/manifest.json','utf8'));
if(fallback.release!==catalog.release || fallback.views.length!==quick.views.length) throw Error('Fallback release mismatch');
for(const view of fallback.views) {
  if(!/^[A-Za-z0-9_-]+$/.test(view.id) || !['wide','tele'].includes(view.lens)) throw Error('Invalid fallback identifier');
  const file=`public/reconstruction/quick/v1/${view.id}-${view.lens}.bin`;
  if((await stat(file)).size!==view.cloudBytes) throw Error('Missing/incomplete fallback cloud: '+file);
}
if(stream.release!==catalog.release || stream.views.length!==quick.views.length) throw Error('Streaming release mismatch');
for(const view of stream.views) {
  if(!/^[A-Za-z0-9_-]+$/.test(view.id) || !['wide','tele'].includes(view.lens)) throw Error('Invalid stream identifier');
  const file=`public/reconstruction/quick/stream-v1/${view.id}-${view.lens}.bin`;
  if((await stat(file)).size!==view.bytes) throw Error('Missing/incomplete progressive cloud: '+file);
}
if (catalog.release !== config.release) throw Error('Config/catalog release mismatch');
if (quick.release === catalog.release) {
  const dimensions = new Map(quick.views.map(view => [view.id + '/' + view.lens, view]));
  for (const capture of catalog.captures) for (const [lens, view] of Object.entries(capture.views)) {
    const size = dimensions.get(capture.id + '/' + lens);
    if (!size || !size.width || !size.height) throw Error('Missing image dimensions: ' + capture.id + '/' + lens);
    view.width = size.width; view.height = size.height;
    for (const [extension,bytes] of [['webp',size.imageBytes],['480.webp',size.smallImageBytes],['poster.webp',size.posterBytes],['poster-mobile.webp',size.smallPosterBytes]]) {
      const file = `public/reconstruction/quick/v2/${capture.id}-${lens}.${extension}`;
      if ((await stat(file)).size !== bytes) throw Error('Display asset size mismatch: ' + file);
    }
  }
}
const embedded = JSON.stringify({config,catalog}).replace(/</g, '\\u003c');
const code = bootstrap.outputFiles[0].text.trim().replace(/<\/script/gi, '<\\/script');
const block = `<!-- gallery-bootstrap:start -->\n<script id="gallery-data" type="application/json">${embedded}</script>\n<script>${code}</script>\n<!-- gallery-bootstrap:end -->`;
const htmlPath = 'public/reconstruction/index.html';
const html = await readFile(htmlPath, 'utf8');
if (!html.includes('<!-- gallery-bootstrap:start -->')) throw Error('Missing bootstrap marker');
await writeFile(htmlPath, html.replace(/<!-- gallery-bootstrap:start -->[\s\S]*?<!-- gallery-bootstrap:end -->/, () => block));
