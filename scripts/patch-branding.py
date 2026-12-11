import json, os

ROOT = "/Users/syf/work/dsh/my/omnibox-server-144"
JS = ROOT + "/static/assets/index-3N1Qx5EI.js"
HTML = ROOT + "/static/index.html"

LIGHT = "--background:oklch(0.9900 0 0);--foreground:oklch(0 0 0);--card:oklch(1 0 0);--card-foreground:oklch(0 0 0);--popover:oklch(0.9900 0 0);--popover-foreground:oklch(0 0 0);--primary:oklch(0 0 0);--primary-foreground:oklch(1 0 0);--secondary:oklch(0.9400 0 0);--secondary-foreground:oklch(0 0 0);--muted:oklch(0.9700 0 0);--muted-foreground:oklch(0.4400 0 0);--accent:oklch(0.9400 0 0);--accent-foreground:oklch(0 0 0);--destructive:oklch(0.6300 0.1900 23.0300);--destructive-foreground:oklch(1 0 0);--border:oklch(0.9200 0 0);--input:oklch(0.9400 0 0);--ring:oklch(0 0 0);--chart-1:oklch(0.8100 0.1700 75.3500);--chart-2:oklch(0.5500 0.2200 264.5300);--chart-3:oklch(0.7200 0 0);--chart-4:oklch(0.9200 0 0);--chart-5:oklch(0.5600 0 0);--sidebar:oklch(0.9900 0 0);--sidebar-foreground:oklch(0 0 0);--sidebar-primary:oklch(0 0 0);--sidebar-primary-foreground:oklch(1 0 0);--sidebar-accent:oklch(0.9400 0 0);--sidebar-accent-foreground:oklch(0 0 0);--sidebar-border:oklch(0.9400 0 0);--sidebar-ring:oklch(0 0 0);--font-sans:Geist,sans-serif;--radius:0.5rem"
DARK = "--background:oklch(0 0 0);--foreground:oklch(1 0 0);--card:oklch(0.1400 0 0);--card-foreground:oklch(1 0 0);--popover:oklch(0.1800 0 0);--popover-foreground:oklch(1 0 0);--primary:oklch(1 0 0);--primary-foreground:oklch(0 0 0);--secondary:oklch(0.2500 0 0);--secondary-foreground:oklch(1 0 0);--muted:oklch(0.2300 0 0);--muted-foreground:oklch(0.7200 0 0);--accent:oklch(0.3200 0 0);--accent-foreground:oklch(1 0 0);--destructive:oklch(0.6900 0.2000 23.9100);--destructive-foreground:oklch(0 0 0);--border:oklch(0.2600 0 0);--input:oklch(0.3200 0 0);--ring:oklch(0.7200 0 0);--sidebar:oklch(0.1800 0 0);--sidebar-foreground:oklch(1 0 0);--sidebar-primary:oklch(1 0 0);--sidebar-primary-foreground:oklch(0 0 0);--sidebar-accent:oklch(0.3200 0 0);--sidebar-accent-foreground:oklch(1 0 0);--sidebar-border:oklch(0.3200 0 0);--sidebar-ring:oklch(0.7200 0 0)"
THEME = ":root{" + LIGHT + "}.dark{" + DARK + "}"

report = []

h = open(HTML, encoding="utf-8").read()
n = h.count("OmniBox")
h = h.replace("OmniBox", "LumiTV").replace("在线观影", "流萤")
open(HTML, "w", encoding="utf-8").write(h)
report.append("index.html: OmniBox x%d -> LumiTV" % n)

j = open(JS, encoding="utf-8").read()
orig_len = len(j)

pairs = [
    (chr(99)+"hildren:" + chr(34)+"OmniBox"+chr(34), chr(99)+"hildren:" + chr(34)+"LumiTV"+chr(34)),
    ("alt:" + chr(34)+"OmniBox"+chr(34), "alt:" + chr(34)+"LumiTV"+chr(34)),
    ("https://omnibox.deno.dev/version", "https://raw.githubusercontent.com/m17y/LumiTV/main/resources/lumitv-version.json"),
    ("https://hub.docker.com/r/lampon/omnibox/tags", "https://github.com/m17y/LumiTV"),
    ("omnibox-danmu-config", "lumitv-danmu-config"),
    ("omnibox-video-sort-order-", "lumitv-video-sort-order-"),
]
for a, b in pairs:
    c = j.count(a)
    j = j.replace(a, b)
    report.append("js 替换 x%-2d  %s" % (c, a[:60]))

old_default = chr(34)+"ocean-breeze"+chr(34)+",customTheme:"+chr(34)+chr(34)+",themeMode:"+chr(34)+"system"+chr(34)
new_default = chr(34)+"ocean-breeze"+chr(34)+",customTheme:" + json.dumps(THEME) + ",themeMode:"+chr(34)+"system"+chr(34)
c = j.count(old_default)
j = j.replace(old_default, new_default)
report.append("js 默认主题注入 x%d (%d chars)" % (c, len(THEME)))

rest = j.count("OmniBox") + j.count("omnibox")
j = j.replace("OmniBox", "LumiTV").replace("omnibox", "lumitv")
report.append("js 残留品牌 x%d -> 已替换" % rest)

open(JS, "w", encoding="utf-8").write(j)
report.append("js 大小: %d -> %d" % (orig_len, len(j)))
print(chr(10).join(report))