"""Convert research-use source files into the extension's offline index."""

import csv
import json
import re
import subprocess
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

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
    'international conference on computer vision': [
        'IEEE/CVF International Conference on Computer Vision',
        'IEEE International Conference on Computer Vision',
    ],
    'annual meeting of the association for computational linguistics': [
        'ACL', 'Annual Meeting of the Association for Computational Linguistics',
    ],
    'the web conference': [
        'Proceedings of the ACM on Web Conference', 'Proceedings of the ACM Web Conference',
    ],
    'acm conference on human factors in computing systems': [
        'CHI Conference on Human Factors in Computing Systems',
        'SIGCHI Conference on Human Factors in Computing Systems',
        'Conference on Human Factors in Computing Systems',
    ],
    'acm conference on computer and communications security': [
        'ACM SIGSAC Conference on Computer and Communications Security',
        'Conference on Computer and Communications Security',
    ],
    'acm international conference on applications technologies architectures and protocols for computer communication': [
        'ACM SIGCOMM Conference',
        'ACM SIGCOMM Conference on Applications, Technologies, Architectures, and Protocols for Computer Communication',
        'Conference of the ACM Special Interest Group on Data Communication',
        'Annual Conference of the ACM Special Interest Group on Data Communication on the Applications, Technologies, Architectures, and Protocols for Computer Communication',
    ],
    'international conference on software engineering': [
        'IEEE/ACM International Conference on Software Engineering',
        'ACM/IEEE International Conference on Software Engineering',
        'IEEE International Conference on Software Engineering',
    ],
    'acm international conference on the foundations of software engineering': [
        'ACM Joint European Software Engineering Conference and Symposium on the Foundations of Software Engineering',
        'ACM Joint Meeting on European Software Engineering Conference and Symposium on the Foundations of Software Engineering',
        'ACM SIGSOFT International Symposium on Foundations of Software Engineering',
        'ACM SIGSOFT International Symposium on the Foundations of Software Engineering',
        'ACM SIGSOFT Symposium on the Foundations of Software Engineering',
        'International Conference on the Foundations of Software Engineering',
        'ESEC/FSE',
        'ESEC/SIGSOFT FSE',
    ],
    'usenix symposium on operating systems design and implementation': [
        'Symposium on Operating Systems Design and Implementation',
    ],
    'acm the workshop on hot topics in networks': [
        'ACM Workshop on Hot Topics in Networks',
        'Workshop on Hot Topics in Networks',
    ],
    'symposium on network system design and implementation': [
        'USENIX Symposium on Networked Systems Design and Implementation',
    ],
    'acm sigmod conference': [
        'ACM SIGMOD International Conference on Management of Data',
    ],
    'acm sigkdd conference on knowledge discovery and data mining': [
        'KDD',
    ],
}


def simple_key(value):
    normalized = unicodedata.normalize('NFKC', value).casefold()
    normalized = normalized.replace('&', ' and ')
    normalized = re.sub(r"[’'.]", '', normalized)
    return ' '.join(re.findall(r'[\w]+', normalized))


def merge_ccf_rows(rows):
    merged = {}
    ordered = []
    for row in rows:
        key = (row['name'], row['kind'], row['label'], row.get('slug') or '')
        existing = merged.get(key)
        if not existing:
            copy = dict(row)
            copy['aliases'] = list(dict.fromkeys(row.get('aliases') or []))
            if 'issns' in row:
                copy['issns'] = list(dict.fromkeys(row.get('issns') or []))
            merged[key] = copy
            ordered.append(copy)
            continue
        fields = [part for part in existing.get('field', '').split('、') if part]
        if row.get('field') and row['field'] not in fields:
            fields.append(row['field'])
        existing['field'] = '、'.join(fields)
        if row.get('detail') and row['detail'] != existing.get('detail'):
            details = [part for part in (existing.get('detail') or '').split('；') if part]
            if row['detail'] not in details:
                details.append(row['detail'])
            existing['detail'] = '；'.join(details)
        existing['aliases'] = list(dict.fromkeys([
            *(existing.get('aliases') or []), *(row.get('aliases') or []),
        ]))
        if 'issns' in existing or 'issns' in row:
            existing['issns'] = list(dict.fromkeys([
                *(existing.get('issns') or []), *(row.get('issns') or []),
            ]))
    return ordered


def compact_ccf(dataset):
    fields = []
    field_idx = {}
    rows = []
    for row in dataset['rows']:
        field = row.get('field', '')
        if field not in field_idx:
            field_idx[field] = len(fields)
            fields.append(field)
        kind_code = 1 if row['kind'] == 'conference' else 0
        grade = row['label'].removeprefix('CCF ')
        slug = row.get('slug') or ''
        aliases = row.get('aliases') or []
        issns = row.get('issns') or []
        entry = [kind_code, row['name'], grade, field_idx[field], slug, aliases, issns]
        while len(entry) > 4 and not entry[-1]:
            entry.pop()
        rows.append(entry)
    return {
        'version': dataset['version'],
        'source': dataset['source'],
        'format': 'ccf',
        'fields': fields,
        'rows': rows,
    }


def compact_cas(dataset):
    fields = []
    field_idx = {}
    subs = []
    sub_idx = {}
    rows = []
    sub_pattern = re.compile(r'^(.+?) (\d) \[(\d+)/(\d+)\]$')
    for row in dataset['rows']:
        field = row['field']
        if field not in field_idx:
            field_idx[field] = len(fields)
            fields.append(field)
        zone = int(re.search(r'(\d)', row['label'])[1])
        top = 1 if row.get('top') else 0
        prefix = '大类：' + field + (' · Top 期刊' if top else '')
        detail = row.get('detail', '')
        sub_text = detail[len(prefix + ' · 小类：'):] if detail.startswith(prefix + ' · 小类：') else ''
        if not sub_text:
            sub_data = []
        else:
            parsed = []
            ok = True
            for part in sub_text.split('；'):
                match = sub_pattern.fullmatch(part)
                if not match:
                    ok = False
                    break
                name, sub_zone, rank, total = match[1], int(match[2]), int(match[3]), int(match[4])
                if name not in sub_idx:
                    sub_idx[name] = len(subs)
                    subs.append([name, total])
                elif subs[sub_idx[name]][1] != total:
                    ok = False
                    break
                parsed.extend((sub_idx[name], sub_zone, rank))
            sub_data = parsed if ok else sub_text
        entry = [row['name'], zone, field_idx[field], top, row.get('issns') or [], sub_data]
        aliases = row.get('aliases') or []
        if aliases:
            entry.append(aliases)
        rows.append(entry)
    return {
        'version': dataset['version'],
        'source': dataset['source'],
        'format': 'cas',
        'fields': fields,
        'subs': subs,
        'rows': rows,
    }


def compact_detail(dataset):
    details = []
    detail_idx = {}
    rows = []
    for row in dataset['rows']:
        detail = row.get('detail', '')
        if detail not in detail_idx:
            detail_idx[detail] = len(details)
            details.append(detail)
        rows.append([row['name'], detail_idx[detail]])
    return {
        'version': dataset['version'],
        'source': dataset['source'],
        'label': dataset['label'],
        'format': 'detail',
        'details': details,
        'rows': rows,
    }


def compact_cscd(dataset):
    labels = []
    label_idx = {}
    rows = []
    for row in dataset['rows']:
        label = row['label']
        if label not in label_idx:
            label_idx[label] = len(labels)
            labels.append(label)
        issns = row.get('issns') or []
        issn_val = issns[0] if len(issns) == 1 else issns
        rows.append([row['name'], issn_val, label_idx[label]])
    return {
        'version': dataset['version'],
        'source': dataset['source'],
        'format': 'cscd',
        'labels': labels,
        'rows': rows,
    }


def compact_catalog(catalog):
    return {
        'ccf': compact_ccf(catalog['ccf']),
        'cas': compact_cas(catalog['cas']),
        'pku': compact_detail(catalog['pku']),
        'cssci': compact_detail(catalog['cssci']),
        'cscd': compact_cscd(catalog['cscd']),
    }


def read_csv(source_dir, name):
    with (source_dir / name).open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def pdf_lines(source_dir, name):
    return subprocess.check_output(
        ['pdftotext', '-layout', source_dir / name, '-'], text=True,
    ).splitlines()


def cas_rows(source_dir):
    rows = []
    for item in read_csv(source_dir, 'FQBJCR2025-UTF8.csv'):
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


def ccf_rows(source_dir, journal_issns):
    source = json.loads((source_dir / 'ccf.json').read_text())
    comparison = read_csv(source_dir, 'CCF2026-UTF8.csv')
    assert len(comparison) == 681 and source['metadata']['year'] == 2026
    comparison_keys = set()
    for item in comparison:
        kind = 'journal' if '刊物' in item['CCF推荐类别（国际学术刊物/会议）'] else 'conference'
        for key in ccf_identity_keys(item['Journal'], item['刊物名称'], item['网址']):
            comparison_keys.add((item['领域'], kind, item['CCF推荐类型'][0], key))
    official_pdf = ' '.join(' '.join(pdf_lines(source_dir, 'ccf-official.pdf')).split())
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
    merged = merge_ccf_rows(rows)
    assert len(merged) == 677
    return merged


def ccf_names(name):
    rename = re.fullmatch(r'(.+?)\s*[（(]\s*原\s*(.+?)[）)]', name)
    return [part.strip() for part in (rename.groups() if rename else [name])]


def ccf_identity_keys(name, abbreviation, url):
    url = re.sub(r'^https?://(?:dblp\.uni-trier\.de|dblp\.org)', 'https://dblp.org', url or '')
    return {key for key in (simple_key(name or ''), simple_key(abbreviation or ''), url.rstrip('/')) if key}


def pku_rows(source_dir):
    import openpyxl

    sheet = openpyxl.load_workbook(source_dir / 'pku.xlsx', read_only=True).active
    rows = []
    subject = ''
    for number, category, journal, _ in sheet.values:
        if not isinstance(number, int):
            continue
        subject = category or subject
        rows.append({'kind': 'journal', 'name': journal.strip(), 'detail': subject})
    assert len(rows) == 1987
    return rows


def cssci_rows(source_dir):
    entries = {}
    for line in pdf_lines(source_dir, 'cssci.pdf'):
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


def cscd_rows(source_dir):
    lines = pdf_lines(source_dir, 'cscd.pdf')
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


def build_issn_map(cas):
    issns_by_journal = defaultdict(list)
    for row in cas:
        key = simple_key(row['name'])
        for issn in row.get('issns') or []:
            if issn not in issns_by_journal[key]:
                issns_by_journal[key].append(issn)
    return issns_by_journal


def inflate_dataset(dataset):
    fmt = dataset.get('format')
    if not fmt:
        return dataset
    out = {k: v for k, v in dataset.items() if k not in {'format', 'fields', 'subs', 'details', 'labels', 'rows'}}
    rows = []
    if fmt == 'ccf':
        for entry in dataset['rows']:
            row = {
                'kind': 'conference' if entry[0] == 1 else 'journal',
                'name': entry[1],
                'label': 'CCF ' + entry[2],
                'field': dataset['fields'][entry[3]],
                'aliases': entry[5] if len(entry) > 5 and entry[5] else [],
            }
            if len(entry) > 4 and entry[4]:
                row['slug'] = entry[4]
            if len(entry) > 6 and entry[6]:
                row['issns'] = entry[6]
            elif row['kind'] == 'journal':
                row['issns'] = []
            rows.append(row)
    elif fmt == 'cas':
        for entry in dataset['rows']:
            field = dataset['fields'][entry[2]]
            top = bool(entry[3])
            sub_data = entry[5]
            if isinstance(sub_data, str):
                sub_text = sub_data
            elif sub_data:
                parts = []
                for idx in range(0, len(sub_data), 3):
                    sub_name, total = dataset['subs'][sub_data[idx]]
                    parts.append(f'{sub_name} {sub_data[idx + 1]} [{sub_data[idx + 2]}/{total}]')
                sub_text = '；'.join(parts)
            else:
                sub_text = ''
            detail = '大类：' + field + (' · Top 期刊' if top else '')
            if sub_text:
                detail += ' · 小类：' + sub_text
            rows.append({
                'kind': 'journal',
                'name': entry[0],
                'label': f'中科院 {entry[1]} 区',
                'field': field,
                'top': top,
                'issns': entry[4],
                'aliases': entry[6] if len(entry) > 6 and entry[6] else [],
                'detail': detail,
            })
    elif fmt == 'detail':
        for name, detail_i in dataset['rows']:
            rows.append({'kind': 'journal', 'name': name, 'detail': dataset['details'][detail_i]})
    elif fmt == 'cscd':
        for name, issn_val, label_i in dataset['rows']:
            issns = issn_val if isinstance(issn_val, list) else ([issn_val] if issn_val else [])
            rows.append({'kind': 'journal', 'name': name, 'issns': issns, 'label': dataset['labels'][label_i]})
    else:
        raise ValueError(f'Unknown compact format: {fmt}')
    out['rows'] = rows
    return out


def migrate_existing(catalog_path):
    raw = catalog_path.read_text(encoding='utf-8').strip()
    prefix = 'globalThis.ScholarRankCatalog = '
    assert raw.startswith(prefix) and raw.endswith(';')
    parsed = json.loads(raw[len(prefix):-1])
    catalog = {name: inflate_dataset(ds) for name, ds in parsed.items()}

    # Cross-fill missing ISSNs on CCF journals using aligned simple_key() and apply expanded ALIASES.
    issns_by_journal = build_issn_map(catalog['cas']['rows'])
    for row in catalog['cas']['rows']:
        extra = ALIASES.get(simple_key(row['name']), [])
        if extra:
            row['aliases'] = list(dict.fromkeys([*(row.get('aliases') or []), *extra]))
    for row in catalog['ccf']['rows']:
        extra = ALIASES.get(simple_key(row['name']), [])
        if extra:
            row['aliases'] = list(dict.fromkeys([
                *(row.get('aliases') or []),
                *(alias for alias in extra if alias != row['name']),
            ]))
        if row['kind'] == 'journal' and not row.get('issns'):
            found = issns_by_journal.get(simple_key(row['name']), [])
            if found:
                row['issns'] = list(found)

    catalog['ccf']['rows'] = merge_ccf_rows(catalog['ccf']['rows'])
    assert len(catalog['ccf']['rows']) == 677
    assert len(catalog['cas']['rows']) == 21772
    assert len(catalog['pku']['rows']) == 1987
    assert len(catalog['cssci']['rows']) == 674
    assert len(catalog['cscd']['rows']) == 1504
    return catalog


def write_catalog(catalog):
    compacted = compact_catalog(catalog)
    # Round-trip sanity check to guarantee 100% lossless encoding.
    for name, ds in catalog.items():
        inflated = inflate_dataset(compacted[name])
        assert inflated['rows'] == ds['rows'], f'Lossless round-trip failed for {name}'
    OUTPUT.write_text(
        'globalThis.ScholarRankCatalog = ' +
        json.dumps(compacted, ensure_ascii=False, separators=(',', ':')) + ';\n',
        encoding='utf-8',
    )
    print({name: len(data['rows']) for name, data in compacted.items()})


def main():
    if len(sys.argv) < 2:
        raise SystemExit('Usage: build-catalog.py <source_dir> | --migrate-existing')
    if sys.argv[1] == '--migrate-existing':
        catalog = migrate_existing(OUTPUT)
    else:
        source_dir = Path(sys.argv[1])
        cas = cas_rows(source_dir)
        issns_by_journal = build_issn_map(cas)
        catalog = {
            'ccf': {'version': 'CCF 2026 · 第七版', 'source': CCF_URL, 'rows': ccf_rows(source_dir, issns_by_journal)},
            'cas': {'version': '中科院 2025 升级版 · 参考数据', 'source': CAS_SOURCE, 'rows': cas},
            'pku': {'version': '北大核心 2023', 'source': CHINESE_SOURCE,
                    'label': '北大核心', 'rows': pku_rows(source_dir)},
            'cssci': {'version': 'CSSCI 2025–2026 · 来源期刊', 'source': CSSCI_SOURCE,
                      'label': 'CSSCI', 'rows': cssci_rows(source_dir)},
            'cscd': {'version': 'CSCD 2025–2026', 'source': CHINESE_SOURCE, 'rows': cscd_rows(source_dir)},
        }
    write_catalog(catalog)


if __name__ == '__main__':
    main()
