"""Add a navigation entry only to the active VitePress main checkout.
Does not switch branches, reset files, commit, or push. Dry-run by default.
"""
import argparse,pathlib,json,subprocess
p=argparse.ArgumentParser();p.add_argument('--repo',type=pathlib.Path,required=True);p.add_argument('--apply',action='store_true');a=p.parse_args();root=a.repo.resolve()
def git(*args):return subprocess.check_output(['git','-c','core.pager=cat','--no-pager','-c','safe.directory='+root.as_posix(),'-C',str(root),*args],text=True,encoding='utf8').strip()
if git('branch','--show-current')!='main':raise SystemExit('This is not the main checkout. Preserve existing changes; install into the current VitePress main checkout first.')
package=json.loads((root/'package.json').read_text(encoding='utf8'))
if 'vitepress' not in package.get('devDependencies',{}):raise SystemExit('Not the active VitePress project')
f=root/'.vitepress/config.ts';s=f.read_text(encoding='utf-8-sig');entry="{ text: '重建成果', link: '/reconstruction/', target: '_self' },"
if "link: '/reconstruction/'" in s:print('Navigation already configured');raise SystemExit(0)
if git('status','--porcelain','--','.vitepress/config.ts'):raise SystemExit('Navigation file has existing changes; merge the entry manually.')
if s.count('nav: [')!=1:raise SystemExit('Navigation shape changed; merge the entry manually.')
updated=s.replace('nav: [','nav: [\n        '+entry,1)
print('Add to themeConfig.nav:',entry)
if a.apply:f.write_text(updated,encoding='utf8');print('Navigation updated locally; no commit or publish performed.')
else:print('Dry-run. Use --apply to update only this navigation file.')
