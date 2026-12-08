# Scholar 期刊会议等级

在 Google Scholar、DBLP、IEEE Xplore、ScienceDirect 和知网的支持页面自动标注期刊或会议等级。Google Scholar 支持搜索结果、学者档案的论文列表和档案内的论文详情。出版社论文页优先读取标准引文元数据。扩展在浏览器内查询目录。

Chrome 开发者模式下，从 `chrome://extensions/` 选择「加载未打包的扩展程序」，载入本目录。更新代码或目录后，在扩展管理页重新加载扩展，再刷新论文页。

## 内置目录

| 目录 | 版本和口径 | 条目 | 来源 |
| --- | --- | ---: | --- |
| CCF | 2026 年第七版，国际会议和期刊 A／B／C 类 | 681 | [CCF 正式公告和 PDF](https://www.ccf.org.cn/Academic_Evaluation/By_category/2026-03-31/870181.shtml)，[结构化提取](https://github.com/haozhou-wong/ccf-recommended-list-2026-markdown/blob/main/data/ccf-2026.json) |
| 中科院分区 | 2025 升级版，标签显示大类，悬停可看 Top 和小类 | 21,772 | [ShowJCR 整理的参考数据](https://github.com/hitfyd/ShowJCR#数据来源)，[中科院停止更新声明](https://las.cas.cn/news/tzgg/202603/t20260327_8178738.html) |
| 北大核心 | 2023 年版 | 1,987 | [北京联合大学图书馆目录](https://lib.buu.edu.cn/Home/ServiceDetail/23948) |
| CSSCI | 2025–2026 年来源期刊 | 674 | [浙江科技大学社科处发布的目录](https://rwskc.zust.edu.cn/__local/3/CB/3F/ADA3D8675FEDE867F8F7B11E39E_8198B043_2A396.pdf?e=.pdf) |
| CSCD | 2025–2026 年核心库和扩展库 | 1,504 | [北京联合大学图书馆目录](https://lib.buu.edu.cn/Home/ServiceDetail/23948)，[中国科学院国家空间科学中心目录说明](https://nssc.cas.cn/yjsb/xspy/py/wjgd/202209/t20220909_6510993.html) |
| JIF | 2025 年指标，JCR 2026 版，含 2026 年 10 月修订 | 22,595 | [ShowJCR 数据](https://github.com/hitfyd/ShowJCR#数据来源)，[Clarivate 官方修订](https://journalcitationreports.zendesk.com/hc/en-gb/articles/47808147130129-2026) |

匹配使用 ISSN、标准刊名和已知简称。简称无法唯一匹配时留空。对明确属于伴随 Workshop、Findings 或 Short Paper 的条目，跳过主会等级。页面只提供会议名称时，标签的提示中会提醒用户核对论文类型。

IF 显示指标年份。浏览器每 30 天检查 ShowJCR 数据和 Clarivate 修订，也可点击工具栏的「更新库」立即检查。更新失败时保留最近一次验证通过的快照。CCF、中科院分区和中文核心数据随扩展版本更新。论文搜索词和浏览记录无需发送给数据源。

## 重建和验证

准备以下文件到同一目录。数据转换脚本使用 Python 3、`openpyxl` 和 Poppler 的 `pdftotext`。

- CCF 结构化提取文件 `ccf.json`，以及 CCF 正式公告所附 PDF `ccf-official.pdf`。
- ShowJCR 仓库的 `CCF2026-UTF8.csv` 和 `FQBJCR2025-UTF8.csv`。
- 北大核心 Excel `pku.xlsx`、CSSCI 来源期刊 PDF `cssci.pdf` 和 CSCD 来源期刊 PDF `cscd.pdf`。
- IF 快照使用 [ShowJCR 文件索引](https://api.github.com/repos/hitfyd/ShowJCR/git/trees/master?recursive=1) `showjcr.json`、索引中对应年份的 `JCR2025-UTF8.csv` 和 [Clarivate 2026 勘误 JSON](https://journalcitationreports.zendesk.com/api/v2/help_center/en-gb/articles/47808147130129.json) `jcr-corrections.json`。

在扩展目录运行：

```sh
python3 scripts/build-catalog.py /path/to/source-files
node scripts/build-jif.cjs /path/to/source-files
node --test tests/*.test.cjs
```

## Chrome 实测范围

| 站点 | 实测页面 |
| --- | --- |
| Google Scholar | 普通与被引搜索、个人和公开学者档案、档案中的论文详情 |
| DBLP | 检索、作者档案、主会论文记录、Workshop 论文集、预印本记录 |
| IEEE Xplore | 检索与会议论文详情 |
| ScienceDirect | 检索与期刊论文详情 |
| 知网 | 检索和期刊站的论文详情 |
| ACM Digital Library、PubMed、Nature、Springer、Oxford Academic、Wiley、Taylor & Francis | 论文详情 |

## 扩展图标

图标使用内置图像生成工具制作，打包为 16、32、48 和 128 像素的透明 PNG。

```text
Use case: logo-brand. Design one standalone Chrome browser toolbar icon for Scholar 期刊会议等级, an academic publication ranking extension. On a transparent square canvas, centered, a bold deep indigo rounded-square tile filling approximately 90% of the canvas. In the center draw one thick, very simple warm-white open-book silhouette, with exactly three bold teal ascending short bars cut into or placed on its right page to suggest publication ranking; the left page is plain. Flat solid fills, clean high contrast, strong geometric silhouette, carefully spaced, optical balance. The mark must remain recognizable when resized to 16 by 16 pixels. No text, no letters, no numbers, no extra illustration, no shadow, no simulated UI, no watermarks. Output a single icon with real transparent pixels outside the rounded-square tile.
```
