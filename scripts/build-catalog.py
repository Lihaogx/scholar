"""Convert research-use source files into the extension's offline index."""

import csv
import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import openpyxl

SOURCE_DIR = Path(sys.argv[1])
OUTPUT = Path(__file__).resolve().parents[1] / 'data' / 'catalog.js'
CCF_URL = 'https://www.ccf.org.cn/Academic_Evaluation/By_category/2026-03-31/870181.shtml'
CAS_SOURCE = 'https://github.com/hitfyd/ShowJCR#数据来源'
CHINESE_SOURCE = 'https://lib.buu.edu.cn/Home/ServiceDetail/23948'
CSSCI_SOURCE = 'https://rwskc.zust.edu.cn/__local/3/CB/3F/ADA3D8675FEDE867F8F7B11E39E_8198B043_2A396.pdf?e=.pdf'

ALIASES = {
    'knowledge based systems': ['KBS', 'Knowl. Based Syst.'],
    'ieee transactions on pattern analysis and machine intelligence': [
        'TPAMI', 'IEEE TPAMI', 'IEEE Trans. Pattern Anal. Mach. Intell.',
    ],
    'ieee transactions on neural networks and learning systems': [
        'TNNLS', 'IEEE TNNLS', 'IEEE Trans. Neural Netw. Learn. Syst.',
    ],
    'international journal of computer vision': ['IJCV', 'Int. J. Comput. Vis.'],
    'journal of machine learning research': ['JMLR', 'J. Mach. Learn. Res.'],
    'journal of statistical software': ['J Stat Softw', 'J. Stat. Softw.'],
    'proceedings of the national academy of sciences of the united states of america': [
        'Proceedings of the National Academy of Sciences', 'PNAS',
    ],
    'expert systems with applications': ['ESWA', 'Expert Syst. Appl.'],
    'pattern recognition': ['Pattern Recognit.'],
    'neural networks': ['Neural Netw.'],
    'information sciences': ['Inf. Sci.'],
    'neurocomputing': ['Neurocomputing'],
    'communications of the acm': ['Commun. ACM'],
    'ieee access': ['IEEE Access'],
    'advances in neural information processing systems': ['NeurIPS', 'NIPS'],
    'conference on neural information processing systems': [
        'NeurIPS', 'NIPS', 'Advances in Neural Information Processing Systems',
        'Advances in Neural Information Processing Systems (NeurIPS)',
    ],
    'ieee conference on computer vision and pattern recognition': [
        'CVPR', 'IEEE/CVF Conference on Computer Vision and Pattern Recognition',
    ],
    'ieee cvf conference on computer vision and pattern recognition': [
        'CVPR', 'IEEE Conference on Computer Vision and Pattern Recognition',
    ],
    'annual meeting of the association for computational linguistics': [
        'ACL', 'Annual Meeting of the Association for Computational Linguistics',
    ],
    'the web conference': [
        'Proceedings of the ACM on Web Conference', 'Proceedings of the ACM Web Conference',
    ],
}

def simple_key(value):
    return ' '.join(re.findall(r'[\w]+', value.casefold()))


def read_csv(name):
    with (SOURCE_DIR / name).open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def pdf_lines(name):
    return subprocess.check_output(
        ['pdftotext', '-layout', SOURCE_DIR / name, '-'], text=True,
    ).splitlines()


def cas_rows():
    rows = []
    for item in read_csv('FQBJCR2025-UTF8.csv'):
        name = item['Journal'].strip()
        zone = item['大类分区'][0]
        assert zone in '1234' and item['年份'] == '2025', name
        subcategories = [
            item[f'小类{idx}'].strip() + ' ' + item[f'小类{idx}分区'].strip()
            for idx in range(1, 7) if item[f'小类{idx}'].strip()
        ]
        detail = '大类：' + item['大类'].strip() + (' · Top 期刊' if item['Top'] == '是' else '')
        if subcategories:
            detail += ' · 小类：' + '；'.join(subcategories)
        rows.append({
            'kind': 'journal', 'name': name, 'label': f'中科院 {zone} 区',
            'field': item['大类'].strip(), 'top': item['Top'] == '是',
            'issns': list(dict.fromkeys(re.findall(r'\d{4}-\d{3}[\dX]', item['ISSN/EISSN']))),
            'aliases': ALIASES.get(simple_key(name), []), 'detail': detail,
        })
    assert len(rows) == 21772
    return rows


def ccf_rows(journal_issns):
    source = json.loads((SOURCE_DIR / 'ccf.json').read_text())
    comparison = read_csv('CCF2026-UTF8.csv')
    assert len(comparison) == 681 and source['metadata']['year'] == 2026
    comparison_keys = set()
    for item in comparison:
        kind = 'journal' if '刊物' in item['CCF推荐类别（国际学术刊物/会议）'] else 'conference'
        for key in ccf_identity_keys(item['Journal'], item['刊物名称'], item['网址']):
            comparison_keys.add((item['领域'], kind, item['CCF推荐类型'][0], key))
    official_pdf = ' '.join(' '.join(pdf_lines('ccf-official.pdf')).split())
    rows = []
    for domain in source['domains']:
        for group, kind in [('journals', 'journal'), ('conferences', 'conference')]:
            for grade, entries in domain[group].items():
                for item in entries:
                    original_name = (item['full_name'] or item['abbr']).strip()
                    name, *old_names = ccf_names(original_name)
                    url = item['url'] or ''
                    site_key = re.search(r'dblp\.[^/]+/db/(?:conf|journals)/([^/]+)', url)
                    aliases = [*ccf_names(item['abbr'] or ''), *old_names,
                               *ALIASES.get(simple_key(name), [])]
                    aliases = [alias.strip() for alias in aliases if alias and alias.strip() not in {name, '-'}]
                    if kind == 'conference' and item['abbr'] and item['abbr'].strip() == 'CVPR':
                        aliases += ['IEEE/CVF Conference on Computer Vision and Pattern Recognition',
                                    'IEEE Conference on Computer Vision and Pattern Recognition']
                    row = {'kind': kind, 'name': name, 'label': f'CCF {grade}',
                           'aliases': list(dict.fromkeys(aliases)), 'field': domain['name']}
                    if site_key:
                        row['slug'] = site_key[1]
                    if kind == 'journal':
                        row['issns'] = list(dict.fromkeys(
                            issn for title in [name, *old_names]
                            for issn in journal_issns.get(simple_key(title), [])
                        ))
                    rows.append(row)
                    keys = ccf_identity_keys(original_name, item['abbr'], url)
                    if not any((domain['name'], kind, grade, key) in comparison_keys for key in keys):
                        assert ' '.join(name.split()) in official_pdf, (
                            f'CCF entry missing from comparison and official PDF: {name}'
                        )
    assert len(rows) == len(comparison)
    return rows


def ccf_names(name):
    rename = re.fullmatch(r'(.+?)\s*[（(]\s*原\s*(.+?)[）)]', name)
    return [part.strip() for part in (rename.groups() if rename else [name])]


def ccf_identity_keys(name, abbreviation, url):
    url = re.sub(r'^https?://(?:dblp\.uni-trier\.de|dblp\.org)', 'https://dblp.org', url or '')
    return {key for key in (simple_key(name or ''), simple_key(abbreviation or ''), url.rstrip('/')) if key}


def pku_rows():
    sheet = openpyxl.load_workbook(SOURCE_DIR / 'pku.xlsx', read_only=True).active
    rows = []
    subject = ''
    for number, category, journal, _ in sheet.values:
        if not isinstance(number, int):
            continue
        subject = category or subject
        rows.append({'kind': 'journal', 'name': journal.strip(), 'detail': subject})
    assert len(rows) == 1987
    return rows


def cssci_rows():
    entries = {}
    for line in pdf_lines('cssci.pdf'):
        row = re.match(r'^\s*(\d+) +(\S.*?)\s*$', line)
        if not row or not 1 <= int(row[1]) <= 674:
            continue
        number = int(row[1])
        fields = re.split(r' {2,}', row[2], maxsplit=1)
        if len(fields) == 2:
            journal, subject = fields
        elif number == 71:
            journal, subject = row[2].rsplit(' ', 1)
        elif 613 <= number <= 619:
            journal, subject = row[2], '自然资源与环境科学'
        else:
            raise ValueError(f'CSSCI row {number} is ambiguous: {line}')
        entries[number] = {'kind': 'journal', 'name': journal.strip(), 'detail': subject}
    assert sorted(entries) == list(range(1, 675))
    return list(entries.values())


def cscd_rows():
    lines = pdf_lines('cscd.pdf')
    entries = {}
    for index, line in enumerate(lines):
        row = re.match(r'^\s*(\d+)\s*(.*?)\s+(\d{4}-\d{3}[\dX])\s+(核心库|扩展库)\s*$', line)
        if not row:
            continue
        journal = row[2].strip() or (lines[index - 1].strip() + ' ' + lines[index + 1].strip())
        entries[int(row[1])] = {
            'kind': 'journal', 'name': journal, 'issns': [row[3]], 'label': 'CSCD ' + row[4],
        }
    assert sorted(entries) == list(range(1, 1505))
    return list(entries.values())


cas = cas_rows()
issns_by_journal = defaultdict(list)
for row in cas:
    for issn in row['issns']:
        if issn not in issns_by_journal[simple_key(row['name'])]:
            issns_by_journal[simple_key(row['name'])].append(issn)
catalog = {
    'ccf': {'version': 'CCF 2026 · 第七版', 'source': CCF_URL, 'rows': ccf_rows(issns_by_journal)},
    'cas': {'version': '中科院 2025 升级版 · 参考数据', 'source': CAS_SOURCE, 'rows': cas},
    'pku': {'version': '北大核心 2023', 'source': CHINESE_SOURCE,
            'label': '北大核心', 'rows': pku_rows()},
    'cssci': {'version': 'CSSCI 2025–2026 · 来源期刊', 'source': CSSCI_SOURCE,
              'label': 'CSSCI', 'rows': cssci_rows()},
    'cscd': {'version': 'CSCD 2025–2026', 'source': CHINESE_SOURCE, 'rows': cscd_rows()},
}
OUTPUT.write_text('globalThis.ScholarRankCatalog = ' +
                  json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + ';\n')
print({name: len(data['rows']) for name, data in catalog.items()})
