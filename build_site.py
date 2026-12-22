"""生成可在 GitHub Pages 独立运行的站点。仅复制明确列出的源码与演示资源。"""
from pathlib import Path
import argparse
import json
import shutil

ROOT=Path(__file__).resolve().parent
PYTHON_FILES=['adapters.py','budget.py','collect.py','counts.py','learning.py','policy.py',
 'purify.py','recursive.py','replay.py','resources.py','rsi.py','supply.py','v8.py']
DATA_FILES=['demo-counts.json','FUNSD-report.json']

def build(output):
    output=Path(output).resolve()
    if output==ROOT or ROOT in output.parents and output.name in ('dist','records','.git'):
        raise ValueError('输出目录不能覆盖源码或实验记录')
    output.mkdir(parents=True,exist_ok=True)
    shutil.copytree(ROOT/'dist',output,dirs_exist_ok=True)
    folder=output/'python'
    folder.mkdir(exist_ok=True)
    for name in PYTHON_FILES+DATA_FILES:
        shutil.copyfile(ROOT/name,folder/name)
    (folder/'manifest.json').write_text(json.dumps(dict(protocol='tensorlab-browser-1',
        files=PYTHON_FILES+DATA_FILES),ensure_ascii=False),encoding='utf8')
    for page in output.glob('*.html'):
        body=page.read_text('utf8')
        body=body.replace('<head>','<head>\n<meta name="tensorlab-runtime" content="browser">',1)
        page.write_text(body,encoding='utf8')
    (output/'.nojekyll').touch()
    print('已生成纯前端站点',output)
    return output

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--output',default=str(ROOT/'_site'))
    build(parser.parse_args().output)
