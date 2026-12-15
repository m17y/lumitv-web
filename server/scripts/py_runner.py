#!/usr/bin/env python3
"""OmniBox Python 源执行器。

用法：python3 py_runner.py <source.py> <method> <argsJson>
源文件里可以定义函数（search/detail/resolve/home）或一个 Spider 类。
"""
import importlib.util
import json
import sys
import traceback


def load(path):
    spec = importlib.util.spec_from_file_location("omnibox_spider", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    if len(sys.argv) < 4:
        print(json.dumps({"error": "usage: py_runner.py <file> <method> <argsJson>"}, ensure_ascii=False))
        return 2
    path, method, raw_args = sys.argv[1], sys.argv[2], sys.argv[3]
    try:
        args = json.loads(raw_args) if raw_args else []
    except json.JSONDecodeError:
        args = []

    try:
        module = load(path)
        spider_cls = getattr(module, "Spider", None)
        target = spider_cls() if spider_cls is not None else module
        fn = getattr(target, method, None)
        if fn is None:
            print(json.dumps({"error": f"源缺少方法 {method}"}, ensure_ascii=False))
            return 3
        result = fn(*args)
        print(json.dumps(result, ensure_ascii=False, default=str))
        return 0
    except Exception:  # noqa: BLE001 - 需要把栈回传给上层展示
        print(json.dumps({"error": traceback.format_exc(limit=4)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
