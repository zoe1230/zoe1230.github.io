import {build} from 'esbuild';
import {readFile, writeFile} from 'node:fs/promises';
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
  external: ['./viewer.bundle.js?v=1'],
  legalComments: 'inline',
});
// Embedded GLSL keeps source formatting after minification. Normalize its
// whitespace so generated files pass the same commit checks as the sources.
for (const name of ['viewer.bundle.js', 'app.bundle.js']) {
  const file = 'public/reconstruction/' + name;
  const source = await readFile(file, 'utf8');
  await writeFile(file, source.replace(/^[\t ]+/gm, s => s.replace(/\t/g, '  ')).replace(/[\t ]+$/gm, ''));
}
