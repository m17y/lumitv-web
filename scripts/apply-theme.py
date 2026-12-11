import re, json

JS = "/Users/syf/work/dsh/my/omnibox-server-144/static/assets/index-3N1Qx5EI.js"
j = open(JS, encoding="utf-8").read()

LIGHT = "--background:oklch(0.9900 0 0);--foreground:oklch(0 0 0);--card:oklch(1 0 0);--card-foreground:oklch(0 0 0);--popover:oklch(0.9900 0 0);--popover-foreground:oklch(0 0 0);--primary:oklch(0 0 0);--primary-foreground:oklch(1 0 0);--secondary:oklch(0.9400 0 0);--secondary-foreground:oklch(0 0 0);--muted:oklch(0.9700 0 0);--muted-foreground:oklch(0.4400 0 0);--accent:oklch(0.9400 0 0);--accent-foreground:oklch(0 0 0);--destructive:oklch(0.6300 0.1900 23.0300);--destructive-foreground:oklch(1 0 0);--border:oklch(0.9200 0 0);--input:oklch(0.9400 0 0);--ring:oklch(0 0 0);--chart-1:oklch(0.8100 0.1700 75.3500);--chart-2:oklch(0.5500 0.2200 264.5300);--chart-3:oklch(0.7200 0 0);--chart-4:oklch(0.9200 0 0);--chart-5:oklch(0.5600 0 0);--sidebar:oklch(0.9900 0 0);--sidebar-foreground:oklch(0 0 0);--sidebar-primary:oklch(0 0 0);--sidebar-primary-foreground:oklch(1 0 0);--sidebar-accent:oklch(0.9400 0 0);--sidebar-accent-foreground:oklch(0 0 0);--sidebar-border:oklch(0.9400 0 0);--sidebar-ring:oklch(0 0 0);--radius:0.5rem"
DARK = "--background:oklch(0 0 0);--foreground:oklch(1 0 0);--card:oklch(0.1400 0 0);--card-foreground:oklch(1 0 0);--popover:oklch(0.1800 0 0);--popover-foreground:oklch(1 0 0);--primary:oklch(1 0 0);--primary-foreground:oklch(0 0 0);--secondary:oklch(0.2500 0 0);--secondary-foreground:oklch(1 0 0);--muted:oklch(0.2300 0 0);--muted-foreground:oklch(0.7200 0 0);--accent:oklch(0.3200 0 0);--accent-foreground:oklch(1 0 0);--destructive:oklch(0.6900 0.2000 23.9100);--destructive-foreground:oklch(0 0 0);--border:oklch(0.2600 0 0);--input:oklch(0.3200 0 0);--ring:oklch(0.7200 0 0);--sidebar:oklch(0.1800 0 0);--sidebar-foreground:oklch(1 0 0);--sidebar-primary:oklch(1 0 0);--sidebar-primary-foreground:oklch(0 0 0);--sidebar-accent:oklch(0.3200 0 0);--sidebar-accent-foreground:oklch(1 0 0);--sidebar-border:oklch(0.3200 0 0);--sidebar-ring:oklch(0.7200 0 0)"

def to_obj(s):
    out = []
    for decl in s.split(";"):
        k, _, v = decl.partition(":")
        if k and v:
            out.append(json.dumps(k.strip()) + ":" + json.dumps(v.strip()))
    return "{" + ",".join(out) + "}"

new_obj = '{label:"LumiTV Ink",light:' + to_obj(LIGHT) + ",dark:" + to_obj(DARK) + "}"

key = 'label:"Ocean Breeze"'
i = j.find(key)
print("找到 Ocean Breeze:", i >= 0)
if i > 0:
    start = j.rfind("{", 0, i)
    depth = 0
    end = -1
    for p in range(start, len(j)):
        ch = j[p]
        if ch == "{": depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                end = p + 1
                break
    print("对象区间:", start, end, "长度", end - start)
    print("原对象前120:", j[start:start+120])
    j = j[:start] + new_obj + j[end:]
    open(JS, "w", encoding="utf-8").write(j)
    print("已替换为 LumiTV Ink，新长度", len(j))
else:
    print("未找到，检查 label 文本")