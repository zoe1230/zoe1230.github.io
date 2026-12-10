"""Test publication gates without credentials or remote writes."""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).with_name('publish_oss.py')

class PublishTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.assets = self.root / 'release'
        self.site = self.root / 'site'
        self.site.mkdir()
        files, view = [], {}
        for key, name in [('image', 'image.png'), ('depth', 'depth.png'), ('preview', 'preview.ply.gz'), ('cloud', 'cloud.ply')]:
            relative = 'scenes/scene_001/capture_001/tele/' + name
            file = self.assets / relative
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(b'fixture')
            files.append({'path': relative, 'bytes': 7, 'sha256': hashlib.sha256(b'fixture').hexdigest()})
            view[key] = relative
        self.manifest = {'release': 'test-v1', 'files': files, 'bytes': 28, 'views': 1}
        self.catalog = {'release': 'test-v1', 'scenes': [{'id': 'scene_001', 'name': 'Scene 001'}], 'captures': [{'views': {'tele': view}}]}
        for directory in [self.assets, self.site]:
            (directory / 'catalog.json').write_text(json.dumps(self.catalog), encoding='utf-8')
        (self.assets / 'release-manifest.json').write_text(json.dumps(self.manifest), encoding='utf-8')
        (self.site / 'config.json').write_text(json.dumps({'release': 'test-v1', 'assetBaseUrl': ''}), encoding='utf-8')

    def invoke(self, *extra):
        arguments = [str(SCRIPT), '--release-dir', str(self.assets), '--site', str(self.site), '--bucket', 'example-bucket', '--region', 'cn-hongkong', '--public-origin', 'https://example.com', *extra]
        with patch.object(sys, 'argv', arguments), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            runpy.run_path(str(SCRIPT), run_name='__main__')

    def test_valid_dry_run(self):
        self.invoke()
        self.assertEqual(json.loads((self.site / 'config.json').read_text())['assetBaseUrl'], '')

    def test_same_size_corruption_rejected(self):
        (self.assets / self.manifest['files'][0]['path']).write_bytes(b'changed')
        with self.assertRaises(SystemExit): self.invoke()

    def test_unlisted_file_rejected(self):
        (self.assets / 'private.json').write_text('{}')
        with self.assertRaises(SystemExit): self.invoke()

    def test_referer_sent_before_activation(self):
        seen = []
        def response(request, timeout):
            seen.append(request)
            self.assertEqual(request.get_header('Referer'), 'https://zoe1230.github.io/')
            self.assertEqual(request.get_header('Origin'), 'https://zoe1230.github.io')
            body = self.catalog if request.full_url.endswith('/catalog.json') else self.manifest
            result = io.BytesIO(json.dumps(body).encode())
            result.status = 200
            result.headers = {'Access-Control-Allow-Origin': 'https://zoe1230.github.io', 'Content-Length': '7'}
            return result
        with patch('urllib.request.urlopen', side_effect=response): self.invoke('--verify-only', '--activate')
        self.assertEqual(len(seen), 6)
        self.assertEqual(json.loads((self.site / 'config.json').read_text())['assetBaseUrl'], 'https://example.com/reconstruction/releases/test-v1/')

    def test_failed_cors_does_not_activate(self):
        def response(request, timeout):
            result = io.BytesIO(b'')
            result.status = 200
            result.headers = {'Content-Length': '7'}
            return result
        with patch('urllib.request.urlopen', side_effect=response), self.assertRaises(RuntimeError): self.invoke('--verify-only', '--activate')
        self.assertEqual(json.loads((self.site / 'config.json').read_text())['assetBaseUrl'], '')

if __name__ == '__main__': unittest.main()
